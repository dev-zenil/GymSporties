# Gym Sporties — Master Product Requirements Document

**Version:** 1.0 — Interview-consolidated baseline  
**Date:** 10 December 2026  
**Status:** Requirements interview complete; baseline documented; open decisions require approval before implementation commitments  
**Product:** Gym Sporties supplement-store platform  
**Surfaces:** Customer Website, POS, Admin Panel  
**Initial deployment:** One physical store, one billing counter; architecture expandable to multiple stores  
**Currency / locale:** INR (₹), India; timezone configurable (proposed default Asia/Kolkata)

## 1. Document authority and decision rules

This PRD consolidates seven user-led interview stages and earlier Gym Sporties project decisions. Explicit later changes supersede earlier choices. A feature is **Confirmed** only when chosen or explicitly agreed. **Open** means unanswered, conflicting, or awaiting external provider/business details. **Proposed** means a technical recommendation, not approval. The user selected both “all features before launch” and “15-day target with scope prioritization”; **no scope reduction is authorized by this document**.

### 1.1 Critical open decisions and contradictions

| ID | Issue | Current evidence | Required decision / treatment |
|---|---|---|---|
| O-01 | Launch scope vs date | All features before launch; 15-day target with prioritization | Confirm whether 15 days is hard go-live or planning target, and which features can move. Full Vyapar-equivalent accounting plus all portals/integrations in 15 days is high risk. |
| O-02 | Accounting model | A01 unanswered | Choose full double-entry accounting or simplified subledgers. Do not claim financial statements until chosen. |
| O-03 | Financial statements | A02 unanswered | Specify P&L, balance sheet, cash flow, trial balance. |
| O-04 | Sales analytics | A03 unanswered | Define dimensions and mandatory launch reports. Earlier handwritten request: 1/2/3/5-day and weekly sales growth, sales history. |
| O-05 | Costing | A04 unanswered | Choose actual batch cost / weighted average / standard; FEFO physical issue is confirmed, costing method is not. |
| O-06 | Expenses | A05–A06 unanswered | Choose categories and approval workflow. Earlier project asks for expenses and profit reporting. |
| O-07 | Cashbook conflict | A09 latest: basic cash balance; earlier: full opening/in/out/closing and reconciliation | Latest selection governs basic cashbook; decide whether shift cash reconciliation needs expanded cashbook. Owner alone closes shifts and does cash-in/out. |
| O-08 | Tax reporting | A13 unanswered | GST-ready reports vs basic vs defer; GST registration and legal invoice identity not finalized. |
| O-09 | Invoice numbering | A14 unanswered | Define immutable unique invoice numbering, prefix and fiscal-year policy before production. |
| O-10 | Financial year | A15 unanswered | Confirm Indian April–March or custom. |
| O-11 | Admin dashboard/report comparisons | A17–A18 unanswered | Earlier notes require sales/profit growth and stock, cash/online collections. Define final filters/periods. |
| O-12 | Backup retention | A20 unanswered | Retention schedule and restore testing target required. |
| O-13 | Accounting corrections and period lock | A22–A23 unanswered | Decide reversal-only posting and period closure rules. |
| O-14 | Customer account UI | W11 simplified pages vs previously confirmed eight customer permissions | Simplify navigation, **not** entitlement; all approved capabilities remain accessible, pending UI confirmation. |
| O-15 | Hosting | W19 comparison pending | Compare Oracle Cloud Always Free with managed alternatives for backups, reliability, ops burden and cost. |
| O-16 | Messaging providers | W23 pending; SMS and WhatsApp OTP requested; WhatsApp receipts/reminders required | Select official WhatsApp Business API provider, approved templates, SMS gateway, pricing, consent and fallback. |
| O-17 | Business/legal setup | Business name, GST registration, hours unresolved | Gather business identity, invoice address, tax registration, contact, receipt terms. |
| O-18 | Connectivity | Online-only POS chosen; internet reliability unknown | Test store internet and specify outage behavior; no offline invoice creation in baseline. |
| O-19 | Membership renewal semantics | Renew anytime, **replacing** current expiry | Clarify whether new expiry is calculated from payment time or a chosen activation date; default should not silently preserve unused time. |
| O-20 | Credit sales vs loyalty basis | Credit sales allowed; loyalty based on final amount 'actually paid' | Confirm whether credit invoice spending counts at invoicing or on collections; **proposed:** count payments allocated to eligible products and reverse on refunds. |
| O-21 | Rewards timing and stock | Gifts/free products and POS confirmation confirmed | Decide whether gift inventory is reserved before redemption; proposed: no reservation until fulfillment. |
| O-22 | Membership price vs tier benefits | One common member price for all active plans, yet multiple plans have different benefits | Tier-specific benefits/coupons allowed; tier-specific base product prices **not** allowed. |
| O-23 | One product image | One image per product confirmed | Image not variant-specific. Optional product metadata hidden when absent; decide whether product image itself is mandatory or placeholder is acceptable. |

