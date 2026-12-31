import csv
from datetime import date, datetime, timedelta
import io
import secrets
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
import httpx
from pydantic import BaseModel, Field
from sqlalchemy import asc, desc, func, select, update
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.models.catalogue import (
    Brand,
    Category,
    PriceHistory,
    Product,
    ProductImage,
    ProductVariant,
    VariantBarcode,
)
from app.models.core import StockLocation
from app.models.inventory import (
    GoodsReceipt,
    GoodsReceiptItem,
    InventoryBalance,
    InventoryBatch,
    PurchaseOrder,
    PurchaseOrderItem,
    StockAdjustment,
    StockMovement,
    StockTransfer,
    Supplier,
    SupplierInvoice,
    SupplierPayment,
    SupplierReturn,
    SupplierReturnItem,
)
from app.models.ops import ImportJob
from app.services.audit import record_audit
from app.services.auth_deps import StaffPrincipal, require_permission
from app.services.loyalty import store_today

router = APIRouter(prefix="/api/inventory", tags=["inventory-purchasing"])


class CategoryCreatePayload(BaseModel):
    name: str = Field(min_length=2, max_length=120)


class DuplicateCheckPayload(BaseModel):
    name: str | None = None
    slug: str | None = None
    variant_sku: str | None = None
    barcode: str | None = None


class ProductCreatePayload(BaseModel):
    name: str
    slug: str
    brand_name: str | None = None
    category_id: uuid.UUID | None = None
    category_name: str | None = None
    short_tagline: str | None = None
    description: str | None = None
    ingredients: str | None = None
    nutrition_facts: dict | None = None
    hsn_code: str | None = None
    gst_rate_bps: int = 0
    is_tax_inclusive: bool = True
    is_featured: bool = False
    image_url: str | None = None
    variant_sku: str | None = None
    variant_name: str
    size_label: str | None = None
    flavour_label: str | None = None
    mrp_paise: int
    regular_price_paise: int
    member_price_paise: int
    low_stock_threshold: int = 5
    barcode: str | None = None
    # Optional initial opening stock / supplier batch entry
    supplier_id: uuid.UUID | None = None
    location_id: uuid.UUID | None = None
    batch_number: str | None = None
    initial_qty: int = 0
    unit_cost_paise: int = 0
    expiry_date: date | None = None
    supplier_invoice_number: str | None = None


class VariantUpdatePricePayload(BaseModel):
    mrp_paise: int
    regular_price_paise: int
    member_price_paise: int
    reason: str = "Price update"


class StockTransferPayload(BaseModel):
    variant_id: uuid.UUID
    batch_id: uuid.UUID
    from_location_id: uuid.UUID
    to_location_id: uuid.UUID
    quantity: int = Field(gt=0)
    reason: str | None = None


class StockAdjustmentPayload(BaseModel):
    variant_id: uuid.UUID
    batch_id: uuid.UUID
    location_id: uuid.UUID
    quantity_delta: int
    reason: str = Field(min_length=3)


class SupplierPayload(BaseModel):
    name: str
    contact_name: str | None = None
    phone: str | None = None
    email: str | None = None
    gstin: str | None = None
    address: str | None = None
    payment_terms_days: int = 30


class PoItemPayload(BaseModel):
    variant_id: uuid.UUID
    ordered_qty: int = Field(gt=0)
    unit_cost_paise: int = Field(ge=0)


class PoCreatePayload(BaseModel):
    supplier_id: uuid.UUID
    expected_date: date | None = None
    notes: str | None = None
    items: list[PoItemPayload]


class GrnItemPayload(BaseModel):
    purchase_order_item_id: uuid.UUID | None = None
    variant_id: uuid.UUID
    batch_number: str
    quantity: int = Field(gt=0)
    unit_cost_paise: int = Field(ge=0)
    manufacturing_date: date | None = None
    expiry_date: date | None = None


class GrnCreatePayload(BaseModel):
    purchase_order_id: uuid.UUID | None = None
    supplier_id: uuid.UUID
    location_id: uuid.UUID
    supplier_invoice_number: str | None = None
    invoice_due_date: date | None = None
    notes: str | None = None
    items: list[GrnItemPayload]


class SupplierPayPayload(BaseModel):
    supplier_id: uuid.UUID
    supplier_invoice_id: uuid.UUID | None = None
    amount_paise: int = Field(gt=0)
    payment_method: str = "BANK"
    reference: str | None = None


class SupplierReturnPayload(BaseModel):
    supplier_id: uuid.UUID
    supplier_invoice_id: uuid.UUID | None = None
    batch_id: uuid.UUID
    location_id: uuid.UUID
    quantity: int = Field(gt=0)
    reason: str = "Damaged/Excess stock return"


@router.get("/locations")
def list_stock_locations(
    principal: StaffPrincipal = Depends(require_permission("inventory.view")),
    db: Session = Depends(get_db),
):
    locs = db.scalars(
        select(StockLocation).where(
            StockLocation.store_id == principal.user.store_id,
            StockLocation.is_active.is_(True),
            StockLocation.location_type == "STORE",
        )
    ).all()
    return {
        "locations": [
            {
                "id": str(l.id),
                "code": l.code,
                "name": l.name,
                "location_type": l.location_type,
                "is_sellable_pos": l.is_sellable_pos,
            }
            for l in locs
        ]
    }


class ProductFullUpdatePayload(BaseModel):
    name: str | None = None
    slug: str | None = None
    brand_name: str | None = None
    category_id: uuid.UUID | None = None
    short_tagline: str | None = None
    description: str | None = None
    ingredients: str | None = None
    hsn_code: str | None = None
    gst_rate_bps: int | None = None
    is_tax_inclusive: bool | None = None
    is_featured: bool | None = None
    image_url: str | None = None
    is_active: bool | None = None
    variant_sku: str | None = None
    variant_name: str | None = None
    size_label: str | None = None
    flavour_label: str | None = None
    barcode: str | None = None
    mrp_paise: int | None = None
    regular_price_paise: int | None = None
    member_price_paise: int | None = None
    low_stock_threshold: int | None = None
    estimated_restock_date: date | None = None


class BulkInventoryActionPayload(BaseModel):
    variant_ids: list[uuid.UUID]
    action: str  # UPDATE | ACTIVATE | DEACTIVATE | DELETE
    category_id: uuid.UUID | None = None
    gst_rate_bps: int | None = None
    low_stock_threshold: int | None = None
    regular_price_paise: int | None = None
    member_price_paise: int | None = None


@router.get("/overview")
def inventory_overview(
    principal: StaffPrincipal = Depends(require_permission("inventory.view")),
    db: Session = Depends(get_db),
):
    today = store_today()
    variants = db.scalars(
        select(ProductVariant)
        .options(
            joinedload(ProductVariant.product).joinedload(Product.brand),
            joinedload(ProductVariant.product).joinedload(Product.category),
            joinedload(ProductVariant.product).joinedload(Product.image),
            joinedload(ProductVariant.barcodes),
        )
        .where(ProductVariant.store_id == principal.user.store_id)
        .order_by(asc(ProductVariant.sku))
    ).unique().all()
    locs = db.scalars(select(StockLocation).where(StockLocation.store_id == principal.user.store_id)).all()
    loc_type_by_id = {l.id: l.location_type for l in locs}

    balances = db.execute(
        select(InventoryBalance, InventoryBatch)
        .join(InventoryBatch, InventoryBatch.id == InventoryBalance.batch_id)
        .where(InventoryBalance.store_id == principal.user.store_id)
    ).all()

    by_variant: dict[uuid.UUID, dict] = {}
    batches_out = []
    alerts = []

    variant_map = {v.id: v for v in variants}
    for bal, batch in balances:
        ltype = loc_type_by_id.get(bal.location_id, "STORE")
        entry = by_variant.setdefault(bal.variant_id, {"store_qty": 0, "warehouse_qty": 0})
        if ltype == "STORE":
            entry["store_qty"] += bal.quantity
        else:
            entry["warehouse_qty"] += bal.quantity

        if bal.quantity > 0:
            v_obj = variant_map.get(bal.variant_id)
            days_to_expiry = (batch.expiry_date - today).days if batch.expiry_date else None
            batches_out.append(
                {
                    "balance_id": str(bal.id),
                    "batch_id": str(batch.id),
                    "variant_id": str(bal.variant_id),
                    "sku": v_obj.sku if v_obj else "",
                    "product_name": v_obj.product.name if (v_obj and v_obj.product) else "",
                    "variant_name": v_obj.name if v_obj else "",
                    "location_id": str(bal.location_id),
                    "location_type": ltype,
                    "batch_number": batch.batch_number,
                    "quantity": bal.quantity,
                    "unit_cost_paise": batch.unit_purchase_cost_paise,
                    "expiry_date": batch.expiry_date.isoformat() if batch.expiry_date else None,
                    "days_to_expiry": days_to_expiry,
                }
            )
            if days_to_expiry is not None and days_to_expiry <= 90:
                bucket = "EXPIRED" if days_to_expiry < 0 else ("30D" if days_to_expiry <= 30 else ("60D" if days_to_expiry <= 60 else "90D"))
                alerts.append(
                    {
                        "type": f"EXPIRY_{bucket}",
                        "variant_id": str(bal.variant_id),
                        "batch_number": batch.batch_number,
                        "quantity": bal.quantity,
                        "days_to_expiry": days_to_expiry,
                    }
                )

    items = []
    for v in variants:
        qtys = by_variant.get(v.id, {"store_qty": 0, "warehouse_qty": 0})
        if qtys["store_qty"] <= v.low_stock_threshold:
            alerts.append(
                {
                    "type": "LOW_STOCK",
                    "variant_id": str(v.id),
                    "sku": v.sku,
                    "store_qty": qtys["store_qty"],
                    "threshold": v.low_stock_threshold,
                }
            )
        p = v.product
        items.append(
            {
                "variant_id": str(v.id),
                "product_id": str(v.product_id),
                "sku": v.sku,
                "product_name": p.name if p else v.name,
                "slug": p.slug if p else "",
                "brand_name": p.brand.name if (p and p.brand) else None,
                "category_id": str(p.category_id) if (p and p.category_id) else None,
                "category_name": p.category.name if (p and p.category) else None,
                "short_tagline": p.short_tagline if p else None,
                "description": p.description if p else None,
                "ingredients": p.ingredients if p else None,
                "hsn_code": p.hsn_code if p else None,
                "gst_rate_bps": p.gst_rate_bps if p else 0,
                "is_tax_inclusive": p.is_tax_inclusive if p else True,
                "is_featured": p.is_featured if p else False,
                "image_url": p.image.url if (p and p.image) else None,
                "is_active": bool(v.is_active and (p.is_active if p else True)),
                "variant_name": v.name,
                "size_label": v.size_label,
                "flavour_label": v.flavour_label,
                "barcode": v.barcodes[0].barcode if v.barcodes else None,
                "mrp_paise": v.mrp_paise,
                "regular_price_paise": v.regular_price_paise,
                "member_price_paise": v.member_price_paise,
                "low_stock_threshold": v.low_stock_threshold,
                "store_qty": qtys["store_qty"],
                "warehouse_qty": qtys["warehouse_qty"],
                "estimated_restock_date": v.estimated_restock_date.isoformat() if v.estimated_restock_date else None,
            }
        )

    recent_movements = db.scalars(
        select(StockMovement)
        .where(StockMovement.store_id == principal.user.store_id)
        .order_by(desc(StockMovement.created_at))
        .limit(25)
    ).all()
    loc_name_by_id = {l.id: l.name for l in locs}
    movements_out = [
        {
            "id": str(m.id),
            "sku": variant_map[m.variant_id].sku if m.variant_id in variant_map else "",
            "product_name": variant_map[m.variant_id].product.name if (m.variant_id in variant_map and variant_map[m.variant_id].product) else "",
            "location_name": loc_name_by_id.get(m.location_id, ""),
            "movement_type": m.movement_type,
            "quantity_delta": m.quantity_delta,
            "note": m.note,
            "created_at": m.created_at.isoformat(),
        }
        for m in recent_movements
    ]

    return {"variants": items, "batches": batches_out, "alerts": alerts, "movements": movements_out}


