from calendar import monthrange
from datetime import UTC, datetime, timedelta
import secrets
import uuid

from fastapi import HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.models.core import Store
from app.models.customer import Customer
from app.models.membership import (
    CustomerMembership,
    MembershipPlan,
    MembershipRefund,
    MembershipTransaction,
)
from app.models.sales import Invoice, InvoiceItem, Payment, PaymentAllocation, RegisterShift
from app.services.audit import record_audit
from app.services.loyalty import store_today
from app.services.notifications import queue_customer_notification


def add_months(dt: datetime, months: int) -> datetime:
    month_index = dt.month - 1 + months
    year = dt.year + month_index // 12
    month = month_index % 12 + 1
    day = min(dt.day, monthrange(year, month)[1])
    return dt.replace(year=year, month=month, day=day)


def compute_membership_expiry(starts_at: datetime, duration_value: int, duration_unit: str) -> datetime:
    unit = duration_unit.upper()
    if unit == "DAYS":
        return starts_at + timedelta(days=duration_value)
    if unit == "MONTHS":
        return add_months(starts_at, duration_value)
    if unit == "YEARS":
        return add_months(starts_at, duration_value * 12)
    raise ValueError(f"Unsupported duration unit: {duration_unit}")


def get_active_customer_membership(
    db: Session,
    customer_id: uuid.UUID,
    now: datetime | None = None,
) -> CustomerMembership | None:
    now_ts = now or datetime.now(UTC)
    active = db.scalar(
        select(CustomerMembership)
        .where(
            CustomerMembership.customer_id == customer_id,
            CustomerMembership.status == "ACTIVE",
        )
        .order_by(desc(CustomerMembership.expires_at))
    )
    if active and active.expires_at <= now_ts:
        active.status = "EXPIRED"
        db.flush()
        return None
    return active


