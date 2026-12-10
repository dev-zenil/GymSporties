from dataclasses import dataclass
from datetime import UTC, date, datetime
import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.catalogue import Product, ProductVariant
from app.models.core import Store
from app.models.customer import CartItem, Customer, CustomerCart
from app.models.membership import (
    Coupon,
    CouponRedemption,
    CustomerMembership,
    MembershipPlan,
    MembershipTransaction,
)
from app.models.sales import (
    CustomerReceivable,
    Invoice,
    InvoiceItem,
    InvoiceItemBatchAllocation,
    Payment,
    PaymentAllocation,
    RegisterShift,
    StoreCreditEntry,
)
from app.services.audit import record_audit
from app.services.fefo import allocate_fefo_store_stock
from app.services.loyalty import apply_loyalty_spend_delta, store_today
from app.services.membership import compute_membership_expiry, get_active_customer_membership
from app.services.notifications import queue_customer_notification


@dataclass
class SaleLineInput:
    variant_id: uuid.UUID | None = None
    membership_plan_id: uuid.UUID | None = None
    membership_action: str = "SELL"  # SELL | RENEW | UPGRADE
    quantity: int = 1
    override_price_paise: int | None = None
    item_discount_paise: int = 0


@dataclass
class PaymentInput:
    method: str  # CASH | UPI | CARD | STORE_CREDIT
    amount_paise: int
    reference: str | None = None


def _generate_invoice_number(db: Session, store: Store) -> str:
    seq = store.next_invoice_seq
    store.next_invoice_seq += 1
    year = store_today(store.timezone).year
    return f"{store.invoice_prefix}-{year}-{seq:04d}"


def _split_tax_from_gross(gross_paise: int, gst_rate_bps: int, is_tax_inclusive: bool) -> tuple[int, int, int]:
    """
    Returns (taxable_paise, tax_paise, total_paise).
    """
    if gst_rate_bps <= 0:
        return gross_paise, 0, gross_paise
    if is_tax_inclusive:
        taxable = round((gross_paise * 10000) / (10000 + gst_rate_bps))
        tax = gross_paise - taxable
        return taxable, tax, gross_paise
    tax = round((gross_paise * gst_rate_bps) / 10000)
    return gross_paise, tax, gross_paise + tax


