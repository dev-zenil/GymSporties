from datetime import UTC, date, datetime
import secrets
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import asc, desc, func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.database import get_db
from app.core.security import decode_token
from app.models.catalogue import Category, Product, ProductVariant
from app.models.core import StockLocation, Store
from app.models.customer import CartItem, Customer, CustomerCart
from app.models.inventory import InventoryBalance, InventoryBatch, StockMovement
from app.models.loyalty import (
    CustomerReward,
    LoyaltyCycle,
    Milestone,
    RewardClaim,
    RewardDefinition,
    RewardRedemption,
)
from app.models.membership import CustomerMembership, MembershipPlan
from app.models.ops import CashMovement
from app.models.sales import (
    CustomerReceivable,
    Exchange,
    HeldBill,
    HeldBillItem,
    Invoice,
    InvoiceItem,
    InvoiceItemBatchAllocation,
    InvoiceVoid,
    Payment,
    PaymentAllocation,
    RegisterShift,
    Return,
    ReturnItem,
    Refund,
    StoreCreditEntry,
)
from app.services.audit import record_audit
from app.services.auth_deps import StaffPrincipal, get_staff_principal, require_any_permission, require_permission
from app.services.billing import PaymentInput, SaleLineInput, finalize_pos_invoice
from app.services.customer_profile import build_staff_customer_profile
from app.services.fefo import get_store_sellable_location
from app.services.loyalty import apply_loyalty_spend_delta, get_active_rule_version, store_today
from app.services.membership import (
    cancel_and_refund_membership,
    get_active_customer_membership,
    sell_or_renew_membership,
)
from app.services.notifications import queue_customer_notification

router = APIRouter(prefix="/api/pos", tags=["pos"])


class CustomerLookupPayload(BaseModel):
    mobile: str | None = None
    query: str | None = None
    customer_id: uuid.UUID | None = None
    qr_token: str | None = None


class QuickRegisterPayload(BaseModel):
    mobile: str
    full_name: str | None = None
    whatsapp_opt_in: bool = True


class PosSaleLineSchema(BaseModel):
    variant_id: uuid.UUID | None = None
    membership_plan_id: uuid.UUID | None = None
    membership_action: str = "SELL"
    quantity: int = Field(gt=0)
    override_price_paise: int | None = None
    item_discount_paise: int = 0


class PosPaymentSchema(BaseModel):
    method: str
    amount_paise: int = Field(ge=0)
    reference: str | None = None


class PosInvoiceCreatePayload(BaseModel):
    customer_id: uuid.UUID
    lines: list[PosSaleLineSchema]
    payments: list[PosPaymentSchema] = []
    bill_discount_paise: int = 0
    coupon_code: str | None = None
    credit_due_date: date | None = None
    issued_at: datetime | None = None
    idempotency_key: str = Field(min_length=4, max_length=80)
    held_bill_id: uuid.UUID | None = None


class HeldBillCreatePayload(BaseModel):
    customer_id: uuid.UUID | None = None
    label: str | None = None
    bill_discount_paise: int = 0
    notes: str | None = None
    items: list[PosSaleLineSchema]


class InvoiceVoidPayload(BaseModel):
    reason: str = Field(min_length=3, max_length=255)


class ReturnItemPayload(BaseModel):
    invoice_item_id: uuid.UUID
    quantity: int = Field(gt=0)
    restock: bool = True


class ReturnCreatePayload(BaseModel):
    original_invoice_id: uuid.UUID
    items: list[ReturnItemPayload]
    refund_method: str = "CASH"  # CASH | UPI | ORIGINAL | STORE_CREDIT
    refund_reference: str | None = None
    reason: str = "Customer return"


class ExchangeCreatePayload(BaseModel):
    original_invoice_id: uuid.UUID
    return_items: list[ReturnItemPayload]
    replacement_lines: list[PosSaleLineSchema]
    payments: list[PosPaymentSchema] = []
    refund_method: str = "CASH"
    idempotency_key: str = Field(min_length=4, max_length=80)
    reason: str = "Product exchange"


class MembershipActionPayload(BaseModel):
    customer_id: uuid.UUID
    plan_id: uuid.UUID
    payment_method: str = "UPI"
    payment_reference: str | None = None
    discount_paise: int = 0


class MembershipCancelPayload(BaseModel):
    membership_id: uuid.UUID
    refund_amount_paise: int = 0
    method: str = "CASH"
    reason: str = Field(min_length=3)


class RewardConfirmPayload(BaseModel):
    idempotency_key: str
    invoice_id: uuid.UUID | None = None


class ShiftOpenPayload(BaseModel):
    opening_cash_paise: int = 0


class ShiftClosePayload(BaseModel):
    counted_cash_paise: int
    closing_note: str | None = None


class CashMovementPayload(BaseModel):
    movement_type: str  # CASH_IN | CASH_OUT
    amount_paise: int = Field(gt=0)
    reason: str = Field(min_length=3)
    shift_id: uuid.UUID | None = None


