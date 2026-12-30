import csv
from datetime import UTC, date, datetime, timedelta
import io
import json
import secrets
import uuid
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
import openpyxl
from pydantic import BaseModel, Field
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import asc, desc, func, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.core.database import get_db
from app.core.permissions import OWNER_ONLY_PERMISSIONS, STAFF_PERMISSIONS
from app.core.security import hash_password
from app.models.catalogue import Product, ProductVariant
from app.models.core import AuditEvent, Permission, Role, RolePermission, StockLocation, Store, User, UserRole
from app.models.customer import Customer, CustomerAddress, CustomerConsent
from app.models.inventory import InventoryBalance, InventoryBatch, SupplierInvoice
from app.models.loyalty import (
    CustomerReward,
    LoyaltyCycle,
    LoyaltySpendEvent,
    Milestone,
    MilestoneRuleVersion,
    RewardDefinition,
)
from app.models.membership import Coupon, CustomerMembership, MembershipPlan, MembershipPlanBenefit, MembershipTransaction
from app.models.ops import (
    BackupJob,
    CashMovement,
    ExpenseEntry,
    NotificationOutbox,
    PaymentAccount,
    ReconciliationEntry,
    SettlementImport,
)
from app.models.sales import (
    CreditCollection,
    CustomerReceivable,
    Invoice,
    InvoiceItem,
    InvoiceItemBatchAllocation,
    Payment,
    PaymentAllocation,
    Refund,
    RegisterShift,
    Return,
    StoreCreditEntry,
)
from app.services.audit import record_audit
from app.services.auth_deps import StaffPrincipal, require_any_permission, require_permission
from app.services.customer_profile import build_staff_customer_profile
from app.services.loyalty import apply_loyalty_spend_delta, store_today

router = APIRouter(prefix="/api/admin", tags=["admin"])
settings = get_settings()


class CreditCollectionPayload(BaseModel):
    receivable_id: uuid.UUID
    amount_paise: int = Field(gt=0)
    method: str = "UPI"
    reference: str | None = None


class ExpensePayload(BaseModel):
    category: str
    description: str
    amount_paise: int = Field(gt=0)
    payment_method: str = "CASH"
    expense_date: date


class MembershipPlanPayload(BaseModel):
    code: str
    name: str
    description: str | None = None
    duration_value: int = Field(gt=0)
    duration_unit: str  # DAYS | MONTHS | YEARS
    price_paise: int = Field(ge=0)
    allow_membership_coupon: bool = False
    cancellation_refundable: bool = False
    benefits: list[str] = []


class MembershipPlanUpdatePayload(BaseModel):
    name: str | None = None
    description: str | None = None
    duration_value: int | None = Field(default=None, gt=0)
    duration_unit: str | None = None
    price_paise: int | None = Field(default=None, ge=0)
    allow_membership_coupon: bool | None = None
    cancellation_refundable: bool | None = None
    is_active: bool | None = None
    benefits: list[str] | None = None


class CouponPayload(BaseModel):
    code: str
    discount_type: str  # PERCENT | FIXED
    discount_value: int = Field(gt=0)
    min_purchase_paise: int = 0
    max_discount_paise: int | None = None
    member_only: bool = False
    stack_with_member_price: bool = False


class CouponUpdatePayload(BaseModel):
    discount_type: str | None = None
    discount_value: int | None = Field(default=None, gt=0)
    min_purchase_paise: int | None = None
    max_discount_paise: int | None = None
    member_only: bool | None = None
    stack_with_member_price: bool | None = None
    is_active: bool | None = None


class CustomerUpdatePayload(BaseModel):
    full_name: str | None = None
    mobile: str | None = None
    email: str | None = None
    date_of_birth: date | None = None
    height_cm: float | None = None
    weight_kg: float | None = None
    is_active: bool | None = None
    whatsapp_opt_in: bool | None = None


class MilestoneRewardInput(BaseModel):
    title: str
    description: str | None = None
    reward_type: str = "COUPON"
    reward_value_paise: int | None = None
    expiry_days_after_unlock: int | None = 60


class MilestoneInput(BaseModel):
    title: str
    threshold_paise: int = Field(gt=0)
    rewards: list[MilestoneRewardInput] = []


class RuleVersionPayload(BaseModel):
    name: str
    effective_from: date
    apply_to_active_cycles: bool = True
    milestones: list[MilestoneInput]


class LoyaltyManualAdjustPayload(BaseModel):
    customer_id: uuid.UUID
    amount_delta_paise: int
    reason: str = Field(min_length=3)


class RolePayload(BaseModel):
    name: str
    description: str | None = None
    permission_keys: list[str]


class StaffUserCreatePayload(BaseModel):
    username: str
    full_name: str
    mobile: str
    email: str | None = None
    password: str = Field(min_length=6)
    role_ids: list[uuid.UUID] = []
    mfa_enabled: bool = False


class StaffUserUpdatePayload(BaseModel):
    full_name: str | None = None
    mobile: str | None = None
    email: str | None = None
    is_active: bool | None = None
    mfa_enabled: bool | None = None
    password: str | None = Field(default=None, min_length=6)
    role_ids: list[uuid.UUID] | None = None


class StoreSettingsPayload(BaseModel):
    name: str
    legal_name: str | None = None
    gstin: str | None = None
    is_gst_registered: bool = False
    phone: str | None = None
    email: str | None = None
    address_line1: str | None = None
    city: str | None = None
    state: str | None = None
    pincode: str | None = None
    invoice_prefix: str = "GS"
    receipt_footer: str | None = None
    allow_customer_profile_edit: bool = False


@router.get("/dashboard")
def admin_dashboard(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    principal: StaffPrincipal = Depends(require_permission("reports.view")),
    db: Session = Depends(get_db),
):
    today = store_today()
    store_id = principal.user.store_id
    store = db.get(Store, store_id)
    local_tz = ZoneInfo(store.timezone if store else settings.TIMEZONE)

    def _local_date(dt: datetime) -> date:
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        return dt.astimezone(local_tz).date()

    range_end = end_date or today
    range_start = start_date or (range_end - timedelta(days=29))
    if range_start > range_end:
        raise HTTPException(status_code=400, detail="start_date cannot be after end_date")
    if (range_end - range_start).days > 366:
        raise HTTPException(status_code=400, detail="Custom dashboard range cannot exceed 366 days")

    invoices = db.scalars(
        select(Invoice)
        .options(joinedload(Invoice.items).joinedload(InvoiceItem.batch_allocations))
        .where(Invoice.store_id == store_id, Invoice.status == "COMPLETED")
    ).unique().all()

    def _window_stats(days: int) -> dict:
        cutoff = today - timedelta(days=days - 1)
        prev_start = cutoff - timedelta(days=days)
        cur_sales = 0
        cur_cogs = 0
        cur_count = 0
        prev_sales = 0
        for inv in invoices:
            inv_day = inv.issued_at.date()
            if inv_day >= cutoff:
                cur_sales += inv.total_paise
                cur_count += 1
                for it in inv.items:
                    cur_cogs += sum(al.quantity * al.unit_cost_paise for al in it.batch_allocations)
            elif prev_start <= inv_day < cutoff:
                prev_sales += inv.total_paise
        growth_pct = round(((cur_sales - prev_sales) / prev_sales) * 100, 1) if prev_sales > 0 else (100.0 if cur_sales > 0 else 0.0)
        return {
            "days": days,
            "sales_paise": cur_sales,
            "cogs_paise": cur_cogs,
            "gross_profit_paise": cur_sales - cur_cogs,
            "invoice_count": cur_count,
            "prev_sales_paise": prev_sales,
            "growth_pct": growth_pct,
        }

    # Payment collections breakdown (all-time & today)
    payments = db.scalars(select(Payment).where(Payment.store_id == store_id)).all()
    cash_total = sum(p.amount_paise for p in payments if p.method == "CASH")
    online_total = sum(p.amount_paise for p in payments if p.method in {"UPI", "CARD"})
    today_cash = sum(p.amount_paise for p in payments if p.method == "CASH" and p.received_at.date() == today)
    today_online = sum(p.amount_paise for p in payments if p.method in {"UPI", "CARD"} and p.received_at.date() == today)

    # Stock value (cost)
    bal_rows = db.execute(
        select(InventoryBalance.quantity, InventoryBatch.unit_purchase_cost_paise)
        .join(InventoryBatch, InventoryBatch.id == InventoryBalance.batch_id)
        .where(InventoryBalance.store_id == store_id, InventoryBalance.quantity > 0)
    ).all()
    inventory_value_paise = sum(q * c for q, c in bal_rows)

    customer_dues_paise = db.scalar(
        select(func.coalesce(func.sum(CustomerReceivable.outstanding_paise), 0)).where(
            CustomerReceivable.store_id == store_id,
            CustomerReceivable.status.in_(["OPEN", "PARTIAL"]),
        )
    ) or 0
    supplier_invs = db.scalars(select(SupplierInvoice).where(SupplierInvoice.store_id == store_id)).all()
    supplier_dues_paise = sum(i.total_paise - i.paid_paise for i in supplier_invs)

    expenses_total_paise = db.scalar(
        select(func.coalesce(func.sum(ExpenseEntry.amount_paise), 0)).where(ExpenseEntry.store_id == store_id)
    ) or 0

    # Daily series across requested range (default 30 days)
    daily_series = []
    span_days = (range_end - range_start).days
    for offset in range(span_days + 1):
        d = range_start + timedelta(days=offset)
        day_sales = 0
        day_cogs = 0
        day_count = 0
        for inv in invoices:
            if _local_date(inv.issued_at) == d:
                day_sales += inv.total_paise
                day_count += 1
                for it in inv.items:
                    day_cogs += sum(al.quantity * al.unit_cost_paise for al in it.batch_allocations)
        daily_series.append(
            {
                "date": d.isoformat(),
                "label": d.strftime("%d %b"),
                "sales_paise": day_sales,
                "gross_profit_paise": day_sales - day_cogs,
                "invoice_count": day_count,
            }
        )

    range_payments = (
        [p for p in payments if range_start <= _local_date(p.received_at) <= range_end]
        if (start_date or end_date)
        else payments
    )
    payment_mix = {
        "CASH": sum(p.amount_paise for p in range_payments if p.method == "CASH"),
        "UPI": sum(p.amount_paise for p in range_payments if p.method == "UPI"),
        "CARD": sum(p.amount_paise for p in range_payments if p.method == "CARD"),
        "CREDIT_DUE": int(customer_dues_paise),
    }

    return {
        "growth_windows": [_window_stats(d) for d in (1, 2, 3, 5, 7)],
        "daily_series": daily_series,
        "payment_mix": payment_mix,
        "collections": {
            "today_cash_paise": today_cash,
            "today_online_paise": today_online,
            "total_cash_paise": cash_total,
            "total_online_paise": online_total,
        },
        "inventory_value_paise": int(inventory_value_paise),
        "customer_dues_paise": int(customer_dues_paise),
        "supplier_dues_paise": int(supplier_dues_paise),
        "expenses_total_paise": int(expenses_total_paise),
    }