@router.post("/categories")
def create_category(
    payload: CategoryCreatePayload,
    principal: StaffPrincipal = Depends(require_permission("inventory.manage")),
    db: Session = Depends(get_db),
):
    name = payload.name.strip()
    slug = "-".join(name.lower().replace("&", " ").split())
    existing = db.scalar(select(Category).where((Category.slug == slug) | (Category.name.ilike(name))))
    if existing:
        raise HTTPException(status_code=409, detail=f"Category '{existing.name}' already exists")
    max_sort = db.scalar(select(func.coalesce(func.max(Category.sort_order), 0))) or 0
    cat = Category(name=name, slug=slug, sort_order=int(max_sort) + 1)
    db.add(cat)
    db.commit()
    return {"id": str(cat.id), "name": cat.name, "slug": cat.slug}


@router.patch("/categories/{category_id}")
def update_category(
    category_id: uuid.UUID,
    payload: CategoryCreatePayload,
    principal: StaffPrincipal = Depends(require_permission("inventory.manage")),
    db: Session = Depends(get_db),
):
    cat = db.get(Category, category_id)
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found")
    name = payload.name.strip()
    slug = "-".join(name.lower().replace("&", " ").split())
    existing = db.scalar(
        select(Category).where(
            Category.id != cat.id,
            (Category.slug == slug) | (Category.name.ilike(name)),
        )
    )
    if existing:
        raise HTTPException(status_code=409, detail=f"Category '{existing.name}' already exists")
    old_name = cat.name
    cat.name = name
    cat.slug = slug
    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="category.updated",
        entity_type="category",
        entity_id=str(cat.id),
        meta={"old_name": old_name, "new_name": name, "slug": slug},
    )
    db.commit()
    return {"id": str(cat.id), "name": cat.name, "slug": cat.slug}


@router.delete("/categories/{category_id}")
def delete_category(
    category_id: uuid.UUID,
    principal: StaffPrincipal = Depends(require_permission("inventory.manage")),
    db: Session = Depends(get_db),
):
    cat = db.get(Category, category_id)
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found")
    db.execute(update(Product).where(Product.category_id == cat.id).values(category_id=None))
    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="category.deleted",
        entity_type="category",
        entity_id=str(cat.id),
        meta={"name": cat.name, "slug": cat.slug},
    )
    db.delete(cat)
    db.commit()
    return {"deleted": True, "id": str(category_id)}


@router.post("/check-duplicate")
def check_product_duplicate(
    payload: DuplicateCheckPayload,
    principal: StaffPrincipal = Depends(require_permission("inventory.manage")),
    db: Session = Depends(get_db),
):
    conflicts: list[str] = []
    if payload.variant_sku:
        sku = payload.variant_sku.strip().upper()
        if db.scalar(select(ProductVariant).where(ProductVariant.store_id == principal.user.store_id, ProductVariant.sku == sku)):
            conflicts.append(f"SKU '{sku}' already exists")
    if payload.slug:
        slug = payload.slug.strip().lower()
        if db.scalar(select(Product).where(Product.slug == slug)):
            conflicts.append(f"Product slug '{slug}' already exists")
    if payload.name:
        if db.scalar(select(Product).where(Product.store_id == principal.user.store_id, Product.name.ilike(payload.name.strip()))):
            conflicts.append(f"Product named '{payload.name.strip()}' already exists")
    if payload.barcode:
        bc = payload.barcode.strip()
        if db.scalar(select(VariantBarcode).where(VariantBarcode.store_id == principal.user.store_id, VariantBarcode.barcode == bc)):
            conflicts.append(f"Barcode '{bc}' is already assigned")
    return {"has_conflicts": len(conflicts) > 0, "conflicts": conflicts}


@router.post("/products")
def create_product(
    payload: ProductCreatePayload,
    principal: StaffPrincipal = Depends(require_permission("inventory.manage")),
    db: Session = Depends(get_db),
):
    raw_sku = (payload.variant_sku or "").strip().upper()
    if not raw_sku:
        existing_skus = db.scalars(
            select(ProductVariant.sku).where(ProductVariant.store_id == principal.user.store_id)
        ).all()
        max_num = 1000
        for s in existing_skus:
            if s.startswith("GS-") and s[3:].isdigit():
                max_num = max(max_num, int(s[3:]))
        raw_sku = f"GS-{max_num + 1:04d}"
    norm_sku = raw_sku
    norm_slug = payload.slug.strip().lower()
    if db.scalar(select(ProductVariant).where(ProductVariant.store_id == principal.user.store_id, ProductVariant.sku == norm_sku)):
        raise HTTPException(status_code=409, detail=f"SKU '{norm_sku}' already exists in database")
    if db.scalar(select(Product).where(Product.slug == norm_slug)):
        raise HTTPException(status_code=409, detail=f"Product slug '{norm_slug}' already exists in database")
    if payload.barcode and db.scalar(select(VariantBarcode).where(VariantBarcode.store_id == principal.user.store_id, VariantBarcode.barcode == payload.barcode.strip())):
        raise HTTPException(status_code=409, detail=f"Barcode '{payload.barcode.strip()}' already exists in database")

    brand = None
    if payload.brand_name:
        bslug = payload.brand_name.strip().lower().replace(" ", "-")
        brand = db.scalar(select(Brand).where(Brand.slug == bslug))
        if not brand:
            brand = Brand(name=payload.brand_name.strip(), slug=bslug)
            db.add(brand)
            db.flush()

    category = None
    if payload.category_id:
        category = db.get(Category, payload.category_id)
    elif payload.category_name:
        cslug = "-".join(payload.category_name.strip().lower().replace("&", " ").split())
        category = db.scalar(select(Category).where((Category.slug == cslug) | (Category.name.ilike(payload.category_name.strip()))))
        if not category:
            category = Category(name=payload.category_name.strip(), slug=cslug)
            db.add(category)
            db.flush()

    product = Product(
        store_id=principal.user.store_id,
        brand_id=brand.id if brand else None,
        category_id=category.id if category else None,
        name=payload.name.strip(),
        slug=payload.slug.strip().lower(),
        short_tagline=payload.short_tagline,
        description=payload.description,
        ingredients=payload.ingredients,
        nutrition_facts=payload.nutrition_facts,
        hsn_code=payload.hsn_code,
        gst_rate_bps=payload.gst_rate_bps,
        is_tax_inclusive=payload.is_tax_inclusive,
        is_featured=payload.is_featured,
    )
    db.add(product)
    db.flush()

    if payload.image_url:
        db.add(ProductImage(product_id=product.id, url=payload.image_url, alt_text=product.name))

    variant = ProductVariant(
        store_id=principal.user.store_id,
        product_id=product.id,
        sku=payload.variant_sku.strip().upper(),
        name=payload.variant_name.strip(),
        size_label=payload.size_label,
        flavour_label=payload.flavour_label,
        mrp_paise=payload.mrp_paise,
        regular_price_paise=payload.regular_price_paise,
        member_price_paise=payload.member_price_paise,
        low_stock_threshold=payload.low_stock_threshold,
    )
    db.add(variant)
    db.flush()

    barcode_val = payload.barcode or f"GS{secrets.token_hex(4).upper()}"
    db.add(
        VariantBarcode(
            store_id=principal.user.store_id,
            variant_id=variant.id,
            barcode=barcode_val,
            barcode_type="MANUFACTURER" if payload.barcode else "INTERNAL",
        )
    )
    db.add(
        PriceHistory(
            variant_id=variant.id,
            mrp_paise=variant.mrp_paise,
            regular_price_paise=variant.regular_price_paise,
            member_price_paise=variant.member_price_paise,
            changed_by_user_id=principal.user.id,
            reason="Initial creation",
        )
    )

    if payload.initial_qty > 0 and payload.batch_number:
        target_loc_id = payload.location_id
        if not target_loc_id:
            default_loc = db.scalar(
                select(StockLocation).where(
                    StockLocation.store_id == principal.user.store_id,
                    StockLocation.location_type == "STORE",
                )
            )
            target_loc_id = default_loc.id if default_loc else None
        if target_loc_id:
            batch = InventoryBatch(
                store_id=principal.user.store_id,
                variant_id=variant.id,
                batch_number=payload.batch_number.strip(),
                unit_purchase_cost_paise=max(0, payload.unit_cost_paise),
                expiry_date=payload.expiry_date,
            )
            db.add(batch)
            db.flush()
            db.add(
                InventoryBalance(
                    store_id=principal.user.store_id,
                    variant_id=variant.id,
                    batch_id=batch.id,
                    location_id=target_loc_id,
                    quantity=payload.initial_qty,
                )
            )
            db.add(
                StockMovement(
                    store_id=principal.user.store_id,
                    variant_id=variant.id,
                    batch_id=batch.id,
                    location_id=target_loc_id,
                    movement_type="GRN",
                    quantity_delta=payload.initial_qty,
                    reference_type="PRODUCT_OPENING_STOCK",
                    reference_id=str(product.id),
                    actor_user_id=principal.user.id,
                    note=f"Initial batch {batch.batch_number}",
                )
            )
            if payload.supplier_id and payload.supplier_invoice_number:
                db.add(
                    SupplierInvoice(
                        store_id=principal.user.store_id,
                        supplier_id=payload.supplier_id,
                        invoice_number=payload.supplier_invoice_number.strip(),
                        invoice_date=store_today(),
                        total_paise=payload.initial_qty * max(0, payload.unit_cost_paise),
                        paid_paise=0,
                        status="UNPAID",
                    )
                )

    db.commit()
    return {"product_id": str(product.id), "variant_id": str(variant.id), "sku": variant.sku}