@router.get("/catalog")
def pos_catalog(
    search: str | None = Query(default=None),
    category: str | None = Query(default=None),
    principal: StaffPrincipal = Depends(require_permission("pos.sale.create")),
    db: Session = Depends(get_db),
):
    store_loc = get_store_sellable_location(db, principal.user.store_id)
    today_local = store_today()

    stmt = (
        select(Product)
        .options(
            joinedload(Product.category),
            joinedload(Product.brand),
            joinedload(Product.variants).joinedload(ProductVariant.barcodes),
        )
        .where(Product.store_id == principal.user.store_id, Product.is_active.is_(True))
    )
    if category and category.lower() != "all":
        stmt = stmt.join(Category, Category.id == Product.category_id).where(Category.slug == category)

    products = db.scalars(stmt.order_by(asc(Product.name))).unique().all()

    # Fetch all usable non-expired store balances grouped by variant
    bal_rows = db.execute(
        select(InventoryBalance, InventoryBatch)
        .join(InventoryBatch, InventoryBatch.id == InventoryBalance.batch_id)
        .where(
            InventoryBalance.store_id == principal.user.store_id,
            InventoryBalance.location_id == store_loc.id,
            InventoryBalance.quantity > 0,
            InventoryBatch.is_usable.is_(True),
        )
        .order_by(asc(InventoryBatch.expiry_date).nulls_last(), asc(InventoryBatch.created_at))
    ).all()

    stock_info: dict[uuid.UUID, dict] = {}
    for bal, batch in bal_rows:
        if batch.expiry_date is not None and batch.expiry_date < today_local:
            continue
        entry = stock_info.setdefault(
            bal.variant_id,
            {
                "store_stock": 0,
                "earliest_batch_number": batch.batch_number,
                "earliest_expiry": batch.expiry_date.isoformat() if batch.expiry_date else None,
            },
        )
        entry["store_stock"] += bal.quantity

    q = search.strip().lower() if search else None
    items = []
    for p in products:
        for v in p.variants:
            if not v.is_active:
                continue
            barcodes = [b.barcode for b in v.barcodes]
            if q:
                hay = " ".join(
                    filter(
                        None,
                        [
                            p.name,
                            v.name,
                            v.sku,
                            p.brand.name if p.brand else None,
                            p.category.name if p.category else None,
                            *barcodes,
                        ],
                    )
                ).lower()
                if q not in hay:
                    continue
            sdata = stock_info.get(
                v.id,
                {"store_stock": 0, "earliest_batch_number": None, "earliest_expiry": None},
            )
            items.append(
                {
                    "variant_id": str(v.id),
                    "product_id": str(p.id),
                    "product_name": p.name,
                    "variant_name": v.name,
                    "sku": v.sku,
                    "barcodes": barcodes,
                    "category": p.category.name if p.category else None,
                    "category_slug": p.category.slug if p.category else None,
                    "mrp_paise": v.mrp_paise,
                    "regular_price_paise": v.regular_price_paise,
                    "member_price_paise": v.member_price_paise,
                    "gst_rate_bps": p.gst_rate_bps,
                    "is_tax_inclusive": p.is_tax_inclusive,
                    "low_stock_threshold": v.low_stock_threshold,
                    "store_stock": sdata["store_stock"],
                    "earliest_batch_number": sdata["earliest_batch_number"],
                    "earliest_expiry": sdata["earliest_expiry"],
                }
            )
    store = db.get(Store, principal.user.store_id)
    return {
        "items": items,
        "store": {
            "name": store.name if store else "Gym Sporties",
            "legal_name": store.legal_name if store else None,
            "gstin": store.gstin if store else None,
            "is_gst_registered": store.is_gst_registered if store else False,
            "phone": store.phone if store else None,
            "invoice_prefix": store.invoice_prefix if store else "INV",
        },
    }


@router.post("/customers/lookup")
def pos_customer_lookup(
    payload: CustomerLookupPayload,
    principal: StaffPrincipal = Depends(require_permission("pos.sale.create")),
    db: Session = Depends(get_db),
):
    from app.api.auth import _normalize_mobile

    customer: Customer | None = None
    if payload.customer_id:
        customer = db.get(Customer, payload.customer_id)
    elif payload.qr_token:
        try:
            decoded = decode_token(payload.qr_token.strip())
            if decoded.get("purpose") != "pos_cart_qr":
                raise HTTPException(status_code=400, detail="Invalid QR token purpose")
            customer = db.get(Customer, uuid.UUID(decoded["cid"]))
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid or expired QR token")
    else:
        raw_q = (payload.query or payload.mobile or "").strip()
        if not raw_q:
            raise HTTPException(status_code=400, detail="Provide mobile, name query, or qr_token")
        digits = "".join(ch for ch in raw_q if ch.isdigit())
        if len(digits) >= 8 and len(digits) == len(raw_q.replace("+", "").replace(" ", "").replace("-", "")):
            norm = _normalize_mobile(raw_q)
            customer = db.scalar(select(Customer).where(Customer.store_id == principal.user.store_id, Customer.mobile == norm))
        else:
            matches = db.scalars(
                select(Customer)
                .where(
                    Customer.store_id == principal.user.store_id,
                    Customer.is_active.is_(True),
                    (Customer.full_name.ilike(f"%{raw_q}%")) | (Customer.mobile.ilike(f"%{raw_q}%")),
                )
                .order_by(asc(Customer.full_name))
                .limit(10)
            ).all()
            if len(matches) == 0:
                return {"found": False, "customer": None, "matches": []}
            if len(matches) > 1:
                return {
                    "found": False,
                    "customer": None,
                    "matches": [
                        {
                            "id": str(m.id),
                            "mobile": m.mobile,
                            "full_name": m.full_name or "Customer",
                        }
                        for m in matches
                    ],
                }
            customer = matches[0]

    if not customer:
        return {"found": False, "customer": None, "matches": []}

    active_mem = get_active_customer_membership(db, customer.id)
    today = store_today()
    cycle = db.scalar(
        select(LoyaltyCycle)
        .where(LoyaltyCycle.customer_id == customer.id, LoyaltyCycle.status == "ACTIVE")
        .order_by(desc(LoyaltyCycle.cycle_number))
    )
    next_threshold = None
    if cycle:
        ms = db.scalars(
            select(Milestone).where(Milestone.rule_version_id == cycle.rule_version_id).order_by(Milestone.threshold_paise.asc())
        ).all()
        for m in ms:
            if m.threshold_paise > cycle.eligible_spend_paise:
                next_threshold = m.threshold_paise
                break
        if next_threshold is None and ms:
            next_threshold = ms[-1].threshold_paise
    else:
        rv = get_active_rule_version(db, principal.user.store_id, today)
        if rv:
            first_ms = db.scalar(
                select(Milestone).where(Milestone.rule_version_id == rv.id).order_by(Milestone.threshold_paise.asc())
            )
            if first_ms:
                next_threshold = first_ms.threshold_paise

    cart = db.scalar(select(CustomerCart).where(CustomerCart.customer_id == customer.id))
    saved_cart_items = []
    if cart:
        cis = db.scalars(select(CartItem).where(CartItem.cart_id == cart.id)).all()
        for ci in cis:
            v = db.get(ProductVariant, ci.variant_id)
            if v:
                p = db.get(Product, v.product_id)
                saved_cart_items.append(
                    {
                        "variant_id": str(v.id),
                        "sku": v.sku,
                        "product_name": p.name if p else v.name,
                        "variant_name": v.name,
                        "quantity": ci.quantity,
                    }
                )

    pending_claims = db.scalars(
        select(RewardClaim).where(RewardClaim.customer_id == customer.id, RewardClaim.status == "PENDING_POS")
    ).all()
    claims_out = []
    for cl in pending_claims:
        cr = db.get(CustomerReward, cl.customer_reward_id)
        rd = db.get(RewardDefinition, cr.reward_definition_id) if cr else None
        claims_out.append(
            {
                "claim_id": str(cl.id),
                "claim_code": cl.claim_code,
                "reward_title": rd.title if rd else "Reward",
                "reward_type": rd.reward_type if rd else "CUSTOM",
                "requested_at": cl.requested_at.isoformat(),
            }
        )

    store_credit = db.scalar(
        select(func.coalesce(func.sum(StoreCreditEntry.amount_delta_paise), 0)).where(
            StoreCreditEntry.customer_id == customer.id
        )
    ) or 0
    open_dues = db.scalar(
        select(func.coalesce(func.sum(CustomerReceivable.outstanding_paise), 0)).where(
            CustomerReceivable.customer_id == customer.id,
            CustomerReceivable.status.in_(["OPEN", "PARTIAL"]),
        )
    ) or 0

    return {
        "found": True,
        "customer": {
            "id": str(customer.id),
            "mobile": customer.mobile,
            "full_name": customer.full_name or "Valued Customer",
            "is_active_member": active_mem is not None,
            "active_plan_name": active_mem.plan_name_snapshot if active_mem else None,
            "membership_expires_at": active_mem.expires_at.isoformat() if active_mem else None,
            "loyalty_spend_paise": cycle.eligible_spend_paise if cycle else 0,
            "loyalty_next_threshold_paise": next_threshold,
            "loyalty_days_remaining": max(0, (cycle.end_date - today).days + 1) if cycle else None,
            "store_credit_paise": int(store_credit),
            "outstanding_dues_paise": int(open_dues),
            "saved_cart_items": saved_cart_items,
            "pending_reward_claims": claims_out,
        },
    }


