# Canonical staff RBAC permission keys (default-deny).
# Matches Master PRD Section 3.2 and operational modules.

STAFF_PERMISSIONS: list[tuple[str, str, str]] = [
    # (key, module, description)
    ("pos.sale.create", "POS", "Create and finalize POS sales"),
    ("pos.invoice.void", "POS", "Void issued invoices with audit reason"),
    ("pos.price.override", "POS", "Override item price at POS"),
    ("pos.discount.apply", "POS", "Apply item-level and bill-level discounts"),
    ("pos.return.create", "POS", "Process invoice-linked returns and refunds"),
    ("pos.exchange.create", "POS", "Process invoice-linked exchanges"),
    ("inventory.view", "Inventory", "View inventory batches, balances, and alerts"),
    ("inventory.adjust", "Inventory", "Create audited inventory stock adjustments"),
    ("inventory.transfer", "Inventory", "Transfer stock between warehouse and store"),
    ("inventory.manage", "Inventory", "Create and edit products, variants, and batches"),
    ("inventory.import_export", "Inventory", "Bulk import/export products and inventory via CSV/Excel"),
    ("purchase.manage", "Purchases", "Manage suppliers, POs, GRNs, and supplier returns"),
    ("supplier.pay", "Purchases", "Record payments to suppliers"),
    ("customers.view", "Customers", "View customer profiles, history, and balances"),
    ("customers.edit", "Customers", "Edit customer profiles with audit logging"),
    ("customers.credit.collect", "Customers", "Collect payments against customer credit dues"),
    ("customers.import_export", "Customers", "Import and export customer lists and reports"),
    ("membership.sell", "Memberships", "Sell, renew, and upgrade memberships at POS"),
    ("membership.refund", "Memberships", "Cancel or refund memberships"),
    ("membership.manage", "Memberships", "Configure membership plans and benefit rules"),
    ("rewards.manage", "Rewards", "Configure loyalty milestones, rewards, and rules"),
    ("rewards.redeem", "Rewards", "Confirm customer reward redemptions at POS"),
    ("loyalty.adjust", "Rewards", "Make audited manual loyalty spend adjustments"),
    ("accounting.view", "Accounting", "View cashbook, receivables, payables, and expenses"),
    ("expenses.manage", "Accounting", "Create and manage operational expenses"),
    ("reports.view", "Reports", "View sales, stock, profit, and dues reports"),
    ("reports.export", "Reports", "Export reports to CSV, Excel, and PDF"),
    ("roles.manage", "Settings", "Manage custom staff roles and permission assignments"),
    ("users.manage", "Settings", "Create and manage staff user accounts"),
    ("settings.manage", "Settings", "Configure store, tax, receipt, and messaging settings"),
    ("backups.manage", "Settings", "Trigger and manage database backups and restores"),
    ("cash.shift.open", "Cash & Shifts", "Open a cashier register shift"),
    ("cash.shift.close", "Cash & Shifts", "Close any register shift (Owner-only enforced)"),
    ("cash.movement.create", "Cash & Shifts", "Record cash-in / cash-out movements (Owner-only enforced)"),
]

OWNER_ONLY_PERMISSIONS = {"cash.shift.close", "cash.movement.create"}

CUSTOMER_PORTAL_KEYS = {
    "profile",
    "cart",
    "wishlist",
    "history",
    "membership",
    "loyalty",
    "rewards",
    "invoices",
}