@router.patch("/variants/{variant_id}/prices")
def update_variant_prices(
    variant_id: uuid.UUID,
    payload: VariantUpdatePricePayload,
    principal: StaffPrincipal = Depends(require_permission("inventory.manage")),
    db: Session = Depends(get_db),
):
    variant = db.get(ProductVariant, variant_id)
    if not variant or variant.store_id != principal.user.store_id:
        raise HTTPException(status_code=404, detail="Variant not found")
    variant.mrp_paise = payload.mrp_paise
    variant.regular_price_paise = payload.regular_price_paise
    variant.member_price_paise = payload.member_price_paise
    db.add(
        PriceHistory(
            variant_id=variant.id,
            mrp_paise=payload.mrp_paise,
            regular_price_paise=payload.regular_price_paise,
            member_price_paise=payload.member_price_paise,
            changed_by_user_id=principal.user.id,
            reason=payload.reason,
        )
    )
    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="VARIANT_PRICE_UPDATED",
        entity_type="product_variant",
        entity_id=str(variant.id),
        reason=payload.reason,
    )
    db.commit()
    return {"ok": True}


@router.patch("/variants/{variant_id}")
def update_full_product_variant(
    variant_id: uuid.UUID,
    payload: ProductFullUpdatePayload,
    principal: StaffPrincipal = Depends(require_permission("inventory.manage")),
    db: Session = Depends(get_db),
):
    variant = db.scalar(
        select(ProductVariant)
        .options(joinedload(ProductVariant.product).joinedload(Product.image), joinedload(ProductVariant.barcodes))
        .where(ProductVariant.id == variant_id)
    )
    if not variant or variant.store_id != principal.user.store_id:
        raise HTTPException(status_code=404, detail="Variant not found")
    product = variant.product
    if not product:
        raise HTTPException(status_code=404, detail="Parent product not found")

    if payload.variant_sku is not None:
        clean_sku = payload.variant_sku.strip()
        if clean_sku != variant.sku:
            dup = db.scalar(select(ProductVariant).where(ProductVariant.sku == clean_sku, ProductVariant.id != variant.id))
            if dup:
                raise HTTPException(status_code=409, detail=f"SKU '{clean_sku}' already exists")
            variant.sku = clean_sku
    if payload.slug is not None:
        clean_slug = payload.slug.strip().lower()
        if clean_slug and clean_slug != product.slug:
            dup_s = db.scalar(select(Product).where(Product.slug == clean_slug, Product.id != product.id))
            if dup_s:
                raise HTTPException(status_code=409, detail=f"Slug '{clean_slug}' already exists")
            product.slug = clean_slug

    if payload.name is not None:
        product.name = payload.name.strip()
    if payload.brand_name is not None:
        clean_brand = payload.brand_name.strip()
        if clean_brand:
            brand = db.scalar(select(Brand).where(Brand.name == clean_brand))
            if not brand:
                brand = Brand(name=clean_brand, slug=clean_brand.lower().replace(" ", "-"))
                db.add(brand)
                db.flush()
            product.brand_id = brand.id
        else:
            product.brand_id = None
    if payload.category_id is not None:
        cat = db.get(Category, payload.category_id)
        if not cat:
            raise HTTPException(status_code=404, detail="Category not found")
        product.category_id = cat.id
    if payload.short_tagline is not None:
        product.short_tagline = payload.short_tagline.strip() or None
    if payload.description is not None:
        product.description = payload.description.strip() or None
    if payload.ingredients is not None:
        product.ingredients = payload.ingredients.strip() or None
    if payload.hsn_code is not None:
        product.hsn_code = payload.hsn_code.strip() or None
    if payload.gst_rate_bps is not None:
        product.gst_rate_bps = max(0, payload.gst_rate_bps)
    if payload.is_tax_inclusive is not None:
        product.is_tax_inclusive = payload.is_tax_inclusive
    if payload.is_featured is not None:
        product.is_featured = payload.is_featured
    if payload.is_active is not None:
        product.is_active = payload.is_active
        variant.is_active = payload.is_active

    if payload.image_url is not None:
        clean_url = payload.image_url.strip()
        if clean_url:
            if product.image:
                product.image.url = clean_url
            else:
                db.add(ProductImage(product_id=product.id, url=clean_url, alt_text=product.name))
        elif product.image:
            db.delete(product.image)

    if payload.variant_name is not None:
        variant.name = payload.variant_name.strip()
    if payload.size_label is not None:
        variant.size_label = payload.size_label.strip() or None
    if payload.flavour_label is not None:
        variant.flavour_label = payload.flavour_label.strip() or None
    if payload.low_stock_threshold is not None:
        variant.low_stock_threshold = max(0, payload.low_stock_threshold)
    if payload.estimated_restock_date is not None:
        variant.estimated_restock_date = payload.estimated_restock_date

    if payload.barcode is not None:
        clean_bc = payload.barcode.strip()
        if clean_bc:
            dup_bc = db.scalar(
                select(VariantBarcode).where(VariantBarcode.barcode == clean_bc, VariantBarcode.variant_id != variant.id)
            )
            if dup_bc:
                raise HTTPException(status_code=409, detail=f"Barcode '{clean_bc}' already assigned to another SKU")
            if variant.barcodes:
                variant.barcodes[0].barcode = clean_bc
            else:
                db.add(VariantBarcode(variant_id=variant.id, barcode=clean_bc, is_primary=True))

    if (
        payload.mrp_paise is not None
        or payload.regular_price_paise is not None
        or payload.member_price_paise is not None
    ):
        variant.mrp_paise = payload.mrp_paise if payload.mrp_paise is not None else variant.mrp_paise
        variant.regular_price_paise = (
            payload.regular_price_paise if payload.regular_price_paise is not None else variant.regular_price_paise
        )
        variant.member_price_paise = (
            payload.member_price_paise if payload.member_price_paise is not None else variant.member_price_paise
        )
        db.add(
            PriceHistory(
                variant_id=variant.id,
                mrp_paise=variant.mrp_paise,
                regular_price_paise=variant.regular_price_paise,
                member_price_paise=variant.member_price_paise,
                changed_by_user_id=principal.user.id,
                reason="Full product edit",
            )
        )

    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="PRODUCT_UPDATED",
        entity_type="product_variant",
        entity_id=str(variant.id),
        reason=f"Updated {product.name} ({variant.sku})",
    )
    db.commit()
    return {"ok": True, "variant_id": str(variant.id)}


