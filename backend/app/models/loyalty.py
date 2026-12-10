from datetime import date, datetime
import uuid

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDPrimaryKeyMixin, utc_now


class MilestoneRuleVersion(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "milestone_rule_versions"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    effective_from: Mapped[date] = mapped_column(Date, nullable=False)
    apply_to_active_cycles: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    milestones: Mapped[list["Milestone"]] = relationship(back_populates="rule_version", cascade="all, delete-orphan")


class Milestone(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "milestones"

    rule_version_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("milestone_rule_versions.id", ondelete="CASCADE"), nullable=False)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    threshold_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    rule_version: Mapped["MilestoneRuleVersion"] = relationship(back_populates="milestones")
    rewards: Mapped[list["RewardDefinition"]] = relationship(back_populates="milestone", cascade="all, delete-orphan")


class RewardDefinition(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "reward_definitions"

    milestone_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("milestones.id", ondelete="CASCADE"), nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    reward_type: Mapped[str] = mapped_column(String(32), nullable=False)  # COUPON | FREE_PRODUCT | GIFT | STORE_CREDIT | CUSTOM
    reward_value_paise: Mapped[int | None] = mapped_column(Integer)
    free_variant_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("product_variants.id"))
    expiry_days_after_unlock: Mapped[int | None] = mapped_column(Integer)
    min_purchase_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    usage_limit: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    stackable: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    conditions_json: Mapped[dict | None] = mapped_column(JSONB)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    milestone: Mapped["Milestone"] = relationship(back_populates="rewards")


class LoyaltyCycle(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "loyalty_cycles"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    customer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False, index=True)
    rule_version_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("milestone_rule_versions.id"), nullable=False)
    cycle_number: Mapped[int] = mapped_column(Integer, nullable=False)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)  # start_date + 364 days (365 inclusive days)
    eligible_spend_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="ACTIVE", nullable=False)  # ACTIVE | COMPLETED


class LoyaltySpendEvent(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "loyalty_spend_events"

    cycle_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("loyalty_cycles.id"), nullable=False, index=True)
    customer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)  # PAYMENT | COLLECTION | REFUND | VOID | ADJUSTMENT
    source_id: Mapped[str | None] = mapped_column(String(64))
    amount_delta_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    note: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class CustomerReward(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "customer_rewards"
    __table_args__ = (UniqueConstraint("cycle_id", "reward_definition_id", name="uq_cycle_reward_def"),)

    cycle_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("loyalty_cycles.id"), nullable=False)
    customer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False, index=True)
    milestone_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("milestones.id"), nullable=False)
    reward_definition_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("reward_definitions.id"), nullable=False)
    # LOCKED | UNLOCKED | REQUESTED | CLAIMED | REVOKED | EXPIRED
    status: Mapped[str] = mapped_column(String(24), default="UNLOCKED", nullable=False)
    unlocked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class RewardClaim(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "reward_claims"

    customer_reward_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customer_rewards.id"), nullable=False)
    customer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False)
    claim_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="PENDING_POS", nullable=False)  # PENDING_POS | CONFIRMED | CANCELLED | EXPIRED
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class RewardRedemption(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "reward_redemptions"

    reward_claim_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("reward_claims.id"), unique=True, nullable=False)
    customer_reward_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customer_rewards.id"), nullable=False)
    confirmed_by_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    invoice_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("invoices.id"))
    idempotency_key: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    confirmed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class LoyaltyAdjustment(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "loyalty_adjustments"

    cycle_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("loyalty_cycles.id"), nullable=False)
    customer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False)
    amount_delta_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(String(255), nullable=False)
    actor_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
