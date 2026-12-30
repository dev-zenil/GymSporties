import io
from datetime import UTC, date, datetime
import secrets
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.security import create_qr_token, hash_token
from app.models.catalogue import Product, ProductVariant
from app.models.core import OtpChallenge, Store
from app.models.customer import (
    CartItem,
    CustomerAddress,
    CustomerCart,
    CustomerConsent,
    CustomerMobileChangeEvent,
    Wishlist,
    WishlistItem,
)
from app.models.loyalty import (
    CustomerReward,
    LoyaltyCycle,
    Milestone,
    RewardClaim,
    RewardDefinition,
)
from app.models.membership import CustomerMembership, MembershipPlan, MembershipTransaction
from app.models.ops import NotificationOutbox
from app.models.sales import CustomerReceivable, Invoice, Return, StoreCreditEntry
from app.api.catalogue import _variant_store_stock_map
from app.services.audit import record_audit
from app.services.auth_deps import CustomerPrincipal, get_customer_principal
from app.services.loyalty import get_active_rule_version, store_today
from app.services.membership import get_active_customer_membership

router = APIRouter(tags=["customer-portal"])


class ProfileUpdatePayload(BaseModel):
    full_name: str | None = None
    email: str | None = None
    date_of_birth: date | None = None
    height_cm: float | None = None
    weight_kg: float | None = None
    whatsapp_opt_in: bool | None = None
    address: dict | None = None


class MobileChangeConfirmPayload(BaseModel):
    new_mobile: str
    otp_code: str


class CartPutPayload(BaseModel):
    items: list[dict]  # [{variant_id, quantity}]