@router.post("/bulk-action")
def bulk_inventory_action(
    payload: BulkInventoryActionPayload,
    principal: StaffPrincipal = Depends(require_permission("inventory.manage")),
    db: Session = Depends(get_db),
):
    if not payload.variant_ids:
        raise HTTPException(status_code=400, detail="Select at least one product variant")
    action = payload.action.upper()
    if action not in {"UPDATE", "ACTIVATE", "DEACTIVATE", "DELETE"}:
        raise HTTPException(status_code=400, detail="Unsupported bulk action")

    variants = db.scalars(
        select(ProductVariant)
        .options(joinedload(ProductVariant.product))
        .where(ProductVariant.store_id == principal.user.store_id, ProductVariant.id.in_(payload.variant_ids))
    ).unique().all()

    from app.models.sales import InvoiceItem

    affected = 0
    deleted = 0
    archived = 0
    for v in variants:
        affected += 1
        if action == "ACTIVATE":
            v.is_active = True
            if v.product:
                v.product.is_active = True
        elif action == "DEACTIVATE":
            v.is_active = False
        elif action == "UPDATE":
            if payload.category_id and v.product:
                v.product.category_id = payload.category_id
            if payload.gst_rate_bps is not None and v.product:
                v.product.gst_rate_bps = max(0, payload.gst_rate_bps)
            if payload.low_stock_threshold is not None:
                v.low_stock_threshold = max(0, payload.low_stock_threshold)
            if payload.regular_price_paise is not None:
                v.regular_price_paise = payload.regular_price_paise
            if payload.member_price_paise is not None:
                v.member_price_paise = payload.member_price_paise
        elif action == "DELETE":
            has_sales = db.scalar(select(InvoiceItem.id).where(InvoiceItem.variant_id == v.id).limit(1))
            has_moves = db.scalar(select(StockMovement.id).where(StockMovement.variant_id == v.id).limit(1))
            if has_sales or has_moves:
                v.is_active = False
                if v.product:
                    v.product.is_active = False
                archived += 1
            else:
                db.delete(v)
                deleted += 1

    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action=f"INVENTORY_BULK_{action}",
        entity_type="product_variant",
        entity_id=",".join(str(x) for x in payload.variant_ids[:5]),
        reason=f"Bulk {action} on {affected} variant(s) (deleted={deleted}, archived={archived})",
    )
    db.commit()
    return {"ok": True, "affected": affected, "deleted": deleted, "archived": archived}


@router.post("/transfers")
def transfer_stock(
    payload: StockTransferPayload,
    principal: StaffPrincipal = Depends(require_permission("inventory.transfer")),
    db: Session = Depends(get_db),
):
    if payload.from_location_id == payload.to_location_id:
        raise HTTPException(status_code=400, detail="Source and destination locations must differ")

    src_bal = db.scalar(
        select(InventoryBalance).where(
            InventoryBalance.store_id == principal.user.store_id,
            InventoryBalance.batch_id == payload.batch_id,
            InventoryBalance.location_id == payload.from_location_id,
        ).with_for_update()
    )
    if not src_bal or src_bal.quantity < payload.quantity:
        raise HTTPException(status_code=409, detail="Insufficient batch stock in source location")

    src_bal.quantity -= payload.quantity

    dst_bal = db.scalar(
        select(InventoryBalance).where(
            InventoryBalance.store_id == principal.user.store_id,
            InventoryBalance.batch_id == payload.batch_id,
            InventoryBalance.location_id == payload.to_location_id,
        ).with_for_update()
    )
    if dst_bal:
        dst_bal.quantity += payload.quantity
    else:
        db.add(
            InventoryBalance(
                store_id=principal.user.store_id,
                variant_id=payload.variant_id,
                batch_id=payload.batch_id,
                location_id=payload.to_location_id,
                quantity=payload.quantity,
            )
        )

    transfer = StockTransfer(
        store_id=principal.user.store_id,
        variant_id=payload.variant_id,
        batch_id=payload.batch_id,
        from_location_id=payload.from_location_id,
        to_location_id=payload.to_location_id,
        quantity=payload.quantity,
        reason=payload.reason,
        actor_user_id=principal.user.id,
    )
    db.add(transfer)
    db.flush()

    db.add(
        StockMovement(
            store_id=principal.user.store_id,
            variant_id=payload.variant_id,
            batch_id=payload.batch_id,
            location_id=payload.from_location_id,
            movement_type="TRANSFER_OUT",
            quantity_delta=-payload.quantity,
            reference_type="STOCK_TRANSFER",
            reference_id=str(transfer.id),
            actor_user_id=principal.user.id,
            note=payload.reason,
        )
    )
    db.add(
        StockMovement(
            store_id=principal.user.store_id,
            variant_id=payload.variant_id,
            batch_id=payload.batch_id,
            location_id=payload.to_location_id,
            movement_type="TRANSFER_IN",
            quantity_delta=payload.quantity,
            reference_type="STOCK_TRANSFER",
            reference_id=str(transfer.id),
            actor_user_id=principal.user.id,
            note=payload.reason,
        )
    )
    db.commit()
    return {"id": str(transfer.id), "ok": True}


@router.post("/adjustments")
def adjust_stock(
    payload: StockAdjustmentPayload,
    principal: StaffPrincipal = Depends(require_permission("inventory.adjust")),
    db: Session = Depends(get_db),
):
    bal = db.scalar(
        select(InventoryBalance).where(
            InventoryBalance.store_id == principal.user.store_id,
            InventoryBalance.batch_id == payload.batch_id,
            InventoryBalance.location_id == payload.location_id,
        ).with_for_update()
    )
    current_qty = bal.quantity if bal else 0
    new_qty = current_qty + payload.quantity_delta
    if new_qty < 0:
        raise HTTPException(status_code=400, detail="Adjustment would make stock negative")

    if bal:
        bal.quantity = new_qty
    else:
        db.add(
            InventoryBalance(
                store_id=principal.user.store_id,
                variant_id=payload.variant_id,
                batch_id=payload.batch_id,
                location_id=payload.location_id,
                quantity=new_qty,
            )
        )

    adj = StockAdjustment(
        store_id=principal.user.store_id,
        variant_id=payload.variant_id,
        batch_id=payload.batch_id,
        location_id=payload.location_id,
        quantity_delta=payload.quantity_delta,
        reason=payload.reason,
        actor_user_id=principal.user.id,
    )
    db.add(adj)
    db.flush()
    db.add(
        StockMovement(
            store_id=principal.user.store_id,
            variant_id=payload.variant_id,
            batch_id=payload.batch_id,
            location_id=payload.location_id,
            movement_type="ADJUSTMENT",
            quantity_delta=payload.quantity_delta,
            reference_type="STOCK_ADJUSTMENT",
            reference_id=str(adj.id),
            actor_user_id=principal.user.id,
            note=payload.reason,
        )
    )
    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="STOCK_ADJUSTMENT",
        entity_type="stock_adjustment",
        entity_id=str(adj.id),
        reason=payload.reason,
        meta={"quantity_delta": payload.quantity_delta},
    )
    db.commit()
    return {"id": str(adj.id), "new_quantity": new_qty}


@router.get("/suppliers")
def list_suppliers(
    principal: StaffPrincipal = Depends(require_permission("purchase.manage")),
    db: Session = Depends(get_db),
):
    suppliers = db.scalars(
        select(Supplier).where(Supplier.store_id == principal.user.store_id).order_by(asc(Supplier.name))
    ).all()
    out = []
    for s in suppliers:
        invs = db.scalars(
            select(SupplierInvoice).where(SupplierInvoice.supplier_id == s.id)
        ).all()
        payable = sum(i.total_paise - i.paid_paise for i in invs)
        out.append(
            {
                "id": str(s.id),
                "name": s.name,
                "contact_name": s.contact_name,
                "phone": s.phone,
                "email": s.email,
                "gstin": s.gstin,
                "payment_terms_days": s.payment_terms_days,
                "payable_paise": payable,
            }
        )
    return {"suppliers": out}


@router.post("/suppliers")
def create_supplier(
    payload: SupplierPayload,
    principal: StaffPrincipal = Depends(require_permission("purchase.manage")),
    db: Session = Depends(get_db),
):
    sup = Supplier(store_id=principal.user.store_id, **payload.model_dump())
    db.add(sup)
    db.commit()
    return {"id": str(sup.id), "name": sup.name}


@router.get("/purchase-orders")
def list_purchase_orders(
    principal: StaffPrincipal = Depends(require_permission("purchase.manage")),
    db: Session = Depends(get_db),
):
    pos = db.scalars(
        select(PurchaseOrder)
        .options(joinedload(PurchaseOrder.items))
        .where(PurchaseOrder.store_id == principal.user.store_id)
        .order_by(desc(PurchaseOrder.created_at))
    ).unique().all()
    sup_map = {s.id: s.name for s in db.scalars(select(Supplier)).all()}
    return {
        "purchase_orders": [
            {
                "id": str(po.id),
                "po_number": po.po_number,
                "supplier_id": str(po.supplier_id),
                "supplier_name": sup_map.get(po.supplier_id, "Supplier"),
                "status": po.status,
                "expected_date": po.expected_date.isoformat() if po.expected_date else None,
                "items": [
                    {
                        "id": str(it.id),
                        "variant_id": str(it.variant_id),
                        "ordered_qty": it.ordered_qty,
                        "received_qty": it.received_qty,
                        "unit_cost_paise": it.unit_cost_paise,
                    }
                    for it in po.items
                ],
            }
            for po in pos
        ]
    }