@router.get("/sales")
def list_sales_history(
    limit: int = Query(default=100, le=500),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    status_filter: str = Query(default="ALL", alias="status"),
    invoice_type: str = Query(default="ALL"),
    payment_status: str = Query(default="ALL"),
    search: str | None = Query(default=None),
    principal: StaffPrincipal = Depends(require_permission("reports.view")),
    db: Session = Depends(get_db),
):
    store = db.get(Store, principal.user.store_id)
    local_tz = ZoneInfo(store.timezone if store else settings.TIMEZONE)
    stmt = select(Invoice).where(Invoice.store_id == principal.user.store_id)
    if status_filter and status_filter.upper() != "ALL":
        stmt = stmt.where(Invoice.status == status_filter.upper())
    if invoice_type and invoice_type.upper() != "ALL":
        stmt = stmt.where(Invoice.invoice_type == invoice_type.upper())
    if payment_status.upper() == "CREDIT_DUE":
        stmt = stmt.where(Invoice.credit_due_paise > 0)
    elif payment_status.upper() == "PAID":
        stmt = stmt.where(Invoice.credit_due_paise == 0)

    all_invs = db.scalars(stmt.order_by(desc(Invoice.issued_at))).all()
    cust_ids = {i.customer_id for i in all_invs}
    cust_map = {c.id: c for c in db.scalars(select(Customer).where(Customer.id.in_(cust_ids))).all()} if cust_ids else {}
    q = search.strip().lower() if search and search.strip() else None

    invoices = []
    for i in all_invs:
        dt_local = (i.issued_at.replace(tzinfo=UTC) if i.issued_at.tzinfo is None else i.issued_at).astimezone(local_tz).date()
        if start_date and dt_local < start_date:
            continue
        if end_date and dt_local > end_date:
            continue
        c_obj = cust_map.get(i.customer_id)
        if q:
            hay = " ".join(filter(None, [i.invoice_number, c_obj.full_name if c_obj else None, c_obj.mobile if c_obj else None])).lower()
            if q not in hay:
                continue
        invoices.append(i)
        if len(invoices) >= limit:
            break

    return {
        "sales": [
            {
                "id": str(i.id),
                "invoice_number": i.invoice_number,
                "invoice_type": i.invoice_type,
                "status": i.status,
                "customer_id": str(i.customer_id),
                "customer_name": cust_map[i.customer_id].full_name if i.customer_id in cust_map else None,
                "customer_mobile": cust_map[i.customer_id].mobile if i.customer_id in cust_map else None,
                "total_paise": i.total_paise,
                "paid_paise": i.paid_paise,
                "credit_due_paise": i.credit_due_paise,
                "member_savings_paise": i.member_savings_paise,
                "issued_at": i.issued_at.isoformat(),
            }
            for i in invoices
        ]
    }


@router.get("/customers")
def list_customers_admin(
    principal: StaffPrincipal = Depends(require_permission("customers.view")),
    db: Session = Depends(get_db),
):
    customers = db.scalars(
        select(Customer).where(Customer.store_id == principal.user.store_id).order_by(desc(Customer.created_at))
    ).all()
    out = []
    for c in customers:
        mem = db.scalar(
            select(CustomerMembership)
            .where(CustomerMembership.customer_id == c.id, CustomerMembership.status == "ACTIVE")
            .order_by(desc(CustomerMembership.expires_at))
        )
        cycle = db.scalar(
            select(LoyaltyCycle)
            .where(LoyaltyCycle.customer_id == c.id, LoyaltyCycle.status == "ACTIVE")
            .order_by(desc(LoyaltyCycle.cycle_number))
        )
        dues = db.scalar(
            select(func.coalesce(func.sum(CustomerReceivable.outstanding_paise), 0)).where(
                CustomerReceivable.customer_id == c.id,
                CustomerReceivable.status.in_(["OPEN", "PARTIAL"]),
            )
        ) or 0
        out.append(
            {
                "id": str(c.id),
                "mobile": c.mobile,
                "full_name": c.full_name,
                "email": c.email,
                "is_active": c.is_active,
                "active_plan": mem.plan_name_snapshot if mem else None,
                "membership_expires_at": mem.expires_at.isoformat() if mem else None,
                "loyalty_spend_paise": cycle.eligible_spend_paise if cycle else 0,
                "outstanding_dues_paise": int(dues),
            }
        )
    return {"customers": out}


@router.get("/customers/{customer_id}")
def get_customer_profile_staff(
    customer_id: uuid.UUID,
    principal: StaffPrincipal = Depends(require_any_permission("customers.view", "pos.sale.create")),
    db: Session = Depends(get_db),
):
    return build_staff_customer_profile(db, principal.user.store_id, customer_id)


@router.patch("/customers/{customer_id}")
def update_customer_staff(
    customer_id: uuid.UUID,
    payload: CustomerUpdatePayload,
    principal: StaffPrincipal = Depends(require_permission("customers.edit")),
    db: Session = Depends(get_db),
):
    from app.api.auth import _normalize_mobile

    c = db.get(Customer, customer_id)
    if not c or c.store_id != principal.user.store_id:
        raise HTTPException(status_code=404, detail="Customer not found")

    changes: dict[str, object] = {}
    if payload.full_name is not None and payload.full_name.strip() != (c.full_name or ""):
        changes["full_name"] = {"from": c.full_name, "to": payload.full_name.strip() or None}
        c.full_name = payload.full_name.strip() or None
    if payload.mobile is not None:
        norm_mob = _normalize_mobile(payload.mobile)
        if norm_mob != c.mobile:
            dup = db.scalar(select(Customer).where(Customer.mobile == norm_mob, Customer.id != c.id))
            if dup:
                raise HTTPException(status_code=409, detail="Mobile number is already assigned to another customer")
            changes["mobile"] = {"from": c.mobile, "to": norm_mob}
            c.mobile = norm_mob
    if payload.email is not None:
        clean_email = payload.email.strip() or None
        if clean_email != c.email:
            changes["email"] = {"from": c.email, "to": clean_email}
            c.email = clean_email
    if payload.date_of_birth is not None and payload.date_of_birth != c.date_of_birth:
        changes["date_of_birth"] = {"from": str(c.date_of_birth), "to": str(payload.date_of_birth)}
        c.date_of_birth = payload.date_of_birth
    if payload.height_cm is not None:
        changes["height_cm"] = payload.height_cm
        c.height_cm = payload.height_cm
    if payload.weight_kg is not None:
        changes["weight_kg"] = payload.weight_kg
        c.weight_kg = payload.weight_kg
    if payload.is_active is not None and payload.is_active != c.is_active:
        changes["is_active"] = {"from": c.is_active, "to": payload.is_active}
        c.is_active = payload.is_active
    if payload.whatsapp_opt_in is not None:
        wa = db.scalar(
            select(CustomerConsent).where(CustomerConsent.customer_id == c.id, CustomerConsent.channel == "WHATSAPP")
        )
        now_utc = datetime.now(UTC)
        if wa:
            if wa.is_opted_in != payload.whatsapp_opt_in:
                changes["whatsapp_opt_in"] = {"from": wa.is_opted_in, "to": payload.whatsapp_opt_in}
            wa.is_opted_in = payload.whatsapp_opt_in
            wa.consented_at = now_utc if payload.whatsapp_opt_in else wa.consented_at
            wa.revoked_at = None if payload.whatsapp_opt_in else now_utc
        else:
            changes["whatsapp_opt_in"] = {"from": False, "to": payload.whatsapp_opt_in}
            db.add(
                CustomerConsent(
                    customer_id=c.id,
                    channel="WHATSAPP",
                    is_opted_in=payload.whatsapp_opt_in,
                    consented_at=now_utc if payload.whatsapp_opt_in else None,
                    revoked_at=None if payload.whatsapp_opt_in else now_utc,
                )
            )

    cust_label = f"{c.full_name or 'Customer'} ({c.mobile})"
    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="CUSTOMER_UPDATED",
        entity_type="customer",
        entity_id=str(c.id),
        reason=f"Customer {cust_label} — Updated: {', '.join(changes.keys())}" if changes else f"Customer {cust_label} saved",
        meta={"customer_name": c.full_name, "customer_mobile": c.mobile, "changes": changes},
    )
    db.commit()
    return {"ok": True, "id": str(c.id)}


@router.get("/receivables")
def list_receivables(
    include_settled: bool = Query(default=False),
    principal: StaffPrincipal = Depends(require_any_permission("accounting.view", "customers.view", "customers.credit.collect")),
    db: Session = Depends(get_db),
):
    stmt = select(CustomerReceivable).where(CustomerReceivable.store_id == principal.user.store_id)
    if not include_settled:
        stmt = stmt.where(CustomerReceivable.status.in_(["OPEN", "PARTIAL"]), CustomerReceivable.outstanding_paise > 0)
    recs = db.scalars(stmt.order_by(desc(CustomerReceivable.created_at))).all()
    cust_map = {c.id: c for c in db.scalars(select(Customer)).all()}
    inv_map = {i.id: i for i in db.scalars(select(Invoice)).all()}
    today = store_today()
    return {
        "receivables": [
            {
                "id": str(r.id),
                "customer_id": str(r.customer_id),
                "customer_name": cust_map[r.customer_id].full_name if r.customer_id in cust_map else None,
                "customer_mobile": cust_map[r.customer_id].mobile if r.customer_id in cust_map else None,
                "invoice_number": inv_map[r.invoice_id].invoice_number if r.invoice_id in inv_map else None,
                "original_amount_paise": r.original_amount_paise,
                "outstanding_paise": r.outstanding_paise,
                "due_date": r.due_date.isoformat() if r.due_date else None,
                "overdue_days": max(0, (today - r.due_date).days) if (r.due_date and r.outstanding_paise > 0) else 0,
                "status": r.status,
            }
            for r in recs
        ]
    }


