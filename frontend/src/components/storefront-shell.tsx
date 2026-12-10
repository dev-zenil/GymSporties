"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Award, Home, Moon, ShoppingBag, ShoppingCart, Sun, User } from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { useCustomerAuth } from "@/lib/use-customer-auth";

const NAV_ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/shop", label: "Shop", icon: ShoppingBag },
  { href: "/cart", label: "Cart", icon: ShoppingCart },
  { href: "/rewards", label: "Rewards", icon: Award },
  { href: "/profile", label: "Profile", icon: User },
];

export function StorefrontShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const { profile } = useCustomerAuth();

  return (
    <div className="min-h-screen flex flex-col bg-[var(--gs-background)] text-[var(--gs-on-background)]">
      {/* Desktop / Mobile Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2.5">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-display text-xs font-bold">
                GS
              </span>
              <span className="font-display font-bold text-base tracking-tight">
                Gym Sporties
              </span>
            </Link>

            <nav className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`px-3 py-1.5 rounded-[6px] text-sm font-medium transition-colors duration-100 ${
                      active
                        ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)]"
                        : "text-[var(--gs-on-surface-variant)] hover:bg-[var(--gs-surface-low)]"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/pos"
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] text-xs font-medium text-[var(--gs-on-surface-variant)] hover:bg-[var(--gs-surface-low)]"
            >
              POS
            </Link>
            <Link
              href="/admin"
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] text-xs font-medium text-[var(--gs-on-surface-variant)] hover:bg-[var(--gs-surface-low)]"
            >
              Admin
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle light or dark mode"
              className="p-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-[var(--gs-on-surface)] hover:bg-[var(--gs-surface-container)] transition-colors duration-100"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {profile ? (
              <Link
                href="/profile"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-xs font-semibold"
              >
                <span className="h-2 w-2 rounded-full bg-[var(--gs-success)]" />
                <span className="truncate max-w-[110px]">
                  {profile.full_name || profile.mobile}
                </span>
              </Link>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center px-3 py-1.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 pb-20 md:pb-8">{children}</main>

      {/* Mobile Sticky Bottom Navigation (5 core routes per PRD §4.1) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)]">
        <div className="grid grid-cols-5 h-15">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors duration-100 ${
                  active
                    ? "text-[var(--gs-primary)]"
                    : "text-[var(--gs-on-surface-variant)]"
                }`}
              >
                <Icon className="w-4 h-4" strokeWidth={active ? 2.2 : 1.6} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