@router.post("/purchase-orders")
def create_purchase_order(
    payload: PoCreatePayload,
    principal: StaffPrincipal = Depends(require_permission("purchase.manage")),
    db: Session = Depends(get_db),
):
    po = PurchaseOrder(
        store_id=principal.user.store_id,
        supplier_id=payload.supplier_id,
        po_number=f"PO-{secrets.token_hex(4).upper()}",
        status="OPEN",
        expected_date=payload.expected_date,
        notes=payload.notes,
        created_by_user_id=principal.user.id,
    )
    db.add(po)
    db.flush()
    for it in payload.items:
        db.add(
            PurchaseOrderItem(
                purchase_order_id=po.id,
                variant_id=it.variant_id,
                ordered_qty=it.ordered_qty,
                unit_cost_paise=it.unit_cost_paise,
            )
        )
    db.commit()
    return {"id": str(po.id), "po_number": po.po_number}


@router.post("/goods-receipts")
def create_goods_receipt(
    payload: GrnCreatePayload,
    principal: StaffPrincipal = Depends(require_permission("purchase.manage")),
    db: Session = Depends(get_db),
):
    grn = GoodsReceipt(
        store_id=principal.user.store_id,
        purchase_order_id=payload.purchase_order_id,
        supplier_id=payload.supplier_id,
        location_id=payload.location_id,
        grn_number=f"GRN-{secrets.token_hex(4).upper()}",
        received_by_user_id=principal.user.id,
        notes=payload.notes,
    )
    db.add(grn)
    db.flush()

    total_cost_paise = 0
    for item in payload.items:
        batch = db.scalar(
            select(InventoryBatch).where(
                InventoryBatch.store_id == principal.user.store_id,
                InventoryBatch.variant_id == item.variant_id,
                InventoryBatch.batch_number == item.batch_number.strip(),
            )
        )
        if not batch:
            batch = InventoryBatch(
                store_id=principal.user.store_id,
                variant_id=item.variant_id,
                batch_number=item.batch_number.strip(),
                unit_purchase_cost_paise=item.unit_cost_paise,
                manufacturing_date=item.manufacturing_date,
                expiry_date=item.expiry_date,
            )
            db.add(batch)
            db.flush()

        bal = db.scalar(
            select(InventoryBalance).where(
                InventoryBalance.batch_id == batch.id,
                InventoryBalance.location_id == payload.location_id,
            ).with_for_update()
        )
        if bal:
            bal.quantity += item.quantity
        else:
            db.add(
                InventoryBalance(
                    store_id=principal.user.store_id,
                    variant_id=item.variant_id,
                    batch_id=batch.id,
                    location_id=payload.location_id,
                    quantity=item.quantity,
                )
            )

        db.add(
            GoodsReceiptItem(
                goods_receipt_id=grn.id,
                purchase_order_item_id=item.purchase_order_item_id,
                variant_id=item.variant_id,
                batch_id=batch.id,
                quantity=item.quantity,
                unit_cost_paise=item.unit_cost_paise,
            )
        )
        db.add(
            StockMovement(
                store_id=principal.user.store_id,
                variant_id=item.variant_id,
                batch_id=batch.id,
                location_id=payload.location_id,
                movement_type="GRN",
                quantity_delta=item.quantity,
                reference_type="GOODS_RECEIPT",
                reference_id=str(grn.id),
                actor_user_id=principal.user.id,
                note=f"GRN {grn.grn_number}",
            )
        )
        if item.purchase_order_item_id:
            po_item = db.get(PurchaseOrderItem, item.purchase_order_item_id)
            if po_item:
                po_item.received_qty += item.quantity

        total_cost_paise += item.quantity * item.unit_cost_paise

    # Update PO status (PARTIAL vs RECEIVED per PRD T25)
    if payload.purchase_order_id:
        po = db.scalar(
            select(PurchaseOrder).options(joinedload(PurchaseOrder.items)).where(PurchaseOrder.id == payload.purchase_order_id)
        )
        if po:
            all_done = all(pi.received_qty >= pi.ordered_qty for pi in po.items)
            any_rec = any(pi.received_qty > 0 for pi in po.items)
            po.status = "RECEIVED" if all_done else ("PARTIAL" if any_rec else po.status)

    if payload.supplier_invoice_number:
        today = store_today()
        db.add(
            SupplierInvoice(
                store_id=principal.user.store_id,
                supplier_id=payload.supplier_id,
                goods_receipt_id=grn.id,
                invoice_number=payload.supplier_invoice_number,
                invoice_date=today,
                due_date=payload.invoice_due_date,
                total_paise=total_cost_paise,
                paid_paise=0,
                status="UNPAID",
            )
        )

    db.commit()
    return {"id": str(grn.id), "grn_number": grn.grn_number, "total_cost_paise": total_cost_paise}


@router.get("/supplier-invoices")
def list_supplier_invoices(
    principal: StaffPrincipal = Depends(require_permission("purchase.manage")),
    db: Session = Depends(get_db),
):
    invs = db.scalars(
        select(SupplierInvoice)
        .where(SupplierInvoice.store_id == principal.user.store_id)
        .order_by(desc(SupplierInvoice.invoice_date))
    ).all()
    sup_map = {s.id: s.name for s in db.scalars(select(Supplier)).all()}
    return {
        "invoices": [
            {
                "id": str(i.id),
                "supplier_id": str(i.supplier_id),
                "supplier_name": sup_map.get(i.supplier_id, "Supplier"),
                "invoice_number": i.invoice_number,
                "invoice_date": i.invoice_date.isoformat(),
                "due_date": i.due_date.isoformat() if i.due_date else None,
                "total_paise": i.total_paise,
                "paid_paise": i.paid_paise,
                "status": i.status,
            }
            for i in invs
        ]
    }


@router.post("/supplier-payments")
def create_supplier_payment(
    payload: SupplierPayPayload,
    principal: StaffPrincipal = Depends(require_permission("supplier.pay")),
    db: Session = Depends(get_db),
):
    pay = SupplierPayment(
        store_id=principal.user.store_id,
        supplier_id=payload.supplier_id,
        supplier_invoice_id=payload.supplier_invoice_id,
        amount_paise=payload.amount_paise,
        payment_method=payload.payment_method,
        reference=payload.reference,
        created_by_user_id=principal.user.id,
    )
    db.add(pay)

    if payload.supplier_invoice_id:
        inv = db.get(SupplierInvoice, payload.supplier_invoice_id)
        if inv:
            inv.paid_paise = min(inv.total_paise, inv.paid_paise + payload.amount_paise)
            inv.status = "PAID" if inv.paid_paise >= inv.total_paise else "PARTIAL"

    db.commit()
    return {"id": str(pay.id), "ok": True}


@router.post("/supplier-returns")
def create_supplier_return(
    payload: SupplierReturnPayload,
    principal: StaffPrincipal = Depends(require_permission("purchase.manage")),
    db: Session = Depends(get_db),
):
    bal = db.scalar(
        select(InventoryBalance).where(
            InventoryBalance.batch_id == payload.batch_id,
            InventoryBalance.location_id == payload.location_id,
        ).with_for_update()
    )
    if not bal or bal.quantity < payload.quantity:
        raise HTTPException(status_code=409, detail="Insufficient batch stock for supplier return")
    batch = db.get(InventoryBatch, payload.batch_id)
    bal.quantity -= payload.quantity

    credit_paise = payload.quantity * (batch.unit_purchase_cost_paise if batch else 0)
    sret = SupplierReturn(
        store_id=principal.user.store_id,
        supplier_id=payload.supplier_id,
        supplier_invoice_id=payload.supplier_invoice_id,
        return_number=f"SRET-{secrets.token_hex(4).upper()}",
        total_credit_paise=credit_paise,
        reason=payload.reason,
        created_by_user_id=principal.user.id,
    )
    db.add(sret)
    db.flush()
    db.add(
        SupplierReturnItem(
            supplier_return_id=sret.id,
            batch_id=payload.batch_id,
            location_id=payload.location_id,
            quantity=payload.quantity,
            unit_cost_paise=batch.unit_purchase_cost_paise if batch else 0,
        )
    )
    db.add(
        StockMovement(
            store_id=principal.user.store_id,
            variant_id=bal.variant_id,
            batch_id=payload.batch_id,
            location_id=payload.location_id,
            movement_type="SUPPLIER_RETURN",
            quantity_delta=-payload.quantity,
            reference_type="SUPPLIER_RETURN",
            reference_id=str(sret.id),
            actor_user_id=principal.user.id,
            note=payload.reason,
        )
    )
    if payload.supplier_invoice_id:
        inv = db.get(SupplierInvoice, payload.supplier_invoice_id)
        if inv:
            inv.total_paise = max(0, inv.total_paise - credit_paise)
            if inv.paid_paise >= inv.total_paise:
                inv.status = "PAID"
    db.commit()
    return {"id": str(sret.id), "return_number": sret.return_number, "total_credit_paise": credit_paise}


