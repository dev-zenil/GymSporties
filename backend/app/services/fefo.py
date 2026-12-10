from dataclasses import dataclass
from datetime import date
import uuid

from fastapi import HTTPException, status
from sqlalchemy import asc, select
from sqlalchemy.orm import Session

from app.models.core import StockLocation
from app.models.inventory import InventoryBalance, InventoryBatch, StockMovement


@dataclass
class BatchAllocationResult:
    batch_id: uuid.UUID
    quantity: int
    unit_cost_paise: int


def get_store_sellable_location(db: Session, store_id: uuid.UUID) -> StockLocation:
    loc = db.scalar(
        select(StockLocation).where(
            StockLocation.store_id == store_id,
            StockLocation.location_type == "STORE",
            StockLocation.is_sellable_pos.is_(True),
            StockLocation.is_active.is_(True),
        )
    )
    if not loc:
        raise HTTPException(status_code=500, detail="Store sellable stock location not configured")
    return loc


def allocate_fefo_store_stock(
    db: Session,
    *,
    store_id: uuid.UUID,
    variant_id: uuid.UUID,
    required_qty: int,
    reference_type: str,
    reference_id: str,
    actor_user_id: uuid.UUID,
    today_local: date,
) -> list[BatchAllocationResult]:
    """
    Atomically deducts sellable STORE stock using FEFO (earliest non-expired expiry date first).
    Uses row-level locking (SELECT ... FOR UPDATE) to prevent concurrent overselling.
    """
    if required_qty <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Quantity must be positive")

    store_loc = get_store_sellable_location(db, store_id)

    # Lock inventory balances for this variant in STORE ordered by batch expiry (nulls last)
    rows = db.execute(
        select(InventoryBalance, InventoryBatch)
        .join(InventoryBatch, InventoryBatch.id == InventoryBalance.batch_id)
        .where(
            InventoryBalance.store_id == store_id,
            InventoryBalance.variant_id == variant_id,
            InventoryBalance.location_id == store_loc.id,
            InventoryBalance.quantity > 0,
            InventoryBatch.is_usable.is_(True),
        )
        .order_by(asc(InventoryBatch.expiry_date).nulls_last(), asc(InventoryBatch.created_at))
        .with_for_update()
    ).all()

    eligible_rows: list[tuple[InventoryBalance, InventoryBatch]] = []
    for balance, batch in rows:
        # Exclude expired batches from sale per PRD Section 5.2
        if batch.expiry_date is not None and batch.expiry_date < today_local:
            continue
        eligible_rows.append((balance, batch))

    total_available = sum(bal.quantity for bal, _ in eligible_rows)
    if total_available < required_qty:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Insufficient sellable store stock (requested {required_qty}, available {total_available}). Transfer from warehouse first if stocked there.",
        )

    remaining = required_qty
    allocations: list[BatchAllocationResult] = []
    for balance, batch in eligible_rows:
        if remaining == 0:
            break
        take = min(balance.quantity, remaining)
        balance.quantity -= take
        remaining -= take

        allocations.append(
            BatchAllocationResult(
                batch_id=batch.id,
                quantity=take,
                unit_cost_paise=batch.unit_purchase_cost_paise,
            )
        )
        db.add(
            StockMovement(
                store_id=store_id,
                variant_id=variant_id,
                batch_id=batch.id,
                location_id=store_loc.id,
                movement_type="SALE",
                quantity_delta=-take,
                reference_type=reference_type,
                reference_id=reference_id,
                actor_user_id=actor_user_id,
                note=f"FEFO batch {batch.batch_number}",
            )
        )

    return allocations
