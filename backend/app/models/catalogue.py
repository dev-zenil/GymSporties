from datetime import date, datetime
import uuid

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDPrimaryKeyMixin, utc_now


class Brand(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "brands"

    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    slug: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Category(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "categories"

    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    slug: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Product(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "products"

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    brand_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("brands.id"))
    category_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("categories.id"))
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    slug: Mapped[str] = mapped_column(String(220), unique=True, nullable=False, index=True)
    short_tagline: Mapped[str | None] = mapped_column(String(255))
    description: Mapped[str | None] = mapped_column(Text)
    ingredients: Mapped[str | None] = mapped_column(Text)
    nutrition_facts: Mapped[dict | None] = mapped_column(JSONB)
    hsn_code: Mapped[str | None] = mapped_column(String(24))
    gst_rate_bps: Mapped[int] = mapped_column(Integer, default=1800, nullable=False)  # 1800 = 18.00%
    is_tax_inclusive: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    brand: Mapped["Brand | None"] = relationship()
    category: Mapped["Category | None"] = relationship()
    # PRD O-23 / I-15: enforce max one image per product
    image: Mapped["ProductImage | None"] = relationship(back_populates="product", uselist=False, cascade="all, delete-orphan")
    variants: Mapped[list["ProductVariant"]] = relationship(back_populates="product", cascade="all, delete-orphan")


class ProductImage(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "product_images"

    product_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("products.id", ondelete="CASCADE"), unique=True, nullable=False)
    url: Mapped[str] = mapped_column(String(500), nullable=False)
    alt_text: Mapped[str | None] = mapped_column(String(255))

    product: Mapped["Product"] = relationship(back_populates="image")


class ProductVariant(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "product_variants"
    __table_args__ = (UniqueConstraint("store_id", "sku", name="uq_variant_store_sku"),)

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    product_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    sku: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)  # e.g. "1 kg · Chocolate"
    size_label: Mapped[str | None] = mapped_column(String(64))
    flavour_label: Mapped[str | None] = mapped_column(String(64))
    mrp_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    regular_price_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    # PRD M05 / O-22: one common member price across all active membership plans
    member_price_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    low_stock_threshold: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    estimated_restock_date: Mapped[date | None] = mapped_column(Date)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    product: Mapped["Product"] = relationship(back_populates="variants")
    barcodes: Mapped[list["VariantBarcode"]] = relationship(back_populates="variant", cascade="all, delete-orphan")


class VariantBarcode(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "variant_barcodes"
    __table_args__ = (UniqueConstraint("store_id", "barcode", name="uq_barcode_store"),)

    store_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stores.id"), nullable=False)
    variant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("product_variants.id", ondelete="CASCADE"), nullable=False)
    barcode: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    barcode_type: Mapped[str] = mapped_column(String(24), default="MANUFACTURER", nullable=False)  # MANUFACTURER | INTERNAL
    is_primary: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    variant: Mapped["ProductVariant"] = relationship(back_populates="barcodes")


class PriceHistory(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "price_history"

    variant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("product_variants.id"), nullable=False, index=True)
    mrp_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    regular_price_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    member_price_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    changed_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    reason: Mapped[str | None] = mapped_column(String(255))
    effective_from: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