@router.post("/customers/quick-register")
def pos_quick_register_customer(
    payload: QuickRegisterPayload,
    principal: StaffPrincipal = Depends(require_permission("pos.sale.create")),
    db: Session = Depends(get_db),
):
    from app.api.auth import _normalize_mobile
    from app.models.customer import CustomerConsent

    norm = _normalize_mobile(payload.mobile)
    existing = db.scalar(select(Customer).where(Customer.mobile == norm))
    if existing:
        raise HTTPException(status_code=409, detail="Customer with this mobile already exists")

    customer = Customer(
        store_id=principal.user.store_id,
        mobile=norm,
        full_name=payload.full_name.strip() if payload.full_name else None,
    )
    db.add(customer)
    db.flush()

    db.add(
        CustomerConsent(
            customer_id=customer.id,
            channel="WHATSAPP",
            is_opted_in=payload.whatsapp_opt_in,
            consented_at=datetime.now(UTC) if payload.whatsapp_opt_in else None,
        )
    )
    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="POS_CUSTOMER_REGISTERED",
        entity_type="customer",
        entity_id=str(customer.id),
    )
    db.commit()
    return {"id": str(customer.id), "mobile": customer.mobile, "full_name": customer.full_name}


@router.get("/customers/{customer_id}/profile")
def get_pos_customer_profile(
    customer_id: uuid.UUID,
    principal: StaffPrincipal = Depends(require_any_permission("pos.sale.create", "customers.view")),
    db: Session = Depends(get_db),
):
    return build_staff_customer_profile(db, principal.user.store_id, customer_id)


@router.get("/held-bills")
def list_held_bills(
    principal: StaffPrincipal = Depends(require_permission("pos.sale.create")),
    db: Session = Depends(get_db),
):
    bills = db.scalars(
        select(HeldBill)
        .options(joinedload(HeldBill.items))
        .where(
            HeldBill.store_id == principal.user.store_id,
            HeldBill.cashier_user_id == principal.user.id,
        )
        .order_by(desc(HeldBill.created_at))
    ).unique().all()

    out = []
    for hb in bills:
        cust = db.get(Customer, hb.customer_id) if hb.customer_id else None
        out.append(
            {
                "id": str(hb.id),
                "label": hb.label or (cust.full_name or cust.mobile if cust else "Held Bill"),
                "customer_id": str(hb.customer_id) if hb.customer_id else None,
                "customer_mobile": cust.mobile if cust else None,
                "bill_discount_paise": hb.bill_discount_paise,
                "notes": hb.notes,
                "created_at": hb.created_at.isoformat(),
                "items": [
                    {
                        "variant_id": str(it.variant_id),
                        "quantity": it.quantity,
                        "override_price_paise": it.override_price_paise,
                        "item_discount_paise": it.item_discount_paise,
                    }
                    for it in hb.items
                ],
            }
        )
    return {"held_bills": out}


@router.post("/held-bills")
def create_held_bill(
    payload: HeldBillCreatePayload,
    principal: StaffPrincipal = Depends(require_permission("pos.sale.create")),
    db: Session = Depends(get_db),
):
    if not payload.items:
        raise HTTPException(status_code=400, detail="Cannot hold an empty bill")
    hb = HeldBill(
        store_id=principal.user.store_id,
        cashier_user_id=principal.user.id,
        customer_id=payload.customer_id,
        label=payload.label,
        bill_discount_paise=payload.bill_discount_paise,
        notes=payload.notes,
    )
    db.add(hb)
    db.flush()
    for it in payload.items:
        db.add(
            HeldBillItem(
                held_bill_id=hb.id,
                variant_id=it.variant_id,
                quantity=it.quantity,
                override_price_paise=it.override_price_paise,
                item_discount_paise=it.item_discount_paise,
            )
        )
    db.commit()
    return {"id": str(hb.id)}


@router.delete("/held-bills/{held_bill_id}")
def delete_held_bill(
    held_bill_id: uuid.UUID,
    principal: StaffPrincipal = Depends(require_permission("pos.sale.create")),
    db: Session = Depends(get_db),
):
    hb = db.get(HeldBill, held_bill_id)
    if not hb or hb.cashier_user_id != principal.user.id:
        raise HTTPException(status_code=404, detail="Held bill not found")
    db.delete(hb)
    db.commit()
    return {"ok": True}


@router.post("/invoices")
def create_pos_invoice(
    payload: PosInvoiceCreatePayload,
    principal: StaffPrincipal = Depends(require_permission("pos.sale.create")),
    db: Session = Depends(get_db),
):
    if payload.issued_at is not None and not principal.user.is_owner:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the store owner can create custom-dated invoices",
        )
    invoice = finalize_pos_invoice(
        db,
        store_id=principal.user.store_id,
        customer_id=payload.customer_id,
        cashier_user_id=principal.user.id,
        cashier_permissions=principal.permissions,
        lines=[
            SaleLineInput(
                variant_id=l.variant_id,
                membership_plan_id=l.membership_plan_id,
                membership_action=l.membership_action,
                quantity=l.quantity,
                override_price_paise=l.override_price_paise,
                item_discount_paise=l.item_discount_paise,
            )
            for l in payload.lines
        ],
        payments=[
            PaymentInput(method=p.method, amount_paise=p.amount_paise, reference=p.reference)
            for p in payload.payments
        ],
        idempotency_key=payload.idempotency_key,
        bill_discount_paise=payload.bill_discount_paise,
        coupon_code=payload.coupon_code,
        credit_due_date=payload.credit_due_date,
        issued_at=payload.issued_at,
    )
    if payload.issued_at is not None:
        record_audit(
            db,
            store_id=principal.user.store_id,
            actor_type="STAFF",
            actor_id=str(principal.user.id),
            action="POS_CUSTOM_DATE_INVOICE",
            entity_type="invoice",
            entity_id=str(invoice.id),
            reason=f"Owner custom-dated invoice to {payload.issued_at.isoformat()}",
        )
    if payload.held_bill_id:
        hb = db.get(HeldBill, payload.held_bill_id)
        if hb and hb.cashier_user_id == principal.user.id:
            db.delete(hb)

    db.commit()
    db.refresh(invoice)
    return {
        "id": str(invoice.id),
        "invoice_number": invoice.invoice_number,
        "status": invoice.status,
        "total_paise": invoice.total_paise,
        "paid_paise": invoice.paid_paise,
        "credit_due_paise": invoice.credit_due_paise,
        "member_savings_paise": invoice.member_savings_paise,
        "issued_at": invoice.issued_at.isoformat(),
    }


@router.get("/invoices")
def list_pos_invoices(
    limit: int = Query(default=30, le=100),
    principal: StaffPrincipal = Depends(require_permission("pos.sale.create")),
    db: Session = Depends(get_db),
):
    invs = db.scalars(
        select(Invoice)
        .options(joinedload(Invoice.items))
        .where(Invoice.store_id == principal.user.store_id)
        .order_by(desc(Invoice.issued_at))
        .limit(limit)
    ).unique().all()
    out = []
    for inv in invs:
        cust = db.get(Customer, inv.customer_id)
        out.append(
            {
                "id": str(inv.id),
                "invoice_number": inv.invoice_number,
                "status": inv.status,
                "customer_name": cust.full_name if cust else None,
                "customer_mobile": cust.mobile if cust else None,
                "total_paise": inv.total_paise,
                "paid_paise": inv.paid_paise,
                "credit_due_paise": inv.credit_due_paise,
                "issued_at": inv.issued_at.isoformat(),
                "items": [
                    {
                        "id": str(it.id),
                        "variant_id": str(it.variant_id),
                        "sku": it.sku_snapshot,
                        "name": it.name_snapshot,
                        "quantity": it.quantity,
                        "line_total_paise": it.line_total_paise,
                    }
                    for it in inv.items
                ],
            }
        )
    return {"invoices": out}


@router.get("/invoices/by-number/{invoice_number}")
def lookup_invoice_by_number(
    invoice_number: str,
    principal: StaffPrincipal = Depends(require_permission("pos.sale.create")),
    db: Session = Depends(get_db),
):
    inv = db.scalar(
        select(Invoice)
        .options(joinedload(Invoice.items))
        .where(Invoice.store_id == principal.user.store_id, Invoice.invoice_number == invoice_number.strip().upper())
    )
    if not inv:
        raise HTTPException(status_code=404, detail="Invoice not found")
    cust = db.get(Customer, inv.customer_id)
    prev_returned = db.execute(
        select(ReturnItem.invoice_item_id, func.coalesce(func.sum(ReturnItem.quantity), 0))
        .join(Return, Return.id == ReturnItem.return_id)
        .where(Return.original_invoice_id == inv.id)
        .group_by(ReturnItem.invoice_item_id)
    ).all()
    returned_qty_map = {iid: int(q) for iid, q in prev_returned}
    prev_refunds_sum = int(
        db.scalar(
            select(func.coalesce(func.sum(Return.total_refund_paise), 0)).where(Return.original_invoice_id == inv.id)
        )
        or 0
    )
    return {
        "id": str(inv.id),
        "invoice_number": inv.invoice_number,
        "status": inv.status,
        "customer_name": cust.full_name if cust else None,
        "customer_mobile": cust.mobile if cust else None,
        "total_paise": inv.total_paise,
        "paid_paise": inv.paid_paise,
        "credit_due_paise": inv.credit_due_paise,
        "discount_paise": inv.discount_paise,
        "previously_refunded_paise": prev_refunds_sum,
        "issued_at": inv.issued_at.isoformat(),
        "items": [
            {
                "id": str(it.id),
                "variant_id": str(it.variant_id) if it.variant_id else None,
                "is_returnable": it.variant_id is not None,
                "sku": it.sku_snapshot,
                "name": it.name_snapshot,
                "quantity": it.quantity,
                "returned_quantity": returned_qty_map.get(it.id, 0),
                "returnable_quantity": max(0, it.quantity - returned_qty_map.get(it.id, 0)) if it.variant_id else 0,
                "line_total_paise": it.line_total_paise,
            }
            for it in inv.items
        ],
    }


@router.get("/invoices/{invoice_id}/pdf")
def download_pos_invoice_pdf(
    invoice_id: uuid.UUID,
    principal: StaffPrincipal = Depends(require_permission("pos.sale.create")),
    db: Session = Depends(get_db),
):
    from fastapi.responses import StreamingResponse
    from app.services.invoice_pdf import build_invoice_pdf_bytes

    inv = db.scalar(select(Invoice).options(joinedload(Invoice.items)).where(Invoice.id == invoice_id))
    if not inv or inv.store_id != principal.user.store_id:
        raise HTTPException(status_code=404, detail="Invoice not found")
    store = db.get(Store, inv.store_id)
    cust = db.get(Customer, inv.customer_id)
    buf = build_invoice_pdf_bytes(inv, store, cust)
    return StreamingResponse(
        buf,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={inv.invoice_number}.pdf"},
    )


@router.get("/invoices/{invoice_id}/receipt")
def get_invoice_receipt(
    invoice_id: uuid.UUID,
    principal: StaffPrincipal = Depends(require_permission("pos.sale.create")),
    db: Session = Depends(get_db),
):
    inv = db.scalar(
        select(Invoice).options(joinedload(Invoice.items)).where(Invoice.id == invoice_id)
    )
    if not inv or inv.store_id != principal.user.store_id:
        raise HTTPException(status_code=404, detail="Invoice not found")
    store = db.get(Store, inv.store_id)
    cust = db.get(Customer, inv.customer_id)
    return {
        "store": {
            "name": store.name if store else "Gym Sporties",
            "legal_name": store.legal_name if store else None,
            "gstin": store.gstin if store else None,
            "is_gst_registered": store.is_gst_registered if store else False,
            "address": ", ".join(filter(None, [store.address_line1, store.city, store.state, store.pincode])) if store else "",
            "phone": store.phone if store else None,
            "receipt_footer": store.receipt_footer if store else None,
        },
        "invoice": {
            "id": str(inv.id),
            "invoice_number": inv.invoice_number,
            "status": inv.status,
            "issued_at": inv.issued_at.isoformat(),
            "customer_name": cust.full_name if cust else None,
            "customer_mobile": cust.mobile if cust else None,
            "subtotal_paise": inv.subtotal_paise,
            "member_savings_paise": inv.member_savings_paise,
            "discount_paise": inv.discount_paise,
            "taxable_paise": inv.taxable_paise,
            "tax_paise": inv.tax_paise,
            "total_paise": inv.total_paise,
            "paid_paise": inv.paid_paise,
            "credit_due_paise": inv.credit_due_paise,
            "items": [
                {
                    "sku": it.sku_snapshot,
                    "name": it.name_snapshot,
                    "hsn": it.hsn_snapshot,
                    "gst_rate_bps": it.gst_rate_bps,
                    "quantity": it.quantity,
                    "mrp_paise": it.mrp_paise,
                    "unit_applied_price_paise": it.unit_applied_price_paise,
                    "line_total_paise": it.line_total_paise,
                }
                for it in inv.items
            ],
        },
    }