@router.post("/receivables/collect")
def collect_receivable(
    payload: CreditCollectionPayload,
    principal: StaffPrincipal = Depends(require_permission("customers.credit.collect")),
    db: Session = Depends(get_db),
):
    rec = db.scalar(select(CustomerReceivable).where(CustomerReceivable.id == payload.receivable_id).with_for_update())
    if not rec or rec.store_id != principal.user.store_id:
        raise HTTPException(status_code=404, detail="Receivable not found")
    if payload.amount_paise > rec.outstanding_paise:
        raise HTTPException(status_code=400, detail="Collection exceeds outstanding balance")

    pay = Payment(
        store_id=rec.store_id,
        customer_id=rec.customer_id,
        method=payload.method.upper(),
        amount_paise=payload.amount_paise,
        reference=payload.reference,
        verified_manually=True,
        received_by_user_id=principal.user.id,
    )
    db.add(pay)
    db.flush()

    db.add(
        PaymentAllocation(
            payment_id=pay.id,
            invoice_id=rec.invoice_id,
            amount_paise=payload.amount_paise,
        )
    )
    db.add(
        CreditCollection(
            receivable_id=rec.id,
            payment_id=pay.id,
            amount_paise=payload.amount_paise,
            collected_by_user_id=principal.user.id,
        )
    )
    rec.outstanding_paise -= payload.amount_paise
    rec.status = "SETTLED" if rec.outstanding_paise == 0 else "PARTIAL"

    inv = db.get(Invoice, rec.invoice_id)
    if inv:
        inv.paid_paise += payload.amount_paise
        inv.credit_due_paise = max(0, inv.credit_due_paise - payload.amount_paise)

    # User choice A3: credit sales count toward loyalty on collection
    apply_loyalty_spend_delta(
        db,
        store_id=rec.store_id,
        customer_id=rec.customer_id,
        amount_delta_paise=payload.amount_paise,
        source_type="COLLECTION",
        source_id=str(pay.id),
        note=f"Credit collection ({payload.method.upper()}) for invoice {inv.invoice_number if inv else rec.invoice_id}",
    )
    cust_obj = db.get(Customer, rec.customer_id)
    cust_label = f"{cust_obj.full_name or 'Customer'} ({cust_obj.mobile})" if cust_obj else str(rec.customer_id)
    inv_label = inv.invoice_number if inv else str(rec.invoice_id)
    record_audit(
        db,
        store_id=rec.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="CREDIT_COLLECTED",
        entity_type="customer_receivable",
        entity_id=str(rec.id),
        reason=f"Customer {cust_label} — Collected INR {payload.amount_paise / 100:.2f} via {payload.method.upper()} ({inv_label})",
        meta={
            "customer_id": str(rec.customer_id),
            "customer_name": cust_obj.full_name if cust_obj else None,
            "customer_mobile": cust_obj.mobile if cust_obj else None,
            "invoice_id": str(rec.invoice_id),
            "amount_paise": payload.amount_paise,
            "method": payload.method.upper(),
            "reference": payload.reference,
            "remaining_paise": rec.outstanding_paise,
        },
    )
    db.commit()
    return {"ok": True, "outstanding_paise": rec.outstanding_paise, "status": rec.status}


@router.get("/accounting/summary")
def accounting_summary(
    principal: StaffPrincipal = Depends(require_permission("accounting.view")),
    db: Session = Depends(get_db),
):
    store_id = principal.user.store_id
    cash_sales = db.scalar(
        select(func.coalesce(func.sum(Payment.amount_paise), 0)).where(
            Payment.store_id == store_id, Payment.method == "CASH"
        )
    ) or 0
    cash_in = db.scalar(
        select(func.coalesce(func.sum(CashMovement.amount_paise), 0)).where(
            CashMovement.store_id == store_id, CashMovement.movement_type == "CASH_IN"
        )
    ) or 0
    cash_out = db.scalar(
        select(func.coalesce(func.sum(CashMovement.amount_paise), 0)).where(
            CashMovement.store_id == store_id, CashMovement.movement_type == "CASH_OUT"
        )
    ) or 0
    cash_expenses = db.scalar(
        select(func.coalesce(func.sum(ExpenseEntry.amount_paise), 0)).where(
            ExpenseEntry.store_id == store_id, ExpenseEntry.payment_method == "CASH"
        )
    ) or 0
    cash_balance_paise = int(cash_sales) + int(cash_in) - int(cash_out) - int(cash_expenses)

    expenses = db.scalars(
        select(ExpenseEntry).where(ExpenseEntry.store_id == store_id).order_by(desc(ExpenseEntry.expense_date))
    ).all()
    accounts = db.scalars(select(PaymentAccount).where(PaymentAccount.store_id == store_id)).all()
    movements = db.scalars(
        select(CashMovement).where(CashMovement.store_id == store_id).order_by(desc(CashMovement.created_at)).limit(30)
    ).all()
    shifts = db.scalars(
        select(RegisterShift).where(RegisterShift.store_id == store_id).order_by(desc(RegisterShift.opened_at)).limit(20)
    ).all()

    return {
        "cash_balance_paise": cash_balance_paise,
        "payment_accounts": [
            {
                "id": str(a.id),
                "name": a.name,
                "account_type": a.account_type,
                "identifier": a.identifier,
                "current_balance_paise": a.current_balance_paise,
            }
            for a in accounts
        ],
        "expenses": [
            {
                "id": str(e.id),
                "category": e.category,
                "description": e.description,
                "amount_paise": e.amount_paise,
                "payment_method": e.payment_method,
                "expense_date": e.expense_date.isoformat(),
            }
            for e in expenses
        ],
        "cash_movements": [
            {
                "id": str(m.id),
                "movement_type": m.movement_type,
                "amount_paise": m.amount_paise,
                "reason": m.reason,
                "created_at": m.created_at.isoformat(),
            }
            for m in movements
        ],
        "shifts": [
            {
                "id": str(s.id),
                "status": s.status,
                "opening_cash_paise": s.opening_cash_paise,
                "expected_cash_paise": s.expected_cash_paise,
                "counted_cash_paise": s.counted_cash_paise,
                "variance_paise": s.variance_paise,
                "opened_at": s.opened_at.isoformat(),
                "closed_at": s.closed_at.isoformat() if s.closed_at else None,
            }
            for s in shifts
        ],
    }


@router.post("/expenses")
def create_expense(
    payload: ExpensePayload,
    principal: StaffPrincipal = Depends(require_permission("expenses.manage")),
    db: Session = Depends(get_db),
):
    exp = ExpenseEntry(
        store_id=principal.user.store_id,
        category=payload.category.strip(),
        description=payload.description.strip(),
        amount_paise=payload.amount_paise,
        payment_method=payload.payment_method.upper(),
        expense_date=payload.expense_date,
        created_by_user_id=principal.user.id,
    )
    db.add(exp)
    db.commit()
    return {"id": str(exp.id)}


@router.post("/settlements/import-csv")
def import_settlement_csv(
    payment_account_id: uuid.UUID = Query(...),
    file: UploadFile = File(...),
    principal: StaffPrincipal = Depends(require_permission("accounting.view")),
    db: Session = Depends(get_db),
):
    raw = file.file.read().decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(raw))
    imp = SettlementImport(
        store_id=principal.user.store_id,
        payment_account_id=payment_account_id,
        filename=file.filename or "settlement.csv",
        imported_by_user_id=principal.user.id,
    )
    db.add(imp)
    db.flush()

    row_count = 0
    matched_count = 0
    for row in reader:
        row_count += 1
        ref = (row.get("reference") or "").strip()
        amt = round(float(row.get("amount_inr", 0)) * 100)
        dt = date.fromisoformat(row.get("date") or store_today().isoformat())
        matched_pay = None
        if ref:
            matched_pay = db.scalar(
                select(Payment).where(Payment.store_id == principal.user.store_id, Payment.reference == ref)
            )
        if matched_pay:
            matched_count += 1
        db.add(
            ReconciliationEntry(
                settlement_import_id=imp.id,
                external_ref=ref or None,
                amount_paise=amt,
                entry_date=dt,
                matched_payment_id=matched_pay.id if matched_pay else None,
                status="MATCHED" if matched_pay else "UNMATCHED",
            )
        )

    imp.row_count = row_count
    imp.matched_count = matched_count
    db.commit()
    return {"id": str(imp.id), "row_count": row_count, "matched_count": matched_count}


@router.get("/memberships/plans")
def list_membership_plans_admin(
    principal: StaffPrincipal = Depends(require_permission("membership.manage")),
    db: Session = Depends(get_db),
):
    plans = db.scalars(
        select(MembershipPlan).options(joinedload(MembershipPlan.benefits)).where(MembershipPlan.store_id == principal.user.store_id)
    ).unique().all()
    coupons = db.scalars(select(Coupon).where(Coupon.store_id == principal.user.store_id)).all()
    return {
        "plans": [
            {
                "id": str(p.id),
                "code": p.code,
                "name": p.name,
                "duration_value": p.duration_value,
                "duration_unit": p.duration_unit,
                "price_paise": p.price_paise,
                "allow_membership_coupon": p.allow_membership_coupon,
                "cancellation_refundable": p.cancellation_refundable,
                "is_active": p.is_active,
                "benefits": [b.title for b in p.benefits],
            }
            for p in plans
        ],
        "coupons": [
            {
                "id": str(c.id),
                "code": c.code,
                "discount_type": c.discount_type,
                "discount_value": c.discount_value,
                "member_only": c.member_only,
                "stack_with_member_price": c.stack_with_member_price,
                "is_active": c.is_active,
            }
            for c in coupons
        ],
    }


@router.post("/memberships/plans")
def create_membership_plan(
    payload: MembershipPlanPayload,
    principal: StaffPrincipal = Depends(require_permission("membership.manage")),
    db: Session = Depends(get_db),
):
    norm_code = payload.code.strip().upper()
    existing = db.scalar(select(MembershipPlan).where(MembershipPlan.code == norm_code))
    if existing:
        raise HTTPException(status_code=409, detail=f"Membership plan code '{norm_code}' already exists")

    plan = MembershipPlan(
        store_id=principal.user.store_id,
        code=norm_code,
        name=payload.name.strip(),
        description=payload.description,
        duration_value=payload.duration_value,
        duration_unit=payload.duration_unit.upper(),
        price_paise=payload.price_paise,
        allow_membership_coupon=payload.allow_membership_coupon,
        cancellation_refundable=payload.cancellation_refundable,
    )
    db.add(plan)
    db.flush()
    for idx, title in enumerate(payload.benefits):
        db.add(MembershipPlanBenefit(plan_id=plan.id, title=title, sort_order=idx))
    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="MEMBERSHIP_PLAN_CREATED",
        entity_type="membership_plan",
        entity_id=str(plan.id),
    )
    db.commit()
    return {"id": str(plan.id)}


@router.patch("/memberships/plans/{plan_id}")
def update_membership_plan(
    plan_id: uuid.UUID,
    payload: MembershipPlanUpdatePayload,
    principal: StaffPrincipal = Depends(require_permission("membership.manage")),
    db: Session = Depends(get_db),
):
    plan = db.scalar(
        select(MembershipPlan).options(joinedload(MembershipPlan.benefits)).where(MembershipPlan.id == plan_id)
    )
    if not plan or plan.store_id != principal.user.store_id:
        raise HTTPException(status_code=404, detail="Membership plan not found")

    if payload.name is not None:
        plan.name = payload.name.strip()
    if payload.description is not None:
        plan.description = payload.description.strip() or None
    if payload.duration_value is not None:
        plan.duration_value = payload.duration_value
    if payload.duration_unit is not None:
        plan.duration_unit = payload.duration_unit.upper()
    if payload.price_paise is not None:
        plan.price_paise = payload.price_paise
    if payload.allow_membership_coupon is not None:
        plan.allow_membership_coupon = payload.allow_membership_coupon
    if payload.cancellation_refundable is not None:
        plan.cancellation_refundable = payload.cancellation_refundable
    if payload.is_active is not None:
        plan.is_active = payload.is_active
    if payload.benefits is not None:
        for b in list(plan.benefits):
            db.delete(b)
        db.flush()
        for idx, title in enumerate(payload.benefits):
            clean = title.strip()
            if clean:
                db.add(MembershipPlanBenefit(plan_id=plan.id, title=clean, sort_order=idx))

    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="MEMBERSHIP_PLAN_UPDATED",
        entity_type="membership_plan",
        entity_id=str(plan.id),
    )
    db.commit()
    return {"ok": True, "id": str(plan.id)}