@router.get("/export-csv")
def export_inventory_csv(
    principal: StaffPrincipal = Depends(require_permission("inventory.import_export")),
    db: Session = Depends(get_db),
):
    variants = db.scalars(
        select(ProductVariant)
        .options(
            joinedload(ProductVariant.product).joinedload(Product.brand),
            joinedload(ProductVariant.product).joinedload(Product.category),
            joinedload(ProductVariant.product).joinedload(Product.image),
            joinedload(ProductVariant.barcodes),
        )
        .where(ProductVariant.store_id == principal.user.store_id)
        .order_by(asc(ProductVariant.sku))
    ).unique().all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "sku",
        "product_name",
        "variant_name",
        "slug",
        "brand",
        "category",
        "short_tagline",
        "description",
        "ingredients",
        "hsn_code",
        "gst_rate_pct",
        "is_tax_inclusive",
        "is_featured",
        "size_label",
        "flavour_label",
        "barcode",
        "mrp_inr",
        "regular_price_inr",
        "member_price_inr",
        "low_stock_threshold",
        "estimated_restock_date",
        "image_url",
    ])
    for v in variants:
        p = v.product
        writer.writerow([
            v.sku,
            p.name if p else "",
            v.name,
            p.slug if p else "",
            p.brand.name if (p and p.brand) else "",
            p.category.name if (p and p.category) else "",
            p.short_tagline if (p and p.short_tagline) else "",
            p.description if (p and p.description) else "",
            p.ingredients if (p and p.ingredients) else "",
            p.hsn_code if (p and p.hsn_code) else "",
            f"{p.gst_rate_bps / 100:.2f}" if p else "0.00",
            "true" if (p and p.is_tax_inclusive) else "false",
            "true" if (p and p.is_featured) else "false",
            v.size_label or "",
            v.flavour_label or "",
            v.barcodes[0].barcode if v.barcodes else "",
            f"{v.mrp_paise / 100:.2f}",
            f"{v.regular_price_paise / 100:.2f}",
            f"{v.member_price_paise / 100:.2f}",
            v.low_stock_threshold,
            v.estimated_restock_date.isoformat() if v.estimated_restock_date else "",
            p.image.url if (p and p.image) else "",
        ])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=gymsporties-inventory-full.csv"},
    )


@router.post("/import-csv")
def import_inventory_csv(
    file: UploadFile = File(...),
    principal: StaffPrincipal = Depends(require_permission("inventory.import_export")),
    db: Session = Depends(get_db),
):
    raw = file.file.read().decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(raw))
    total = 0
    success = 0
    errors = []

    def _opt(val: str | None) -> str | None:
        if val is None:
            return None
        s = val.strip()
        return s if s else None

    for idx, row in enumerate(reader, start=2):
        total += 1
        try:
            sku = (row.get("sku") or "").strip().upper()
            if not sku:
                raise ValueError("Missing sku")
            v = db.scalar(
                select(ProductVariant)
                .options(joinedload(ProductVariant.product))
                .where(
                    ProductVariant.store_id == principal.user.store_id,
                    ProductVariant.sku == sku,
                )
            )
            if v:
                if _opt(row.get("variant_name")):
                    v.name = row["variant_name"].strip()
                if "size_label" in row:
                    v.size_label = _opt(row.get("size_label"))
                if "flavour_label" in row:
                    v.flavour_label = _opt(row.get("flavour_label"))
                if _opt(row.get("mrp_inr")):
                    v.mrp_paise = round(float(row["mrp_inr"]) * 100)
                if _opt(row.get("regular_price_inr")):
                    v.regular_price_paise = round(float(row["regular_price_inr"]) * 100)
                if _opt(row.get("member_price_inr")):
                    v.member_price_paise = round(float(row["member_price_inr"]) * 100)
                if _opt(row.get("low_stock_threshold")):
                    v.low_stock_threshold = int(row["low_stock_threshold"])
                if "estimated_restock_date" in row:
                    rd = _opt(row.get("estimated_restock_date"))
                    v.estimated_restock_date = date.fromisoformat(rd) if rd else None

                p = v.product
                if p:
                    if _opt(row.get("product_name")):
                        p.name = row["product_name"].strip()
                    if "short_tagline" in row:
                        p.short_tagline = _opt(row.get("short_tagline"))
                    if "description" in row:
                        p.description = _opt(row.get("description"))
                    if "ingredients" in row:
                        p.ingredients = _opt(row.get("ingredients"))
                    if "hsn_code" in row:
                        p.hsn_code = _opt(row.get("hsn_code"))
                    if _opt(row.get("gst_rate_pct")) is not None:
                        p.gst_rate_bps = round(float(row["gst_rate_pct"]) * 100)
                    if _opt(row.get("is_tax_inclusive")) is not None:
                        p.is_tax_inclusive = row["is_tax_inclusive"].strip().lower() in {"true", "1", "yes"}
                    if _opt(row.get("is_featured")) is not None:
                        p.is_featured = row["is_featured"].strip().lower() in {"true", "1", "yes"}
                    if _opt(row.get("brand")):
                        bname = row["brand"].strip()
                        bslug = "-".join(bname.lower().split())
                        brand = db.scalar(select(Brand).where(Brand.slug == bslug))
                        if not brand:
                            brand = Brand(name=bname, slug=bslug)
                            db.add(brand)
                            db.flush()
                        p.brand_id = brand.id
                    if _opt(row.get("category")):
                        cname = row["category"].strip()
                        cslug = "-".join(cname.lower().replace("&", " ").split())
                        cat = db.scalar(select(Category).where((Category.slug == cslug) | (Category.name.ilike(cname))))
                        if not cat:
                            cat = Category(name=cname, slug=cslug)
                            db.add(cat)
                            db.flush()
                        p.category_id = cat.id
                    if _opt(row.get("image_url")):
                        img = db.scalar(select(ProductImage).where(ProductImage.product_id == p.id))
                        if img:
                            img.url = row["image_url"].strip()
                        else:
                            db.add(ProductImage(product_id=p.id, url=row["image_url"].strip(), alt_text=p.name))
                success += 1
            else:
                # Create new product + variant from CSV when SKU doesn't exist yet
                pname = _opt(row.get("product_name"))
                vname = _opt(row.get("variant_name")) or "Standard"
                if not pname:
                    raise ValueError(f"Unknown SKU {sku} and missing product_name to create")
                slug = _opt(row.get("slug")) or f"{pname}-{sku}".lower().replace(" ", "-")
                brand_id = None
                if _opt(row.get("brand")):
                    bname = row["brand"].strip()
                    bslug = "-".join(bname.lower().split())
                    brand = db.scalar(select(Brand).where(Brand.slug == bslug))
                    if not brand:
                        brand = Brand(name=bname, slug=bslug)
                        db.add(brand)
                        db.flush()
                    brand_id = brand.id
                cat_id = None
                if _opt(row.get("category")):
                    cname = row["category"].strip()
                    cslug = "-".join(cname.lower().replace("&", " ").split())
                    cat = db.scalar(select(Category).where((Category.slug == cslug) | (Category.name.ilike(cname))))
                    if not cat:
                        cat = Category(name=cname, slug=cslug)
                        db.add(cat)
                        db.flush()
                    cat_id = cat.id
                p = Product(
                    store_id=principal.user.store_id,
                    brand_id=brand_id,
                    category_id=cat_id,
                    name=pname,
                    slug=slug,
                    short_tagline=_opt(row.get("short_tagline")),
                    description=_opt(row.get("description")),
                    ingredients=_opt(row.get("ingredients")),
                    hsn_code=_opt(row.get("hsn_code")),
                    gst_rate_bps=round(float(row["gst_rate_pct"]) * 100) if _opt(row.get("gst_rate_pct")) else 0,
                    is_tax_inclusive=(row.get("is_tax_inclusive") or "true").strip().lower() in {"true", "1", "yes"},
                    is_featured=(row.get("is_featured") or "false").strip().lower() in {"true", "1", "yes"},
                )
                db.add(p)
                db.flush()
                if _opt(row.get("image_url")):
                    db.add(ProductImage(product_id=p.id, url=row["image_url"].strip(), alt_text=pname))
                nv = ProductVariant(
                    store_id=principal.user.store_id,
                    product_id=p.id,
                    sku=sku,
                    name=vname,
                    size_label=_opt(row.get("size_label")),
                    flavour_label=_opt(row.get("flavour_label")),
                    mrp_paise=round(float(row.get("mrp_inr") or 0) * 100),
                    regular_price_paise=round(float(row.get("regular_price_inr") or 0) * 100),
                    member_price_paise=round(float(row.get("member_price_inr") or 0) * 100),
                    low_stock_threshold=int(row["low_stock_threshold"]) if _opt(row.get("low_stock_threshold")) else 5,
                )
                db.add(nv)
                db.flush()
                db.add(
                    VariantBarcode(
                        store_id=principal.user.store_id,
                        variant_id=nv.id,
                        barcode=_opt(row.get("barcode")) or f"GS{secrets.token_hex(4).upper()}",
                        barcode_type="MANUFACTURER" if _opt(row.get("barcode")) else "INTERNAL",
                    )
                )
                success += 1
        except Exception as exc:
            errors.append({"row": idx, "error": str(exc)})

    job = ImportJob(
        store_id=principal.user.store_id,
        import_type="INVENTORY_FULL_CSV",
        filename=file.filename or "upload.csv",
        total_rows=total,
        success_rows=success,
        error_rows_json=errors,
        uploaded_by_user_id=principal.user.id,
    )
    db.add(job)
    db.commit()
    return {"total_rows": total, "success_rows": success, "errors": errors}


