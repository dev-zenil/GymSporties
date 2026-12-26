import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import asc, func, select
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.models.catalogue import Brand, Category, Product, ProductVariant
from app.models.core import StockLocation
from app.models.inventory import InventoryBalance, InventoryBatch
from app.services.auth_deps import CustomerPrincipal, get_optional_customer_principal
from app.services.loyalty import store_today
from app.services.membership import get_active_customer_membership

router = APIRouter(tags=["catalogue"])


def _variant_store_stock_map(db: Session, variant_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    if not variant_ids:
        return {}
    today_local = store_today()
    rows = db.execute(
        select(InventoryBalance.variant_id, func.coalesce(func.sum(InventoryBalance.quantity), 0))
        .join(StockLocation, StockLocation.id == InventoryBalance.location_id)
        .join(InventoryBatch, InventoryBatch.id == InventoryBalance.batch_id)
        .where(
            InventoryBalance.variant_id.in_(variant_ids),
            StockLocation.location_type == "STORE",
            StockLocation.is_sellable_pos.is_(True),
            InventoryBatch.is_usable.is_(True),
            (InventoryBatch.expiry_date.is_(None) | (InventoryBatch.expiry_date >= today_local)),
        )
        .group_by(InventoryBalance.variant_id)
    ).all()
    return {vid: int(qty) for vid, qty in rows}


def _serialize_variant(variant: ProductVariant, stock_qty: int, is_active_member: bool) -> dict:
    # PRD Section 4.2 & T01/T02:
    # Guests/non-members see both regular and member prices; active members see member price only.
    payload = {
        "id": str(variant.id),
        "sku": variant.sku,
        "name": variant.name,
        "size_label": variant.size_label,
        "flavour_label": variant.flavour_label,
        "mrp_paise": variant.mrp_paise,
        "member_price_paise": variant.member_price_paise,
        "regular_price_paise": None if is_active_member else variant.regular_price_paise,
        "display_price_paise": variant.member_price_paise if is_active_member else variant.regular_price_paise,
        "in_stock": stock_qty > 0,
        "stock_qty": stock_qty,
        "low_stock": 0 < stock_qty <= variant.low_stock_threshold,
        "estimated_restock_date": variant.estimated_restock_date.isoformat() if (stock_qty == 0 and variant.estimated_restock_date) else None,
        "barcodes": [b.barcode for b in variant.barcodes],
    }
    return {k: v for k, v in payload.items() if v is not None or k in {"in_stock", "stock_qty", "low_stock"}}


@router.get("/api/categories")
def list_categories(db: Session = Depends(get_db)):
    cats = db.scalars(select(Category).where(Category.is_active.is_(True)).order_by(asc(Category.sort_order), asc(Category.name))).all()
    return [{"id": str(c.id), "name": c.name, "slug": c.slug} for c in cats]


@router.get("/api/brands")
def list_brands(db: Session = Depends(get_db)):
    brands = db.scalars(select(Brand).where(Brand.is_active.is_(True)).order_by(asc(Brand.name))).all()
    return [{"id": str(b.id), "name": b.name, "slug": b.slug} for b in brands]


@router.get("/api/public/membership-plans")
def list_public_membership_plans(db: Session = Depends(get_db)):
    from app.models.membership import MembershipPlan

    plans = db.scalars(
        select(MembershipPlan).options(joinedload(MembershipPlan.benefits)).where(MembershipPlan.is_active.is_(True))
    ).unique().all()
    return {
        "plans": [
            {
                "id": str(p.id),
                "code": p.code,
                "name": p.name,
                "description": p.description,
                "duration_value": p.duration_value,
                "duration_unit": p.duration_unit,
                "price_paise": p.price_paise,
                "benefits": [b.title for b in p.benefits],
            }
            for p in plans
        ]
    }


@router.get("/api/public/store")
def get_public_store_info(db: Session = Depends(get_db)):
    from app.models.core import Store

    store = db.scalar(select(Store).where(Store.is_active.is_(True)))
    if not store:
        return {
            "name": "GymSporties",
            "address": "Satved Platinum, Vasant Vihar 2, Nava Naroda, Ahmedabad, Gujarat 382330",
            "phone": "+919033091267",
        }
    address = ", ".join(
        p for p in [store.address_line1, store.city, store.state, store.pincode] if p
    )
    return {
        "name": store.name,
        "address": address,
        "phone": store.phone,
    }


@router.get("/api/public/loyalty-preview")
def get_public_loyalty_preview(db: Session = Depends(get_db)):
    from app.models.core import Store
    from app.models.loyalty import Milestone

    store = db.scalar(select(Store).where(Store.is_active.is_(True)))
    if not store:
        return {"milestones": []}
    from app.services.loyalty import get_active_rule_version

    rv = get_active_rule_version(db, store.id, store_today())
    if not rv:
        return {"milestones": []}
    ms = db.scalars(
        select(Milestone).options(joinedload(Milestone.rewards)).where(Milestone.rule_version_id == rv.id).order_by(Milestone.threshold_paise.asc())
    ).unique().all()
    return {
        "rule_name": rv.name,
        "milestones": [
            {
                "id": str(m.id),
                "title": m.title,
                "threshold_paise": m.threshold_paise,
                "rewards": [{"title": r.title, "reward_type": r.reward_type} for r in m.rewards if r.is_active],
            }
            for m in ms
        ],
    }


@router.get("/api/products")
def list_products(
    search: str | None = Query(default=None),
    category: str | None = Query(default=None),
    minPrice: int | None = Query(default=None, description="Minimum price in paise"),
    maxPrice: int | None = Query(default=None, description="Maximum price in paise"),
    featured: bool | None = Query(default=None),
    customer_principal: CustomerPrincipal | None = Depends(get_optional_customer_principal),
    db: Session = Depends(get_db),
):
    is_active_member = False
    if customer_principal:
        is_active_member = get_active_customer_membership(db, customer_principal.customer.id) is not None

    stmt = (
        select(Product)
        .options(
            joinedload(Product.brand),
            joinedload(Product.category),
            joinedload(Product.image),
            joinedload(Product.variants).joinedload(ProductVariant.barcodes),
        )
        .where(Product.is_active.is_(True))
    )
    if featured is not None:
        stmt = stmt.where(Product.is_featured.is_(featured))
    if category and category.lower() != "all":
        stmt = stmt.join(Category, Category.id == Product.category_id).where(Category.slug == category)

    products = db.scalars(stmt.order_by(asc(Product.name))).unique().all()

    all_variant_ids = [v.id for p in products for v in p.variants if v.is_active]
    stock_map = _variant_store_stock_map(db, all_variant_ids)

    search_q = search.strip().lower() if search else None
    result = []
    for p in products:
        active_variants = [v for v in p.variants if v.is_active]
        if not active_variants:
            continue

        if search_q:
            haystack = " ".join(
                filter(
                    None,
                    [
                        p.name,
                        p.short_tagline,
                        p.brand.name if p.brand else None,
                        p.category.name if p.category else None,
                        *[v.sku for v in active_variants],
                        *[v.name for v in active_variants],
                        *[b.barcode for v in active_variants for b in v.barcodes],
                    ],
                )
            ).lower()
            if search_q not in haystack:
                continue

        serialized_variants = [_serialize_variant(v, stock_map.get(v.id, 0), is_active_member) for v in active_variants]

        if minPrice is not None or maxPrice is not None:
            filtered_variants = []
            for sv in serialized_variants:
                dp = sv["display_price_paise"]
                if minPrice is not None and dp < minPrice:
                    continue
                if maxPrice is not None and dp > maxPrice:
                    continue
                filtered_variants.append(sv)
            if not filtered_variants:
                continue
            serialized_variants = filtered_variants

        item: dict = {
            "id": str(p.id),
            "name": p.name,
            "slug": p.slug,
            "is_featured": p.is_featured,
            "gst_rate_bps": p.gst_rate_bps,
            "is_tax_inclusive": p.is_tax_inclusive,
            "is_active_member": is_active_member,
            "variants": serialized_variants,
        }
        if p.brand:
            item["brand"] = {"id": str(p.brand.id), "name": p.brand.name, "slug": p.brand.slug}
        if p.category:
            item["category"] = {"id": str(p.category.id), "name": p.category.name, "slug": p.category.slug}
        if p.image:
            item["image"] = {"url": p.image.url, "alt_text": p.image.alt_text}
        if p.short_tagline:
            item["short_tagline"] = p.short_tagline
        result.append(item)

    return {"is_active_member": is_active_member, "products": result}


@router.get("/api/products/{slug}")
def get_product_detail(
    slug: str,
    customer_principal: CustomerPrincipal | None = Depends(get_optional_customer_principal),
    db: Session = Depends(get_db),
):
    is_active_member = False
    if customer_principal:
        is_active_member = get_active_customer_membership(db, customer_principal.customer.id) is not None

    product = db.scalar(
        select(Product)
        .options(
            joinedload(Product.brand),
            joinedload(Product.category),
            joinedload(Product.image),
            joinedload(Product.variants).joinedload(ProductVariant.barcodes),
        )
        .where(Product.slug == slug, Product.is_active.is_(True))
    )
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    active_variants = [v for v in product.variants if v.is_active]
    stock_map = _variant_store_stock_map(db, [v.id for v in active_variants])

    # PRD T18: Optional product metadata omitted when absent so empty blocks never render
    resp: dict = {
        "id": str(product.id),
        "name": product.name,
        "slug": product.slug,
        "is_featured": product.is_featured,
        "gst_rate_bps": product.gst_rate_bps,
        "is_tax_inclusive": product.is_tax_inclusive,
        "is_active_member": is_active_member,
        "variants": [_serialize_variant(v, stock_map.get(v.id, 0), is_active_member) for v in active_variants],
    }
    if product.brand:
        resp["brand"] = {"id": str(product.brand.id), "name": product.brand.name, "slug": product.brand.slug}
    if product.category:
        resp["category"] = {"id": str(product.category.id), "name": product.category.name, "slug": product.category.slug}
    if product.image:
        resp["image"] = {"url": product.image.url, "alt_text": product.image.alt_text}
    if product.short_tagline:
        resp["short_tagline"] = product.short_tagline
    if product.description:
        resp["description"] = product.description
    if product.ingredients:
        resp["ingredients"] = product.ingredients
    if product.nutrition_facts:
        resp["nutrition_facts"] = product.nutrition_facts
    if product.hsn_code:
        resp["hsn_code"] = product.hsn_code

    return resp