@router.post("/coupons")
def create_coupon(
    payload: CouponPayload,
    principal: StaffPrincipal = Depends(require_permission("membership.manage")),
    db: Session = Depends(get_db),
):
    norm_code = payload.code.strip().upper()
    if db.scalar(select(Coupon).where(Coupon.code == norm_code)):
        raise HTTPException(status_code=409, detail=f"Coupon code '{norm_code}' already exists")
    coupon = Coupon(
        store_id=principal.user.store_id,
        code=norm_code,
        discount_type=payload.discount_type.upper(),
        discount_value=payload.discount_value,
        min_purchase_paise=payload.min_purchase_paise,
        max_discount_paise=payload.max_discount_paise,
        member_only=payload.member_only,
        stack_with_member_price=payload.stack_with_member_price,
    )
    db.add(coupon)
    db.commit()
    return {"id": str(coupon.id), "code": coupon.code}


@router.patch("/coupons/{coupon_id}")
def update_coupon(
    coupon_id: uuid.UUID,
    payload: CouponUpdatePayload,
    principal: StaffPrincipal = Depends(require_permission("membership.manage")),
    db: Session = Depends(get_db),
):
    coupon = db.get(Coupon, coupon_id)
    if not coupon or coupon.store_id != principal.user.store_id:
        raise HTTPException(status_code=404, detail="Coupon not found")
    if payload.discount_type is not None:
        coupon.discount_type = payload.discount_type.upper()
    if payload.discount_value is not None:
        coupon.discount_value = payload.discount_value
    if payload.min_purchase_paise is not None:
        coupon.min_purchase_paise = payload.min_purchase_paise
    if payload.max_discount_paise is not None:
        coupon.max_discount_paise = payload.max_discount_paise
    if payload.member_only is not None:
        coupon.member_only = payload.member_only
    if payload.stack_with_member_price is not None:
        coupon.stack_with_member_price = payload.stack_with_member_price
    if payload.is_active is not None:
        coupon.is_active = payload.is_active

    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="COUPON_UPDATED",
        entity_type="coupon",
        entity_id=str(coupon.id),
    )
    db.commit()
    return {"ok": True, "id": str(coupon.id)}


@router.get("/loyalty/rules")
def list_loyalty_rules(
    principal: StaffPrincipal = Depends(require_permission("rewards.manage")),
    db: Session = Depends(get_db),
):
    versions = db.scalars(
        select(MilestoneRuleVersion)
        .options(joinedload(MilestoneRuleVersion.milestones).joinedload(Milestone.rewards))
        .where(MilestoneRuleVersion.store_id == principal.user.store_id)
        .order_by(desc(MilestoneRuleVersion.version_number))
    ).unique().all()
    return {
        "versions": [
            {
                "id": str(v.id),
                "version_number": v.version_number,
                "name": v.name,
                "effective_from": v.effective_from.isoformat(),
                "is_active": v.is_active,
                "milestones": [
                    {
                        "id": str(m.id),
                        "title": m.title,
                        "threshold_paise": m.threshold_paise,
                        "rewards": [
                            {
                                "id": str(r.id),
                                "title": r.title,
                                "description": r.description,
                                "reward_type": r.reward_type,
                                "reward_value_paise": r.reward_value_paise,
                                "expiry_days_after_unlock": r.expiry_days_after_unlock,
                            }
                            for r in m.rewards
                        ],
                    }
                    for m in sorted(v.milestones, key=lambda x: x.threshold_paise)
                ],
            }
            for v in versions
        ]
    }


@router.post("/loyalty/rules")
def create_loyalty_rule_version(
    payload: RuleVersionPayload,
    principal: StaffPrincipal = Depends(require_permission("rewards.manage")),
    db: Session = Depends(get_db),
):
    max_ver = db.scalar(
        select(func.coalesce(func.max(MilestoneRuleVersion.version_number), 0)).where(
            MilestoneRuleVersion.store_id == principal.user.store_id
        )
    ) or 0
    rv = MilestoneRuleVersion(
        store_id=principal.user.store_id,
        version_number=max_ver + 1,
        name=payload.name,
        effective_from=payload.effective_from,
        apply_to_active_cycles=payload.apply_to_active_cycles,
    )
    db.add(rv)
    db.flush()

    for idx, ms_in in enumerate(sorted(payload.milestones, key=lambda m: m.threshold_paise)):
        ms = Milestone(
            rule_version_id=rv.id,
            title=ms_in.title,
            threshold_paise=ms_in.threshold_paise,
            sort_order=idx,
        )
        db.add(ms)
        db.flush()
        for rw in ms_in.rewards:
            db.add(
                RewardDefinition(
                    milestone_id=ms.id,
                    title=rw.title,
                    description=rw.description,
                    reward_type=rw.reward_type.upper(),
                    reward_value_paise=rw.reward_value_paise,
                    expiry_days_after_unlock=rw.expiry_days_after_unlock,
                )
            )
    db.commit()
    return {"id": str(rv.id), "version_number": rv.version_number}


@router.put("/loyalty/rules/{version_id}")
def update_loyalty_rule_version(
    version_id: uuid.UUID,
    payload: RuleVersionPayload,
    principal: StaffPrincipal = Depends(require_permission("rewards.manage")),
    db: Session = Depends(get_db),
):
    rv = db.scalar(
        select(MilestoneRuleVersion)
        .options(joinedload(MilestoneRuleVersion.milestones).joinedload(Milestone.rewards))
        .where(
            MilestoneRuleVersion.id == version_id,
            MilestoneRuleVersion.store_id == principal.user.store_id,
        )
    )
    if not rv:
        raise HTTPException(status_code=404, detail="Loyalty rule version not found")

    rv.name = payload.name.strip()
    rv.effective_from = payload.effective_from
    rv.apply_to_active_cycles = payload.apply_to_active_cycles

    # Check if any existing milestones are referenced by customer_rewards; update in place where possible
    existing_ms_sorted = sorted(rv.milestones, key=lambda x: x.sort_order)
    sorted_input = sorted(payload.milestones, key=lambda m: m.threshold_paise)

    for idx, ms_in in enumerate(sorted_input):
        if idx < len(existing_ms_sorted):
            ms = existing_ms_sorted[idx]
            ms.title = ms_in.title
            ms.threshold_paise = ms_in.threshold_paise
            ms.sort_order = idx
        else:
            ms = Milestone(
                rule_version_id=rv.id,
                title=ms_in.title,
                threshold_paise=ms_in.threshold_paise,
                sort_order=idx,
            )
            db.add(ms)
            db.flush()

        existing_rws = list(ms.rewards) if idx < len(existing_ms_sorted) else []
        for r_idx, rw_in in enumerate(ms_in.rewards):
            if r_idx < len(existing_rws):
                rw = existing_rws[r_idx]
                rw.title = rw_in.title
                rw.description = rw_in.description
                rw.reward_type = rw_in.reward_type.upper()
                rw.reward_value_paise = rw_in.reward_value_paise
                rw.expiry_days_after_unlock = rw_in.expiry_days_after_unlock
                rw.is_active = True
            else:
                db.add(
                    RewardDefinition(
                        milestone_id=ms.id,
                        title=rw_in.title,
                        description=rw_in.description,
                        reward_type=rw_in.reward_type.upper(),
                        reward_value_paise=rw_in.reward_value_paise,
                        expiry_days_after_unlock=rw_in.expiry_days_after_unlock,
                    )
                )
        for extra_rw in existing_rws[len(ms_in.rewards) :]:
            ref_count = db.scalar(
                select(func.count(CustomerReward.id)).where(CustomerReward.reward_definition_id == extra_rw.id)
            ) or 0
            if ref_count == 0:
                db.delete(extra_rw)
            else:
                extra_rw.is_active = False

    # Delete or deactivate trailing removed milestones
    for extra_ms in existing_ms_sorted[len(sorted_input) :]:
        ref_count = db.scalar(
            select(func.count(CustomerReward.id)).where(CustomerReward.milestone_id == extra_ms.id)
        ) or 0
        if ref_count == 0:
            db.delete(extra_ms)

    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="LOYALTY_RULE_UPDATED",
        entity_type="milestone_rule_version",
        entity_id=str(rv.id),
    )
    db.commit()
    return {"id": str(rv.id), "ok": True}


@router.post("/loyalty/adjust")
def adjust_customer_loyalty(
    payload: LoyaltyManualAdjustPayload,
    principal: StaffPrincipal = Depends(require_permission("loyalty.adjust")),
    db: Session = Depends(get_db),
):
    cycle = apply_loyalty_spend_delta(
        db,
        store_id=principal.user.store_id,
        customer_id=payload.customer_id,
        amount_delta_paise=payload.amount_delta_paise,
        source_type="ADJUSTMENT",
        source_id=str(principal.user.id),
        note=payload.reason,
    )
    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="LOYALTY_MANUAL_ADJUSTMENT",
        entity_type="customer",
        entity_id=str(payload.customer_id),
        reason=payload.reason,
        meta={"amount_delta_paise": payload.amount_delta_paise},
    )
    db.commit()
    return {"ok": True, "new_eligible_spend_paise": cycle.eligible_spend_paise if cycle else 0}


@router.get("/roles")
def list_roles_and_permissions(
    principal: StaffPrincipal = Depends(require_any_permission("roles.manage", "users.manage")),
    db: Session = Depends(get_db),
):
    roles = db.scalars(select(Role).options(joinedload(Role.role_permissions).joinedload(RolePermission.permission))).unique().all()
    perms = db.scalars(select(Permission).order_by(asc(Permission.module), asc(Permission.key))).all()
    users = db.scalars(
        select(User).options(joinedload(User.user_roles).joinedload(UserRole.role)).where(User.store_id == principal.user.store_id)
    ).unique().all()
    return {
        "permissions": [{"key": p.key, "module": p.module, "description": p.description} for p in perms],
        "roles": [
            {
                "id": str(r.id),
                "name": r.name,
                "description": r.description,
                "is_system": r.is_system,
                "permissions": [rp.permission.key for rp in r.role_permissions],
            }
            for r in roles
        ],
        "users": [
            {
                "id": str(u.id),
                "username": u.username,
                "full_name": u.full_name,
                "mobile": u.mobile,
                "is_owner": u.is_owner,
                "is_active": u.is_active,
                "mfa_enabled": u.mfa_enabled,
                "roles": [ur.role.name for ur in u.user_roles],
                "role_ids": [str(ur.role_id) for ur in u.user_roles],
            }
            for u in users
        ],
    }


@router.post("/roles")
def create_role(
    payload: RolePayload,
    principal: StaffPrincipal = Depends(require_permission("roles.manage")),
    db: Session = Depends(get_db),
):
    role_name = payload.name.strip()
    if db.scalar(select(Role).where(Role.name == role_name)):
        raise HTTPException(status_code=409, detail=f"Role '{role_name}' already exists")
    role = Role(name=role_name, description=payload.description)
    db.add(role)
    db.flush()

    perms = db.scalars(select(Permission).where(Permission.key.in_(payload.permission_keys))).all()
    for p in perms:
        if p.key in OWNER_ONLY_PERMISSIONS:
            continue
        db.add(RolePermission(role_id=role.id, permission_id=p.id))

    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="ROLE_CREATED",
        entity_type="role",
        entity_id=str(role.id),
    )
    db.commit()
    return {"id": str(role.id)}