@router.get("/purchases/template-xlsx")
def download_purchase_template_xlsx(
    _principal: StaffPrincipal = Depends(require_permission("purchase.manage")),
):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    from openpyxl.utils import get_column_letter

    wb = Workbook()
    ws = wb.active
    ws.title = "PurchaseItems"
    headers = [
        "sku",
        "product_name",
        "variant_name",
        "brand",
        "category",
        "barcode",
        "batch_number",
        "quantity",
        "unit_cost_inr",
        "mrp_inr",
        "regular_price_inr",
        "member_price_inr",
        "expiry_date",
        "hsn_code",
        "gst_rate_pct",
        "image_url",
        "line_cost_total_inr",
        "margin_pct",
    ]
    ws.append(headers)

    header_fill = PatternFill(start_color="1C1B1B", end_color="1C1B1B", fill_type="solid")
    header_font = Font(color="FFB70F", bold=True)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font

    ws.append([
        "GS-WHEY-1KG",
        "Whey Isolate 1kg",
        "1 kg Chocolate",
        "GymSporties",
        "Whey & Protein",
        "8901234500011",
        "B26-12A",
        10,
        1800,
        2999,
        2699,
        2399,
        "2027-12-31",
        "2106",
        18,
        "",
        None,
        None,
    ])

    # Apply formulas across rows 2..501 for line_cost_total_inr & margin_pct + text formats for barcode/HSN
    for r_idx in range(2, 502):
        ws.cell(row=r_idx, column=6).number_format = "@"
        ws.cell(row=r_idx, column=14).number_format = "@"
        ws.cell(row=r_idx, column=17).value = f'=IF(AND(H{r_idx}="",I{r_idx}=""),"",N(H{r_idx})*N(I{r_idx}))'
        ws.cell(row=r_idx, column=18).value = f'=IF(OR(K{r_idx}="",I{r_idx}="",N(K{r_idx})=0),"",ROUND((N(K{r_idx})-N(I{r_idx}))/N(K{r_idx})*100,1))'

    widths = [16, 24, 20, 18, 18, 18, 14, 10, 14, 12, 16, 16, 14, 12, 13, 36, 18, 12]
    for idx, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(idx)].width = w

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="purchase-import-template.xlsx"'},
    )


@router.post("/purchases/import-excel")
async def import_purchase_excel(
    file: UploadFile = File(...),
    supplier_id: str | None = Form(default=None),
    supplier_invoice_number: str | None = Form(default=None),
    principal: StaffPrincipal = Depends(require_permission("purchase.manage")),
    db: Session = Depends(get_db),
):
    from openpyxl import load_workbook

    raw = await file.read()
    filename = (file.filename or "purchase.xlsx").lower()
    rows_dicts: list[dict[str, str]] = []

    if filename.endswith(".csv"):
        text = raw.decode("utf-8-sig", errors="replace")
        reader = csv.DictReader(io.StringIO(text))
        for r in reader:
            rows_dicts.append({(k or "").strip().lower(): (v or "").strip() for k, v in r.items() if k})
    else:
        wb = load_workbook(io.BytesIO(raw), data_only=True)
        ws = wb.active
        all_rows = list(ws.iter_rows(values_only=True))
        if not all_rows:
            raise HTTPException(status_code=400, detail="Uploaded Excel file is empty")
        headers = [str(h or "").strip().lower().replace(" ", "_") for h in all_rows[0]]
        for vals in all_rows[1:]:
            if not any(v is not None and str(v).strip() != "" for v in vals):
                continue
            row_map: dict[str, str] = {}
            for i, h in enumerate(headers):
                if not h or i >= len(vals):
                    continue
                val = vals[i]
                if isinstance(val, datetime):
                    row_map[h] = val.date().isoformat()
                elif isinstance(val, date):
                    row_map[h] = val.isoformat()
                elif val is not None:
                    row_map[h] = str(val).strip()
                else:
                    row_map[h] = ""
            rows_dicts.append(row_map)

    if not rows_dicts:
        raise HTTPException(status_code=400, detail="No purchase rows found in uploaded file")

    store_loc = db.scalar(
        select(StockLocation).where(
            StockLocation.store_id == principal.user.store_id,
            StockLocation.location_type == "STORE",
            StockLocation.is_active.is_(True),
        )
    )
    if not store_loc:
        raise HTTPException(status_code=500, detail="Store stock location not found")

    sup: Supplier | None = None
    if supplier_id:
        try:
            sup = db.get(Supplier, uuid.UUID(supplier_id))
        except ValueError:
            sup = None
    if not sup:
        sup = db.scalar(select(Supplier).where(Supplier.store_id == principal.user.store_id, Supplier.is_active.is_(True)))
    if not sup:
        sup = Supplier(store_id=principal.user.store_id, name="General Supplier")
        db.add(sup)
        db.flush()

    grn = GoodsReceipt(
        store_id=principal.user.store_id,
        supplier_id=sup.id,
        location_id=store_loc.id,
        grn_number=f"GRN-{secrets.token_hex(4).upper()}",
        received_by_user_id=principal.user.id,
        notes=f"Purchase Excel import ({file.filename})",
    )
    db.add(grn)
    db.flush()

    def _pick(row: dict[str, str], *keys: str) -> str:
        for k in keys:
            if row.get(k):
                return row[k].strip()
        return ""

    def _num(val: str, default: float = 0.0) -> float:
        try:
            return float(val.replace(",", "").strip()) if val else default
        except ValueError:
            return default

    total_rows = len(rows_dicts)
    added_items = 0
    created_skus = 0
    total_qty = 0
    total_cost_paise = 0
    errors: list[dict] = []

    for idx, row in enumerate(rows_dicts, start=2):
        try:
            sku = _pick(row, "sku", "item_code", "product_code")
            pname = _pick(row, "product_name", "name", "item_name", "product")
            vname = _pick(row, "variant_name", "variant", "size") or "Standard"
            barcode = _pick(row, "barcode", "ean", "upc")
            qty = int(_num(_pick(row, "quantity", "qty", "units"), 0))
            if qty <= 0:
                raise ValueError("Quantity must be > 0")
            if not sku and not pname:
                raise ValueError("SKU or Product Name is required")

            variant: ProductVariant | None = None
            if sku:
                variant = db.scalar(
                    select(ProductVariant).where(
                        ProductVariant.store_id == principal.user.store_id,
                        func.lower(ProductVariant.sku) == sku.lower(),
                    )
                )
            if not variant and barcode:
                vb = db.scalar(
                    select(VariantBarcode).where(
                        VariantBarcode.store_id == principal.user.store_id,
                        VariantBarcode.barcode == barcode,
                    )
                )
                if vb:
                    variant = db.get(ProductVariant, vb.variant_id)

            unit_cost_paise = round(_num(_pick(row, "unit_cost_inr", "unit_cost", "cost_inr", "purchase_price", "cost"), 0) * 100)
            mrp_paise = round(_num(_pick(row, "mrp_inr", "mrp"), 0) * 100)
            reg_paise = round(_num(_pick(row, "regular_price_inr", "regular_price", "selling_price", "price"), 0) * 100)
            mem_paise = round(_num(_pick(row, "member_price_inr", "member_price"), 0) * 100)

            if not variant:
                final_sku = sku or f"GS-{secrets.token_hex(3).upper()}"
                final_name = pname or final_sku
                brand_name = _pick(row, "brand", "brand_name")
                cat_name = _pick(row, "category", "category_name")

                brand_id = None
                if brand_name:
                    b = db.scalar(select(Brand).where(func.lower(Brand.name) == brand_name.lower()))
                    if not b:
                        b = Brand(name=brand_name, slug=f"{brand_name.lower().replace(' ', '-')}-{secrets.token_hex(2)}")
                        db.add(b)
                        db.flush()
                    brand_id = b.id

                cat_id = None
                if cat_name:
                    c = db.scalar(select(Category).where(func.lower(Category.name) == cat_name.lower()))
                    if not c:
                        c = Category(name=cat_name, slug=f"{cat_name.lower().replace(' ', '-')}-{secrets.token_hex(2)}")
                        db.add(c)
                        db.flush()
                    cat_id = c.id

                slug_base = "".join(ch if ch.isalnum() else "-" for ch in final_name.lower()).strip("-") or "product"
                prod = Product(
                    store_id=principal.user.store_id,
                    brand_id=brand_id,
                    category_id=cat_id,
                    name=final_name,
                    slug=f"{slug_base[:60]}-{secrets.token_hex(2)}",
                    hsn_code=_pick(row, "hsn_code", "hsn") or None,
                    gst_rate_bps=round(_num(_pick(row, "gst_rate_pct", "gst_pct", "gst"), 0) * 100),
                )
                db.add(prod)
                db.flush()

                img_url = _pick(row, "image_url", "image", "img_url")
                if img_url:
                    db.add(ProductImage(product_id=prod.id, url=img_url, alt_text=final_name))

                eff_reg = reg_paise or mrp_paise or unit_cost_paise
                eff_mrp = mrp_paise or eff_reg
                eff_mem = mem_paise or eff_reg
                variant = ProductVariant(
                    store_id=principal.user.store_id,
                    product_id=prod.id,
                    sku=final_sku,
                    name=vname,
                    mrp_paise=eff_mrp,
                    regular_price_paise=eff_reg,
                    member_price_paise=eff_mem,
                )
                db.add(variant)
                db.flush()
                db.add(
                    VariantBarcode(
                        store_id=principal.user.store_id,
                        variant_id=variant.id,
                        barcode=barcode or f"GS{secrets.token_hex(4).upper()}",
                        barcode_type="MANUFACTURER" if barcode else "INTERNAL",
                    )
                )
                created_skus += 1

            batch_no = _pick(row, "batch_number", "batch_no", "batch") or f"B-{date.today().strftime('%y%m')}-{secrets.token_hex(2).upper()}"
            exp_raw = _pick(row, "expiry_date", "expiry", "exp_date")
            exp_date: date | None = None
            if exp_raw:
                try:
                    exp_date = date.fromisoformat(exp_raw[:10])
                except ValueError:
                    exp_date = None

            batch = db.scalar(
                select(InventoryBatch).where(
                    InventoryBatch.store_id == principal.user.store_id,
                    InventoryBatch.variant_id == variant.id,
                    InventoryBatch.batch_number == batch_no,
                )
            )
            if not batch:
                batch = InventoryBatch(
                    store_id=principal.user.store_id,
                    variant_id=variant.id,
                    batch_number=batch_no,
                    unit_purchase_cost_paise=unit_cost_paise,
                    expiry_date=exp_date,
                )
                db.add(batch)
                db.flush()

            bal = db.scalar(
                select(InventoryBalance).where(
                    InventoryBalance.batch_id == batch.id,
                    InventoryBalance.location_id == store_loc.id,
                ).with_for_update()
            )
            if bal:
                bal.quantity += qty
            else:
                db.add(
                    InventoryBalance(
                        store_id=principal.user.store_id,
                        variant_id=variant.id,
                        batch_id=batch.id,
                        location_id=store_loc.id,
                        quantity=qty,
                    )
                )

            db.add(
                GoodsReceiptItem(
                    goods_receipt_id=grn.id,
                    variant_id=variant.id,
                    batch_id=batch.id,
                    quantity=qty,
                    unit_cost_paise=unit_cost_paise,
                )
            )
            db.add(
                StockMovement(
                    store_id=principal.user.store_id,
                    variant_id=variant.id,
                    batch_id=batch.id,
                    location_id=store_loc.id,
                    movement_type="GRN",
                    quantity_delta=qty,
                    reference_type="GOODS_RECEIPT",
                    reference_id=str(grn.id),
                    actor_user_id=principal.user.id,
                    note=f"Purchase Excel {grn.grn_number}",
                )
            )
            added_items += 1
            total_qty += qty
            total_cost_paise += qty * unit_cost_paise
        except Exception as exc:
            errors.append({"row": idx, "error": str(exc)})

    inv_no = (supplier_invoice_number or "").strip() or f"PINV-{grn.grn_number}"
    if added_items > 0:
        db.add(
            SupplierInvoice(
                store_id=principal.user.store_id,
                supplier_id=sup.id,
                goods_receipt_id=grn.id,
                invoice_number=inv_no,
                total_paise=total_cost_paise,
                paid_paise=0,
                status="UNPAID",
            )
        )

    db.add(
        ImportJob(
            store_id=principal.user.store_id,
            import_type="PURCHASE_EXCEL",
            filename=file.filename or "purchase.xlsx",
            total_rows=total_rows,
            success_rows=added_items,
            error_rows_json=errors,
            uploaded_by_user_id=principal.user.id,
        )
    )
    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="PURCHASE_EXCEL_IMPORTED",
        entity_type="goods_receipt",
        entity_id=str(grn.id),
        meta={"grn_number": grn.grn_number, "added_items": added_items, "total_qty": total_qty},
    )
    db.commit()
    return {
        "grn_number": grn.grn_number,
        "invoice_number": inv_no,
        "total_rows": total_rows,
        "added_items": added_items,
        "created_skus": created_skus,
        "total_qty": total_qty,
        "total_cost_paise": total_cost_paise,
        "errors": errors,
    }