@router.post("/invoices/{invoice_id}/void")
def void_invoice(
    invoice_id: uuid.UUID,
    payload: InvoiceVoidPayload,
    principal: StaffPrincipal = Depends(require_permission("pos.invoice.void")),
    db: Session = Depends(get_db),
):
    inv = db.scalar(
        select(Invoice)
        .options(selectinload(Invoice.items).selectinload(InvoiceItem.batch_allocations))
        .where(Invoice.id == invoice_id)
        .with_for_update()
    )
    if not inv or inv.store_id != principal.user.store_id:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if inv.status == "VOIDED":
        raise HTTPException(status_code=400, detail="Invoice already voided")

    store_loc = get_store_sellable_location(db, principal.user.store_id)
    for item in inv.items:
        for alloc in item.batch_allocations:
            bal = db.scalar(
                select(InventoryBalance).where(
                    InventoryBalance.batch_id == alloc.batch_id,
                    InventoryBalance.location_id == store_loc.id,
                ).with_for_update()
            )
            if bal:
                bal.quantity += alloc.quantity
            db.add(
                StockMovement(
                    store_id=inv.store_id,
                    variant_id=item.variant_id,
                    batch_id=alloc.batch_id,
                    location_id=store_loc.id,
                    movement_type="VOID_REVERSAL",
                    quantity_delta=alloc.quantity,
                    reference_type="INVOICE_VOID",
                    reference_id=str(inv.id),
                    actor_user_id=principal.user.id,
                    note=f"Void {inv.invoice_number}: {payload.reason}",
                )
            )

    inv.status = "VOIDED"
    rec = db.scalar(select(CustomerReceivable).where(CustomerReceivable.invoice_id == inv.id))
    if rec:
        rec.outstanding_paise = 0
        rec.status = "SETTLED"

    if inv.paid_paise > 0 and inv.customer_id:
        apply_loyalty_spend_delta(
            db,
            store_id=inv.store_id,
            customer_id=inv.customer_id,
            amount_delta_paise=-inv.paid_paise,
            source_type="VOID",
            source_id=str(inv.id),
            note=f"Voided {inv.invoice_number}",
        )

    db.add(
        InvoiceVoid(
            invoice_id=inv.id,
            reason=payload.reason,
            voided_by_user_id=principal.user.id,
        )
    )
    record_audit(
        db,
        store_id=inv.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="INVOICE_VOIDED",
        entity_type="invoice",
        entity_id=str(inv.id),
        reason=payload.reason,
    )
    db.commit()
    return {"ok": True, "status": inv.status}


@router.post("/invoices/{invoice_id}/resend-receipt")
def resend_invoice_receipt(
    invoice_id: uuid.UUID,
    principal: StaffPrincipal = Depends(require_permission("pos.sale.create")),
    db: Session = Depends(get_db),
):
    inv = db.get(Invoice, invoice_id)
    if not inv or inv.store_id != principal.user.store_id:
        raise HTTPException(status_code=404, detail="Invoice not found")
    cust = db.get(Customer, inv.customer_id)
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found")

    outbox = queue_customer_notification(
        db,
        store_id=inv.store_id,
        customer_id=cust.id,
        channel="WHATSAPP",
        event_key="POS_INVOICE_RECEIPT",
        recipient=cust.mobile,
        payload={"invoice_number": inv.invoice_number, "total_paise": inv.total_paise},
        idempotency_key=f"invoice-resend-{inv.id}-{secrets.token_hex(4)}",
    )
    db.commit()
    return {"ok": True, "notification_status": outbox.status}


