"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Award, Heart, Home, MapPin, Phone, Search, ShoppingBag, Store, User } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useCustomerAuth } from "@/lib/use-customer-auth";

const DESKTOP_NAV = [
  { href: "/", label: "Home" },
  { href: "/shop", label: "Store" },
  { href: "/rewards", label: "Rewards" },
  { href: "/profile", label: "Profile" },
];

const MOBILE_NAV = [
  { href: "/", label: "Home", icon: Home },
  { href: "/shop", label: "Store", icon: Store },
  { href: "/rewards", label: "Rewards", icon: Award },
  { href: "/cart", label: "Cart", icon: ShoppingBag },
  { href: "/profile", label: "Profile", icon: User },
];

export function StorefrontShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { profile } = useCustomerAuth();
  const [searchQuery, setSearchQuery] = useState("");
  const [cartCount, setCartCount] = useState(0);
  const [wishlistCount, setWishlistCount] = useState(0);

  const loadCounts = useCallback(async () => {
    if (!profile) return;
    try {
      const [cartRes, wishRes] = await Promise.all([
        apiFetch<{ items: Array<{ quantity: number }> }>("/api/me/cart"),
        apiFetch<{ items: Array<{ variant_id: string }> }>("/api/me/wishlist"),
      ]);
      setCartCount(cartRes.items.reduce((sum, it) => sum + (it.quantity || 1), 0));
      setWishlistCount(wishRes.items.length);
    } catch {
      // ignore background badge refresh errors
    }
  }, [profile]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadCounts();
    });
    const onRefresh = () => {
      void loadCounts();
    };
    window.addEventListener("gs:storefront-counts", onRefresh);
    return () => window.removeEventListener("gs:storefront-counts", onRefresh);
  }, [loadCounts]);

  const activeCartCount = profile ? cartCount : 0;
  const activeWishlistCount = profile ? wishlistCount : 0;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    router.push(q ? `/shop?search=${encodeURIComponent(q)}` : "/shop");
  };

  return (
    <div className="storefront-theme min-h-screen flex flex-col bg-[#000000] text-white">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-[#1C1B1B] bg-[#000000]/95 backdrop-blur-md">
        <div className="mx-auto max-w-[1280px] px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-8 min-w-0">
            <Link href="/" className="flex items-center shrink-0">
              <div className="leading-tight min-w-0">
                <img
                  src="/gs-wordmark.png"
                  alt="GymSporties"
                  className="h-6 sm:h-7 w-auto object-contain block"
                />
                {/* <span className="hidden sm:block text-[10px] font-semibold tracking-[0.14em] uppercase text-[#FFB70F] mt-1">
                  Store Pickup &amp; Loyalty
                </span> */}
              </div>
            </Link>

            <nav className="hidden md:flex items-center gap-6">
              {DESKTOP_NAV.map((item) => {
                const active =
                  item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`text-sm font-semibold transition-colors duration-150 ${
                      active ? "text-[#FFB70F]" : "text-[#ADABAA] hover:text-white"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <form onSubmit={handleSearchSubmit} className="hidden lg:block relative w-64">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#ADABAA]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search supplements..."
                className="w-full h-9 pl-10 pr-4 rounded-full border border-[#313030] bg-[#121212] text-xs text-white placeholder:text-[#ADABAA] focus:outline-none focus:border-[#FFB70F]"
              />
            </form>

            <Link
              href={profile ? "/profile?tab=wishlist" : "/login?next=/profile?tab=wishlist"}
              aria-label="Wishlist"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#313030] bg-[#121212] text-white hover:border-[#FFB70F] transition-colors"
            >
              <Heart className="w-4 h-4" />
              {activeWishlistCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FFB70F] text-black font-mono-num text-[10px] font-bold flex items-center justify-center">
                  {activeWishlistCount}
                </span>
              )}
            </Link>

            <Link
              href="/cart"
              aria-label="Cart"
              className="relative inline-flex h-9 items-center gap-2 px-2.5 sm:px-3.5 rounded-full border border-[#313030] bg-[#121212] text-xs font-semibold text-white hover:border-[#FFB70F] transition-colors shrink-0"
            >
              <ShoppingBag className="w-4 h-4 text-[#FFB70F]" />
              <span className="hidden sm:inline">Cart</span>
              {activeCartCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#FFB70F] text-black font-mono-num text-[10px] font-bold flex items-center justify-center">
                  {activeCartCount}
                </span>
              )}
            </Link>

            {profile ? (
              <Link
                href="/profile"
                title={profile.full_name || profile.mobile}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#FFB70F] text-black font-display text-xs font-bold hover:bg-[#E09F00] transition-colors"
              >
                {(profile.full_name || "GS").slice(0, 2).toUpperCase()}
              </Link>
            ) : (
              <Link
                href="/login"
                className="inline-flex h-9 items-center gap-1.5 px-3.5 rounded-full bg-[#FFB70F] text-black text-xs font-bold hover:bg-[#E09F00] transition-colors"
              >
                <User className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 pb-24 md:pb-12">{children}</main>

      {/* Storefront Footer */}
      <footer className="hidden md:block border-t border-[#1C1B1B] bg-[#080808]">
        <div className="mx-auto max-w-[1280px] px-8 py-10 grid grid-cols-12 gap-8">
          <div className="col-span-5 space-y-3">
            <Link href="/" className="inline-block">
              <img
                src="/gs-wordmark.png"
                alt="GymSporties"
                className="h-6 w-auto object-contain block"
              />
            </Link>
            <p className="text-xs text-[#ADABAA] leading-relaxed max-w-sm">
              Sports nutrition &amp; supplements built around physical-store pickup and a transparent 365-day milestone loyalty program.
            </p>
            <div className="flex items-center gap-2 pt-1">
              {["UPI", "Cash", "Card"].map((mode) => (
                <span
                  key={mode}
                  className="px-2.5 py-1 rounded-full border border-[#313030] bg-[#121212] text-[11px] font-semibold text-[#ADABAA]"
                >
                  {mode}
                </span>
              ))}
            </div>
          </div>

          <div className="col-span-3 space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB70F]">
              Explore
            </p>
            <ul className="space-y-2 text-xs text-[#ADABAA]">
              <li>
                <Link href="/" className="hover:text-white transition-colors">
                  Home
                </Link>
              </li>
              <li>
                <Link href="/shop" className="hover:text-white transition-colors">
                  Store Catalogue
                </Link>
              </li>
              <li>
                <Link href="/cart" className="hover:text-white transition-colors">
                  Pickup Cart
                </Link>
              </li>
              <li>
                <Link href="/rewards" className="hover:text-white transition-colors">
                  365-Day Rewards
                </Link>
              </li>
              <li>
                <Link href="/profile" className="hover:text-white transition-colors">
                  My Profile
                </Link>
              </li>
            </ul>
          </div>

          <div className="col-span-4 space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB70F]">
              Flagship Store
            </p>
            <div className="space-y-2.5 text-xs text-[#ADABAA]">
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#FFB70F] shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  Satved Platinum, Vasant Vihar 2, Nava Naroda, Ahmedabad, Gujarat 382330
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-[#FFB70F] shrink-0" />
                <span className="font-mono-num text-white">+919033091267</span>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-[#1C1B1B]">
          <div className="mx-auto max-w-[1280px] px-8 py-4 flex items-center justify-between text-[11px] text-[#ADABAA]">
            <span>© {new Date().getFullYear()} GymSporties. All rights reserved.</span>
            <span>In-Store Counter Pickup &amp; Settlement Only</span>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[#313030] bg-[#121212]/95 backdrop-blur-md grid grid-cols-5 h-16">
        {MOBILE_NAV.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
                active ? "text-[#FFB70F]" : "text-[#ADABAA]"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
              {item.href === "/cart" && activeCartCount > 0 && (
                <span className="absolute top-1.5 right-3 min-w-[16px] h-4 px-1 rounded-full bg-[#FFB70F] text-black font-mono-num text-[9px] font-bold flex items-center justify-center">
                  {activeCartCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