class BestSellersUpdatePayload(BaseModel):
    product_ids: list[uuid.UUID]


@router.get("/best-sellers")
def get_best_sellers_manager(
    principal: StaffPrincipal = Depends(require_permission("inventory.view")),
    db: Session = Depends(get_db),
):
    cats = db.scalars(
        select(Category).where(Category.is_active.is_(True)).order_by(asc(Category.sort_order), asc(Category.name))
    ).all()
    products = db.scalars(
        select(Product)
        .options(joinedload(Product.variants), joinedload(Product.brand), joinedload(Product.category))
        .where(Product.store_id == principal.user.store_id, Product.is_active.is_(True))
        .order_by(asc(Product.name))
    ).unique().all()

    return {
        "categories": [{"id": str(c.id), "name": c.name} for c in cats],
        "products": [
            {
                "id": str(p.id),
                "name": p.name,
                "category_id": str(p.category_id) if p.category_id else None,
                "category_name": p.category.name if p.category else "Uncategorized",
                "brand_name": p.brand.name if p.brand else None,
                "is_featured": p.is_featured,
                "skus": [v.sku for v in p.variants if v.is_active],
                "regular_price_paise": next(
                    (v.regular_price_paise for v in p.variants if v.is_active),
                    0,
                ),
            }
            for p in products
        ],
    }


@router.put("/best-sellers")
def update_best_sellers(
    payload: BestSellersUpdatePayload,
    principal: StaffPrincipal = Depends(require_permission("inventory.manage")),
    db: Session = Depends(get_db),
):
    selected_ids = set(payload.product_ids)
    products = db.scalars(
        select(Product).where(Product.store_id == principal.user.store_id, Product.is_active.is_(True))
    ).all()
    featured_count = 0
    for p in products:
        is_sel = p.id in selected_ids
        p.is_featured = is_sel
        if is_sel:
            featured_count += 1

    record_audit(
        db,
        store_id=principal.user.store_id,
        actor_type="STAFF",
        actor_id=str(principal.user.id),
        action="BEST_SELLERS_UPDATED",
        entity_type="product",
        entity_id="best_sellers",
        meta={"featured_count": featured_count},
    )
    db.commit()
    return {"ok": True, "featured_count": featured_count}


@router.post("/media/bulk-upload")
async def bulk_upload_webp_media(
    files: list[UploadFile] = File(...),
    _principal: StaffPrincipal = Depends(require_permission("inventory.manage")),
):
    import os
    from pathlib import Path
    from app.core.config import get_settings

    settings = get_settings()
    blob_token = settings.BLOB_READ_WRITE_TOKEN or os.getenv("BLOB_READ_WRITE_TOKEN")
    cloud_name = settings.CLOUDINARY_CLOUD_NAME or os.getenv("CLOUDINARY_CLOUD_NAME")
    cloud_preset = settings.CLOUDINARY_UPLOAD_PRESET or os.getenv("CLOUDINARY_UPLOAD_PRESET")

    uploaded: list[dict] = []
    errors: list[dict] = []
    provider = "vercel_blob" if blob_token else ("cloudinary" if (cloud_name and cloud_preset) else "local")

    async with httpx.AsyncClient(timeout=30.0) as client:
        for f in files:
            orig_name = Path(f.filename or "image.webp").name
            ext = Path(orig_name).suffix.lower() or ".webp"
            if ext not in {".webp", ".png", ".jpg", ".jpeg", ".avif"}:
                errors.append({"filename": orig_name, "error": "Unsupported format (use .webp, .png, .jpg, or .avif)"})
                continue

            raw = await f.read()
            if not raw:
                errors.append({"filename": orig_name, "error": "Empty file"})
                continue
            if len(raw) > 5 * 1024 * 1024:
                errors.append({"filename": orig_name, "error": "File exceeds 5 MB limit"})
                continue

            safe_stem = "".join(ch if ch.isalnum() or ch in "-_" else "-" for ch in Path(orig_name).stem).strip("-") or "img"
            ctype = f.content_type or ("image/webp" if ext == ".webp" else "image/jpeg")

            if blob_token:
                blob_path = f"products/{safe_stem}-{secrets.token_hex(3)}{ext}"
                res = await client.put(
                    f"https://blob.vercel-storage.com/{blob_path}",
                    content=raw,
                    headers={
                        "Authorization": f"Bearer {blob_token}",
                        "x-content-type": ctype,
                        "x-add-random-suffix": "1",
                    },
                )
                if res.status_code >= 400:
                    errors.append({"filename": orig_name, "error": f"Vercel Blob upload failed ({res.status_code})"})
                    continue
                data = res.json()
                uploaded.append({"filename": orig_name, "url": data.get("url", ""), "size_bytes": len(raw)})
            elif cloud_name and cloud_preset:
                res = await client.post(
                    f"https://api.cloudinary.com/v1_1/{cloud_name}/image/upload",
                    data={"upload_preset": cloud_preset},
                    files={"file": (orig_name, raw, ctype)},
                )
                if res.status_code >= 400:
                    errors.append({"filename": orig_name, "error": f"Cloudinary upload failed ({res.status_code})"})
                    continue
                data = res.json()
                uploaded.append({"filename": orig_name, "url": data.get("secure_url") or data.get("url", ""), "size_bytes": len(raw)})
            else:
                media_dir = settings.storage_path / "media"
                media_dir.mkdir(parents=True, exist_ok=True)
                stored_name = f"{safe_stem}-{secrets.token_hex(4)}{ext}"
                (media_dir / stored_name).write_bytes(raw)
                uploaded.append({
                    "filename": orig_name,
                    "url": f"/api/inventory/media/{stored_name}",
                    "size_bytes": len(raw),
                })

    return {"provider": provider, "uploaded": uploaded, "errors": errors}


@router.get("/media/{filename}")
def serve_local_media(filename: str):
    from pathlib import Path
    from app.core.config import get_settings

    settings = get_settings()
    safe_name = Path(filename).name
    target = settings.storage_path / "media" / safe_name
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Media file not found")
    return FileResponse(
        target,
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )
