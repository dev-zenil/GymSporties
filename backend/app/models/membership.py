from datetime import datetime
import uuid

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDPrimaryKeyMixin, utc_now


class MembershipPlan(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "membership_plans"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    duration_value: Mapped[int] = mapped_column(Integer, nullable=False)
    duration_unit: Mapped[str] = mapped_column(String(16), nullable=False)  # DAYS | MONTHS | YEARS
    price_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    allow_membership_coupon: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    upgrade_credit_policy: Mapped[str] = mapped_column(String(32), default="NONE", nullable=False)  # NONE | PRO_RATA | FULL_PRICE
    cancellation_refundable: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    benefits: Mapped[list["MembershipPlanBenefit"]] = relationship(back_populates="plan", cascade="all, delete-orphan")


class MembershipPlanBenefit(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "membership_plan_benefits"

    plan_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("membership_plans.id", ondelete="CASCADE"), nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(String(255))
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    plan: Mapped["MembershipPlan"] = relationship(back_populates="benefits")


class CustomerMembership(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "customer_memberships"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    customer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False, index=True)
    plan_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("membership_plans.id"), nullable=False)
    plan_name_snapshot: Mapped[str] = mapped_column(String(120), nullable=False)
    price_paid_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="ACTIVE", nullable=False)  # ACTIVE | REPLACED | EXPIRED | CANCELLED
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    sold_by_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)


class MembershipTransaction(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "membership_transactions"

    customer_membership_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customer_memberships.id"), nullable=False)
    customer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False)
    action_type: Mapped[str] = mapped_column(String(24), nullable=False)  # SELL | RENEW | UPGRADE | CANCEL
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    payment_method: Mapped[str] = mapped_column(String(24), nullable=False)  # CASH | UPI | CARD | SPLIT
    payment_reference: Mapped[str | None] = mapped_column(String(120))
    actor_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class MembershipRefund(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "membership_refunds"

    customer_membership_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customer_memberships.id"), nullable=False)
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    method: Mapped[str] = mapped_column(String(24), nullable=False)
    reason: Mapped[str | None] = mapped_column(String(255))
    actor_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class DiscountRule(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "discount_rules"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    stack_with_member_price: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    max_discount_bps: Mapped[int | None] = mapped_column(Integer)
    max_discount_paise: Mapped[int | None] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Coupon(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "coupons"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    code: Mapped[str] = mapped_column(String(48), unique=True, nullable=False)
    discount_type: Mapped[str] = mapped_column(String(20), nullable=False)  # PERCENT | FIXED
    discount_value: Mapped[int] = mapped_column(Integer, nullable=False)  # bps if PERCENT, paise if FIXED
    min_purchase_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_discount_paise: Mapped[int | None] = mapped_column(Integer)
    member_only: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    plan_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("membership_plans.id"))
    stack_with_member_price: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    usage_limit_total: Mapped[int | None] = mapped_column(Integer)
    usage_limit_per_customer: Mapped[int | None] = mapped_column(Integer)
    valid_from: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    valid_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rules_json: Mapped[dict | None] = mapped_column(JSONB)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class CouponRedemption(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "coupon_redemptions"

    coupon_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("coupons.id"), nullable=False)
    customer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False)
    invoice_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("invoices.id"), nullable=False)
    discount_applied_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    redeemed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