## 2. Vision, objectives and boundaries

Build a clean, reliable retail operations platform combining a mobile-first customer catalogue and cart, staff POS, and permission-controlled Admin Panel. Provide Vyapar-style sales, purchasing, stock and financial capabilities; configurable membership pricing; and annual purchase-progress rewards. Customer website does **not** accept online orders or payments: customers save a cart and complete purchase in the store.

**Initial operating model:** one physical store, one billing counter, owner and cashiers; inventory separated into store and backroom/warehouse; start with no legacy-data migration. Architecture should carry store/location identifiers for expansion without claiming multi-store features at launch.

**Business success indicators (proposed; targets open):** completed bill accuracy; inventory variance; POS checkout latency; WhatsApp receipt delivery rate; successful OTP logins; loyalty/reward calculation accuracy; cash reconciliation variance; restore-test success.

## 3. User roles and access model

### 3.1 Role principles
- Owner/super-admin administers business settings, users and roles, shifts and cash movements. **Only owner** closes all cashier shifts and performs cash-in/out.
- Cashiers use POS with granular granted capabilities; no implicit Admin access.
- Admin staff may be assigned custom roles with explicit permissions; default deny.
- Customers may browse as guests; mobile OTP is required to persist cart, access account and earn tracked loyalty. All POS sales require a mobile number; QR lookup is optional.
- Frontend visibility is a convenience, **never** authorization; enforce permission, store scope and ownership on every backend API operation. Audit privileged actions.

### 3.2 Customer portal permission keys (confirmed)
| Key | Capability | Enforcement |
|---|---|---|
| `profile` | Read/update own profile | Customer owns profile; mobile changes require OTP. |
| `cart` | View/edit persistent cart and QR | Authenticated owner only; cart does not reserve stock. |
| `wishlist` | Save/view out-of-stock items | Only out-of-stock products are wishlist-eligible. |
| `history` | Own purchase and return history | Filter by authenticated customer ID. |
| `membership` | Current plan, benefits, expiry, renewals, savings | Read-only purchase state; POS alone sells/renews. |
| `loyalty` | 365-day progress, prior cycles and milestones | Read own cycle; no client-side progress mutation. |
| `rewards` | View rewards and request redemption | POS confirms fulfillment; server validates eligibility. |
| `invoices` | Securely view/download own invoices | Signed or authorized access; no enumerable public invoice links. |

Guests can browse products and prices but cannot read account data. Account navigation may be simplified without removing approved capabilities. Staff permissions should be stored as resource:action keys, e.g. `pos.sale.create`, `pos.invoice.void`, `pos.price.override`, `inventory.adjust`, `inventory.transfer`, `purchase.manage`, `supplier.pay`, `membership.sell`, `membership.refund`, `rewards.redeem`, `accounting.view`, `reports.export`, `roles.manage`, `cash.shift.close`, `cash.movement.create`. Final permission matrix by custom role is configured by owner.

### 3.3 Authentication and security
- Customer: mobile OTP, persistent sessions, guest browsing. Admin/POS: mobile OTP **and** username/password with MFA; actual login policy, MFA factor and recovery flow require configuration.
- OTP delivery: both SMS and WhatsApp channels intended; vendors and fallback behavior unresolved.
- Rate-limit OTP issuance/verification, login and QR lookups; hash passwords using a modern password hash; secure HttpOnly cookies or equivalent, session revocation, CSRF protection where applicable; HTTPS, encrypted secrets, access logs, audit logs and backup recovery tests.
- QR contains opaque short-lived customer/cart lookup token, not plain mobile number or sensitive data. Scanning never silently adds items: cashier confirms merge.
- Restrict invoice URLs, notification links and exports; implement retention and consent handling for personal data.

## 4. Customer website requirements

