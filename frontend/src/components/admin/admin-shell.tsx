"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Award,
  BarChart3,
  BookOpen,
  Boxes,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Settings,
  ShoppingCart,
  Sun,
  Users,
  X,
} from "lucide-react";
import { StaffLoginCard } from "@/components/staff-login-card";
import { useTheme } from "@/components/theme-provider";
import { useStaffAuth } from "@/lib/use-staff-auth";

const SIDEBAR_ITEMS: Array<{
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  perms: string[];
}> = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, perms: ["reports.view"] },
  { href: "/admin/sales", label: "Sales", icon: Receipt, perms: ["reports.view"] },
  { href: "/admin/inventory", label: "Inventory", icon: Boxes, perms: ["inventory.view"] },
  { href: "/admin/purchases", label: "Purchases", icon: ShoppingCart, perms: ["purchase.manage"] },
  { href: "/admin/customers", label: "Customers", icon: Users, perms: ["customers.view"] },
  { href: "/admin/memberships", label: "Memberships", icon: CreditCard, perms: ["membership.manage"] },
  { href: "/admin/rewards", label: "Rewards", icon: Award, perms: ["rewards.manage"] },
  { href: "/admin/accounting", label: "Accounting", icon: BookOpen, perms: ["accounting.view"] },
  { href: "/admin/reports", label: "Reports & Logs", icon: FileSpreadsheet, perms: ["reports.view"] },
  {
    href: "/admin/settings",
    label: "Settings & Users",
    icon: Settings,
    perms: ["settings.manage", "users.manage", "roles.manage", "backups.manage"],
  },
];

