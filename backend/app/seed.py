from datetime import UTC, date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import Base, SessionLocal, engine
from app.core.permissions import OWNER_ONLY_PERMISSIONS, STAFF_PERMISSIONS
from app.core.security import hash_password
from app.models import (
    Brand,
    CartItem,
    Category,
    Customer,
    CustomerCart,
    CustomerConsent,
    CustomerMembership,
    InventoryBalance,
    InventoryBatch,
    LoyaltyCycle,
    LoyaltySpendEvent,
    MembershipPlan,
    MembershipPlanBenefit,
    Milestone,
    MilestoneRuleVersion,
    PaymentAccount,
    Permission,
    Product,
    ProductImage,
    ProductVariant,
    RegisterShift,
    RewardDefinition,
    Role,
    RolePermission,
    StockLocation,
    Store,
    Supplier,
    User,
    UserRole,
    VariantBarcode,
)


def seed_database(db: Session) -> None:
    existing_store = db.scalar(select(Store).where(Store.code == "GS-MAIN"))
    if existing_store:
        return

    # 1. Store & Stock Locations (Store + Warehouse)
    store = Store(
        code="GS-MAIN",
        name="GymSporties · Nava Naroda Store",
        legal_name="GymSporties Nutrition Retail",
        is_gst_registered=True,
        gstin="29AABCG1234F1Z5",
        phone="+919033091267",
        email="support@gymsporties.in",
        address_line1="Satved Platinum, Vasant Vihar 2, Nava Naroda",
        city="Ahmedabad",
        state="Gujarat",
        pincode="382330",
        timezone="Asia/Kolkata",
        invoice_prefix="INV",
        next_invoice_seq=420,
        receipt_footer="Thank you for training with GymSporties. Keep pushing!",
    )
    db.add(store)
    db.flush()

    store_loc = StockLocation(
        store_id=store.id,
        code="STORE",
        name="Indiranagar Store Floor",
        location_type="STORE",
        is_sellable_pos=True,
    )
    wh_loc = StockLocation(
        store_id=store.id,
        code="WAREHOUSE",
        name="Backroom Warehouse",
        location_type="WAREHOUSE",
        is_sellable_pos=False,
    )
    db.add_all([store_loc, wh_loc])
    db.flush()

    # 2. Permissions & Roles
    perm_objs: dict[str, Permission] = {}
    for key, mod, desc_txt in STAFF_PERMISSIONS:
        p = Permission(key=key, module=mod, description=desc_txt)
        db.add(p)
        perm_objs[key] = p
    db.flush()

    owner_role = Role(name="Owner", description="Full store owner authority", is_system=True)
    cashier_role = Role(name="Cashier", description="POS billing, membership sale & reward confirmation", is_system=True)
    db.add_all([owner_role, cashier_role])
    db.flush()

    for key, p in perm_objs.items():
        db.add(RolePermission(role_id=owner_role.id, permission_id=p.id))
        if key in {
            "pos.sale.create",
            "pos.discount.apply",
            "pos.return.create",
            "pos.exchange.create",
            "inventory.view",
            "customers.view",
            "customers.credit.collect",
            "membership.sell",
            "rewards.redeem",
            "cash.shift.open",
        } and key not in OWNER_ONLY_PERMISSIONS:
            db.add(RolePermission(role_id=cashier_role.id, permission_id=p.id))

    owner_user = User(
        store_id=store.id,
        username="owner",
        full_name="Zenil (Owner)",
        mobile="+919900011111",
        email="owner@gymsporties.in",
        password_hash=hash_password("owner1234"),
        is_owner=True,
        mfa_enabled=False,
    )
    cashier_user = User(
        store_id=store.id,
        username="rohan",
        full_name="Rohan K.",
        mobile="+919900022222",
        email="rohan@gymsporties.in",
        password_hash=hash_password("cashier1234"),
        is_owner=False,
        mfa_enabled=False,
    )
    db.add_all([owner_user, cashier_user])
    db.flush()

    db.add(UserRole(user_id=owner_user.id, role_id=owner_role.id))
    db.add(UserRole(user_id=cashier_user.id, role_id=cashier_role.id))

    # Open register shift for Rohan K. matching POS reference
    db.add(
        RegisterShift(
            store_id=store.id,
            cashier_user_id=cashier_user.id,
            opening_cash_paise=250000,
            status="OPEN",
        )
    )

    # Payment Accounts
    db.add_all([
        PaymentAccount(store_id=store.id, name="Store Cash Drawer", account_type="CASH"),
        PaymentAccount(store_id=store.id, name="HDFC Store UPI", account_type="UPI", identifier="gymsporties@hdfcbank"),
        PaymentAccount(store_id=store.id, name="PineLabs Card POS", account_type="CARD"),
    ])

    # 3. Brands & Categories (matching POS reference pills)
    b_gs = Brand(name="Gym Sporties Pro", slug="gym-sporties-pro")
    b_on = Brand(name="Optimum Fuel", slug="optimum-fuel")
    db.add_all([b_gs, b_on])

    c_whey = Category(name="Whey & Protein", slug="whey-protein", sort_order=1)
    c_bcaa = Category(name="BCAA & Recovery", slug="bcaa-recovery", sort_order=2)
    c_creatine = Category(name="Creatine & Pre", slug="creatine-pre", sort_order=3)
    c_gainers = Category(name="Mass Gainers", slug="mass-gainers", sort_order=4)
    db.add_all([c_whey, c_bcaa, c_creatine, c_gainers])
    db.flush()

    # 4. Products, Variants, Batches & Store/Warehouse Balances
    catalog_seed = [
        {
            "name": "Whey Concentrate 1 kg",
            "slug": "whey-concentrate-1kg-chocolate",
            "brand": b_gs,
            "category": c_whey,
            "tagline": "24g ultra-filtered whey protein per serving with digestive enzymes.",
            "description": "Cold-filtered whey protein concentrate crafted for rapid post-workout muscle synthesis and clean mixability.",
            "ingredients": "Whey Protein Concentrate (Milk), Cocoa Powder, Sunflower Lecithin, Digestive Enzyme Blend (Papain, Bromelain).",
            "nutrition": {"Serving Size": "33g", "Protein": "24g", "BCAA": "5.5g", "Added Sugar": "0g"},
            "hsn": "21069099",
            "featured": True,
            "sku": "GS-WHEY-1KG",
            "vname": "Chocolate",
            "size": "1 kg",
            "flavour": "Chocolate",
            "mrp": 329900,
            "regular": 285000,
            "member": 249900,
            "low_stock": 6,
            "barcode": "8901234500011",
            "batch": "B26-08A",
            "cost": 185000,
            "exp": date(2027, 8, 31),
            "store_qty": 18,
            "wh_qty": 24,
            "img": "https://images.unsplash.com/photo-1593095948071-474c5cc2989d?auto=format&fit=crop&w=800&q=80",
        },
        {
            "name": "Micronized Creatine 250g",
            "slug": "micronized-creatine-250g",
            "brand": b_gs,
            "category": c_creatine,
            "tagline": "100% pure 200-mesh micronized creatine monohydrate for explosive strength.",
            "description": "Zero fillers, instant water dispersion, lab-tested 99.9% purity creatine monohydrate.",
            "ingredients": "100% Micronized Creatine Monohydrate.",
            "nutrition": {"Serving Size": "3g", "Creatine Monohydrate": "3000mg"},
            "hsn": "21069099",
            "featured": True,
            "sku": "GS-CREA-250",
            "vname": "Unflavoured",
            "size": "250 g",
            "flavour": "Unflavoured",
            "mrp": 119900,
            "regular": 99900,
            "member": 84900,
            "low_stock": 8,
            "barcode": "8901234500028",
            "batch": "B26-11M",
            "cost": 54000,
            "exp": date(2027, 11, 30),
            "store_qty": 24,
            "wh_qty": 30,
            "img": "https://images.unsplash.com/photo-1579722821272-0f6c7d44362f?auto=format&fit=crop&w=800&q=80",
        },
        {
            "name": "BCAA Recovery 400g",
            "slug": "bcaa-recovery-400g-citrus",
            "brand": b_on,
            "category": c_bcaa,
            "tagline": "2:1:1 L-Leucine, Isoleucine & Valine with electrolytes.",
            "description": "Intra-workout amino matrix engineered to reduce muscle soreness and support hydration.",
            "ingredients": None,  # Intentionally omitted to test PRD T18 hiding missing sections
            "nutrition": None,
            "hsn": "21069099",
            "featured": True,
            "sku": "GS-BCAA-400",
            "vname": "Citrus",
            "size": "400 g",
            "flavour": "Citrus",
            "mrp": 189900,
            "regular": 165000,
            "member": 139900,
            "low_stock": 6,
            "barcode": "8901234500035",
            "batch": "B26-04C",
            "cost": 98000,
            "exp": date(2027, 1, 31),
            "store_qty": 5,
            "wh_qty": 15,
            "img": "https://images.unsplash.com/photo-1517836357463-d25dfeac3438?auto=format&fit=crop&w=800&q=80",
        },
        {
            "name": "Carb Energy Gel",
            "slug": "carb-energy-gel-box-12",
            "brand": b_gs,
            "category": c_creatine,
            "tagline": "Dual-source glucose + fructose endurance gel pack.",
            "description": "Fast-absorbing marathon and HIIT energy gel pack, box of 12 sachets.",
            "ingredients": "Maltodextrin, Fructose, Sodium Citrate, Potassium Chloride.",
            "nutrition": {"Serving Size": "40g sachet", "Carbohydrates": "26g", "Sodium": "120mg"},
            "hsn": "21069099",
            "featured": False,
            "sku": "GS-GEL-12",
            "vname": "Box of 12",
            "size": "12 x 40g",
            "flavour": "Berry",
            "mrp": 145000,
            "regular": 125000,
            "member": 109900,
            "low_stock": 5,
            "barcode": "8901234500042",
            "batch": "B26-09F",
            "cost": 78000,
            "exp": date(2027, 9, 30),
            "store_qty": 3,
            "wh_qty": 12,
            "img": "https://images.unsplash.com/photo-1546483875-ad9014c88eba?auto=format&fit=crop&w=800&q=80",
        },
        {
            "name": "Clean Mass Gainer 3 kg",
            "slug": "clean-mass-gainer-3kg",
            "brand": b_on,
            "category": c_gainers,
            "tagline": "Complex oat carbs + 50g protein blend per full serving.",
            "description": "Currently out of store stock — wishlist eligible for restock alert.",
            "ingredients": "Whey Concentrate, Rolled Oat Flour, Medium Chain Triglycerides.",
            "nutrition": {"Serving Size": "150g", "Calories": "590 kcal", "Protein": "50g"},
            "hsn": "21069099",
            "featured": True,
            "sku": "GS-MASS-3KG",
            "vname": "Vanilla Malt",
            "size": "3 kg",
            "flavour": "Vanilla Malt",
            "mrp": 429900,
            "regular": 369900,
            "member": 319900,
            "low_stock": 4,
            "barcode": "8901234500059",
            "batch": "B26-10V",
            "cost": 225000,
            "exp": date(2027, 10, 31),
            "store_qty": 0,  # OOS to demonstrate wishlist-only behavior
            "wh_qty": 6,     # Exists in warehouse, must transfer to store before POS sale!
            "restock": date.today() + timedelta(days=5),
            "img": "https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&w=800&q=80",
        },
    ]

    variant_map: dict[str, ProductVariant] = {}
    for item in catalog_seed:
        p = Product(
            store_id=store.id,
            brand_id=item["brand"].id,
            category_id=item["category"].id,
            name=item["name"],
            slug=item["slug"],
            short_tagline=item["tagline"],
            description=item["description"],
            ingredients=item["ingredients"],
            nutrition_facts=item["nutrition"],
            hsn_code=item["hsn"],
            gst_rate_bps=1800,
            is_tax_inclusive=True,
            is_featured=item["featured"],
        )
        db.add(p)
        db.flush()

        db.add(ProductImage(product_id=p.id, url=item["img"], alt_text=p.name))
        v = ProductVariant(
            store_id=store.id,
            product_id=p.id,
            sku=item["sku"],
            name=item["vname"],
            size_label=item["size"],
            flavour_label=item["flavour"],
            mrp_paise=item["mrp"],
            regular_price_paise=item["regular"],
            member_price_paise=item["member"],
            low_stock_threshold=item["low_stock"],
            estimated_restock_date=item.get("restock"),
        )
        db.add(v)
        db.flush()
        variant_map[v.sku] = v

        db.add(VariantBarcode(store_id=store.id, variant_id=v.id, barcode=item["barcode"], barcode_type="MANUFACTURER"))

        batch = InventoryBatch(
            store_id=store.id,
            variant_id=v.id,
            batch_number=item["batch"],
            unit_purchase_cost_paise=item["cost"],
            manufacturing_date=date(2026, 2, 1),
            expiry_date=item["exp"],
        )
        db.add(batch)
        db.flush()

        if item["store_qty"] > 0:
            db.add(InventoryBalance(store_id=store.id, variant_id=v.id, batch_id=batch.id, location_id=store_loc.id, quantity=item["store_qty"]))
        if item["wh_qty"] > 0:
            db.add(InventoryBalance(store_id=store.id, variant_id=v.id, batch_id=batch.id, location_id=wh_loc.id, quantity=item["wh_qty"]))

    # 5. Membership Plans
    pro_plan = MembershipPlan(
        store_id=store.id,
        code="PRO-ANNUAL",
        name="Pro Member",
        description="Unlock member-only pricing across all supplements + priority batch access.",
        duration_value=1,
        duration_unit="YEARS",
        price_paise=99900,
        allow_membership_coupon=False,
        cancellation_refundable=True,
    )
    quarterly_plan = MembershipPlan(
        store_id=store.id,
        code="STARTER-QTR",
        name="Starter 90-Day",
        description="90-day full access to member pricing on every SKU.",
        duration_value=90,
        duration_unit="DAYS",
        price_paise=39900,
        allow_membership_coupon=False,
        cancellation_refundable=False,
    )
    db.add_all([pro_plan, quarterly_plan])
    db.flush()

    db.add_all([
        MembershipPlanBenefit(plan_id=pro_plan.id, title="Common Member Rate on all variants", sort_order=1),
        MembershipPlanBenefit(plan_id=pro_plan.id, title="Exclusive birthday shaker & VIP tasting invites", sort_order=2),
        MembershipPlanBenefit(plan_id=quarterly_plan.id, title="Common Member Rate on all variants", sort_order=1),
    ])

    # 6. Loyalty Rule Version & Milestones
    rv = MilestoneRuleVersion(
        store_id=store.id,
        version_number=1,
        name="Annual Supplement Progress 2026",
        effective_from=date(2026, 1, 1),
        apply_to_active_cycles=True,
    )
    db.add(rv)
    db.flush()

    ms1 = Milestone(rule_version_id=rv.id, title="Bronze Athlete · ₹10,000", threshold_paise=1000000, sort_order=1)
    ms2 = Milestone(rule_version_id=rv.id, title="Pro Lifter · ₹20,000", threshold_paise=2000000, sort_order=2)
    ms3 = Milestone(rule_version_id=rv.id, title="Elite Champion · ₹35,000", threshold_paise=3500000, sort_order=3)
    db.add_all([ms1, ms2, ms3])
    db.flush()

    db.add_all([
        RewardDefinition(
            milestone_id=ms1.id,
            title="₹500 Store Credit Voucher",
            description="Instant ₹500 store credit redeemable at the counter.",
            reward_type="STORE_CREDIT",
            reward_value_paise=50000,
            expiry_days_after_unlock=90,
        ),
        RewardDefinition(
            milestone_id=ms2.id,
            title="Free Gym Sporties Stainless Shaker + ₹750 Coupon",
            description="Claim in-store at POS billing counter.",
            reward_type="GIFT",
            reward_value_paise=75000,
            expiry_days_after_unlock=90,
        ),
        RewardDefinition(
            milestone_id=ms3.id,
            title="Free 1 kg Whey Concentrate",
            description="Redeem 1x Whey Concentrate 1 kg at zero cost.",
            reward_type="FREE_PRODUCT",
            free_variant_id=variant_map["GS-WHEY-1KG"].id,
            expiry_days_after_unlock=90,
        ),
    ])

    # 7. Sample Customer: Arjun Mehta (matches POS reference screenshot!)
    arjun = Customer(
        store_id=store.id,
        mobile="+919876543210",
        full_name="Arjun Mehta",
        email="arjun.mehta@example.com",
    )
    db.add(arjun)
    db.flush()

    db.add(CustomerConsent(customer_id=arjun.id, channel="WHATSAPP", is_opted_in=True, consented_at=datetime.now(UTC)))
    db.add(
        CustomerMembership(
            store_id=store.id,
            customer_id=arjun.id,
            plan_id=pro_plan.id,
            plan_name_snapshot=pro_plan.name,
            price_paid_paise=pro_plan.price_paise,
            status="ACTIVE",
            starts_at=datetime.now(UTC) - timedelta(days=60),
            expires_at=datetime.now(UTC) + timedelta(days=305),
            sold_by_user_id=owner_user.id,
        )
    )

    today = date.today()
    arjun_cycle = LoyaltyCycle(
        store_id=store.id,
        customer_id=arjun.id,
        rule_version_id=rv.id,
        cycle_number=1,
        start_date=today - timedelta(days=110),
        end_date=today + timedelta(days=254),
        eligible_spend_paise=1420000,  # ₹14,200 / ₹20,000 matching POS screenshot!
        status="ACTIVE",
    )
    db.add(arjun_cycle)
    db.flush()
    db.add(
        LoyaltySpendEvent(
            cycle_id=arjun_cycle.id,
            customer_id=arjun.id,
            source_type="PAYMENT",
            amount_delta_paise=1420000,
            note="Prior store purchases",
        )
    )

    # Saved cart for Arjun (2 items matching POS reference: Whey 1kg + Creatine 250g)
    cart = CustomerCart(customer_id=arjun.id)
    db.add(cart)
    db.flush()
    db.add_all([
        CartItem(cart_id=cart.id, variant_id=variant_map["GS-WHEY-1KG"].id, quantity=1),
        CartItem(cart_id=cart.id, variant_id=variant_map["GS-CREA-250"].id, quantity=1),
    ])

    # Default Supplier
    db.add(
        Supplier(
            store_id=store.id,
            name="NutraPure Distributors Pvt Ltd",
            contact_name="Vikram Rao",
            phone="+91 98450 11223",
            email="orders@nutrapure.in",
            gstin="29AAACN9988K1Z2",
            address="Yeshwanthpur Industrial Area, Bengaluru",
        )
    )

    db.commit()


def ensure_database_exists() -> None:
    import re
    import psycopg
    from sqlalchemy.engine import make_url
    from app.core.config import get_settings

    url = make_url(get_settings().DATABASE_URL)
    db_name = url.database
    if not db_name or not re.fullmatch(r"[A-Za-z0-9_]+", db_name):
        return
    admin_conninfo = url.set(drivername="postgresql", database="postgres").render_as_string(hide_password=False)
    with psycopg.connect(admin_conninfo, autocommit=True) as conn:
        exists = conn.execute("SELECT 1 FROM pg_database WHERE datname = %s", (db_name,)).fetchone()
        if not exists:
            conn.execute(f'CREATE DATABASE "{db_name}"')


if __name__ == "__main__":
    ensure_database_exists()
    Base.metadata.create_all(bind=engine)
    with engine.begin() as conn:
        conn.exec_driver_sql("ALTER TABLE invoice_items ALTER COLUMN variant_id DROP NOT NULL")
    with SessionLocal() as session:
        seed_database(session)
        print("Database seeded successfully.")