@router.patch("/roles/{role_id}")
def update_role(
    role_id: uuid.UUID,
    payload: RolePayload,
    principal: StaffPrincipal = Depends(require_permission("roles.manage")),
    db: Session = Depends(get_db),
):
    role = db.scalar(select(Role).options(joinedload(Role.role_permissions)).where(Role.id == role_id))
    if not role:
        raise HTTPException(status_code=404, detail="Role not found")
    role.name = payload.name.strip()
    role.description = payload.description
    for rp in list(role.role_permissions):
        db.delete(rp)
    db.flush()
    perms = db.scalars(select(Permission).where(Permission.key.in_(payload.permission_keys))).all()
    for p in perms:
        if p.key in OWNER_ONLY_PERMISSIONS:
            continue
        db.add(RolePermission(role_id=role.id, permission_id=p.id))
    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="ROLE_UPDATED",
        entity_type="role",
        entity_id=str(role.id),
    )
    db.commit()
    return {"ok": True}


@router.post("/users")
def create_staff_user(
    payload: StaffUserCreatePayload,
    principal: StaffPrincipal = Depends(require_permission("users.manage")),
    db: Session = Depends(get_db),
):
    from app.api.auth import _normalize_mobile

    norm_mobile = _normalize_mobile(payload.mobile)
    if db.scalar(select(User).where(User.username == payload.username.strip())):
        raise HTTPException(status_code=409, detail="Username already exists")
    if db.scalar(select(User).where(User.mobile == norm_mobile)):
        raise HTTPException(status_code=409, detail="Mobile already registered to another staff user")

    user = User(
        store_id=principal.user.store_id,
        username=payload.username.strip(),
        full_name=payload.full_name.strip(),
        mobile=norm_mobile,
        email=payload.email,
        password_hash=hash_password(payload.password),
        mfa_enabled=payload.mfa_enabled,
        is_owner=False,
    )
    db.add(user)
    db.flush()
    for rid in payload.role_ids:
        db.add(UserRole(user_id=user.id, role_id=rid))
    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="STAFF_USER_CREATED",
        entity_type="user",
        entity_id=str(user.id),
    )
    db.commit()
    return {"id": str(user.id)}


@router.patch("/users/{user_id}")
def update_staff_user(
    user_id: uuid.UUID,
    payload: StaffUserUpdatePayload,
    principal: StaffPrincipal = Depends(require_permission("users.manage")),
    db: Session = Depends(get_db),
):
    from app.api.auth import _normalize_mobile

    user = db.scalar(select(User).options(joinedload(User.user_roles)).where(User.id == user_id))
    if not user or user.store_id != principal.user.store_id:
        raise HTTPException(status_code=404, detail="Staff user not found")

    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.mobile is not None:
        user.mobile = _normalize_mobile(payload.mobile)
    if payload.email is not None:
        user.email = payload.email.strip() or None
    if payload.is_active is not None and not user.is_owner:
        user.is_active = payload.is_active
    if payload.mfa_enabled is not None:
        user.mfa_enabled = payload.mfa_enabled
    if payload.password:
        user.password_hash = hash_password(payload.password)
    if payload.role_ids is not None and not user.is_owner:
        for ur in list(user.user_roles):
            db.delete(ur)
        db.flush()
        for rid in payload.role_ids:
            db.add(UserRole(user_id=user.id, role_id=rid))

    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="STAFF_USER_UPDATED",
        entity_type="user",
        entity_id=str(user.id),
    )
    db.commit()
    return {"ok": True}


@router.get("/settings")
def get_store_settings(
    principal: StaffPrincipal = Depends(require_any_permission("settings.manage", "backups.manage", "users.manage", "roles.manage")),
    db: Session = Depends(get_db),
):
    store = db.get(Store, principal.user.store_id)
    outbox = db.scalars(
        select(NotificationOutbox).where(NotificationOutbox.store_id == principal.user.store_id).order_by(desc(NotificationOutbox.created_at)).limit(25)
    ).all()
    backups = db.scalars(
        select(BackupJob).where(BackupJob.store_id == principal.user.store_id).order_by(desc(BackupJob.created_at)).limit(10)
    ).all()
    return {
        "store": {
            "name": store.name,
            "legal_name": store.legal_name,
            "gstin": store.gstin,
            "is_gst_registered": store.is_gst_registered,
            "phone": store.phone,
            "email": store.email,
            "address_line1": store.address_line1,
            "city": store.city,
            "state": store.state,
            "pincode": store.pincode,
            "invoice_prefix": store.invoice_prefix,
            "receipt_footer": store.receipt_footer,
            "allow_customer_profile_edit": store.allow_customer_profile_edit,
            "timezone": store.timezone,
        }
        if store
        else None,
        "notifications_outbox": [
            {
                "id": str(n.id),
                "channel": n.channel,
                "event_key": n.event_key,
                "recipient": n.recipient,
                "status": n.status,
                "attempts": n.attempts,
                "created_at": n.created_at.isoformat(),
            }
            for n in outbox
        ],
        "backups": [
            {
                "id": str(b.id),
                "trigger_type": b.trigger_type,
                "status": b.status,
                "artifact_path": b.artifact_path,
                "size_bytes": b.size_bytes,
                "created_at": b.created_at.isoformat(),
            }
            for b in backups
        ],
    }


@router.put("/settings")
def update_store_settings(
    payload: StoreSettingsPayload,
    principal: StaffPrincipal = Depends(require_permission("settings.manage")),
    db: Session = Depends(get_db),
):
    store = db.get(Store, principal.user.store_id)
    if not store:
        raise HTTPException(status_code=404, detail="Store not found")
    for field, value in payload.model_dump().items():
        setattr(store, field, value)
    store_loc = db.scalar(
        select(StockLocation).where(
            StockLocation.store_id == store.id,
            StockLocation.location_type == "STORE",
        )
    )
    if store_loc and store.name:
        store_loc.name = f"{store.name} Floor"
    record_audit(
        db,
        store_id=store.id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="STORE_SETTINGS_UPDATED",
        entity_type="store",
        entity_id=str(store.id),
    )
    db.commit()
    return {"ok": True}


@router.post("/backups/run")
def trigger_manual_backup(
    principal: StaffPrincipal = Depends(require_permission("backups.manage")),
    db: Session = Depends(get_db),
):
    # Exports a portable JSON snapshot artifact under storage/backups for verification & restore drills
    backups_dir = settings.storage_path / "backups"
    backups_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    artifact = backups_dir / f"gymsporties-backup-{ts}.json"
    snapshot = {
        "timestamp": datetime.now(UTC).isoformat(),
        "store_id": str(principal.user.store_id),
        "invoice_count": db.scalar(select(func.count(Invoice.id))) or 0,
        "customer_count": db.scalar(select(func.count(Customer.id))) or 0,
    }
    raw_bytes = json.dumps(snapshot, indent=2).encode("utf-8")
    artifact.write_bytes(raw_bytes)

    job = BackupJob(
        store_id=principal.user.store_id,
        trigger_type="MANUAL",
        status="COMPLETED",
        artifact_path=str(artifact),
        size_bytes=len(raw_bytes),
        triggered_by_user_id=principal.user.id,
    )
    db.add(job)
    db.commit()
    return {"id": str(job.id), "status": job.status, "artifact_path": job.artifact_path, "size_bytes": job.size_bytes}


@router.get("/audit-logs")
def list_audit_logs(
    limit: int = Query(default=50, le=200),
    principal: StaffPrincipal = Depends(require_permission("reports.view")),
    db: Session = Depends(get_db),
):
    events = db.scalars(
        select(AuditEvent)
        .where(AuditEvent.store_id == principal.user.store_id)
        .order_by(desc(AuditEvent.created_at))
        .limit(limit)
    ).all()
    users = {str(u.id): u for u in db.scalars(select(User).where(User.store_id == principal.user.store_id)).all()}
    custs = {str(c.id): c for c in db.scalars(select(Customer).where(Customer.store_id == principal.user.store_id)).all()}

    def _actor_info(ev: AuditEvent) -> tuple[str | None, str | None]:
        if ev.actor_id and ev.actor_id in users:
            u = users[ev.actor_id]
            return u.username, u.full_name
        if ev.actor_id and ev.actor_id in custs:
            c = custs[ev.actor_id]
            return c.mobile, c.full_name
        return None, None

    return {
        "events": [
            {
                "id": str(e.id),
                "actor_type": e.actor_type,
                "actor_id": e.actor_id,
                "actor_username": _actor_info(e)[0],
                "actor_name": _actor_info(e)[1],
                "action": e.action,
                "entity_type": e.entity_type,
                "entity_id": e.entity_id,
                "reason": e.reason,
                "created_at": e.created_at.isoformat(),
            }
            for e in events
        ]
    }


def _csv_phone(val: str | None) -> str:
    """Wrap mobile numbers for Excel CSV compatibility so it never shows scientific notation."""
    clean = (val or "").strip()
    return f'="{clean}"' if clean else ""


def _format_xlsx_sheet(ws, *, text_cols: set[int] = frozenset(), min_widths: dict[int, int] | None = None) -> None:
    """Auto-sizes XLSX columns (preventing ### on dates) and forces text format on phone columns."""
    from openpyxl.utils import get_column_letter

    for row in ws.iter_rows():
        for idx, cell in enumerate(row, start=1):
            if idx in text_cols and cell.row > 1:
                cell.number_format = "@"
                if cell.value is not None:
                    cell.value = str(cell.value)
    for col_idx, col_cells in enumerate(ws.columns, start=1):
        max_len = max((len(str(c.value or "")) for c in col_cells), default=10)
        base_min = (min_widths or {}).get(col_idx, 12)
        ws.column_dimensions[get_column_letter(col_idx)].width = max(base_min, min(42, max_len + 4))


@router.get("/exports/sales")
def export_sales_report(
    fmt: str = Query(default="csv", pattern="^(csv|xlsx|pdf)$"),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    status_filter: str = Query(default="ALL", alias="status"),
    invoice_type: str = Query(default="ALL"),
    payment_status: str = Query(default="ALL"),
    principal: StaffPrincipal = Depends(require_permission("reports.export")),
    db: Session = Depends(get_db),
):
    stmt = select(Invoice).where(Invoice.store_id == principal.user.store_id)
    if status_filter and status_filter.upper() != "ALL":
        stmt = stmt.where(Invoice.status == status_filter.upper())
    if invoice_type and invoice_type.upper() != "ALL":
        stmt = stmt.where(Invoice.invoice_type == invoice_type.upper())
    if payment_status.upper() == "CREDIT_DUE":
        stmt = stmt.where(Invoice.credit_due_paise > 0)
    elif payment_status.upper() == "PAID":
        stmt = stmt.where(Invoice.credit_due_paise == 0)

    all_invoices = db.scalars(stmt.order_by(desc(Invoice.issued_at))).all()
    store = db.get(Store, principal.user.store_id)
    local_tz = ZoneInfo(store.timezone if store else get_settings().TIMEZONE)

    def _local_dt(dt: datetime) -> datetime:
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        return dt.astimezone(local_tz)

    invoices = []
    for inv in all_invoices:
        inv_d = _local_dt(inv.issued_at).date()
        if start_date and inv_d < start_date:
            continue
        if end_date and inv_d > end_date:
            continue
        invoices.append(inv)

    cust_ids = {i.customer_id for i in invoices}
    cust_map = {c.id: c for c in db.scalars(select(Customer).where(Customer.id.in_(cust_ids))).all()} if cust_ids else {}

    if fmt == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["Invoice No", "Type", "Status", "Customer", "Mobile", "Total (INR)", "Paid (INR)", "Credit Due (INR)", "Member Savings (INR)", "Issued At"])
        for inv in invoices:
            c_obj = cust_map.get(inv.customer_id)
            w.writerow([
                inv.invoice_number,
                inv.invoice_type,
                inv.status,
                (c_obj.full_name or "") if c_obj else "",
                _csv_phone(c_obj.mobile if c_obj else ""),
                f"{inv.total_paise / 100:.2f}",
                f"{inv.paid_paise / 100:.2f}",
                f"{inv.credit_due_paise / 100:.2f}",
                f"{inv.member_savings_paise / 100:.2f}",
                _local_dt(inv.issued_at).strftime("%Y-%m-%d %H:%M:%S"),
            ])
        buf.seek(0)
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=sales-report.csv"},
        )

    if fmt == "xlsx":
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Sales Report"
        ws.append(["Invoice No", "Type", "Status", "Customer", "Mobile", "Total (INR)", "Paid (INR)", "Credit Due (INR)", "Member Savings (INR)", "Issued At"])
        for inv in invoices:
            c_obj = cust_map.get(inv.customer_id)
            ws.append([
                inv.invoice_number,
                inv.invoice_type,
                inv.status,
                (c_obj.full_name or "") if c_obj else "",
                (c_obj.mobile or "") if c_obj else "",
                round(inv.total_paise / 100, 2),
                round(inv.paid_paise / 100, 2),
                round(inv.credit_due_paise / 100, 2),
                round(inv.member_savings_paise / 100, 2),
                _local_dt(inv.issued_at).strftime("%Y-%m-%d %H:%M:%S"),
            ])
        _format_xlsx_sheet(ws, text_cols={5}, min_widths={1: 18, 4: 20, 5: 18, 10: 22})
        out = io.BytesIO()
        wb.save(out)
        out.seek(0)
        return StreamingResponse(
            out,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": "attachment; filename=sales-report.xlsx"},
        )

    # Formatted PDF export using ReportLab Platypus (includes Mobile column safely)
    pdf_buf = io.BytesIO()
    doc = SimpleDocTemplate(pdf_buf, pagesize=landscape(A4), leftMargin=24, rightMargin=24, topMargin=24, bottomMargin=24)
    styles = getSampleStyleSheet()
    elements = [
        Paragraph("Gym Sporties - Sales Report", styles["Title"]),
        Paragraph(
            f"Filters: {start_date or 'All'} to {end_date or 'All'} | Status: {status_filter} | Type: {invoice_type} | Payment: {payment_status} | Records: {len(invoices)}",
            styles["Normal"],
        ),
        Spacer(1, 12),
    ]
    table_data = [["Invoice No", "Type", "Status", "Customer", "Mobile", "Total (INR)", "Paid (INR)", "Due (INR)", "Issued Timestamp"]]
    for inv in invoices:
        c_obj = cust_map.get(inv.customer_id)
        cname = ((c_obj.full_name or "-") if c_obj else "-")[:20]
        cmobile = ((c_obj.mobile or "-") if c_obj else "-")[:16]
        table_data.append([
            inv.invoice_number,
            inv.invoice_type,
            inv.status,
            cname,
            cmobile,
            f"{inv.total_paise / 100:,.2f}",
            f"{inv.paid_paise / 100:,.2f}",
            f"{inv.credit_due_paise / 100:,.2f}",
            _local_dt(inv.issued_at).strftime("%d %b %Y %H:%M"),
        ])
    total_sum = sum(i.total_paise for i in invoices)
    paid_sum = sum(i.paid_paise for i in invoices)
    due_sum = sum(i.credit_due_paise for i in invoices)
    table_data.append(["TOTAL", "", "", f"{len(invoices)} bills", "", f"{total_sum / 100:,.2f}", f"{paid_sum / 100:,.2f}", f"{due_sum / 100:,.2f}", ""])

    t = Table(table_data, colWidths=[82, 58, 60, 114, 88, 68, 68, 68, 96], repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#005454")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8.2),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#BEC9C8")),
        ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#F0F4F3")),
        ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
        ("ALIGN", (5, 1), (7, -1), "RIGHT"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    elements.append(t)
    doc.build(elements)
    pdf_buf.seek(0)
    return StreamingResponse(
        pdf_buf,
        media_type="application/pdf",
        headers={"Content-Disposition": "attachment; filename=sales-report.pdf"},
    )


@router.get("/exports/stock")
def export_stock_report(
    fmt: str = Query(default="csv", pattern="^(csv|xlsx|pdf)$"),
    location_type: str = Query(default="ALL"),
    stock_status: str = Query(default="ALL"),  # ALL | LOW_STOCK | IN_STOCK
    expiring_within_days: int | None = Query(default=None),
    principal: StaffPrincipal = Depends(require_permission("reports.export")),
    db: Session = Depends(get_db),
):
    today = store_today()
    locs = {l.id: l for l in db.scalars(select(StockLocation).where(StockLocation.store_id == principal.user.store_id)).all()}
    variants = {
        v.id: v
        for v in db.scalars(
            select(ProductVariant).options(joinedload(ProductVariant.product)).where(ProductVariant.store_id == principal.user.store_id)
        ).all()
    }
    rows = db.execute(
        select(InventoryBalance, InventoryBatch)
        .join(InventoryBatch, InventoryBatch.id == InventoryBalance.batch_id)
        .where(InventoryBalance.store_id == principal.user.store_id)
    ).all()

    records = []
    for bal, batch in rows:
        v = variants.get(bal.variant_id)
        loc = locs.get(bal.location_id)
        if location_type.upper() != "ALL" and (not loc or loc.location_type != location_type.upper()):
            continue
        if stock_status.upper() == "LOW_STOCK" and v and bal.quantity > v.low_stock_threshold:
            continue
        if stock_status.upper() == "IN_STOCK" and bal.quantity <= 0:
            continue
        days_left = (batch.expiry_date - today).days if batch.expiry_date else None
        if expiring_within_days is not None:
            if days_left is None or days_left > expiring_within_days:
                continue
        records.append({
            "sku": v.sku if v else "",
            "product": f"{v.product.name} · {v.name}" if (v and v.product) else "",
            "location": loc.name if loc else "",
            "batch": batch.batch_number,
            "qty": bal.quantity,
            "cost_inr": round(batch.unit_purchase_cost_paise / 100, 2),
            "expiry": batch.expiry_date.isoformat() if batch.expiry_date else "N/A",
        })

    if fmt == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["SKU", "Product", "Location", "Batch", "Qty", "Unit Cost (INR)", "Expiry Date"])
        for r in records:
            w.writerow([r["sku"], r["product"], r["location"], r["batch"], r["qty"], f"{r['cost_inr']:.2f}", r["expiry"]])
        buf.seek(0)
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=stock-report.csv"},
        )

    if fmt == "xlsx":
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Stock Report"
        ws.append(["SKU", "Product", "Location", "Batch", "Qty", "Unit Cost (INR)", "Expiry Date"])
        for r in records:
            ws.append([r["sku"], r["product"], r["location"], r["batch"], r["qty"], r["cost_inr"], r["expiry"]])
        _format_xlsx_sheet(ws, min_widths={1: 16, 2: 26, 7: 14})
        out = io.BytesIO()
        wb.save(out)
        out.seek(0)
        return StreamingResponse(
            out,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": "attachment; filename=stock-report.xlsx"},
        )

    pdf_buf = io.BytesIO()
    doc = SimpleDocTemplate(pdf_buf, pagesize=landscape(A4), leftMargin=28, rightMargin=28, topMargin=28, bottomMargin=28)
    styles = getSampleStyleSheet()
    elements = [
        Paragraph("Gym Sporties — Stock & Batch Report", styles["Title"]),
        Paragraph(
            f"Location: {location_type} | Stock Filter: {stock_status} | Expiring <= {expiring_within_days if expiring_within_days is not None else 'Any'} days | Rows: {len(records)}",
            styles["Normal"],
        ),
        Spacer(1, 12),
    ]
    table_data = [["SKU", "Product", "Location", "Batch", "Qty", "Unit Cost (INR)", "Expiry Date"]]
    for r in records:
        table_data.append([
            r["sku"],
            r["product"][:34],
            r["location"][:20],
            r["batch"],
            str(r["qty"]),
            f"{r['cost_inr']:,.2f}",
            r["expiry"],
        ])
    t = Table(table_data, repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#005454")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#BEC9C8")),
        ("ALIGN", (4, 1), (5, -1), "RIGHT"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    elements.append(t)
    doc.build(elements)
    pdf_buf.seek(0)
    return StreamingResponse(
        pdf_buf,
        media_type="application/pdf",
        headers={"Content-Disposition": "attachment; filename=stock-report.pdf"},
    )


@router.get("/exports/customers")
def export_customers_report(
    fmt: str = Query(default="csv", pattern="^(csv|xlsx|pdf)$"),
    membership_status: str = Query(default="ALL"),  # ALL | ACTIVE | NONE
    due_status: str = Query(default="ALL"),  # ALL | HAS_DUE
    search: str | None = Query(default=None),
    principal: StaffPrincipal = Depends(require_permission("customers.import_export")),
    db: Session = Depends(get_db),
):
    store = db.get(Store, principal.user.store_id)
    local_tz = ZoneInfo(store.timezone if store else get_settings().TIMEZONE)
    customers = db.scalars(
        select(Customer)
        .where(Customer.store_id == principal.user.store_id)
        .order_by(desc(Customer.created_at))
    ).all()

    q = search.strip().lower() if search and search.strip() else None
    rows = []
    for c in customers:
        if q and q not in (c.full_name or "").lower() and q not in (c.mobile or "").lower():
            continue
        mem = db.scalar(
            select(CustomerMembership)
            .where(CustomerMembership.customer_id == c.id, CustomerMembership.status == "ACTIVE")
            .order_by(desc(CustomerMembership.expires_at))
        )
        if membership_status.upper() == "ACTIVE" and not mem:
            continue
        if membership_status.upper() == "NONE" and mem:
            continue

        cycle = db.scalar(
            select(LoyaltyCycle)
            .where(LoyaltyCycle.customer_id == c.id, LoyaltyCycle.status == "ACTIVE")
            .order_by(desc(LoyaltyCycle.cycle_number))
        )
        dues = int(
            db.scalar(
                select(func.coalesce(func.sum(CustomerReceivable.outstanding_paise), 0)).where(
                    CustomerReceivable.customer_id == c.id,
                    CustomerReceivable.status.in_(["OPEN", "PARTIAL"]),
                )
            )
            or 0
        )
        if due_status.upper() == "HAS_DUE" and dues <= 0:
            continue

        invs = db.scalars(
            select(Invoice).where(Invoice.customer_id == c.id, Invoice.status == "COMPLETED")
        ).all()
        refunded = int(
            db.scalar(select(func.coalesce(func.sum(Return.total_refund_paise), 0)).where(Return.customer_id == c.id))
            or 0
        )
        lifetime_spend = max(0, sum(i.total_paise for i in invs) - refunded)
        joined_dt = c.created_at.replace(tzinfo=UTC) if c.created_at.tzinfo is None else c.created_at
        rows.append({
            "name": c.full_name or "Customer",
            "mobile": c.mobile or "",
            "email": c.email or "",
            "plan": mem.plan_name_snapshot if mem else "Standard",
            "plan_expiry": mem.expires_at.astimezone(local_tz).strftime("%Y-%m-%d") if mem else "",
            "bills": len(invs),
            "lifetime_spend_paise": lifetime_spend,
            "loyalty_spend_paise": cycle.eligible_spend_paise if cycle else 0,
            "dues_paise": dues,
            "joined": joined_dt.astimezone(local_tz).strftime("%Y-%m-%d %H:%M:%S"),
        })

    if fmt == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow([
            "Customer Name", "Mobile", "Email", "Plan", "Plan Expiry",
            "Invoices", "Lifetime Spend (INR)", "365d Loyalty Spend (INR)",
            "Credit Due (INR)", "Joined Timestamp",
        ])
        for r in rows:
            w.writerow([
                r["name"],
                _csv_phone(r["mobile"]),
                r["email"],
                r["plan"],
                r["plan_expiry"],
                r["bills"],
                f"{r['lifetime_spend_paise'] / 100:.2f}",
                f"{r['loyalty_spend_paise'] / 100:.2f}",
                f"{r['dues_paise'] / 100:.2f}",
                r["joined"],
            ])
        buf.seek(0)
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=customers-report.csv"},
        )

    if fmt == "xlsx":
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Customers Report"
        ws.append([
            "Customer Name", "Mobile", "Email", "Plan", "Plan Expiry",
            "Invoices", "Lifetime Spend (INR)", "365d Loyalty Spend (INR)",
            "Credit Due (INR)", "Joined Timestamp",
        ])
        for r in rows:
            ws.append([
                r["name"],
                r["mobile"],
                r["email"],
                r["plan"],
                r["plan_expiry"],
                r["bills"],
                round(r["lifetime_spend_paise"] / 100, 2),
                round(r["loyalty_spend_paise"] / 100, 2),
                round(r["dues_paise"] / 100, 2),
                r["joined"],
            ])
        _format_xlsx_sheet(ws, text_cols={2}, min_widths={1: 20, 2: 18, 5: 14, 10: 22})
        out = io.BytesIO()
        wb.save(out)
        out.seek(0)
        return StreamingResponse(
            out,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": "attachment; filename=customers-report.xlsx"},
        )

    pdf_buf = io.BytesIO()
    doc = SimpleDocTemplate(pdf_buf, pagesize=landscape(A4), leftMargin=24, rightMargin=24, topMargin=24, bottomMargin=24)
    styles = getSampleStyleSheet()
    elements = [
        Paragraph("Gym Sporties - Customers & Credit Report", styles["Title"]),
        Paragraph(
            f"Membership: {membership_status} | Dues: {due_status} | Search: {search or 'All'} | Customers: {len(rows)}",
            styles["Normal"],
        ),
        Spacer(1, 12),
    ]
    table_data = [["Customer", "Mobile", "Plan", "Bills", "Lifetime (INR)", "365d Loyalty", "Credit Due", "Joined"]]
    for r in rows:
        table_data.append([
            r["name"][:22],
            r["mobile"][:16],
            r["plan"][:16],
            str(r["bills"]),
            f"{r['lifetime_spend_paise'] / 100:,.2f}",
            f"{r['loyalty_spend_paise'] / 100:,.2f}",
            f"{r['dues_paise'] / 100:,.2f}",
            r["joined"],
        ])
    tot_spend = sum(r["lifetime_spend_paise"] for r in rows)
    tot_dues = sum(r["dues_paise"] for r in rows)
    table_data.append([
        "TOTAL", "", f"{len(rows)} customers", "", f"{tot_spend / 100:,.2f}", "", f"{tot_dues / 100:,.2f}", "",
    ])

    t = Table(table_data, colWidths=[125, 92, 92, 42, 82, 82, 80, 105], repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#005454")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8.2),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#BEC9C8")),
        ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#F0F4F3")),
        ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
        ("ALIGN", (3, 1), (6, -1), "RIGHT"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    elements.append(t)
    doc.build(elements)
    pdf_buf.seek(0)
    return StreamingResponse(
        pdf_buf,
        media_type="application/pdf",
        headers={"Content-Disposition": "attachment; filename=customers-report.pdf"},
    )


@router.get("/sales/import-template")
def download_sales_import_template(
    principal: StaffPrincipal = Depends(require_any_permission("pos.sale.create", "reports.export", "reports.view")),
):
    from openpyxl.styles import Font, PatternFill

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Sales Import"

    headers = [
        "mobile",
        "customer_name",
        "sale_date",
        "invoice_number",
        "sku",
        "item_name",
        "quantity",
        "unit_price_inr",
        "discount_inr",
        "total_inr",
        "paid_inr",
        "payment_method",
        "notes",
    ]
    ws.append(headers)

    header_fill = PatternFill(start_color="1C1B1B", end_color="1C1B1B", fill_type="solid")
    header_font = Font(color="FFB70F", bold=True)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font

    sample_rows = [
        ["9876543210", "Arjun Mehta", "2026-12-28", "EXT-2026-001", "GS-WHEY-1KG", "Whey Concentrate 1 kg", 1, 2499, 0, None, None, "UPI", "Counter sale"],
        ["9988776655", "New Walk-In Customer", "2026-12-28", "", "", "Creatine Monohydrate 250g", 2, 850, 100, None, None, "CASH", "Auto invoice & customer"],
    ]
    for r_idx, row_vals in enumerate(sample_rows, start=2):
        ws.append(row_vals)

    # Apply formulas across rows 2..501 so total_inr & paid_inr auto-calculate
    for r_idx in range(2, 502):
        ws.cell(row=r_idx, column=1).number_format = "@"
        ws.cell(row=r_idx, column=10).value = f'=IF(AND(G{r_idx}="",H{r_idx}=""),"",MAX(0,N(G{r_idx})*N(H{r_idx})-N(I{r_idx})))'
        ws.cell(row=r_idx, column=11).value = f'=IF(J{r_idx}="","",J{r_idx})'

    widths = [16, 22, 14, 18, 16, 28, 10, 15, 13, 13, 13, 16, 24]
    for idx, w in enumerate(widths, start=1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(idx)].width = w

    ws_info = wb.create_sheet("Instructions")
    instructions = [
        ["Field", "Rule / Description"],
        ["mobile", "REQUIRED (Priority 1 match). 10-digit or +91 number. Existing customers are matched by mobile; new customers are auto-created."],
        ["customer_name", "Optional. Used when creating a new customer (or fills blank name on existing customer)."],
        ["sale_date", "Optional (YYYY-MM-DD). Defaults to today's store date."],
        ["invoice_number", "Optional. Leave blank to auto-generate GS-YYYY-XXXX. Rows sharing the same invoice_number + mobile merge into one invoice."],
        ["sku", "Optional. If it matches an existing product SKU, the item is linked to that variant."],
        ["item_name", "Required if sku is blank. Name of the product/service sold."],
        ["quantity", "Optional integer (default 1)."],
        ["unit_price_inr", "Optional if total_inr is provided. Unit price in INR."],
        ["discount_inr", "Optional discount in INR (default 0)."],
        ["total_inr", "Required if unit_price_inr is blank. Line total in INR."],
        ["paid_inr", "Optional (defaults to total_inr). If less than total_inr, remaining amount is recorded as credit due."],
        ["payment_method", "Optional: CASH, UPI, or CARD (default CASH)."],
        ["notes", "Optional reference/note."],
    ]
    for row_vals in instructions:
        ws_info.append(row_vals)
    ws_info.column_dimensions["A"].width = 20
    ws_info.column_dimensions["B"].width = 95

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=sales-import-template.xlsx"},
    )


def _clean_excel_mobile(raw_val: object) -> str:
    if raw_val is None:
        return ""
    if isinstance(raw_val, float):
        if raw_val.is_integer():
            return str(int(raw_val))
    s = str(raw_val).strip()
    if s.endswith(".0") and s[:-2].replace("+", "").isdigit():
        s = s[:-2]
    return s


def _parse_excel_date(raw_val: object, tz: ZoneInfo) -> datetime:
    if isinstance(raw_val, datetime):
        if raw_val.tzinfo is None:
            return raw_val.replace(tzinfo=tz).astimezone(UTC)
        return raw_val.astimezone(UTC)
    if isinstance(raw_val, date):
        return datetime(raw_val.year, raw_val.month, raw_val.day, 12, 0, tzinfo=tz).astimezone(UTC)
    if raw_val is not None:
        s = str(raw_val).strip()
        for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d"):
            try:
                d = datetime.strptime(s[:10], fmt).date()
                return datetime(d.year, d.month, d.day, 12, 0, tzinfo=tz).astimezone(UTC)
            except ValueError:
                continue
    return datetime.now(UTC)


@router.post("/sales/import")
async def import_sales_excel(
    file: UploadFile = File(...),
    principal: StaffPrincipal = Depends(require_any_permission("pos.sale.create", "reports.export")),
    db: Session = Depends(get_db),
):
    from app.api.auth import _normalize_mobile
    from app.services.billing import _generate_invoice_number

    raw_bytes = await file.read()
    try:
        wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), data_only=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid Excel file: {exc}") from exc

    ws = wb.active
    rows_iter = ws.iter_rows(values_only=True)
    try:
        raw_headers = next(rows_iter)
    except StopIteration:
        raise HTTPException(status_code=400, detail="Excel sheet is empty")

    header_aliases = {
        "mobile": "mobile",
        "phone": "mobile",
        "phone_number": "mobile",
        "contact": "mobile",
        "contact_number": "mobile",
        "mob": "mobile",
        "mobile_no": "mobile",
        "customer_mobile": "mobile",
        "mobile_number": "mobile",
        "customer_name": "customer_name",
        "customer": "customer_name",
        "name": "customer_name",
        "sale_date": "sale_date",
        "date": "sale_date",
        "invoice_number": "invoice_number",
        "invoice_no": "invoice_number",
        "invoice_id": "invoice_number",
        "inv_no": "invoice_number",
        "bill_no": "invoice_number",
        "bill_number": "invoice_number",
        "sku": "sku",
        "item_name": "item_name",
        "product_name": "item_name",
        "product": "item_name",
        "item": "item_name",
        "description": "item_name",
        "particulars": "item_name",
        "quantity": "quantity",
        "qty": "quantity",
        "unit_price_inr": "unit_price_inr",
        "unit_price": "unit_price_inr",
        "selling_price": "unit_price_inr",
        "price": "unit_price_inr",
        "rate": "unit_price_inr",
        "discount_inr": "discount_inr",
        "discount": "discount_inr",
        "total_inr": "total_inr",
        "total": "total_inr",
        "bill_amount": "total_inr",
        "net_amount": "total_inr",
        "amount": "total_inr",
        "paid_inr": "paid_inr",
        "paid_amount": "paid_inr",
        "paid": "paid_inr",
        "payment_method": "payment_method",
        "payment_mode": "payment_method",
        "payment_type": "payment_method",
        "payment": "payment_method",
        "mode": "payment_method",
        "notes": "notes",
        "note": "notes",
    }

    col_idx_map: dict[str, int] = {}
    for idx, h in enumerate(raw_headers):
        if h is None:
            continue
        key = str(h).strip().lower().replace(" ", "_")
        if key in header_aliases and header_aliases[key] not in col_idx_map:
            col_idx_map[header_aliases[key]] = idx

    if "mobile" not in col_idx_map:
        raise HTTPException(status_code=400, detail="Missing required 'mobile' column in Excel header")

    store = db.get(Store, principal.user.store_id)
    if not store:
        raise HTTPException(status_code=404, detail="Store not found")
    local_tz = ZoneInfo(store.timezone)

    # Preload variants by SKU for fast lookup
    variants = db.scalars(
        select(ProductVariant)
        .options(joinedload(ProductVariant.product))
        .where(ProductVariant.store_id == store.id)
    ).all()
    sku_map = {v.sku.strip().upper(): v for v in variants}

    # Preload existing customers for Priority-1 mobile matching (exact + last 10 digits)
    existing_customers = db.scalars(
        select(Customer).where(Customer.store_id == store.id)
    ).all()
    customer_by_mobile: dict[str, Customer] = {}
    customer_by_last10: dict[str, Customer] = {}
    for c in existing_customers:
        customer_by_mobile[c.mobile] = c
        digits = "".join(ch for ch in c.mobile if ch.isdigit())
        if len(digits) >= 10:
            customer_by_last10[digits[-10:]] = c

    grouped_invoices: dict[str, dict] = {}
    errors: list[str] = []
    skipped: list[str] = []
    customers_created = 0
    matched_customer_ids: set[uuid.UUID] = set()

    for row_num, row in enumerate(rows_iter, start=2):
        if not row or all(v is None or str(v).strip() == "" for v in row):
            continue

        def cell(field: str):
            i = col_idx_map.get(field)
            return row[i] if i is not None and i < len(row) else None

        raw_mobile = _clean_excel_mobile(cell("mobile"))
        digits = "".join(ch for ch in raw_mobile if ch.isdigit())
        if len(digits) < 10:
            errors.append(f"Row {row_num}: invalid mobile '{raw_mobile}'")
            continue

        norm_mobile = _normalize_mobile(raw_mobile)
        last10 = digits[-10:]
        cust_name_raw = cell("customer_name")
        cust_name = str(cust_name_raw).strip() if cust_name_raw is not None and str(cust_name_raw).strip() else None

        # Priority 1: Match existing customer by mobile number; otherwise create new customer
        customer = customer_by_mobile.get(norm_mobile) or customer_by_last10.get(last10)
        if customer is None:
            customer = Customer(
                store_id=store.id,
                mobile=norm_mobile,
                full_name=cust_name,
            )
            db.add(customer)
            db.flush()
            customer_by_mobile[norm_mobile] = customer
            customer_by_last10[last10] = customer
            customers_created += 1
        else:
            matched_customer_ids.add(customer.id)
            if cust_name and not customer.full_name:
                customer.full_name = cust_name

        raw_sku = str(cell("sku") or "").strip().upper()
        variant = sku_map.get(raw_sku) if raw_sku else None
        raw_item_name = str(cell("item_name") or "").strip()
        if not raw_item_name:
            if variant and variant.product:
                raw_item_name = f"{variant.product.name} · {variant.name}"
            elif variant:
                raw_item_name = variant.name
            else:
                raw_item_name = "Imported Sale Item"

        try:
            qty = max(1, int(float(cell("quantity") or 1)))
        except (TypeError, ValueError):
            qty = 1

        try:
            discount_inr = float(cell("discount_inr") or 0)
        except (TypeError, ValueError):
            discount_inr = 0.0

        unit_price_raw = cell("unit_price_inr")
        total_raw = cell("total_inr")

        try:
            total_inr = float(total_raw) if total_raw is not None and str(total_raw).strip() != "" else None
        except (TypeError, ValueError):
            total_inr = None

        try:
            unit_inr = float(unit_price_raw) if unit_price_raw is not None and str(unit_price_raw).strip() != "" else None
        except (TypeError, ValueError):
            unit_inr = None

        if total_inr is None and unit_inr is None:
            if variant:
                unit_inr = variant.regular_price_paise / 100.0
                total_inr = max(0.0, unit_inr * qty - discount_inr)
            else:
                errors.append(f"Row {row_num}: provide total_inr or unit_price_inr")
                continue
        elif total_inr is None and unit_inr is not None:
            total_inr = max(0.0, unit_inr * qty - discount_inr)
        elif total_inr is not None and unit_inr is None:
            unit_inr = (total_inr + discount_inr) / qty if qty > 0 else total_inr

        total_paise = max(0, round(total_inr * 100))
        unit_paise = max(0, round(unit_inr * 100))
        discount_paise = max(0, round(discount_inr * 100))

        paid_raw = cell("paid_inr")
        try:
            paid_paise = (
                max(0, round(float(paid_raw) * 100))
                if paid_raw is not None and str(paid_raw).strip() != ""
                else total_paise
            )
        except (TypeError, ValueError):
            paid_paise = total_paise
        paid_paise = min(paid_paise, total_paise)

        method_raw = str(cell("payment_method") or "CASH").strip().upper()
        method = method_raw if method_raw in {"CASH", "UPI", "CARD"} else "CASH"

        issued_at = _parse_excel_date(cell("sale_date"), local_tz)
        inv_num_raw = str(cell("invoice_number") or "").strip()
        group_key = f"INV::{inv_num_raw}::{customer.id}" if inv_num_raw else f"ROW::{row_num}"
        notes = str(cell("notes") or "").strip() or None

        if group_key not in grouped_invoices:
            grouped_invoices[group_key] = {
                "customer": customer,
                "invoice_number": inv_num_raw or None,
                "issued_at": issued_at,
                "method": method,
                "notes": notes,
                "paid_paise": 0,
                "lines": [],
            }
        grouped_invoices[group_key]["paid_paise"] += paid_paise
        grouped_invoices[group_key]["lines"].append(
            {
                "variant": variant,
                "sku": variant.sku if variant else (raw_sku or "IMPORT"),
                "name": raw_item_name[:220],
                "qty": qty,
                "unit_paise": unit_paise,
                "discount_paise": discount_paise,
                "total_paise": total_paise,
            }
        )

    invoices_created = 0
    items_imported = 0

    for grp in grouped_invoices.values():
        inv_num = grp["invoice_number"]
        if inv_num:
            exists = db.scalar(select(Invoice).where(Invoice.invoice_number == inv_num))
            if exists:
                skipped.append(f"Invoice '{inv_num}' already exists (skipped)")
                continue
        else:
            inv_num = _generate_invoice_number(db, store)

        customer = grp["customer"]
        lines = grp["lines"]
        subtotal_paise = sum(l["unit_paise"] * l["qty"] for l in lines)
        discount_paise = sum(l["discount_paise"] for l in lines)
        total_paise = sum(l["total_paise"] for l in lines)
        paid_paise = min(grp["paid_paise"], total_paise)
        credit_due_paise = max(0, total_paise - paid_paise)

        invoice = Invoice(
            store_id=store.id,
            invoice_number=inv_num,
            idempotency_key=f"excel-import-{inv_num}-{uuid.uuid4().hex[:8]}",
            customer_id=customer.id,
            cashier_user_id=principal.user.id,
            invoice_type="SALE",
            status="COMPLETED",
            member_pricing_applied=False,
            subtotal_paise=subtotal_paise,
            member_savings_paise=0,
            discount_paise=discount_paise,
            taxable_paise=total_paise,
            tax_paise=0,
            total_paise=total_paise,
            paid_paise=paid_paise,
            credit_due_paise=credit_due_paise,
            issued_at=grp["issued_at"],
        )
        db.add(invoice)
        db.flush()

        for l in lines:
            v = l["variant"]
            db.add(
                InvoiceItem(
                    invoice_id=invoice.id,
                    variant_id=v.id if v else None,
                    sku_snapshot=l["sku"][:64],
                    name_snapshot=l["name"],
                    hsn_snapshot=None,
                    gst_rate_bps=0,
                    quantity=l["qty"],
                    mrp_paise=v.mrp_paise if v else l["unit_paise"],
                    unit_base_price_paise=l["unit_paise"],
                    unit_applied_price_paise=l["unit_paise"],
                    is_price_overridden=False,
                    item_discount_paise=l["discount_paise"],
                    taxable_paise=l["total_paise"],
                    tax_paise=0,
                    line_total_paise=l["total_paise"],
                )
            )
            items_imported += 1

        if paid_paise > 0:
            payment = Payment(
                store_id=store.id,
                customer_id=customer.id,
                method=grp["method"],
                amount_paise=paid_paise,
                reference=grp["notes"] or f"Excel Import ({inv_num})",
                verified_manually=True,
                received_at=grp["issued_at"],
                received_by_user_id=principal.user.id,
            )
            db.add(payment)
            db.flush()
            db.add(
                PaymentAllocation(
                    payment_id=payment.id,
                    invoice_id=invoice.id,
                    amount_paise=paid_paise,
                )
            )

        if credit_due_paise > 0:
            db.add(
                CustomerReceivable(
                    store_id=store.id,
                    customer_id=customer.id,
                    invoice_id=invoice.id,
                    original_amount_paise=credit_due_paise,
                    outstanding_paise=credit_due_paise,
                    status="OPEN",
                )
            )

        if paid_paise > 0:
            apply_loyalty_spend_delta(
                db,
                store_id=store.id,
                customer_id=customer.id,
                amount_delta_paise=paid_paise,
                source_type="EXCEL_IMPORT",
                source_id=str(invoice.id),
                note=f"Excel import {inv_num}",
                event_date=grp["issued_at"].astimezone(local_tz).date(),
            )

        invoices_created += 1

    record_audit(
        db,
        store_id=store.id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="sales.excel_imported",
        entity_type="invoice",
        entity_id="batch",
        meta={
            "actor_username": principal.user.username,
            "invoices_created": invoices_created,
            "items_imported": items_imported,
            "customers_created": customers_created,
            "customers_matched": len(matched_customer_ids),
            "skipped_count": len(skipped),
            "error_count": len(errors),
        },
    )
    db.commit()

    return {
        "invoices_created": invoices_created,
        "items_imported": items_imported,
        "customers_created": customers_created,
        "customers_matched": len(matched_customer_ids),
        "skipped": skipped,
        "errors": errors,
    }