def _process_return_internal(
    db: Session,
    *,
    store_id: uuid.UUID,
    actor_user_id: uuid.UUID,
    original_invoice_id: uuid.UUID,
    items_payload: list[ReturnItemPayload],
    refund_method: str,
    refund_reference: str | None,
    reason: str,
    issue_refund_record: bool = True,
) -> Return:
    if not items_payload:
        raise HTTPException(status_code=400, detail="Select at least one item to return")

    inv = db.scalar(
        select(Invoice)
        .options(joinedload(Invoice.items).joinedload(InvoiceItem.batch_allocations))
        .where(Invoice.id == original_invoice_id)
        .with_for_update(of=Invoice)
    )
    if not inv or inv.store_id != store_id:
        raise HTTPException(status_code=404, detail="Original invoice not found")
    if inv.status != "COMPLETED":
        raise HTTPException(status_code=400, detail="Cannot return items against a voided invoice")

    inv_item_map = {it.id: it for it in inv.items}
    store_loc = get_store_sellable_location(db, store_id)

    # Sum already returned qty per invoice_item_id and prior refunds
    prev_returned = db.execute(
        select(ReturnItem.invoice_item_id, func.coalesce(func.sum(ReturnItem.quantity), 0))
        .join(Return, Return.id == ReturnItem.return_id)
        .where(Return.original_invoice_id == inv.id)
        .group_by(ReturnItem.invoice_item_id)
    ).all()
    returned_qty_map = {iid: int(q) for iid, q in prev_returned}
    prev_refunds_sum = int(
        db.scalar(
            select(func.coalesce(func.sum(Return.total_refund_paise), 0)).where(Return.original_invoice_id == inv.id)
        )
        or 0
    )

    items_sum_paise = sum(it.line_total_paise for it in inv.items if it.line_total_paise > 0)
    discount_ratio = min(1.0, inv.total_paise / items_sum_paise) if items_sum_paise > 0 else 1.0

    method = refund_method.upper()
    if method == "ORIGINAL":
        orig_pay = db.scalar(
            select(Payment)
            .join(PaymentAllocation, PaymentAllocation.payment_id == Payment.id)
            .where(PaymentAllocation.invoice_id == inv.id)
            .order_by(desc(Payment.amount_paise))
        )
        method = orig_pay.method if orig_pay and orig_pay.method in {"CASH", "UPI", "CARD"} else "CASH"
    if method not in {"CASH", "UPI", "CARD"}:
        raise HTTPException(status_code=400, detail=f"Unsupported refund method: {refund_method}")

    # Validate all requested return items BEFORE creating return_doc
    pending_qty_map = dict(returned_qty_map)
    for req_it in items_payload:
        if req_it.quantity <= 0:
            raise HTTPException(status_code=400, detail="Return quantity must be positive")
        inv_item = inv_item_map.get(req_it.invoice_item_id)
        if not inv_item:
            raise HTTPException(status_code=404, detail=f"Invoice item {req_it.invoice_item_id} not found")
        if inv_item.variant_id is None:
            raise HTTPException(
                status_code=400,
                detail=f"Membership line '{inv_item.name_snapshot}' cannot be returned via product return. Use Membership Cancel/Refund.",
            )
        prev_q = pending_qty_map.get(inv_item.id, 0)
        if req_it.quantity + prev_q > inv_item.quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Return quantity exceeds remaining returnable quantity for {inv_item.name_snapshot}",
            )
        if not inv_item.batch_allocations:
            raise HTTPException(status_code=400, detail="Batch allocation missing for invoice item")
        pending_qty_map[inv_item.id] = prev_q + req_it.quantity

    total_refund_paise = 0
    return_doc = Return(
        store_id=store_id,
        return_number=f"RET-{secrets.token_hex(4).upper()}",
        original_invoice_id=inv.id,
        customer_id=inv.customer_id,
        processed_by_user_id=actor_user_id,
        total_refund_paise=0,
        reason=reason.strip() or "Customer return",
    )
    db.add(return_doc)
    db.flush()

    for req_it in items_payload:
        inv_item = inv_item_map[req_it.invoice_item_id]

        # Prorate bill-level discount/coupons proportionally and cap by remaining refundable invoice amount
        raw_unit = inv_item.line_total_paise / inv_item.quantity
        line_refund = round(raw_unit * req_it.quantity * discount_ratio)
        remaining_cap = max(0, inv.total_paise - prev_refunds_sum - total_refund_paise)
        line_refund = min(line_refund, remaining_cap)
        total_refund_paise += line_refund

        allocs = sorted(inv_item.batch_allocations, key=lambda a: a.quantity, reverse=True)
        primary_batch_id = allocs[0].batch_id

        if req_it.restock:
            qty_to_restock = req_it.quantity
            for alloc in allocs:
                if qty_to_restock <= 0:
                    break
                portion = min(qty_to_restock, alloc.quantity)
                qty_to_restock -= portion
                bal = db.scalar(
                    select(InventoryBalance).where(
                        InventoryBalance.batch_id == alloc.batch_id,
                        InventoryBalance.location_id == store_loc.id,
                    ).with_for_update()
                )
                if bal:
                    bal.quantity += portion
                else:
                    db.add(
                        InventoryBalance(
                            store_id=store_id,
                            variant_id=inv_item.variant_id,
                            batch_id=alloc.batch_id,
                            location_id=store_loc.id,
                            quantity=portion,
                        )
                    )
                db.add(
                    StockMovement(
                        store_id=store_id,
                        variant_id=inv_item.variant_id,
                        batch_id=alloc.batch_id,
                        location_id=store_loc.id,
                        movement_type="RETURN",
                        quantity_delta=portion,
                        reference_type="RETURN",
                        reference_id=str(return_doc.id),
                        actor_user_id=actor_user_id,
                        note=f"Return {return_doc.return_number}",
                    )
                )

        db.add(
            ReturnItem(
                return_id=return_doc.id,
                invoice_item_id=inv_item.id,
                variant_id=inv_item.variant_id,
                batch_id=primary_batch_id,
                quantity=req_it.quantity,
                restocked=req_it.restock,
                refund_amount_paise=line_refund,
            )
        )

    return_doc.total_refund_paise = total_refund_paise

    # Offset unpaid invoice credit dues BEFORE issuing cash/UPI/store-credit refund
    net_payout_paise = total_refund_paise
    rec_reduced_paise = 0
    if issue_refund_record and total_refund_paise > 0 and inv.credit_due_paise > 0:
        open_recs = db.scalars(
            select(CustomerReceivable)
            .where(
                CustomerReceivable.invoice_id == inv.id,
                CustomerReceivable.status.in_(["OPEN", "PARTIAL"]),
            )
            .with_for_update()
        ).all()
        for rec in open_recs:
            if net_payout_paise <= 0:
                break
            reduce_amt = min(net_payout_paise, rec.outstanding_paise)
            if reduce_amt > 0:
                rec.outstanding_paise -= reduce_amt
                rec.status = "SETTLED" if rec.outstanding_paise == 0 else "PARTIAL"
                inv.credit_due_paise = max(0, inv.credit_due_paise - reduce_amt)
                net_payout_paise -= reduce_amt
                rec_reduced_paise += reduce_amt

    if issue_refund_record and net_payout_paise > 0:
        db.add(
            Refund(
                store_id=store_id,
                return_id=return_doc.id,
                customer_id=inv.customer_id,
                method=method,
                amount_paise=net_payout_paise,
                reference=refund_reference,
                processed_by_user_id=actor_user_id,
            )
        )

    # Deduct eligible loyalty spending proportionally based on actual paid refund amount
    if net_payout_paise > 0 and inv.paid_paise > 0:
        deduct = min(inv.paid_paise, net_payout_paise)
        apply_loyalty_spend_delta(
            db,
            store_id=store_id,
            customer_id=inv.customer_id,
            amount_delta_paise=-deduct,
            source_type="REFUND",
            source_id=str(return_doc.id),
            note=f"Return {return_doc.return_number}",
        )

    record_audit(
        db,
        store_id=store_id,
        actor_type="STAFF",
        actor_id=str(actor_user_id),
        action="POS_RETURN_PROCESSED",
        entity_type="return",
        entity_id=str(return_doc.id),
        reason=reason,
        meta={
            "total_refund_paise": total_refund_paise,
            "receivable_offset_paise": rec_reduced_paise,
            "net_payout_paise": net_payout_paise,
            "method": method,
        },
    )
    db.flush()
    return return_doc


@router.post("/returns")
def create_return(
    payload: ReturnCreatePayload,
    principal: StaffPrincipal = Depends(require_permission("pos.return.create")),
    db: Session = Depends(get_db),
):
    ret = _process_return_internal(
        db,
        store_id=principal.user.store_id,
        actor_user_id=principal.user.id,
        original_invoice_id=payload.original_invoice_id,
        items_payload=payload.items,
        refund_method=payload.refund_method,
        refund_reference=payload.refund_reference,
        reason=payload.reason,
        issue_refund_record=True,
    )
    db.commit()
    return {"id": str(ret.id), "return_number": ret.return_number, "total_refund_paise": ret.total_refund_paise}


