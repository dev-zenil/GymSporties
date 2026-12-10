from datetime import UTC, date, datetime, timedelta
import uuid
from zoneinfo import ZoneInfo

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.customer import Customer
from app.models.loyalty import (
    CustomerReward,
    LoyaltyCycle,
    LoyaltySpendEvent,
    Milestone,
    MilestoneRuleVersion,
    RewardDefinition,
)
from app.services.notifications import queue_customer_notification

settings = get_settings()


def store_today(tz_name: str | None = None) -> date:
    tz = ZoneInfo(tz_name or settings.TIMEZONE)
    return datetime.now(tz).date()


def get_active_rule_version(db: Session, store_id: uuid.UUID, on_date: date) -> MilestoneRuleVersion | None:
    return db.scalar(
        select(MilestoneRuleVersion)
        .where(
            MilestoneRuleVersion.store_id == store_id,
            MilestoneRuleVersion.is_active.is_(True),
            MilestoneRuleVersion.effective_from <= on_date,
        )
        .order_by(desc(MilestoneRuleVersion.version_number))
    )


def get_or_start_active_cycle(
    db: Session,
    *,
    store_id: uuid.UUID,
    customer_id: uuid.UUID,
    event_date: date,
) -> LoyaltyCycle | None:
    """
    Ensures a 365-day loyalty cycle exists once the customer makes their first eligible product payment.
    Automatically closes expired cycles and rolls into a new cycle starting on event_date.
    """
    active = db.scalar(
        select(LoyaltyCycle)
        .where(
            LoyaltyCycle.store_id == store_id,
            LoyaltyCycle.customer_id == customer_id,
            LoyaltyCycle.status == "ACTIVE",
        )
        .order_by(desc(LoyaltyCycle.cycle_number))
        .with_for_update()
    )

    if active and active.end_date >= event_date:
        return active

    next_number = 1
    if active:
        active.status = "COMPLETED"
        next_number = active.cycle_number + 1

    rule_ver = get_active_rule_version(db, store_id, event_date)
    if not rule_ver:
        return None

    new_cycle = LoyaltyCycle(
        store_id=store_id,
        customer_id=customer_id,
        rule_version_id=rule_ver.id,
        cycle_number=next_number,
        start_date=event_date,
        end_date=event_date + timedelta(days=364),
        eligible_spend_paise=0,
        status="ACTIVE",
    )
    db.add(new_cycle)
    db.flush()
    return new_cycle


def apply_loyalty_spend_delta(
    db: Session,
    *,
    store_id: uuid.UUID,
    customer_id: uuid.UUID,
    amount_delta_paise: int,
    source_type: str,
    source_id: str,
    note: str | None = None,
    event_date: date | None = None,
) -> LoyaltyCycle | None:
    """
    Applies eligible spend delta (positive on payment/collection, negative on refund/void).
    Unlocks milestones crossed; revokes UNLOCKED/REQUESTED (unclaimed) rewards if spend drops below threshold,
    while preserving CLAIMED rewards per PRD Section 8.2.
    """
    if amount_delta_paise == 0:
        return None

    today = event_date or store_today()

    if amount_delta_paise > 0:
        cycle = get_or_start_active_cycle(db, store_id=store_id, customer_id=customer_id, event_date=today)
    else:
        cycle = db.scalar(
            select(LoyaltyCycle)
            .where(
                LoyaltyCycle.store_id == store_id,
                LoyaltyCycle.customer_id == customer_id,
                LoyaltyCycle.status == "ACTIVE",
            )
            .order_by(desc(LoyaltyCycle.cycle_number))
            .with_for_update()
        )
    if not cycle:
        return None

    new_spend = max(0, cycle.eligible_spend_paise + amount_delta_paise)
    actual_delta = new_spend - cycle.eligible_spend_paise
    cycle.eligible_spend_paise = new_spend

    db.add(
        LoyaltySpendEvent(
            cycle_id=cycle.id,
            customer_id=customer_id,
            source_type=source_type,
            source_id=source_id,
            amount_delta_paise=actual_delta,
            note=note,
        )
    )

    milestones = db.scalars(
        select(Milestone)
        .where(Milestone.rule_version_id == cycle.rule_version_id)
        .order_by(Milestone.threshold_paise.asc())
    ).all()

    customer = db.get(Customer, customer_id)

    for milestone in milestones:
        reward_defs = db.scalars(
            select(RewardDefinition).where(
                RewardDefinition.milestone_id == milestone.id,
                RewardDefinition.is_active.is_(True),
            )
        ).all()
        for rdef in reward_defs:
            existing_cr = db.scalar(
                select(CustomerReward).where(
                    CustomerReward.cycle_id == cycle.id,
                    CustomerReward.reward_definition_id == rdef.id,
                )
            )
            if cycle.eligible_spend_paise >= milestone.threshold_paise:
                if not existing_cr:
                    expires_at = None
                    if rdef.expiry_days_after_unlock:
                        expires_at = datetime.now(UTC) + timedelta(days=rdef.expiry_days_after_unlock)
                    cr = CustomerReward(
                        cycle_id=cycle.id,
                        customer_id=customer_id,
                        milestone_id=milestone.id,
                        reward_definition_id=rdef.id,
                        status="UNLOCKED",
                        expires_at=expires_at,
                    )
                    db.add(cr)
                    db.flush()
                    if customer:
                        queue_customer_notification(
                            db,
                            store_id=store_id,
                            customer_id=customer_id,
                            channel="WHATSAPP",
                            event_key="REWARD_UNLOCKED",
                            recipient=customer.mobile,
                            payload={"reward_title": rdef.title, "milestone": milestone.title},
                            idempotency_key=f"reward-unlock-{cr.id}",
                        )
                elif existing_cr.status == "REVOKED":
                    existing_cr.status = "UNLOCKED"
            else:
                # Refund dropped spend below threshold: revoke unclaimed, preserve CLAIMED
                if existing_cr and existing_cr.status in {"UNLOCKED", "REQUESTED"}:
                    existing_cr.status = "REVOKED"

    return cycle