@router.get("/api/me/profile")
def get_my_profile(
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    c = principal.customer
    store = db.get(Store, c.store_id)
    addresses = db.scalars(select(CustomerAddress).where(CustomerAddress.customer_id == c.id)).all()
    wa_consent = db.scalar(
        select(CustomerConsent).where(CustomerConsent.customer_id == c.id, CustomerConsent.channel == "WHATSAPP")
    )
    store_credit = db.scalar(
        select(func.coalesce(func.sum(StoreCreditEntry.amount_delta_paise), 0)).where(
            StoreCreditEntry.customer_id == c.id
        )
    ) or 0
    outstanding_dues = db.scalar(
        select(func.coalesce(func.sum(CustomerReceivable.outstanding_paise), 0)).where(
            CustomerReceivable.customer_id == c.id,
            CustomerReceivable.status.in_(["OPEN", "PARTIAL"]),
        )
    ) or 0
    return {
        "id": str(c.id),
        "mobile": c.mobile,
        "full_name": c.full_name,
        "email": c.email,
        "date_of_birth": c.date_of_birth.isoformat() if c.date_of_birth else None,
        "height_cm": float(c.height_cm) if c.height_cm is not None else None,
        "weight_kg": float(c.weight_kg) if c.weight_kg is not None else None,
        "whatsapp_opt_in": bool(wa_consent and wa_consent.is_opted_in and wa_consent.revoked_at is None),
        "allow_profile_edit": bool(store and store.allow_customer_profile_edit),
        "store_credit_paise": int(store_credit),
        "outstanding_dues_paise": int(outstanding_dues),
        "addresses": [
            {
                "id": str(a.id),
                "label": a.label,
                "line1": a.line1,
                "line2": a.line2,
                "city": a.city,
                "state": a.state,
                "pincode": a.pincode,
                "is_default": a.is_default,
            }
            for a in addresses
        ],
    }


@router.patch("/api/me/profile")
def update_my_profile(
    payload: ProfileUpdatePayload,
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    c = principal.customer
    store = db.get(Store, c.store_id)
    if not (store and store.allow_customer_profile_edit):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Profile editing is currently disabled by the store.",
        )
    if payload.full_name is not None:
        c.full_name = payload.full_name.strip()
    if payload.email is not None:
        c.email = payload.email.strip() or None
    if payload.date_of_birth is not None:
        c.date_of_birth = payload.date_of_birth
    if payload.height_cm is not None:
        c.height_cm = payload.height_cm
    if payload.weight_kg is not None:
        c.weight_kg = payload.weight_kg

    if payload.whatsapp_opt_in is not None:
        consent = db.scalar(
            select(CustomerConsent).where(CustomerConsent.customer_id == c.id, CustomerConsent.channel == "WHATSAPP")
        )
        now = datetime.now(UTC)
        if not consent:
            consent = CustomerConsent(customer_id=c.id, channel="WHATSAPP")
            db.add(consent)
        consent.is_opted_in = payload.whatsapp_opt_in
        if payload.whatsapp_opt_in:
            consent.consented_at = now
            consent.revoked_at = None
        else:
            consent.revoked_at = now

    if payload.address:
        addr = db.scalar(
            select(CustomerAddress).where(CustomerAddress.customer_id == c.id, CustomerAddress.is_default.is_(True))
        )
        if not addr:
            addr = CustomerAddress(customer_id=c.id, is_default=True)
            db.add(addr)
        addr.label = payload.address.get("label", "Home")
        addr.line1 = payload.address.get("line1", "")
        addr.line2 = payload.address.get("line2")
        addr.city = payload.address.get("city", "")
        addr.state = payload.address.get("state", "")
        addr.pincode = payload.address.get("pincode", "")

    record_audit(
        db,
        store_id=c.store_id,
        actor_type="CUSTOMER",
        actor_id=str(c.id),
        action="CUSTOMER_PROFILE_UPDATE",
        entity_type="customer",
        entity_id=str(c.id),
    )
    db.commit()
    return {"ok": True}


@router.post("/api/me/mobile/confirm-change")
def confirm_mobile_change(
    payload: MobileChangeConfirmPayload,
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    from app.api.auth import _normalize_mobile

    store = db.get(Store, principal.customer.store_id)
    if not (store and store.allow_customer_profile_edit):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Profile editing is currently disabled by the store.",
        )

    new_mobile = _normalize_mobile(payload.new_mobile)
    now = datetime.now(UTC)
    challenge = db.scalar(
        select(OtpChallenge)
        .where(
            OtpChallenge.mobile == new_mobile,
            OtpChallenge.purpose == "MOBILE_CHANGE",
            OtpChallenge.consumed_at.is_(None),
            OtpChallenge.expires_at > now,
        )
        .order_by(desc(OtpChallenge.created_at))
    )
    if not challenge or challenge.code_hash != hash_token(f"{new_mobile}:MOBILE_CHANGE:{payload.otp_code.strip()}"):
        raise HTTPException(status_code=400, detail="Invalid or expired OTP for new mobile number")

    challenge.consumed_at = now
    old_mobile = principal.customer.mobile
    principal.customer.mobile = new_mobile
    db.add(
        CustomerMobileChangeEvent(
            customer_id=principal.customer.id,
            old_mobile=old_mobile,
            new_mobile=new_mobile,
            changed_by_actor_type="CUSTOMER",
            changed_by_actor_id=str(principal.customer.id),
        )
    )
    record_audit(
        db,
        store_id=principal.customer.store_id,
        actor_type="CUSTOMER",
        actor_id=str(principal.customer.id),
        action="CUSTOMER_MOBILE_CHANGED",
        entity_type="customer",
        entity_id=str(principal.customer.id),
        meta={"old_mobile": old_mobile, "new_mobile": new_mobile},
    )
    db.commit()
    return {"ok": True, "mobile": new_mobile}


@router.get("/api/me/cart")
def get_my_cart(
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    c = principal.customer
    is_member = get_active_customer_membership(db, c.id) is not None
    cart = db.scalar(select(CustomerCart).where(CustomerCart.customer_id == c.id))
    if not cart:
        return {"items": [], "subtotal_paise": 0, "is_active_member": is_member}

    items = db.scalars(select(CartItem).where(CartItem.cart_id == cart.id)).all()
    variant_ids = [i.variant_id for i in items]
    stock_map = _variant_store_stock_map(db, variant_ids)

    out_items = []
    subtotal_paise = 0
    for ci in items:
        v = db.get(ProductVariant, ci.variant_id)
        if not v:
            continue
        p = db.get(Product, v.product_id)
        price = v.member_price_paise if is_member else v.regular_price_paise
        line_total = price * ci.quantity
        subtotal_paise += line_total
        out_items.append(
            {
                "variant_id": str(v.id),
                "sku": v.sku,
                "product_name": p.name if p else v.name,
                "variant_name": v.name,
                "quantity": ci.quantity,
                "unit_price_paise": price,
                "regular_price_paise": v.regular_price_paise,
                "member_price_paise": v.member_price_paise,
                "line_total_paise": line_total,
                "store_stock": stock_map.get(v.id, 0),
                "image_url": p.image.url if (p and p.image) else None,
            }
        )
    return {"cart_id": str(cart.id), "items": out_items, "subtotal_paise": subtotal_paise, "is_active_member": is_member}


@router.put("/api/me/cart")
def update_my_cart(
    payload: CartPutPayload,
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    c = principal.customer
    cart = db.scalar(select(CustomerCart).where(CustomerCart.customer_id == c.id))
    if not cart:
        cart = CustomerCart(customer_id=c.id)
        db.add(cart)
        db.flush()

    existing_items = db.scalars(select(CartItem).where(CartItem.cart_id == cart.id)).all()
    for ei in existing_items:
        db.delete(ei)
    db.flush()

    variant_ids = [uuid.UUID(item["variant_id"]) for item in payload.items if int(item.get("quantity", 0)) > 0]
    stock_map = _variant_store_stock_map(db, variant_ids)

    for item in payload.items:
        qty = int(item.get("quantity", 0))
        if qty <= 0:
            continue
        vid = uuid.UUID(item["variant_id"])
        v = db.get(ProductVariant, vid)
        if not v or not v.is_active:
            raise HTTPException(status_code=404, detail=f"Variant {vid} not found")
        if stock_map.get(vid, 0) <= 0:
            raise HTTPException(status_code=400, detail=f"{v.name} is out of stock. Add to wishlist instead.")
        db.add(CartItem(cart_id=cart.id, variant_id=vid, quantity=qty))

    db.commit()
    return get_my_cart(principal=principal, db=db)


@router.post("/api/me/cart/qr")
def create_my_cart_qr(
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    cart = db.scalar(select(CustomerCart).where(CustomerCart.customer_id == principal.customer.id))
    token = create_qr_token(
        customer_id=str(principal.customer.id),
        cart_id=str(cart.id) if cart else None,
        ttl_minutes=15,
    )
    return {"qr_token": token, "expires_in_seconds": 900}


@router.get("/api/me/wishlist")
def get_my_wishlist(
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    wl = db.scalar(select(Wishlist).where(Wishlist.customer_id == principal.customer.id))
    if not wl:
        return {"items": []}
    items = db.scalars(select(WishlistItem).where(WishlistItem.wishlist_id == wl.id)).all()
    stock_map = _variant_store_stock_map(db, [i.variant_id for i in items])
    result = []
    for wi in items:
        v = db.get(ProductVariant, wi.variant_id)
        if not v:
            continue
        p = db.get(Product, v.product_id)
        result.append(
            {
                "variant_id": str(v.id),
                "sku": v.sku,
                "product_name": p.name if p else v.name,
                "slug": p.slug if p else None,
                "variant_name": v.name,
                "regular_price_paise": v.regular_price_paise,
                "member_price_paise": v.member_price_paise,
                "store_stock": stock_map.get(v.id, 0),
                "estimated_restock_date": v.estimated_restock_date.isoformat() if v.estimated_restock_date else None,
            }
        )
    return {"items": result}


@router.post("/api/me/wishlist/{variant_id}")
def add_to_wishlist(
    variant_id: uuid.UUID,
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    v = db.get(ProductVariant, variant_id)
    if not v or not v.is_active:
        raise HTTPException(status_code=404, detail="Variant not found")
    # PRD Section 4.2 & T19: Wishlist is out-of-stock ONLY
    stock = _variant_store_stock_map(db, [variant_id]).get(variant_id, 0)
    if stock > 0:
        raise HTTPException(status_code=400, detail="Only out-of-stock items can be added to the wishlist")

    wl = db.scalar(select(Wishlist).where(Wishlist.customer_id == principal.customer.id))
    if not wl:
        wl = Wishlist(customer_id=principal.customer.id)
        db.add(wl)
        db.flush()

    exists = db.scalar(
        select(WishlistItem).where(WishlistItem.wishlist_id == wl.id, WishlistItem.variant_id == variant_id)
    )
    if not exists:
        db.add(WishlistItem(wishlist_id=wl.id, variant_id=variant_id))
        db.commit()
    return {"ok": True}


@router.delete("/api/me/wishlist/{variant_id}")
def remove_from_wishlist(
    variant_id: uuid.UUID,
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    wl = db.scalar(select(Wishlist).where(Wishlist.customer_id == principal.customer.id))
    if wl:
        item = db.scalar(
            select(WishlistItem).where(WishlistItem.wishlist_id == wl.id, WishlistItem.variant_id == variant_id)
        )
        if item:
            db.delete(item)
            db.commit()
    return {"ok": True}


@router.get("/api/me/membership")
def get_my_membership(
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    c = principal.customer
    active = get_active_customer_membership(db, c.id)
    history = db.scalars(
        select(CustomerMembership)
        .where(CustomerMembership.customer_id == c.id)
        .order_by(desc(CustomerMembership.starts_at))
    ).all()
    total_saved = db.scalar(
        select(func.coalesce(func.sum(Invoice.member_savings_paise), 0)).where(
            Invoice.customer_id == c.id,
            Invoice.status == "COMPLETED",
        )
    ) or 0

    active_payload = None
    if active:
        plan = db.scalar(
            select(MembershipPlan).options(joinedload(MembershipPlan.benefits)).where(MembershipPlan.id == active.plan_id)
        )
        active_payload = {
            "id": str(active.id),
            "plan_name": active.plan_name_snapshot,
            "starts_at": active.starts_at.isoformat(),
            "expires_at": active.expires_at.isoformat(),
            "price_paid_paise": active.price_paid_paise,
            "benefits": [{"title": b.title, "description": b.description} for b in (plan.benefits if plan else [])],
        }

    return {
        "active_membership": active_payload,
        "total_member_savings_paise": int(total_saved),
        "history": [
            {
                "id": str(m.id),
                "plan_name": m.plan_name_snapshot,
                "status": m.status,
                "price_paid_paise": m.price_paid_paise,
                "starts_at": m.starts_at.isoformat(),
                "expires_at": m.expires_at.isoformat(),
            }
            for m in history
        ],
    }


@router.get("/api/me/loyalty")
def get_my_loyalty(
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    c = principal.customer
    today = store_today()
    cycles = db.scalars(
        select(LoyaltyCycle)
        .where(LoyaltyCycle.customer_id == c.id)
        .order_by(desc(LoyaltyCycle.cycle_number))
    ).all()

    active_cycle = next((cy for cy in cycles if cy.status == "ACTIVE" and cy.end_date >= today), None)
    rule_ver = None
    if active_cycle:
        rule_ver_id = active_cycle.rule_version_id
    else:
        rv = get_active_rule_version(db, c.store_id, today)
        rule_ver_id = rv.id if rv else None

    milestones_out = []
    next_milestone = None
    if rule_ver_id:
        milestones = db.scalars(
            select(Milestone)
            .options(joinedload(Milestone.rewards))
            .where(Milestone.rule_version_id == rule_ver_id)
            .order_by(Milestone.threshold_paise.asc())
        ).unique().all()

        cr_map = {}
        if active_cycle:
            crs = db.scalars(select(CustomerReward).where(CustomerReward.cycle_id == active_cycle.id)).all()
            cr_map = {cr.reward_definition_id: cr for cr in crs}

        spend = active_cycle.eligible_spend_paise if active_cycle else 0
        for m in milestones:
            unlocked = spend >= m.threshold_paise
            if not unlocked and next_milestone is None:
                next_milestone = {
                    "title": m.title,
                    "threshold_paise": m.threshold_paise,
                    "remaining_paise": m.threshold_paise - spend,
                }
            rewards_list = []
            for r in m.rewards:
                if not r.is_active:
                    continue
                cr = cr_map.get(r.id)
                rewards_list.append(
                    {
                        "reward_definition_id": str(r.id),
                        "customer_reward_id": str(cr.id) if cr else None,
                        "title": r.title,
                        "description": r.description,
                        "reward_type": r.reward_type,
                        "status": cr.status if cr else "LOCKED",
                        "expires_at": cr.expires_at.isoformat() if (cr and cr.expires_at) else None,
                    }
                )
            milestones_out.append(
                {
                    "id": str(m.id),
                    "title": m.title,
                    "threshold_paise": m.threshold_paise,
                    "unlocked": unlocked,
                    "rewards": rewards_list,
                }
            )

    return {
        "has_started_cycle": active_cycle is not None,
        "active_cycle": (
            {
                "id": str(active_cycle.id),
                "cycle_number": active_cycle.cycle_number,
                "start_date": active_cycle.start_date.isoformat(),
                "end_date": active_cycle.end_date.isoformat(),
                "days_remaining": max(0, (active_cycle.end_date - today).days + 1),
                "eligible_spend_paise": active_cycle.eligible_spend_paise,
            }
            if active_cycle
            else None
        ),
        "next_milestone": next_milestone,
        "milestones": milestones_out,
        "prior_cycles": [
            {
                "id": str(cy.id),
                "cycle_number": cy.cycle_number,
                "start_date": cy.start_date.isoformat(),
                "end_date": cy.end_date.isoformat(),
                "eligible_spend_paise": cy.eligible_spend_paise,
                "status": cy.status,
            }
            for cy in cycles
            if not active_cycle or cy.id != active_cycle.id
        ],
    }


@router.post("/api/me/rewards/{customer_reward_id}/request")
def request_reward_redemption(
    customer_reward_id: uuid.UUID,
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    cr = db.get(CustomerReward, customer_reward_id)
    if not cr or cr.customer_id != principal.customer.id:
        raise HTTPException(status_code=404, detail="Reward not found")
    if cr.status == "CLAIMED":
        raise HTTPException(status_code=400, detail="Reward already claimed")
    if cr.status != "UNLOCKED":
        raise HTTPException(status_code=400, detail=f"Reward is not eligible for request (status: {cr.status})")
    if cr.expires_at and cr.expires_at < datetime.now(UTC):
        cr.status = "EXPIRED"
        db.commit()
        raise HTTPException(status_code=400, detail="Reward has expired")

    claim_code = f"GS-RW-{secrets.token_hex(3).upper()}"
    claim = RewardClaim(
        customer_reward_id=cr.id,
        customer_id=principal.customer.id,
        claim_code=claim_code,
        status="PENDING_POS",
    )
    cr.status = "REQUESTED"
    db.add(claim)
    db.commit()
    return {"claim_id": str(claim.id), "claim_code": claim.claim_code, "status": claim.status}


@router.get("/api/me/invoices")
def get_my_invoices(
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    invoices = db.scalars(
        select(Invoice)
        .options(joinedload(Invoice.items))
        .where(Invoice.customer_id == principal.customer.id)
        .order_by(desc(Invoice.issued_at))
    ).unique().all()
    returns = db.scalars(
        select(Return).where(Return.customer_id == principal.customer.id).order_by(desc(Return.created_at))
    ).all()
    return {
        "invoices": [
            {
                "id": str(inv.id),
                "invoice_number": inv.invoice_number,
                "status": inv.status,
                "issued_at": inv.issued_at.isoformat(),
                "total_paise": inv.total_paise,
                "paid_paise": inv.paid_paise,
                "credit_due_paise": inv.credit_due_paise,
                "member_savings_paise": inv.member_savings_paise,
                "items": [
                    {
                        "name": it.name_snapshot,
                        "sku": it.sku_snapshot,
                        "quantity": it.quantity,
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
    }


@router.get("/api/me/invoices/{invoice_id}")
def get_my_invoice_detail(
    invoice_id: uuid.UUID,
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    inv = db.scalar(
        select(Invoice).options(joinedload(Invoice.items)).where(Invoice.id == invoice_id)
    )
    # PRD T21: Customer opens another customer's invoice -> Forbidden
    if not inv or inv.customer_id != principal.customer.id:
        raise HTTPException(status_code=403, detail="Not authorized to access this invoice")
    return {
        "id": str(inv.id),
        "invoice_number": inv.invoice_number,
        "status": inv.status,
        "issued_at": inv.issued_at.isoformat(),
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
                "quantity": it.quantity,
                "unit_price_paise": it.unit_applied_price_paise,
                "line_total_paise": it.line_total_paise,
            }
            for it in inv.items
        ],
    }


@router.get("/api/me/invoices/{invoice_id}/download")
def download_my_invoice_pdf(
    invoice_id: uuid.UUID,
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    from app.models.core import Store
    from app.services.invoice_pdf import build_invoice_pdf_bytes

    inv = db.scalar(select(Invoice).options(joinedload(Invoice.items)).where(Invoice.id == invoice_id))
    if not inv or inv.customer_id != principal.customer.id:
        raise HTTPException(status_code=403, detail="Not authorized to access this invoice")

    store = db.get(Store, inv.store_id)
    buf = build_invoice_pdf_bytes(inv, store, principal.customer)
    return StreamingResponse(
        buf,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={inv.invoice_number}.pdf"},
    )


@router.get("/api/me/notifications")
def get_my_notifications(
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    notifs = db.scalars(
        select(NotificationOutbox)
        .where(NotificationOutbox.customer_id == principal.customer.id)
        .order_by(desc(NotificationOutbox.created_at))
        .limit(50)
    ).all()
    return {
        "notifications": [
            {
                "id": str(n.id),
                "channel": n.channel,
                "event_key": n.event_key,
                "status": n.status,
                "payload": n.payload_json,
                "created_at": n.created_at.isoformat(),
            }
            for n in notifs
        ]
    }


@router.post("/api/me/account/deletion-request")
def request_account_deletion(
    principal: CustomerPrincipal = Depends(get_customer_principal),
    db: Session = Depends(get_db),
):
    now = datetime.now(UTC)
    c = principal.customer
    c.is_active = False
    c.deactivated_at = now
    c.deletion_requested_at = now
    record_audit(
        db,
        store_id=c.store_id,
        actor_type="CUSTOMER",
        actor_id=str(c.id),
        action="CUSTOMER_DELETION_REQUESTED",
        entity_type="customer",
        entity_id=str(c.id),
    )
    db.commit()
    return {"ok": True, "message": "Account deactivated and deletion request recorded."}