@router.post("/exchanges")
def create_exchange(
    payload: ExchangeCreatePayload,
    principal: StaffPrincipal = Depends(require_permission("pos.exchange.create")),
    db: Session = Depends(get_db),
):
    ret = _process_return_internal(
        db,
        store_id=principal.user.store_id,
        actor_user_id=principal.user.id,
        original_invoice_id=payload.original_invoice_id,
        items_payload=payload.return_items,
        refund_method=payload.refund_method,
        refund_reference=None,
        reason=payload.reason,
        issue_refund_record=False,
    )
    orig_inv = db.get(Invoice, payload.original_invoice_id)
    replacement = finalize_pos_invoice(
        db,
        store_id=principal.user.store_id,
        customer_id=orig_inv.customer_id,
        cashier_user_id=principal.user.id,
        cashier_permissions=principal.permissions,
        lines=[
            SaleLineInput(
                variant_id=l.variant_id,
                quantity=l.quantity,
                override_price_paise=l.override_price_paise,
                item_discount_paise=l.item_discount_paise,
            )
            for l in payload.replacement_lines
        ],
        payments=[PaymentInput(method=p.method, amount_paise=p.amount_paise, reference=p.reference) for p in payload.payments],
        idempotency_key=payload.idempotency_key,
        invoice_type="EXCHANGE",
        clear_cart_purchased=False,
    )
    net_diff = replacement.total_paise - ret.total_refund_paise
    exch = Exchange(
        store_id=principal.user.store_id,
        return_id=ret.id,
        replacement_invoice_id=replacement.id,
        net_difference_paise=net_diff,
    )
    db.add(exch)
    db.commit()
    return {
        "exchange_id": str(exch.id),
        "return_number": ret.return_number,
        "replacement_invoice_number": replacement.invoice_number,
        "net_difference_paise": net_diff,
    }


@router.get("/membership-plans")
def list_pos_membership_plans(
    principal: StaffPrincipal = Depends(require_permission("pos.sale.create")),
    db: Session = Depends(get_db),
):
    plans = db.scalars(
        select(MembershipPlan)
        .options(joinedload(MembershipPlan.benefits))
        .where(MembershipPlan.store_id == principal.user.store_id, MembershipPlan.is_active.is_(True))
    ).unique().all()
    return {
        "plans": [
            {
                "id": str(p.id),
                "code": p.code,
                "name": p.name,
                "duration_value": p.duration_value,
                "duration_unit": p.duration_unit,
                "price_paise": p.price_paise,
                "benefits": [b.title for b in p.benefits],
            }
            for p in plans
        ]
    }


@router.post("/memberships/sell")
def pos_sell_membership(
    payload: MembershipActionPayload,
    principal: StaffPrincipal = Depends(require_permission("membership.sell")),
    db: Session = Depends(get_db),
):
    mem, inv = sell_or_renew_membership(
        db,
        store_id=principal.user.store_id,
        customer_id=payload.customer_id,
        plan_id=payload.plan_id,
        action_type="SELL",
        payment_method=payload.payment_method,
        payment_reference=payload.payment_reference,
        actor_user_id=principal.user.id,
        discount_paise=payload.discount_paise,
    )
    db.commit()
    return {
        "id": str(mem.id),
        "status": mem.status,
        "expires_at": mem.expires_at.isoformat(),
        "invoice_id": str(inv.id),
        "invoice_number": inv.invoice_number,
    }


@router.post("/memberships/renew")
def pos_renew_membership(
    payload: MembershipActionPayload,
    principal: StaffPrincipal = Depends(require_permission("membership.sell")),
    db: Session = Depends(get_db),
):
    mem, inv = sell_or_renew_membership(
        db,
        store_id=principal.user.store_id,
        customer_id=payload.customer_id,
        plan_id=payload.plan_id,
        action_type="RENEW",
        payment_method=payload.payment_method,
        payment_reference=payload.payment_reference,
        actor_user_id=principal.user.id,
        discount_paise=payload.discount_paise,
    )
    db.commit()
    return {
        "id": str(mem.id),
        "status": mem.status,
        "expires_at": mem.expires_at.isoformat(),
        "invoice_id": str(inv.id),
        "invoice_number": inv.invoice_number,
    }


@router.post("/memberships/upgrade")
def pos_upgrade_membership(
    payload: MembershipActionPayload,
    principal: StaffPrincipal = Depends(require_permission("membership.sell")),
    db: Session = Depends(get_db),
):
    mem, inv = sell_or_renew_membership(
        db,
        store_id=principal.user.store_id,
        customer_id=payload.customer_id,
        plan_id=payload.plan_id,
        action_type="UPGRADE",
        payment_method=payload.payment_method,
        payment_reference=payload.payment_reference,
        actor_user_id=principal.user.id,
        discount_paise=payload.discount_paise,
    )
    db.commit()
    return {
        "id": str(mem.id),
        "status": mem.status,
        "expires_at": mem.expires_at.isoformat(),
        "invoice_id": str(inv.id),
        "invoice_number": inv.invoice_number,
    }


@router.post("/memberships/cancel")
def pos_cancel_membership(
    payload: MembershipCancelPayload,
    principal: StaffPrincipal = Depends(require_permission("membership.refund")),
    db: Session = Depends(get_db),
):
    mem = cancel_and_refund_membership(
        db,
        store_id=principal.user.store_id,
        membership_id=payload.membership_id,
        refund_amount_paise=payload.refund_amount_paise,
        method=payload.method,
        reason=payload.reason,
        actor_user_id=principal.user.id,
    )
    db.commit()
    return {"id": str(mem.id), "status": mem.status}


