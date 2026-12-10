from datetime import date, datetime
import uuid

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDPrimaryKeyMixin, utc_now


class RegisterShift(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "register_shifts"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    cashier_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="OPEN", nullable=False)  # OPEN | CLOSED
    opening_cash_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    expected_cash_paise: Mapped[int | None] = mapped_column(Integer)
    counted_cash_paise: Mapped[int | None] = mapped_column(Integer)
    variance_paise: Mapped[int | None] = mapped_column(Integer)
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_by_owner_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    closing_note: Mapped[str | None] = mapped_column(Text)


class HeldBill(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "held_bills"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    cashier_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    customer_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"))
    label: Mapped[str | None] = mapped_column(String(120))
    bill_discount_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    notes: Mapped[str | None] = mapped_column(String(255))

    items: Mapped[list["HeldBillItem"]] = relationship(back_populates="held_bill", cascade="all, delete-orphan")


class HeldBillItem(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "held_bill_items"

    held_bill_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("held_bills.id", ondelete="CASCADE"), nullable=False)
    variant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("product_variants.id"), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    override_price_paise: Mapped[int | None] = mapped_column(Integer)
    item_discount_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    held_bill: Mapped["HeldBill"] = relationship(back_populates="items")


class Invoice(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "invoices"
    __table_args__ = (UniqueConstraint("store_id", "idempotency_key", name="uq_invoice_store_idempotency"),)

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    invoice_number: Mapped[str] = mapped_column(String(48), unique=True, nullable=False, index=True)
    idempotency_key: Mapped[str] = mapped_column(String(80), nullable=False)
    shift_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("register_shifts.id"))
    customer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False, index=True)
    cashier_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    invoice_type: Mapped[str] = mapped_column(String(24), default="SALE", nullable=False)  # SALE | EXCHANGE
    status: Mapped[str] = mapped_column(String(24), default="COMPLETED", nullable=False)  # COMPLETED | VOIDED
    member_pricing_applied: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    subtotal_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    member_savings_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    discount_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    taxable_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    tax_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    paid_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    credit_due_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)
    coupon_code: Mapped[str | None] = mapped_column(String(48))

    items: Mapped[list["InvoiceItem"]] = relationship(back_populates="invoice", cascade="all, delete-orphan")


class InvoiceItem(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "invoice_items"

    invoice_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False)
    variant_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("product_variants.id"), nullable=True)
    sku_snapshot: Mapped[str] = mapped_column(String(64), nullable=False)
    name_snapshot: Mapped[str] = mapped_column(String(220), nullable=False)
    hsn_snapshot: Mapped[str | None] = mapped_column(String(24))
    gst_rate_bps: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    mrp_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_base_price_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_applied_price_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    is_price_overridden: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    item_discount_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    taxable_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    tax_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    line_total_paise: Mapped[int] = mapped_column(Integer, nullable=False)

    invoice: Mapped["Invoice"] = relationship(back_populates="items")
    batch_allocations: Mapped[list["InvoiceItemBatchAllocation"]] = relationship(back_populates="invoice_item", cascade="all, delete-orphan")


class InvoiceItemBatchAllocation(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "invoice_item_batch_allocations"

    invoice_item_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("invoice_items.id", ondelete="CASCADE"), nullable=False)
    batch_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("inventory_batches.id"), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_cost_paise: Mapped[int] = mapped_column(Integer, nullable=False)

    invoice_item: Mapped["InvoiceItem"] = relationship(back_populates="batch_allocations")


class Payment(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "payments"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    customer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False)
    payment_account_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("payment_accounts.id"))
    method: Mapped[str] = mapped_column(String(24), nullable=False)  # CASH | UPI | CARD | STORE_CREDIT
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    reference: Mapped[str | None] = mapped_column(String(120))
    verified_manually: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    received_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))


class PaymentAllocation(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "payment_allocations"

    payment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("payments.id", ondelete="CASCADE"), nullable=False)
    invoice_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("invoices.id"), nullable=False)
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class CustomerReceivable(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "customer_receivables"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    customer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False, index=True)
    invoice_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("invoices.id"), unique=True, nullable=False)
    original_amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    outstanding_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    due_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(24), default="OPEN", nullable=False)  # OPEN | PARTIAL | SETTLED


class CreditCollection(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "credit_collections"

    receivable_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customer_receivables.id"), nullable=False)
    payment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("payments.id"), nullable=False)
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    collected_by_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    collected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class Return(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "returns"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    return_number: Mapped[str] = mapped_column(String(48), unique=True, nullable=False)
    original_invoice_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("invoices.id"), nullable=False)
    customer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False)
    processed_by_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    total_refund_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str | None] = mapped_column(String(255))

    items: Mapped[list["ReturnItem"]] = relationship(back_populates="return_doc", cascade="all, delete-orphan")


class ReturnItem(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "return_items"

    return_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("returns.id", ondelete="CASCADE"), nullable=False)
    invoice_item_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("invoice_items.id"), nullable=False)
    variant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("product_variants.id"), nullable=False)
    batch_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("inventory_batches.id"), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    restocked: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    refund_amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)

    return_doc: Mapped["Return"] = relationship(back_populates="items")


class Refund(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "refunds"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    return_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("returns.id"), nullable=False)
    customer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False)
    method: Mapped[str] = mapped_column(String(24), nullable=False)  # CASH | UPI | ORIGINAL | STORE_CREDIT
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    reference: Mapped[str | None] = mapped_column(String(120))
    processed_by_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    refunded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class Exchange(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "exchanges"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    return_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("returns.id"), nullable=False)
    replacement_invoice_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("invoices.id"), nullable=False)
    net_difference_paise: Mapped[int] = mapped_column(Integer, nullable=False)  # positive = customer paid extra, negative = refunded
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class InvoiceVoid(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "invoice_voids"

    invoice_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("invoices.id"), unique=True, nullable=False)
    reason: Mapped[str] = mapped_column(String(255), nullable=False)
    voided_by_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    voided_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class StoreCreditEntry(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "store_credit_entries"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    customer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False, index=True)
    amount_delta_paise: Mapped[int] = mapped_column(Integer, nullable=False)  # positive credit issued, negative used
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)  # REFUND | REWARD | INVOICE_PAYMENT | ADJUSTMENT
    source_id: Mapped[str | None] = mapped_column(String(64))
    note: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
