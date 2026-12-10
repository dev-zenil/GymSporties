import uuid

from fastapi import HTTPException
from sqlalchemy import desc, select
from sqlalchemy.orm import Session, joinedload

from app.models.customer import Customer, CustomerAddress, CustomerConsent
from app.models.loyalty import (
    CustomerReward,
    LoyaltyCycle,
    LoyaltySpendEvent,
    RewardDefinition,
)
from app.models.membership import CustomerMembership, MembershipTransaction
from app.models.sales import (
    CustomerReceivable,
    Invoice,
    Payment,
    Return,
    StoreCreditEntry,
)


def build_staff_customer_profile(db: Session, store_id: uuid.UUID, customer_id: uuid.UUID) -> dict:
    """Builds the unified staff-facing customer profile payload (POS & Admin)."""
    c = db.get(Customer, customer_id)
    if not c or c.store_id != store_id:
        raise HTTPException(status_code=404, detail="Customer not found")

    addresses = db.scalars(select(CustomerAddress).where(CustomerAddress.customer_id == c.id)).all()
    wa_consent = db.scalar(
        select(CustomerConsent).where(CustomerConsent.customer_id == c.id, CustomerConsent.channel == "WHATSAPP")
    )
    memberships = db.scalars(
        select(CustomerMembership)
        .where(CustomerMembership.customer_id == c.id)
        .order_by(desc(CustomerMembership.starts_at))
    ).all()
    mem_txns = db.scalars(
        select(MembershipTransaction)
        .where(MembershipTransaction.customer_id == c.id)
        .order_by(desc(MembershipTransaction.created_at))
    ).all()

    cycles = db.scalars(
        select(LoyaltyCycle)
        .where(LoyaltyCycle.customer_id == c.id)
        .order_by(desc(LoyaltyCycle.cycle_number))
    ).all()
    spend_events = db.scalars(
        select(LoyaltySpendEvent)
        .where(LoyaltySpendEvent.customer_id == c.id)
        .order_by(desc(LoyaltySpendEvent.created_at))
        .limit(50)
    ).all()
    rewards = db.scalars(
        select(CustomerReward)
        .where(CustomerReward.customer_id == c.id)
        .order_by(desc(CustomerReward.unlocked_at))
    ).all()
    rdef_map = {r.id: r for r in db.scalars(select(RewardDefinition)).all()}

    invoices = db.scalars(
        select(Invoice)
        .options(joinedload(Invoice.items))
        .where(Invoice.customer_id == c.id)
        .order_by(desc(Invoice.issued_at))
    ).unique().all()
    returns = db.scalars(
        select(Return)
        .where(Return.customer_id == c.id)
        .order_by(desc(Return.created_at))
    ).all()
    payments = db.scalars(
        select(Payment)
        .where(Payment.customer_id == c.id)
        .order_by(desc(Payment.received_at))
    ).all()
    receivables = db.scalars(
        select(CustomerReceivable)
        .where(CustomerReceivable.customer_id == c.id)
        .order_by(desc(CustomerReceivable.created_at))
    ).all()
    store_credit_entries = db.scalars(
        select(StoreCreditEntry)
        .where(StoreCreditEntry.customer_id == c.id)
        .order_by(desc(StoreCreditEntry.created_at))
    ).all()

    store_credit_paise = sum(e.amount_delta_paise for e in store_credit_entries)
    outstanding_dues_paise = sum(r.outstanding_paise for r in receivables if r.status in {"OPEN", "PARTIAL"})
    total_refunded_paise = sum(r.total_refund_paise for r in returns)
    lifetime_spend_paise = max(
        0,
        sum(i.total_paise for i in invoices if i.status == "COMPLETED") - total_refunded_paise,
    )
    lifetime_member_savings_paise = sum(i.member_savings_paise for i in invoices if i.status == "COMPLETED")

    return {
        "customer": {
            "id": str(c.id),
            "mobile": c.mobile,
            "full_name": c.full_name,
            "email": c.email,
            "date_of_birth": c.date_of_birth.isoformat() if c.date_of_birth else None,
            "height_cm": float(c.height_cm) if c.height_cm is not None else None,
            "weight_kg": float(c.weight_kg) if c.weight_kg is not None else None,
            "is_active": c.is_active,
            "whatsapp_opt_in": bool(wa_consent and wa_consent.is_opted_in and wa_consent.revoked_at is None),
            "created_at": c.created_at.isoformat(),
            "addresses": [
                {
                    "id": str(a.id),
                    "label": a.label,
                    "line1": a.line1,
                    "city": a.city,
                    "state": a.state,
                    "pincode": a.pincode,
                }
                for a in addresses
            ],
        },
        "summary": {
            "lifetime_spend_paise": lifetime_spend_paise,
            "lifetime_member_savings_paise": lifetime_member_savings_paise,
            "invoice_count": len(invoices),
            "return_count": len(returns),
            "store_credit_paise": store_credit_paise,
            "outstanding_dues_paise": outstanding_dues_paise,
        },
        "memberships": [
            {
                "id": str(m.id),
                "plan_name": m.plan_name_snapshot,
                "status": m.status,
                "price_paid_paise": m.price_paid_paise,
                "starts_at": m.starts_at.isoformat(),
                "expires_at": m.expires_at.isoformat(),
            }
            for m in memberships
        ],
        "membership_transactions": [
            {
                "id": str(t.id),
                "action_type": t.action_type,
                "amount_paise": t.amount_paise,
                "payment_method": t.payment_method,
                "created_at": t.created_at.isoformat(),
            }
            for t in mem_txns
        ],
        "loyalty_cycles": [
            {
                "id": str(cy.id),
                "cycle_number": cy.cycle_number,
                "start_date": cy.start_date.isoformat(),
                "end_date": cy.end_date.isoformat(),
                "eligible_spend_paise": cy.eligible_spend_paise,
                "status": cy.status,
            }
            for cy in cycles
        ],
        "loyalty_events": [
            {
                "id": str(ev.id),
                "source_type": ev.source_type,
                "amount_delta_paise": ev.amount_delta_paise,
                "note": ev.note,
                "created_at": ev.created_at.isoformat(),
            }
            for ev in spend_events
        ],
        "rewards": [
            {
                "id": str(rw.id),
                "title": rdef_map[rw.reward_definition_id].title if rw.reward_definition_id in rdef_map else "Reward",
                "reward_type": rdef_map[rw.reward_definition_id].reward_type if rw.reward_definition_id in rdef_map else "CUSTOM",
                "status": rw.status,
                "unlocked_at": rw.unlocked_at.isoformat(),
                "expires_at": rw.expires_at.isoformat() if rw.expires_at else None,
            }
            for rw in rewards
        ],
        "invoices": [
            {
                "id": str(inv.id),
                "invoice_number": inv.invoice_number,
                "invoice_type": inv.invoice_type,
                "status": inv.status,
                "total_paise": inv.total_paise,
                "paid_paise": inv.paid_paise,
                "credit_due_paise": inv.credit_due_paise,
                "member_savings_paise": inv.member_savings_paise,
                "issued_at": inv.issued_at.isoformat(),
                "items": [
                    {
                        "sku": it.sku_snapshot,
                        "name": it.name_snapshot,
                        "quantity": it.quantity,
                        "unit_applied_price_paise": it.unit_applied_price_paise,
                        "line_total_paise": it.line_total_paise,
                    }
                    for it in inv.items
                ],
            }
            for inv in invoices
        ],
        "returns": [
            {
                "id": str(r.id),
                "return_number": r.return_number,
                "total_refund_paise": r.total_refund_paise,
                "reason": r.reason,
                "created_at": r.created_at.isoformat(),
            }
            for r in returns
        ],
        "payments": [
            {
                "id": str(p.id),
                "method": p.method,
                "amount_paise": p.amount_paise,
                "reference": p.reference,
                "received_at": p.received_at.isoformat(),
            }
            for p in payments
        ],
        "receivables": [
            {
                "id": str(r.id),
                "original_amount_paise": r.original_amount_paise,
                "outstanding_paise": r.outstanding_paise,
                "due_date": r.due_date.isoformat() if r.due_date else None,
                "status": r.status,
            }
            for r in receivables
        ],
        "store_credit_entries": [
            {
                "id": str(sc.id),
                "amount_delta_paise": sc.amount_delta_paise,
                "source_type": sc.source_type,
                "note": sc.note,
                "created_at": sc.created_at.isoformat(),
            }
            for sc in store_credit_entries
        ],
    }