def finalize_pos_invoice(
    db: Session,
    *,
    store_id: uuid.UUID,
    customer_id: uuid.UUID,
    cashier_user_id: uuid.UUID,
    cashier_permissions: set[str],
    lines: list[SaleLineInput],
    payments: list[PaymentInput],
    idempotency_key: str,
    bill_discount_paise: int = 0,
    coupon_code: str | None = None,
    credit_due_date: date | None = None,
    invoice_type: str = "SALE",
    clear_cart_purchased: bool = True,
    issued_at: datetime | None = None,
) -> Invoice:
    if not lines:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Bill must contain at least one item")

    existing = db.scalar(
        select(Invoice).where(
            Invoice.store_id == store_id,
            Invoice.idempotency_key == idempotency_key,
        )
    )
    if existing:
        return existing

    store = db.scalar(select(Store).where(Store.id == store_id).with_for_update())
    if not store:
        raise HTTPException(status_code=404, detail="Store not found")

    customer = db.get(Customer, customer_id)
    if not customer or not customer.is_active:
        raise HTTPException(status_code=404, detail="Customer not found")

    open_shift = db.scalar(
        select(RegisterShift).where(
            RegisterShift.store_id == store_id,
            RegisterShift.cashier_user_id == cashier_user_id,
            RegisterShift.status == "OPEN",
        )
    )

    active_membership = get_active_customer_membership(db, customer_id)
    is_member = active_membership is not None
    today_local = store_today(store.timezone)

    subtotal_paise = 0
    member_savings_paise = 0
    total_item_discount_paise = 0
    membership_fee_total_paise = 0
    computed_lines: list[dict] = []

    for line in lines:
        if line.quantity <= 0:
            raise HTTPException(status_code=400, detail="Line quantity must be positive")

        # Handle Membership Plan added directly to POS Bill Items
        if line.membership_plan_id is not None:
            if "membership.sell" not in cashier_permissions:
                raise HTTPException(status_code=403, detail="Missing permission: membership.sell")
            if line.quantity != 1:
                raise HTTPException(status_code=400, detail="Membership line quantity must be 1")
            plan = db.get(MembershipPlan, line.membership_plan_id)
            if not plan or not plan.is_active:
                raise HTTPException(status_code=404, detail="Membership plan not found or inactive")
            if line.item_discount_paise > 0 and not plan.allow_membership_coupon:
                raise HTTPException(status_code=400, detail="Discounts are disabled for this membership plan")
            applied_price = plan.price_paise
            if line.override_price_paise is not None and line.override_price_paise != applied_price:
                if "pos.price.override" not in cashier_permissions:
                    raise HTTPException(status_code=403, detail="Missing permission: pos.price.override")
                applied_price = max(0, line.override_price_paise)
            line_total = max(0, applied_price - max(0, line.item_discount_paise))
            subtotal_paise += plan.price_paise
            total_item_discount_paise += max(0, line.item_discount_paise)
            membership_fee_total_paise += line_total
            computed_lines.append(
                {
                    "kind": "MEMBERSHIP",
                    "plan": plan,
                    "membership_action": (line.membership_action or "SELL").upper(),
                    "quantity": 1,
                    "base_price": plan.price_paise,
                    "applied_price": applied_price,
                    "is_overridden": applied_price != plan.price_paise,
                    "item_discount_paise": max(0, line.item_discount_paise),
                    "taxable": line_total,
                    "tax": 0,
                    "line_total": line_total,
                }
            )
            continue

        if not line.variant_id:
            raise HTTPException(status_code=400, detail="Line must specify variant_id or membership_plan_id")

        variant = db.get(ProductVariant, line.variant_id)
        if not variant or variant.store_id != store_id or not variant.is_active:
            raise HTTPException(status_code=404, detail=f"Variant {line.variant_id} not found")
        product = db.get(Product, variant.product_id)
        if not product:
            raise HTTPException(status_code=404, detail="Product not found")

        base_price = variant.member_price_paise if is_member else variant.regular_price_paise
        applied_price = base_price
        is_overridden = False
        if line.override_price_paise is not None and line.override_price_paise != base_price:
            if "pos.price.override" not in cashier_permissions:
                raise HTTPException(status_code=403, detail="Missing permission: pos.price.override")
            if line.override_price_paise < 0:
                raise HTTPException(status_code=400, detail="Override price cannot be negative")
            applied_price = line.override_price_paise
            is_overridden = True

        if line.item_discount_paise > 0 and "pos.discount.apply" not in cashier_permissions:
            raise HTTPException(status_code=403, detail="Missing permission: pos.discount.apply")

        gross_line = max(0, (applied_price * line.quantity) - max(0, line.item_discount_paise))
        taxable, tax, line_total = _split_tax_from_gross(gross_line, product.gst_rate_bps, product.is_tax_inclusive)

        subtotal_paise += variant.regular_price_paise * line.quantity
        if is_member and not is_overridden:
            member_savings_paise += max(0, (variant.regular_price_paise - variant.member_price_paise) * line.quantity)
        total_item_discount_paise += max(0, line.item_discount_paise)

        computed_lines.append(
            {
                "kind": "VARIANT",
                "variant": variant,
                "product": product,
                "quantity": line.quantity,
                "base_price": base_price,
                "applied_price": applied_price,
                "is_overridden": is_overridden,
                "item_discount_paise": max(0, line.item_discount_paise),
                "taxable": taxable,
                "tax": tax,
                "line_total": line_total,
            }
        )

    if bill_discount_paise > 0 and "pos.discount.apply" not in cashier_permissions:
        raise HTTPException(status_code=403, detail="Missing permission: pos.discount.apply")

    coupon_discount_paise = 0
    coupon_obj: Coupon | None = None
    pre_bill_total = sum(l["line_total"] for l in computed_lines)
    if coupon_code:
        coupon_obj = db.scalar(
            select(Coupon).where(Coupon.store_id == store_id, Coupon.code == coupon_code.strip().upper(), Coupon.is_active.is_(True))
        )
        if not coupon_obj:
            raise HTTPException(status_code=400, detail="Invalid or inactive coupon code")
        if coupon_obj.member_only and not is_member:
            raise HTTPException(status_code=400, detail="Coupon is valid for active members only")
        if is_member and not coupon_obj.stack_with_member_price:
            raise HTTPException(status_code=400, detail="Coupon cannot stack with member pricing")
        if pre_bill_total < coupon_obj.min_purchase_paise:
            raise HTTPException(status_code=400, detail="Minimum purchase amount not met for coupon")
        if coupon_obj.discount_type == "PERCENT":
            coupon_discount_paise = round((pre_bill_total * coupon_obj.discount_value) / 10000)
        else:
            coupon_discount_paise = coupon_obj.discount_value
        if coupon_obj.max_discount_paise is not None:
            coupon_discount_paise = min(coupon_discount_paise, coupon_obj.max_discount_paise)

    total_bill_level_discount = min(pre_bill_total, max(0, bill_discount_paise) + coupon_discount_paise)
    final_total_paise = max(0, pre_bill_total - total_bill_level_discount)
    total_taxable_paise = sum(l["taxable"] for l in computed_lines)
    total_tax_paise = sum(l["tax"] for l in computed_lines)
    if pre_bill_total > 0 and total_bill_level_discount > 0:
        ratio = final_total_paise / pre_bill_total
        total_taxable_paise = round(total_taxable_paise * ratio)
        total_tax_paise = final_total_paise - total_taxable_paise

    paid_paise = sum(max(0, p.amount_paise) for p in payments)
    if paid_paise > final_total_paise:
        raise HTTPException(status_code=400, detail="Payment total exceeds bill total")
    credit_due_paise = final_total_paise - paid_paise

    if credit_due_paise > 0:
        if credit_due_date is None:
            raise HTTPException(status_code=400, detail="Due date is required for credit sales")
        if credit_due_date < today_local:
            raise HTTPException(status_code=400, detail="Credit due date cannot be in the past")

    effective_issued_at = issued_at
    if effective_issued_at and effective_issued_at.tzinfo is None:
        effective_issued_at = effective_issued_at.replace(tzinfo=UTC)

    invoice_number = _generate_invoice_number(db, store)
    invoice = Invoice(
        store_id=store_id,
        invoice_number=invoice_number,
        idempotency_key=idempotency_key,
        shift_id=open_shift.id if open_shift else None,
        customer_id=customer_id,
        cashier_user_id=cashier_user_id,
        invoice_type=invoice_type,
        status="COMPLETED",
        member_pricing_applied=is_member,
        subtotal_paise=subtotal_paise,
        member_savings_paise=member_savings_paise,
        discount_paise=total_item_discount_paise + total_bill_level_discount,
        taxable_paise=total_taxable_paise,
        tax_paise=total_tax_paise,
        total_paise=final_total_paise,
        paid_paise=paid_paise,
        credit_due_paise=credit_due_paise,
        coupon_code=coupon_obj.code if coupon_obj else None,
        **( {"issued_at": effective_issued_at} if effective_issued_at else {} ),
    )
    db.add(invoice)
    db.flush()

    for line_data in computed_lines:
        if line_data["kind"] == "MEMBERSHIP":
            plan: MembershipPlan = line_data["plan"]
            action_type: str = line_data["membership_action"]
            inv_item = InvoiceItem(
                invoice_id=invoice.id,
                variant_id=None,
                sku_snapshot=plan.code,
                name_snapshot=f"{plan.name} Membership ({action_type.title()})",
                hsn_snapshot=None,
                gst_rate_bps=0,
                quantity=1,
                mrp_paise=plan.price_paise,
                unit_base_price_paise=line_data["base_price"],
                unit_applied_price_paise=line_data["applied_price"],
                is_price_overridden=line_data["is_overridden"],
                item_discount_paise=line_data["item_discount_paise"],
                taxable_paise=line_data["taxable"],
                tax_paise=0,
                line_total_paise=line_data["line_total"],
            )
            db.add(inv_item)
            db.flush()

            now_utc = datetime.now(UTC)
            existing_mem = get_active_customer_membership(db, customer_id, now=now_utc)
            if existing_mem:
                existing_mem.status = "REPLACED"
            expires_at = compute_membership_expiry(now_utc, plan.duration_value, plan.duration_unit)
            mem = CustomerMembership(
                store_id=store_id,
                customer_id=customer_id,
                plan_id=plan.id,
                plan_name_snapshot=plan.name,
                price_paid_paise=line_data["line_total"],
                status="ACTIVE",
                starts_at=now_utc,
                expires_at=expires_at,
                sold_by_user_id=cashier_user_id,
            )
            db.add(mem)
            db.flush()
            pay_method_label = payments[0].method.upper() if len(payments) == 1 else ("SPLIT" if len(payments) > 1 else "CREDIT")
            db.add(
                MembershipTransaction(
                    customer_membership_id=mem.id,
                    customer_id=customer_id,
                    action_type=action_type,
                    amount_paise=line_data["line_total"],
                    payment_method=pay_method_label,
                    actor_user_id=cashier_user_id,
                )
            )
            record_audit(
                db,
                store_id=store_id,
                actor_type="STAFF",
                actor_id=str(cashier_user_id),
                action=f"MEMBERSHIP_{action_type}",
                entity_type="customer_membership",
                entity_id=str(mem.id),
                meta={"invoice_number": invoice.invoice_number, "plan_id": str(plan.id), "amount_paise": line_data["line_total"]},
            )
            continue

        variant: ProductVariant = line_data["variant"]
        product: Product = line_data["product"]
        inv_item = InvoiceItem(
            invoice_id=invoice.id,
            variant_id=variant.id,
            sku_snapshot=variant.sku,
            name_snapshot=f"{product.name} · {variant.name}",
            hsn_snapshot=product.hsn_code,
            gst_rate_bps=product.gst_rate_bps,
            quantity=line_data["quantity"],
            mrp_paise=variant.mrp_paise,
            unit_base_price_paise=line_data["base_price"],
            unit_applied_price_paise=line_data["applied_price"],
            is_price_overridden=line_data["is_overridden"],
            item_discount_paise=line_data["item_discount_paise"],
            taxable_paise=line_data["taxable"],
            tax_paise=line_data["tax"],
            line_total_paise=line_data["line_total"],
        )
        db.add(inv_item)
        db.flush()

        allocs = allocate_fefo_store_stock(
            db,
            store_id=store_id,
            variant_id=variant.id,
            required_qty=line_data["quantity"],
            reference_type="INVOICE",
            reference_id=str(invoice.id),
            actor_user_id=cashier_user_id,
            today_local=today_local,
        )
        for alloc in allocs:
            db.add(
                InvoiceItemBatchAllocation(
                    invoice_item_id=inv_item.id,
                    batch_id=alloc.batch_id,
                    quantity=alloc.quantity,
                    unit_cost_paise=alloc.unit_cost_paise,
                )
            )
        if line_data["is_overridden"]:
            record_audit(
                db,
                store_id=store_id,
                actor_type="STAFF",
                actor_id=str(cashier_user_id),
                action="POS_PRICE_OVERRIDE",
                entity_type="invoice_item",
                entity_id=str(inv_item.id),
                meta={"base_price": line_data["base_price"], "override_price": line_data["applied_price"]},
            )

    if coupon_obj:
        db.add(
            CouponRedemption(
                coupon_id=coupon_obj.id,
                customer_id=customer_id,
                invoice_id=invoice.id,
                discount_applied_paise=coupon_discount_paise,
            )
        )

    loyalty_eligible_paid_paise = 0
    for pay in payments:
        if pay.amount_paise <= 0:
            continue
        method = pay.method.upper()
        if method == "STORE_CREDIT":
            # Verify store credit balance
            entries = db.scalars(
                select(StoreCreditEntry.amount_delta_paise).where(StoreCreditEntry.customer_id == customer_id)
            ).all()
            avail_credit = sum(entries)
            if avail_credit < pay.amount_paise:
                raise HTTPException(status_code=400, detail="Insufficient store credit balance")
            db.add(
                StoreCreditEntry(
                    store_id=store_id,
                    customer_id=customer_id,
                    amount_delta_paise=-pay.amount_paise,
                    source_type="INVOICE_PAYMENT",
                    source_id=str(invoice.id),
                    note=f"Redeemed on {invoice.invoice_number}",
                )
            )
        else:
            loyalty_eligible_paid_paise += pay.amount_paise

        payment_row = Payment(
            store_id=store_id,
            customer_id=customer_id,
            method=method,
            amount_paise=pay.amount_paise,
            reference=pay.reference,
            verified_manually=True,
            received_by_user_id=cashier_user_id,
            **( {"received_at": effective_issued_at} if effective_issued_at else {} ),
        )
        db.add(payment_row)
        db.flush()
        db.add(
            PaymentAllocation(
                payment_id=payment_row.id,
                invoice_id=invoice.id,
                amount_paise=pay.amount_paise,
            )
        )

    if credit_due_paise > 0:
        db.add(
            CustomerReceivable(
                store_id=store_id,
                customer_id=customer_id,
                invoice_id=invoice.id,
                original_amount_paise=credit_due_paise,
                outstanding_paise=credit_due_paise,
                due_date=credit_due_date,
                status="OPEN",
            )
        )

    # PRD O-20 & user choice A3: count loyalty on actual payment collections (excluding membership fees!)
    eligible_product_paid = max(0, loyalty_eligible_paid_paise - membership_fee_total_paise)
    if eligible_product_paid > 0:
        apply_loyalty_spend_delta(
            db,
            store_id=store_id,
            customer_id=customer_id,
            amount_delta_paise=eligible_product_paid,
            source_type="PAYMENT",
            source_id=str(invoice.id),
            note=f"Invoice {invoice.invoice_number}",
            event_date=today_local,
        )

    # Clear ONLY purchased quantities from persistent customer cart (PRD T08)
    if clear_cart_purchased:
        cart = db.scalar(select(CustomerCart).where(CustomerCart.customer_id == customer_id))
        if cart:
            qty_by_variant: dict[uuid.UUID, int] = {}
            for line in lines:
                if line.variant_id:
                    qty_by_variant[line.variant_id] = qty_by_variant.get(line.variant_id, 0) + line.quantity
            cart_items = db.scalars(select(CartItem).where(CartItem.cart_id == cart.id)).all()
            for ci in cart_items:
                purchased_q = qty_by_variant.get(ci.variant_id, 0)
                if purchased_q > 0:
                    if purchased_q >= ci.quantity:
                        db.delete(ci)
                    else:
                        ci.quantity -= purchased_q

    # Queue WhatsApp receipt (never fails the sale)
    queue_customer_notification(
        db,
        store_id=store_id,
        customer_id=customer_id,
        channel="WHATSAPP",
        event_key="POS_INVOICE_RECEIPT",
        recipient=customer.mobile,
        payload={
            "invoice_number": invoice.invoice_number,
            "total_paise": invoice.total_paise,
            "paid_paise": invoice.paid_paise,
            "credit_due_paise": invoice.credit_due_paise,
        },
        idempotency_key=f"invoice-receipt-{invoice.id}",
    )

    return invoice