def sell_or_renew_membership(
    db: Session,
    *,
    store_id: uuid.UUID,
    customer_id: uuid.UUID,
    plan_id: uuid.UUID,
    action_type: str,  # SELL | RENEW | UPGRADE
    payment_method: str,
    payment_reference: str | None,
    actor_user_id: uuid.UUID,
    discount_paise: int = 0,
    split_payments: list[dict] | None = None,
    idempotency_key: str | None = None,
) -> tuple[CustomerMembership, Invoice]:
    store = db.scalar(select(Store).where(Store.id == store_id).with_for_update())
    if not store:
        raise HTTPException(status_code=404, detail="Store not found")

    customer = db.get(Customer, customer_id)
    if not customer or not customer.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found")

    plan = db.get(MembershipPlan, plan_id)
    if not plan or not plan.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Membership plan not found or inactive")

    if discount_paise > 0 and not plan.allow_membership_coupon:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Discounts are disabled for this membership plan",
        )

    now = datetime.now(UTC)
    existing = get_active_customer_membership(db, customer_id, now=now)
    if existing:
        existing.status = "REPLACED"

    amount_paise = max(0, plan.price_paise - max(0, discount_paise))
    expires_at = compute_membership_expiry(now, plan.duration_value, plan.duration_unit)

    membership = CustomerMembership(
        store_id=store_id,
        customer_id=customer_id,
        plan_id=plan.id,
        plan_name_snapshot=plan.name,
        price_paid_paise=amount_paise,
        status="ACTIVE",
        starts_at=now,
        expires_at=expires_at,
        sold_by_user_id=actor_user_id,
    )
    db.add(membership)
    db.flush()

    db.add(
        MembershipTransaction(
            customer_membership_id=membership.id,
            customer_id=customer_id,
            action_type=action_type,
            amount_paise=amount_paise,
            payment_method=payment_method,
            payment_reference=payment_reference,
            actor_user_id=actor_user_id,
        )
    )

    # Generate official Invoice + Payments so membership sales appear in Sales History, Reports, and Receipt Preview
    seq = store.next_invoice_seq
    store.next_invoice_seq += 1
    year = store_today(store.timezone).year
    invoice_number = f"{store.invoice_prefix}-{year}-{seq:04d}"

    open_shift = db.scalar(
        select(RegisterShift).where(
            RegisterShift.store_id == store_id,
            RegisterShift.cashier_user_id == actor_user_id,
            RegisterShift.status == "OPEN",
        )
    )

    invoice = Invoice(
        store_id=store_id,
        invoice_number=invoice_number,
        idempotency_key=idempotency_key or f"mem-{membership.id}-{secrets.token_hex(4)}",
        shift_id=open_shift.id if open_shift else None,
        customer_id=customer_id,
        cashier_user_id=actor_user_id,
        invoice_type="MEMBERSHIP",
        status="COMPLETED",
        member_pricing_applied=False,
        subtotal_paise=plan.price_paise,
        member_savings_paise=0,
        discount_paise=max(0, discount_paise),
        taxable_paise=amount_paise,
        tax_paise=0,
        total_paise=amount_paise,
        paid_paise=amount_paise,
        credit_due_paise=0,
    )
    db.add(invoice)
    db.flush()

    db.add(
        InvoiceItem(
            invoice_id=invoice.id,
            variant_id=None,
            sku_snapshot=plan.code,
            name_snapshot=f"{plan.name} Membership ({action_type.title()})",
            hsn_snapshot=None,
            gst_rate_bps=0,
            quantity=1,
            mrp_paise=plan.price_paise,
            unit_base_price_paise=plan.price_paise,
            unit_applied_price_paise=amount_paise,
            is_price_overridden=False,
            item_discount_paise=max(0, discount_paise),
            taxable_paise=amount_paise,
            tax_paise=0,
            line_total_paise=amount_paise,
        )
    )

    payments_list = split_payments if split_payments else [{"method": payment_method, "amount_paise": amount_paise, "reference": payment_reference}]
    if sum(max(0, int(p.get("amount_paise", 0))) for p in payments_list) != amount_paise:
        raise HTTPException(status_code=400, detail="Membership payment total must match plan price")

    for p in payments_list:
        amt = max(0, int(p.get("amount_paise", 0)))
        if amt <= 0:
            continue
        pay_row = Payment(
            store_id=store_id,
            customer_id=customer_id,
            method=str(p.get("method", payment_method)).upper(),
            amount_paise=amt,
            reference=p.get("reference") or payment_reference,
            verified_manually=True,
            received_by_user_id=actor_user_id,
        )
        db.add(pay_row)
        db.flush()
        db.add(PaymentAllocation(payment_id=pay_row.id, invoice_id=invoice.id, amount_paise=amt))

    record_audit(
        db,
        store_id=store_id,
        actor_type="STAFF",
        actor_id=str(actor_user_id),
        action=f"MEMBERSHIP_{action_type}",
        entity_type="customer_membership",
        entity_id=str(membership.id),
        meta={
            "plan_id": str(plan.id),
            "invoice_number": invoice.invoice_number,
            "amount_paise": amount_paise,
            "expires_at": expires_at.isoformat(),
        },
    )

    queue_customer_notification(
        db,
        store_id=store_id,
        customer_id=customer_id,
        channel="WHATSAPP",
        event_key="MEMBERSHIP_ACTIVATED",
        recipient=customer.mobile,
        payload={
            "plan_name": plan.name,
            "invoice_number": invoice.invoice_number,
            "expires_at": expires_at.date().isoformat(),
        },
        idempotency_key=f"membership-activate-{membership.id}",
    )
    return membership, invoice


def cancel_and_refund_membership(
    db: Session,
    *,
    store_id: uuid.UUID,
    membership_id: uuid.UUID,
    refund_amount_paise: int,
    method: str,
    reason: str,
    actor_user_id: uuid.UUID,
) -> CustomerMembership:
    membership = db.get(CustomerMembership, membership_id)
    if not membership:
        raise HTTPException(status_code=404, detail="Membership not found")
    if membership.status != "ACTIVE":
        raise HTTPException(status_code=400, detail="Only active memberships can be cancelled")

    plan = db.get(MembershipPlan, membership.plan_id)
    if refund_amount_paise > 0 and plan and not plan.cancellation_refundable:
        raise HTTPException(status_code=400, detail="This membership plan does not permit refunds")
    if refund_amount_paise > membership.price_paid_paise:
        raise HTTPException(status_code=400, detail="Refund exceeds paid membership fee")

    membership.status = "CANCELLED"
    db.add(
        MembershipTransaction(
            customer_membership_id=membership.id,
            customer_id=membership.customer_id,
            action_type="CANCEL",
            amount_paise=-refund_amount_paise,
            payment_method=method,
            actor_user_id=actor_user_id,
        )
    )
    if refund_amount_paise > 0:
        db.add(
            MembershipRefund(
                customer_membership_id=membership.id,
                amount_paise=refund_amount_paise,
                method=method,
                reason=reason,
                actor_user_id=actor_user_id,
            )
        )
    record_audit(
        db,
        store_id=store_id,
        actor_type="STAFF",
        actor_id=str(actor_user_id),
        action="MEMBERSHIP_CANCELLED",
        entity_type="customer_membership",
        entity_id=str(membership.id),
        reason=reason,
        meta={"refund_amount_paise": refund_amount_paise},
    )
    return membership