export function AdminShell({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { staff, loading, refresh, logout, hasPerm } = useStaffAuth();
  const { theme, toggleTheme } = useTheme();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm">Loading Admin...</div>;
  }
  if (!staff) {
    return <StaffLoginCard title="Gym Sporties Admin Panel" onSuccess={refresh} />;
  }

  const visibleNav = SIDEBAR_ITEMS.filter((item) => item.perms.some((p) => hasPerm(p)));
  const currentItem = SIDEBAR_ITEMS.find((it) =>
    it.href === "/admin" ? pathname === "/admin" : pathname.startsWith(it.href)
  );
  const routePerms = pathname.startsWith("/admin/customers/")
    ? ["customers.view", "pos.sale.create"]
    : currentItem?.perms ?? [];
  const hasRouteAccess = routePerms.length === 0 || routePerms.some((p) => hasPerm(p));

  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden flex bg-[var(--gs-background)] text-[var(--gs-on-background)]">
      {/* Slide-over Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full overflow-y-auto border-r border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] flex flex-col justify-between p-4">
            <div className="space-y-6">
              <div className="flex items-center justify-between px-1">
                <Link href="/admin" className="flex items-center gap-2.5" onClick={() => setMobileMenuOpen(false)}>
                  <div className="min-w-0">
                    <img
                      src="/gs-wordmark.png"
                      alt="GymSporties"
                      className="h-5 w-auto object-contain block"
                    />
                    <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#FFB70F] mt-0.5">
                      Admin Operations
                    </p>
                  </div>
                </Link>
                <button
                  type="button"
                  aria-label="Close navigation"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-[6px] border border-[var(--gs-outline-variant)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="space-y-1">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  const active =
                    item.href === "/admin"
                      ? pathname === "/admin"
                      : pathname.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-[6px] text-xs font-semibold transition-colors ${
                        active
                          ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)]"
                          : "text-[var(--gs-on-surface-variant)] hover:bg-[var(--gs-surface-low)]"
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>
            <div className="space-y-2 border-t border-[var(--gs-outline-variant)] pt-3 text-xs">
              <div className="px-2">
                <p className="font-semibold">{staff.full_name}</p>
                <p className="text-[11px] text-[var(--gs-on-surface-variant)]">
                  {staff.is_owner ? "Store Owner" : "Staff"}
                </p>
              </div>
              <div className="flex gap-1.5">
                <Link
                  href="/pos"
                  className="flex-1 text-center py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] font-semibold hover:bg-[var(--gs-surface-low)]"
                >
                  Open POS
                </Link>
                <Link
                  href="/"
                  className="flex-1 text-center py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] font-semibold hover:bg-[var(--gs-surface-low)]"
                >
                  Store
                </Link>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Fixed & Collapsible Desktop Sidebar */}
      <aside
        className={`shrink-0 md:h-screen md:sticky md:top-0 overflow-y-auto border-r border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] hidden md:flex flex-col justify-between transition-all duration-200 ${
          sidebarCollapsed ? "w-16 p-2.5" : "w-60 p-4"
        }`}
      >
        <div className="space-y-5">
          <div className={`flex items-center ${sidebarCollapsed ? "flex-col gap-2" : "justify-between px-1"}`}>
            <Link
              href="/admin"
              title="GymSporties Admin"
              className="flex items-center gap-2 min-w-0"
            >
              {sidebarCollapsed ? (
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FFB70F] text-black font-display text-xs font-bold">
                  GS
                </span>
              ) : (
                <div className="min-w-0">
                  <img
                    src="/gs-wordmark.png"
                    alt="GymSporties"
                    className="h-5 w-auto object-contain block"
                  />
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#FFB70F] mt-0.5 truncate">
                    Admin Operations
                  </p>
                </div>
              )}
            </Link>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              title={sidebarCollapsed ? "Expand sidebar" : "Minimize sidebar"}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Minimize sidebar"}
              className="p-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] text-[var(--gs-on-surface-variant)] hover:bg-[var(--gs-surface-low)] hover:text-[var(--gs-on-surface)]"
            >
              {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          </div>

          <nav className="space-y-1">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/admin"
                  ? pathname === "/admin"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={`w-full flex items-center rounded-[6px] text-xs font-semibold transition-colors ${
                    sidebarCollapsed ? "justify-center p-2.5" : "gap-2.5 px-3 py-2"
                  } ${
                    active
                      ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)]"
                      : "text-[var(--gs-on-surface-variant)] hover:bg-[var(--gs-surface-low)]"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 border-t border-[var(--gs-outline-variant)] pt-3 text-xs">
          {!sidebarCollapsed ? (
            <>
              <div className="px-2">
                <p className="font-semibold truncate">{staff.full_name}</p>
                <p className="text-[11px] text-[var(--gs-on-surface-variant)]">
                  {staff.is_owner ? "Store Owner" : "Staff"}
                </p>
              </div>
              <div className="flex gap-1.5">
                <Link
                  href="/pos"
                  className="flex-1 text-center py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] font-semibold hover:bg-[var(--gs-surface-low)]"
                >
                  Open POS
                </Link>
                <Link
                  href="/"
                  className="flex-1 text-center py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] font-semibold hover:bg-[var(--gs-surface-low)]"
                >
                  Store
                </Link>
              </div>
            </>
          ) : (
            <Link
              href="/pos"
              title="Open POS"
              className="flex items-center justify-center py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] font-semibold hover:bg-[var(--gs-surface-low)] text-[11px]"
            >
              POS
            </Link>
          )}
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 md:h-screen md:overflow-hidden">
        <header className="h-14 shrink-0 border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] px-4 sm:px-6 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-1.5 rounded-[6px] border border-[var(--gs-outline-variant)]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <BarChart3 className="w-4 h-4 text-[var(--gs-primary)] shrink-0" />
            <span className="font-display font-bold text-base truncate">
              {title || currentItem?.label || "Admin"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/pos"
              className="md:hidden px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] text-xs font-semibold"
            >
              POS
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-[6px] border border-[var(--gs-outline-variant)]"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] text-xs font-semibold hover:text-[var(--gs-error)]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        {/* Mobile Nav Strip */}
        <div className="md:hidden flex gap-1.5 overflow-x-auto px-4 py-2 border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
          {visibleNav.map((item) => {
            const active =
              item.href === "/admin"
                ? pathname === "/admin"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 ${
                  active
                    ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)]"
                    : "bg-[var(--gs-surface-lowest)] border border-[var(--gs-outline-variant)]"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-6">
          {hasRouteAccess ? (
            children
          ) : (
            <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-6 space-y-4">
              <div className="space-y-1">
                <h2 className="font-display font-bold text-base">Role Access Notice</h2>
                <p className="text-xs text-[var(--gs-on-surface-variant)]">
                  Signed in as <strong>{staff.full_name}</strong> ({staff.is_owner ? "Store Owner" : "Staff"}). Your current role does not include{" "}
                  <span className="font-mono-num">{routePerms.join(" or ")}</span> for this section.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {visibleNav.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-xs font-semibold hover:bg-[var(--gs-surface-container)]"
                  >
                    Open {item.label}
                  </Link>
                ))}
                <Link
                  href="/pos"
                  className="px-3 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
                >
                  Open POS Terminal
                </Link>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