### 4.1 Design and navigation
- Mobile-first responsive; desktop supported; **light and dark mode at launch**.
- Uploaded design direction: technical minimalism, light mint `#F6FAF9`, deep teal `#005454`/`#0D6E6E`, crimson `#BA0035`, crisp borders, no decorative shadows, Plus Jakarta Sans headings, Instrument Sans body, Source Code Pro for numeric/SKU displays. Dark theme must preserve contrast and semantics.
- Main navigation: **Home, Shop, Cart, Rewards, Profile**. Membership, invoices, wishlist, history and loyalty accessible via simplified profile/rewards structure.
- Homepage: hero/promotional slideshow, categories, featured products, offers, membership promotion, and a **prominent purchase-progress tracker**. For guests or customers without a first purchase, display an appropriate sign-in/start state rather than fabricated progress.

### 4.2 Catalogue
- Search plus **category and price filters** (later user clarification supersedes W04's search/category only).
- Product pages: product image (one per product), variant selection (size/flavour), MRP, regular/member prices, available stock, description, brand, ingredients, nutrition facts, SKU/barcode as appropriate. Admin-entered nonessential fields are optional; **do not render missing labels/empty blocks**.
- Guests/non-members see regular and member price; active members see member price only. Checkout price is always server-calculated and revalidated at POS.
- Out-of-stock items remain visible with estimated restock date, can be wishlisted, cannot be added to cart. Wishlist is **out-of-stock only**.
- Cart persists for signed-in customer; items not reserved. Customer can change quantities/remove items; POS may merge cart into an existing bill with cashier confirmation; matching variants have combined quantities. Purchased quantities removed from saved cart; unpurchased quantities remain.
- No customer online checkout/payment/order submission at launch.

### 4.3 Account and notifications
- Profile fields: name, mobile, email, DOB, address, optional height/weight. Customer edits own profile; authorized staff edits audited; new mobile must be OTP verified.
- View membership details, purchase/return/payment history, savings, invoices, cart, wishlist, rewards, loyalty. Customer can download own invoices.
- WhatsApp (with consent) and website notifications for receipts, milestone unlocks, reward expiry/claims, membership reminders; message consent, template approval and channel configuration required.
- Account deletion: deactivate account and process personal-data deletion requests while retaining records required by law and legitimate accounting obligations.

## 5. Product, inventory and supplier management

### 5.1 Product model
- One product has many variants (size/flavour). Product metadata supports brand, category, optional description/ingredients/nutrition facts, one product image. Variant: SKU, manufacturer barcode or generated internal barcode, MRP, regular selling price, **one common member price across all plans**, per-variant low-stock threshold, stock status and estimated restock date.
- Import/export product and inventory data in Excel/CSV with validation, preview, row-level error reporting, idempotent identifiers and permissions.

### 5.2 Stock and batches
- Batch: batch number, quantity, unit purchase cost, manufacturing date, expiry date; quantities tracked per **store** and **warehouse/backroom**. Transfers are recorded with actor/time and stock movements.
- POS sells only available **store** stock; warehouse stock must be transferred first. No negative stock or overselling. Inventory deduction uses **FEFO** (earliest expiry first), with transactional stock locking/revalidation; expired/unusable batches cannot be sold (proposed safety rule; confirm disposition policy).
- Per-variant low-stock thresholds; expiry alerts at **90, 60 and 30 days**; adjustments require `inventory.adjust` and audit trail. No stock reservation on customer cart or held bill.
- Supplier profiles: contacts, GST details, purchases, balances and payment history. Purchase orders, partial goods receipt, supplier invoices, full/partial/credit payments, supplier returns with inventory and ledger adjustments.

## 6. POS requirements

### 6.1 Sale workflow
1. Cashier signs into POS, works in an assigned register shift (one session per cashier shift); owner closes shifts.
2. Identify customer via required mobile number; optional customer/cart QR scan. New mobile may be registered in POS; customer account OTP linkage policy to be finalized.
3. Add items via barcode, SKU/name search or categories; show store stock, batch/expiry and regular/member pricing as appropriate.
4. Optionally load saved cart; confirm merge; combine quantities for matching variants. Revalidate stock and price at bill time.
5. Support item-level and bill-level discounts within permission limits; manual price overrides require explicit permission and audit log. Apply Admin-configured coupon/discount stacking rules.
6. Collect cash, UPI, card or split payment; cashier manually verifies digital payment and records reference. Customer credit sale permitted with outstanding balance and due date.
7. On successful, idempotent transaction: create invoice and payment/receivable, deduct FEFO store batches, update eligible loyalty progress, clear only purchased cart quantities, generate receipt link and optional print preview.
8. If customer consent exists, queue WhatsApp receipt summary with secure invoice link. Failed delivery **never** rolls back a completed sale; retry queue and manual resend supported.

### 6.2 Other POS workflows
- Multiple held bills per cashier, no stock reservation.
- Invoice-linked partial/full returns; return-to-stock disposition needs batch/condition checks; reverse appropriate stock/accounting and loyalty spending. Claimed loyalty rewards stay claimed; unclaimed eligibility may be revoked after refunds.
- Refund via cash, UPI, original method or store credit. Exchanges link return and replacement sale and collect/refund difference. Original invoice required for returns.
- Authorized invoice void with reason and audit log; prevent destructive deletion of issued records; accounting reversal policy pending.
- Optional printing with preview in **A4, A5 and 80mm** formats; browser printing and reprint; printing failure does not reverse sale.
- Owner-only cash-in/out and owner closes all cashier shifts; track shift expected vs counted cash if chosen in cashbook reconciliation.

## 7. Membership requirements

- Admin creates multiple plans with custom day/month/year durations, price, benefits and rules. Membership sold/renewed/upgraded **only through physical POS**, paid with cash, UPI, card or split.
- Activate immediately on successful POS payment. Renewal is allowed anytime and **replaces existing expiry** (does not automatically preserve unused days). Exact calculation anchor pending O-19.
- Admin-configurable upgrades/charges, cancellation and refund rules, exclusive coupons, rewards and custom benefits. No sharing: tied to one customer/mobile account.
- All active plans receive the **same variant-level member price**. Plans may differ in other benefits. Membership fees are excluded from annual product purchase progress.
- Expired plans automatically revert to regular pricing while retaining history; consent-based WhatsApp expiry reminders at configurable intervals.
- Membership purchase discounts disabled unless Admin explicitly enables; product coupon/member discount stacking and maximum discount limits configurable.
- Changes to plan price affect future purchases; existing active membership remains valid until expiry.
- Website shows current plan, benefits, expiry, renewal history and money saved; no online membership purchase.

## 8. Loyalty, rewards and progress tracker

### 8.1 Cycle calculation
- All registered customers, including non-members, participate.
- First **completed product purchase** starts a fixed 365-day cycle. Subsequent cycles start automatically after each cycle ends, progress resets to ₹0, and historical cycles remain accessible. Exact treatment of leap days/time boundaries: implement duration of 365 × 24 hours or local-calendar-day boundaries consistently and document choice (proposed: store-local date boundaries; needs sign-off).
- Progress is eligible **product spending inclusive of tax, after discounts**, excluding membership fees. Credit collection recognition remains open (O-20). Refunds deduct corresponding eligible amount, never below a logically valid ledger balance; keep immutable adjustment events.
- Admin sets arbitrary ₹ thresholds, multiple milestones and multiple rewards per milestone, and chooses effective dates/affected cycles when changing rules. Version milestone rules for auditability.

### 8.2 Reward lifecycle
- Reaching threshold automatically unlocks reward. Customer requests redemption on website; POS verifies and confirms. Reward types: coupon, free product, gift, store credit, custom reward.
- Admin configures expiry, usage limits, minimum purchase, eligible products, stacking and custom conditions.
- Claimed rewards stay claimed after refund; unclaimed rewards become ineligible if spending drops below threshold. Maintain redemption state and audit trail; avoid duplicate fulfillment with idempotency keys.
- Homepage and rewards page show **₹ spent, next milestone, progress bar, days remaining, reward timeline**, claimed/upcoming rewards and prior cycle history.
- WhatsApp consent-based unlock, expiry and claim notices plus website notifications; staff may make permission-controlled, reasoned audited adjustments.

## 9. Accounting, tax, analytics and reporting

### 9.1 Confirmed
- Customer credit ledger: outstanding balance, due dates, partial collections, reminders and aging reports.
- Supplier payables: due dates, partial payments, credit notes, aging reports and statements.
- **Basic cash balance tracking** (latest A09), while owner-only cash movements and owner shift closing remain confirmed.
- Separate configurable bank, UPI and card settlement accounts; manual statement reconciliation and CSV import.
- Configurable GST rates, HSN codes, tax-inclusive/exclusive prices and non-GST invoices. Do not hardcode tax rates or claim GST registration.
- Report exports: Excel, CSV, PDF.
- Automated daily backups plus manual backup/restore; retention undecided.
- Audit financial changes, inventory adjustments, price overrides, permissions, refunds and login events.

### 9.2 Previously expressed but detail unresolved
- Supplier purchase ledger, expense tracking, sales/profit reporting, cash and online collection totals, inventory value and sales history are desired. Earlier handwritten requirements call for sales-growth views over 1/2/3/5 days and weekly periods.
- **Do not assume** double-entry accounting, P&L/balance sheet/cash flow, profit costing, expense approvals, GST reports, invoice numbering, financial year, dashboard breakdown, report comparisons, period locks or correction mechanics: A01–A06, A13–A15, A17–A18, A20, A22–A23 are unanswered.
- **Proposed for engineering review:** append-only financial events, balanced ledger postings if full accounting selected, and reversal rather than deleting issued financial records. Exact report scope is an approval gate.

## 10. Admin Panel

Navigation: Dashboard, Sales, Inventory, Purchases, Customers, Memberships, Rewards, Accounting, Reports, Settings. All modules protected by granular custom RBAC. Owner configures roles and permissions, membership plans/discounts, reward milestones and limits, inventory alerts, suppliers, receipts/tax settings, WhatsApp templates/providers, staff and backup operations. Provide sales history, export, stock controls and audit trails. Dashboard metrics and period comparisons remain open (O-11). Responsive layout is desirable; Admin and POS optimized for desktop.

## 11. Suggested system architecture — PROPOSED, not approved vendor selection

- **App:** one application with separate `/`, `/pos`, `/admin` route groups and shared server-side authorization, consistent with W21. Modular service boundaries for auth, catalogue, inventory, billing, membership, loyalty, accounting and messaging.
- **Database:** PostgreSQL **confirmed**. Use transactions and row locks for bill posting, batch deduction, rewards, credit and stock transfers. Avoid Google Sheets as the system-of-record.
- **File/object storage:** product images, invoice PDFs if generated, import/export files and backup artifacts with authenticated/signed access.
- **Jobs:** reliable background queue for WhatsApp notifications, reminders, invoice link delivery and backup tasks; retries, dead-letter tracking and idempotency.
- **Infrastructure:** hosting comparison pending (Oracle Always Free vs managed); separate test and production environments, Git-based automated deployment, secret management, HTTPS, monitoring, daily backup and restore drills.
- **Offline:** online-only POS at launch; disable sale finalization during connectivity loss and provide clear retry/reconciliation UI to avoid duplicate invoices.
- **Messaging:** official WhatsApp Business Platform/API via selected provider, consent and approved templates; SMS/WhatsApp OTP providers pending. Provider charges, setup and template approval may affect launch readiness.

## 12. Logical data model — implementation planning baseline

**Core:** `stores`, `stock_locations`, `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `sessions`, `otp_challenges`, `audit_events`, `settings`.

**Customers:** `customers`, `customer_addresses`, `customer_consents`, `customer_mobile_change_events`, `customer_carts`, `cart_items`, `wishlists`, `wishlist_items`.

**Catalogue:** `brands`, `categories`, `products`, `product_variants`, `product_images` (enforce max one per product), `variant_barcodes`, `price_history`.

**Inventory/purchasing:** `suppliers`, `purchase_orders`, `purchase_order_items`, `goods_receipts`, `goods_receipt_items`, `supplier_invoices`, `supplier_payments`, `supplier_returns`, `supplier_return_items`, `inventory_batches`, `inventory_balances`, `stock_movements`, `stock_transfers`, `stock_adjustments`, `inventory_alerts`.

**Sales:** `register_shifts`, `held_bills`, `held_bill_items`, `invoices`, `invoice_items`, `invoice_item_batch_allocations`, `payments`, `payment_allocations`, `customer_receivables`, `credit_collections`, `returns`, `return_items`, `refunds`, `exchanges`, `invoice_voids`, `store_credit_entries`.

**Membership:** `membership_plans`, `membership_plan_benefits`, `customer_memberships`, `membership_transactions`, `membership_refunds`, `membership_price_rules` (common variant member price enforced separately), `discount_rules`, `coupons`, `coupon_redemptions`.

**Loyalty:** `loyalty_cycles`, `loyalty_spend_events`, `milestone_rule_versions`, `milestones`, `reward_definitions`, `customer_rewards`, `reward_claims`, `reward_redemptions`, `loyalty_adjustments`.

**Finance/messaging/ops:** `cash_movements`, `payment_accounts`, `settlement_imports`, `reconciliation_entries`, `expense_entries` (details pending), `accounting_entries` (only if accounting model approved), `notification_templates`, `notification_outbox`, `notification_attempts`, `backup_jobs`, `export_jobs`, `import_jobs`.

**Required integrity constraints:** unique store-scoped SKU/barcode where applicable; unique invoice number within chosen series; monetary amounts in integer paise or fixed-precision decimal; no negative available store stock; foreign keys and indexed ownership; event/idempotency keys unique for sale posting and notifications; customer-owned records never selected by mobile alone without staff permission or authenticated ownership; timestamps in UTC with store-local display. Membership and reward records retain history; avoid hard deletes of invoices and stock movements.

## 13. API contract outline — PROPOSED

All API routes below require appropriate authentication and authorization; customer routes additionally enforce record ownership. All mutations involving money or stock require idempotency keys and server-side validation.

| Domain | Example endpoint | Behavior |
|---|---|---|
| Auth | `POST /api/auth/otp/request`, `/verify` | Provider abstraction, throttle, consent; customer login and staff OTP. |
| Staff auth | `POST /api/staff/login`, `/mfa/verify` | Username/password + MFA; staff role grants. |
| Catalogue | `GET /api/products?search=&category=&minPrice=&maxPrice=` | Public price visibility rules, optional metadata omitted. |
| Customer cart | `GET/PUT /api/me/cart`, `POST /api/me/cart/qr` | Persistent cart, opaque QR token, no reservation. |
| POS lookup | `POST /api/pos/customers/lookup`, `/cart/resolve` | Staff-only mobile/QR lookup, cashier confirms merge. |
| POS sale | `POST /api/pos/invoices` | Atomic invoice/payment/stock/loyalty/cart transaction. |
| Held bills | `POST/GET /api/pos/held-bills` | Cashier-scoped held bills. |
| Returns | `POST /api/pos/returns`, `/exchanges`, `/invoice-voids` | Original invoice and permission validation. |
| Inventory | `POST /api/inventory/transfers`, `/adjustments` | Permissions, FEFO and location movement. |
| Purchasing | `POST /api/purchases/orders`, `/receipts`, `/payments` | Partial receipt and supplier balances. |
| Membership | `POST /api/pos/memberships/sell`, `/renew`, `/upgrade`, `/cancel` | POS-only sale and entitlement history. |
| Loyalty | `GET /api/me/loyalty`, `POST /api/me/rewards/{id}/request` | Cycle progress, reward request. |
| Reward fulfillment | `POST /api/pos/reward-claims/{id}/confirm` | Revalidate threshold/expiry, idempotent claim. |
| Invoices | `GET /api/me/invoices/{id}`, `/download` | Owner-only invoice access. |
| Reports | `GET /api/admin/reports/...`, `POST /api/admin/exports` | Permission-gated, exact report definitions pending. |
| Notifications | `POST /api/pos/invoices/{id}/resend-receipt` | Consent/template validation, no new sale. |
| Admin RBAC | `GET/POST /api/admin/roles`, `/permissions` | Owner/authorized management, audited. |

**Representative sale payload (illustrative, not frozen):** `{customerId, cartQrToken?, lines:[{variantId,quantity}], itemDiscounts?, billDiscount?, payments:[{method,amount,reference?}], creditDueDate?, idempotencyKey}`. Server calculates final prices/tax/batches; never trusts client totals.

## 14. Core business rules and invariants

1. Every POS invoice is linked to a mobile-identified customer; mobile number alone is not a substitute for authenticated website access.
2. Cart and held bill do not reserve inventory; store stock is checked again at finalization.
3. POS never sells warehouse stock without a recorded transfer.
4. FEFO batch allocation is atomic and prevents concurrent overselling.
5. Member price applies only to active memberships and is common across all plans; price history is retained for invoice audit.
6. Member fees never increase annual product spending progress.
7. Product spending uses actual tax-inclusive after-discount eligible amounts, subject to open credit-sale recognition policy.
8. A return adjusts stock, receivables/refunds and eligible loyalty progress; claimed rewards remain claimed.
9. Membership renewal replaces expiry; no implicit carry-forward of unused membership time.
10. Invoice printing and WhatsApp delivery are side effects; failure cannot invalidate a posted sale.
11. Only owner closes shifts or posts cash-in/out; other privileged actions require granular permissions and audit.
12. Customer account UI may be simplified but must preserve all approved customer capabilities.

## 15. Acceptance test scenarios

| ID | Scenario | Expected result |
|---|---|---|
| T01 | Guest views variant | Both regular and member prices shown. |
| T02 | Active member views variant | Only member price shown; server applies it at POS. |
| T03 | Membership expires before sale | Regular price applies automatically. |
| T04 | Two simultaneous cashiers try final unit | Exactly one sale succeeds; no negative stock. |
| T05 | Warehouse has stock but store has none | POS blocks sale pending transfer. |
| T06 | Multiple store batches with different expiries | Earliest valid expiry batch deducted first. |
| T07 | Customer QR scanned with overlapping bill items | Cashier confirms; quantities combine by variant. |
| T08 | Cart has three items; POS sells one | Only purchased quantity removed from saved cart. |
| T09 | Split cash/UPI/card bill | Sum reconciles; payment reference recorded where applicable. |
| T10 | Credit sale | Due date and receivable created; loyalty recognition held to approved policy. |
| T11 | WhatsApp provider times out after sale | Invoice persists, retry queued, no duplicate invoice. |
| T12 | Customer returns one invoice line | Refund and stock adjustment correct; loyalty spending reduced. |
| T13 | Refund drops customer below unclaimed milestone | Unclaimed reward eligibility revoked; claimed rewards unchanged. |
| T14 | Multiple rewards unlocked by one purchase | Each reward independently claimable, no double redemption. |
| T15 | Membership renewed early | Existing expiry replaced per approved anchor rule, history preserved. |
| T16 | Customer attempts staff-only endpoint | API rejects even if frontend control is manipulated. |
| T17 | Cashier attempts to close shift or move cash | Denied; owner permitted. |
| T18 | Product lacks ingredients/nutrition facts | Missing fields are hidden; no blank headings. |
| T19 | Out-of-stock variant | Wishlist allowed, cart addition rejected, restock estimate displayed if set. |
| T20 | Light/dark theme | Readable contrast, accessible focus and correct currency display. |
| T21 | Customer opens another customer's invoice URL | Forbidden; no private data exposed. |
| T22 | Repeated POS submit with same idempotency key | One invoice, one stock deduction and one loyalty event. |
| T23 | Backup restore drill | Database and required files restored to documented point, verified. |
| T24 | Price override without permission | Denied and auditable. |
| T25 | Supplier partial delivery | Received quantities update batches; remaining PO stays open. |
| T26 | Customer changes mobile | New number OTP verified and event audited. |
| T27 | Invoice void | Requires permission/reason; financial/stock effects reconciled per approved accounting rules. |
| T28 | Homepage signed-in user with purchases | Prominent correct 365-day progress, next reward and days remaining. |

## 16. Launch plan, dependencies and delivery risks

### 16.1 Confirmed launch constraints
- User selected **all features before launch** and also a **15-day target with scope prioritization**. These cannot both be treated as unconditional commitments without scope, team capacity and vendor readiness assessment.
- One developer with AI assistance was previously described; realistic full-scope launch risk is **very high**, especially accounting, supplier purchasing, refund integrity, two OTP channels, official WhatsApp integration, RBAC, and tested backup/recovery.

### 16.2 Proposed delivery gates (not approved de-scoping)
1. **Decision gate:** resolve O-01, accounting model, invoice identity/numbering, costing, credit loyalty, provider selection, membership renewal semantics.
2. **Foundation:** database, migrations, auth/MFA/OTP abstraction, RBAC, audit, design system, environments.
3. **Core retail:** product/variant/batch, store/warehouse transfer, POS billing, payments, invoices, cart/QR.
4. **Customer and incentives:** website, homepage progress, membership, loyalty/rewards, returns and exchanges.
5. **Financial/operational completion:** purchasing, supplier/customer dues, cash, reconciliation, approved accounting/reporting scope.
6. **Integration and release:** WhatsApp templates/provider, SMS/WhatsApp OTP, security tests, restore test, acceptance testing, deployment and staff training.

**Release gate:** do not go live until no critical stock, payment, authentication, invoice, reward or privacy defects remain; invoice numbering and tax/business identity must be legally appropriate; owner signs off on accounting behavior.

### 16.3 Risks
- Official messaging provider onboarding and template approvals may exceed 15 days.
- Always Free hosting can have capacity/availability/operational constraints; compare backups, recovery, monitoring and maintenance effort rather than treating zero infrastructure price as zero total cost.
- Full accounting feature parity with Vyapar is not a bounded specification without an approved feature-by-feature matrix.
- OTP costs, abuse controls, sender registration, consent and delivery fallback require vendor decisions.
- Customer credit and loyalty spending definitions can materially affect financial/reward balances.

## 17. Decision log by stage

**Stage 1:** Invoice business name and operating hours pending; one counter; owner/cashiers; custom roles; internet reliability uncertain; separate store/backroom; mandatory customer mobile; shift session per cashier; fresh start.

**Stage 2:** I01–I18 confirmed: product/variant grouping; rich but optional descriptive metadata; manufacturer/internal barcode; full batches; separate stock balances/transfers; FEFO; per-variant low stock; 30/60/90 expiry alerts; visible OOS with estimated restock and wishlist; full supplier profiles, PO/GRN/invoice/partial delivery, credit and partial supplier payments, supplier returns; permissioned adjustments; **one image per product**; MRP/regular/member variant prices; POS store stock only; Excel/CSV import/export.

**Stage 3:** P01–P21 confirmed: mobile plus optional QR lookup; barcode/search/categories; permissioned price overrides and item/bill discounts; multiple held bills; merge matching variants; block excess stock; cash/UPI/card/split; manually confirmed digital payment; customer credit; invoice-linked returns; refund via cash/UPI/original/store credit; exchanges; consented WhatsApp post-sale; summary + secure link; retry/resend; A4/A5/80mm print preview; **owner** closes shifts and moves cash; audited void; sale updates invoice/stock/loyalty/cart.

**Stage 4:** M01–M18 confirmed: multiple custom-duration plans; immediate activation; renewal anytime replacing expiry; configurable upgrades/cancellation/refunds; one common member price; tier-specific other benefits; nontransferable; expiry reversion; consented reminders; cash/UPI/card/split; membership coupons off unless enabled; configurable product discount stacking; confirmed price visibility; membership fees excluded from loyalty; membership history/savings; existing contracts unaffected by future plan-price change.

**Stage 5:** L01–L21 confirmed: all registered customers; first product purchase begins 365-day cycles; after-tax after-discount product spending; custom milestones and effective dates/affected cycles; coupons/gifts/free products/store credit/custom rewards; multiple rewards/milestone; automatic unlock then customer request/POS confirm; configurable expiry/usage/stacking; refund deducts progress but preserves claimed rewards; historical cycles; detailed tracker; profile fields and audited edits; OTP mobile change; full history; consented WhatsApp notices; audited manual adjustments; deletion request process with lawful record retention.

**Stage 6:** A07, A08, A09, A10, A11, A12, A16, A19, A21 confirmed. **Unanswered:** A01–A06, A13–A15, A17–A18, A20, A22–A23. Do not treat unanswered recommendations as accepted.

**Stage 7:** W01–W28 confirmed as submitted, with subsequent clarifications overriding W04, W15 and W11 interpretation: mobile-first responsive; Home/Shop/Cart/Rewards/Profile; banners/categories/featured/offers/membership; **search/category/price** filters; rich optional product fields; no online checkout; persistent cart/QR; OOS-only wishlist; customer OTP and guest browsing; WhatsApp+web notices; simplified account navigation without removing features; specified Admin modules; custom RBAC/default-deny API; staff OTP **plus username/password with MFA**; separate routes/shared auth; supplied teal/crimson technical minimalism; light+dark at launch; hosting/provider comparison pending; PostgreSQL; one app; online-only POS; SMS+WhatsApp OTP channels; all features before launch and 15-day prioritization conflict; Git CI/CD, separate environments, full security/restore. **Additional requirement:** homepage progress tracker is essential.

## 18. Next approval checklist

Before coding commitments or claiming a final fixed-scope release, obtain answers to: (1) 15-day deadline vs full scope; (2) Stage 6 unanswered accounting items; (3) cashbook reconciliation expectations; (4) invoice business name, tax status and numbering; (5) hosting and OTP/WhatsApp vendors; (6) credit-sale loyalty timing; (7) membership renewal expiry calculation; (8) receipt/tax compliance review; (9) which full Vyapar features are explicitly in scope versus later enhancements.

**End of Master PRD v1.0.**