@router.post("/reward-claims/{claim_id}/confirm")
def confirm_reward_claim(
    claim_id: uuid.UUID,
    payload: RewardConfirmPayload,
    principal: StaffPrincipal = Depends(require_permission("rewards.redeem")),
    db: Session = Depends(get_db),
):
    existing_redemption = db.scalar(
        select(RewardRedemption).where(RewardRedemption.idempotency_key == payload.idempotency_key)
    )
    if existing_redemption:
        return {"ok": True, "redemption_id": str(existing_redemption.id)}

    claim = db.scalar(select(RewardClaim).where(RewardClaim.id == claim_id).with_for_update())
    if not claim:
        raise HTTPException(status_code=404, detail="Reward claim not found")
    if claim.status != "PENDING_POS":
        raise HTTPException(status_code=400, detail=f"Claim cannot be confirmed (status: {claim.status})")

    cr = db.scalar(select(CustomerReward).where(CustomerReward.id == claim.customer_reward_id).with_for_update())
    if not cr or cr.status not in {"REQUESTED", "UNLOCKED"}:
        raise HTTPException(status_code=400, detail="Reward is no longer eligible")
    if cr.expires_at and cr.expires_at < datetime.now(UTC):
        cr.status = "EXPIRED"
        claim.status = "EXPIRED"
        db.commit()
        raise HTTPException(status_code=400, detail="Reward has expired")

    claim.status = "CONFIRMED"
    cr.status = "CLAIMED"
    redemption = RewardRedemption(
        reward_claim_id=claim.id,
        customer_reward_id=cr.id,
        confirmed_by_user_id=principal.user.id,
        invoice_id=payload.invoice_id,
        idempotency_key=payload.idempotency_key,
    )
    db.add(redemption)

    rd = db.get(RewardDefinition, cr.reward_definition_id)
    if rd and rd.reward_type == "STORE_CREDIT" and rd.reward_value_paise:
        db.add(
            StoreCreditEntry(
                store_id=principal.user.store_id,
                customer_id=claim.customer_id,
                amount_delta_paise=rd.reward_value_paise,
                source_type="REWARD",
                source_id=str(claim.id),
                note=f"Reward claimed: {rd.title}",
            )
        )

    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="REWARD_CLAIM_CONFIRMED",
        entity_type="reward_claim",
        entity_id=str(claim.id),
    )
    db.commit()
    return {"ok": True, "redemption_id": str(redemption.id)}


@router.get("/shifts/current")
def get_current_shift(
    principal: StaffPrincipal = Depends(require_permission("pos.sale.create")),
    db: Session = Depends(get_db),
):
    shift = db.scalar(
        select(RegisterShift)
        .where(RegisterShift.store_id == principal.user.store_id, RegisterShift.status == "OPEN")
        .order_by(desc(RegisterShift.opened_at))
    )
    if not shift:
        return {"shift": None}
    cashier = db.get(
        __import__("app.models.core", fromlist=["User"]).User,
        shift.cashier_user_id,
    )
    return {
        "shift": {
            "id": str(shift.id),
            "cashier_name": cashier.full_name if cashier else "Cashier",
            "status": shift.status,
            "opening_cash_paise": shift.opening_cash_paise,
            "opened_at": shift.opened_at.isoformat(),
        }
    }


@router.post("/shifts/open")
def open_shift(
    payload: ShiftOpenPayload,
    principal: StaffPrincipal = Depends(require_permission("cash.shift.open")),
    db: Session = Depends(get_db),
):
    existing = db.scalar(
        select(RegisterShift).where(
            RegisterShift.store_id == principal.user.store_id,
            RegisterShift.status == "OPEN",
        )
    )
    if existing:
        raise HTTPException(status_code=409, detail="An open register shift already exists")
    shift = RegisterShift(
        store_id=principal.user.store_id,
        cashier_user_id=principal.user.id,
        opening_cash_paise=payload.opening_cash_paise,
        status="OPEN",
    )
    db.add(shift)
    db.commit()
    return {"id": str(shift.id), "status": shift.status}


@router.post("/shifts/{shift_id}/close")
def close_shift(
    shift_id: uuid.UUID,
    payload: ShiftClosePayload,
    principal: StaffPrincipal = Depends(require_permission("cash.shift.close")),
    db: Session = Depends(get_db),
):
    # Hard PRD invariant: ONLY owner closes shifts
    if not principal.user.is_owner:
        raise HTTPException(status_code=403, detail="Only the store owner can close register shifts")

    shift = db.get(RegisterShift, shift_id)
    if not shift or shift.store_id != principal.user.store_id:
        raise HTTPException(status_code=404, detail="Shift not found")
    if shift.status == "CLOSED":
        raise HTTPException(status_code=400, detail="Shift already closed")

    cash_sales = db.scalar(
        select(func.coalesce(func.sum(Payment.amount_paise), 0))
        .join(Invoice, Invoice.customer_id == Payment.customer_id)
        .where(
            Payment.store_id == shift.store_id,
            Payment.method == "CASH",
            Payment.received_at >= shift.opened_at,
        )
    ) or 0
    cash_in = db.scalar(
        select(func.coalesce(func.sum(CashMovement.amount_paise), 0)).where(
            CashMovement.shift_id == shift.id,
            CashMovement.movement_type == "CASH_IN",
        )
    ) or 0
    cash_out = db.scalar(
        select(func.coalesce(func.sum(CashMovement.amount_paise), 0)).where(
            CashMovement.shift_id == shift.id,
            CashMovement.movement_type == "CASH_OUT",
        )
    ) or 0

    expected = shift.opening_cash_paise + int(cash_sales) + int(cash_in) - int(cash_out)
    shift.status = "CLOSED"
    shift.expected_cash_paise = expected
    shift.counted_cash_paise = payload.counted_cash_paise
    shift.variance_paise = payload.counted_cash_paise - expected
    shift.closed_at = datetime.now(UTC)
    shift.closed_by_owner_id = principal.user.id
    shift.closing_note = payload.closing_note

    record_audit(
        db,
        store_id=shift.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="SHIFT_CLOSED",
        entity_type="register_shift",
        entity_id=str(shift.id),
        meta={"expected_paise": expected, "counted_paise": payload.counted_cash_paise},
    )
    db.commit()
    return {
        "id": str(shift.id),
        "status": shift.status,
        "expected_cash_paise": expected,
        "counted_cash_paise": payload.counted_cash_paise,
        "variance_paise": shift.variance_paise,
    }


@router.post("/cash-movements")
def create_cash_movement(
    payload: CashMovementPayload,
    principal: StaffPrincipal = Depends(require_permission("cash.movement.create")),
    db: Session = Depends(get_db),
):
    if not principal.user.is_owner:
        raise HTTPException(status_code=403, detail="Only the store owner can post cash-in/out movements")
    mtype = payload.movement_type.upper()
    if mtype not in {"CASH_IN", "CASH_OUT"}:
        raise HTTPException(status_code=400, detail="movement_type must be CASH_IN or CASH_OUT")

    mv = CashMovement(
        store_id=principal.user.store_id,
        shift_id=payload.shift_id,
        movement_type=mtype,
        amount_paise=payload.amount_paise,
        reason=payload.reason,
        actor_owner_id=principal.user.id,
    )
    db.add(mv)
    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action=f"OWNER_{mtype}",
        entity_type="cash_movement",
        entity_id=str(mv.id),
        reason=payload.reason,
        meta={"amount_paise": payload.amount_paise},
    )
    db.commit()
    return {"id": str(mv.id), "movement_type": mv.movement_type, "amount_paise": mv.amount_paise}
