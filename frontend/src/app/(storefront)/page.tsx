"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Search,
  ShieldCheck,
  Store,
  Tag,
} from "lucide-react";
import { StorefrontShell } from "@/components/storefront-shell";
import {
  StorefrontProduct,
  StorefrontProductCard,
} from "@/components/storefront-product-card";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { resolveLoyaltyProgress } from "@/lib/loyalty";
import { useCustomerAuth } from "@/lib/use-customer-auth";

interface LoyaltyData {
  has_started_cycle: boolean;
  active_cycle: {
    days_remaining: number;
    eligible_spend_paise: number;
    end_date: string;
  } | null;
  next_milestone: {
    title: string;
    threshold_paise: number;
    remaining_paise: number;
  } | null;
  milestones: Array<{
    id: string;
    title: string;
    threshold_paise: number;
    unlocked: boolean;
  }>;
}

interface PublicStoreInfo {
  name: string;
  address: string;
  phone: string | null;
}

export default function HomePage() {
  const { profile } = useCustomerAuth();
  const bestSellersRef = useRef<HTMLDivElement>(null);
  const [categories, setCategories] = useState<Array<{ id: string; name: string; slug: string }>>([]);
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [filterQuery, setFilterQuery] = useState("");
  const [sortBy, setSortBy] = useState<"default" | "price_asc" | "price_desc" | "discount_desc" | "name_asc">("default");
  const [featured, setFeatured] = useState<StorefrontProduct[]>([]);
  const [isActiveMember, setIsActiveMember] = useState(false);
  const [plans, setPlans] = useState<
    Array<{
      id: string;
      name: string;
      duration_value: number;
      duration_unit: string;
      price_paise: number;
      benefits: string[];
    }>
  >([]);
  const [storeInfo, setStoreInfo] = useState<PublicStoreInfo | null>(null);
  const [loyalty, setLoyalty] = useState<LoyaltyData | null>(null);
  const [publicPreviewThreshold, setPublicPreviewThreshold] = useState(1000000);
  const [wishlistedIds, setWishlistedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    apiFetch<Array<{ id: string; name: string; slug: string }>>("/api/categories")
      .then(setCategories)
      .catch(() => {});
    apiFetch<{ products?: StorefrontProduct[]; items?: StorefrontProduct[]; is_active_member?: boolean }>(
      "/api/products?featured=true"
    )
      .then((res) => {
        setFeatured(res.products ?? res.items ?? []);
        setIsActiveMember(Boolean(res.is_active_member));
      })
      .catch(() => {});
    apiFetch<{
      plans: Array<{
        id: string;
        name: string;
        duration_value: number;
        duration_unit: string;
        price_paise: number;
        benefits: string[];
      }>;
    }>("/api/public/membership-plans")
      .then((res) => setPlans(res.plans))
      .catch(() => {});
    apiFetch<PublicStoreInfo>("/api/public/store")
      .then(setStoreInfo)
      .catch(() => {});
    apiFetch<{ milestones: Array<{ threshold_paise: number }> }>("/api/public/loyalty-preview")
      .then((res) => {
        if (res.milestones?.length) {
          setPublicPreviewThreshold(res.milestones[0].threshold_paise);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!profile) {
      return;
    }
    apiFetch<LoyaltyData>("/api/me/loyalty")
      .then(setLoyalty)
      .catch(() => {});
    apiFetch<{ items: Array<{ variant_id: string }> }>("/api/me/wishlist")
      .then((res) => setWishlistedIds(new Set(res.items.map((w) => w.variant_id))))
      .catch(() => {});
  }, [profile]);

  const progress = resolveLoyaltyProgress(profile ? loyalty : null, publicPreviewThreshold);
  const currentSpend = progress.currentSpend;
  const targetThreshold = progress.targetThreshold;
  const pct = progress.pct;

  // Circular SVG ring math
  const radius = 84;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (pct / 100) * circumference;

  const filteredProducts = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    const list = (featured || []).filter((p) => {
      const catOk = selectedCategory === "all" || p.category?.slug === selectedCategory;
      const qOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.brand?.name || "").toLowerCase().includes(q) ||
        p.variants.some((v) => v.name.toLowerCase().includes(q) || v.sku.toLowerCase().includes(q));
      return catOk && qOk;
    });

    if (sortBy === "default") return list;
    const getPrice = (p: StorefrontProduct) => {
      const v = p.variants[0];
      if (!v) return 0;
      return isActiveMember ? v.member_price_paise : (v.regular_price_paise ?? v.display_price_paise);
    };
    const getDiscount = (p: StorefrontProduct) => {
      const v = p.variants[0];
      if (!v || !v.mrp_paise) return 0;
      const price = getPrice(p);
      return v.mrp_paise > price ? ((v.mrp_paise - price) / v.mrp_paise) * 100 : 0;
    };

    return [...list].sort((a, b) => {
      if (sortBy === "price_asc") return getPrice(a) - getPrice(b);
      if (sortBy === "price_desc") return getPrice(b) - getPrice(a);
      if (sortBy === "discount_desc") return getDiscount(b) - getDiscount(a);
      return a.name.localeCompare(b.name);
    });
  }, [featured, selectedCategory, filterQuery, sortBy, isActiveMember]);

  const handleWishlistChange = (variantId: string, added: boolean) => {
    setWishlistedIds((prev) => {
      const next = new Set(prev);
      if (added) next.add(variantId);
      else next.delete(variantId);
      return next;
    });
  };

  return (
    <StorefrontShell>
      <div className="mx-auto max-w-[1280px] px-4 sm:px-8 py-6 sm:py-10 space-y-8 sm:space-y-12">
        {/* Hero: Your Purchase Progress */}
        <section className="rounded-[20px] sm:rounded-[24px] border border-[#313030] bg-[#121212] p-5 sm:p-10 animate-gs-fade-up">
          <div className="flex flex-col-reverse lg:flex-row lg:items-center justify-between gap-6 sm:gap-8">
            <div className="space-y-4 max-w-xl">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#FFB70F]">
                <Award className="w-4 h-4" />
                <span>
                  {profile
                    ? `Welcome back, ${profile.full_name || profile.mobile}${
                        isActiveMember ? " · Pro Member" : ""
                      }`
                    : "365-Day Supplement Loyalty"}
                </span>
              </div>

              <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-[1.08] text-white">
                Your Purchase Progress
              </h1>

              {!profile ? (
                <p className="text-sm sm:text-base text-[#ADABAA] leading-relaxed">
                  Every completed in-store supplement purchase counts toward your 365-day milestone rewards. Sign in with your mobile number to track your progress.
                </p>
              ) : !loyalty?.has_started_cycle ? (
                <p className="text-sm sm:text-base text-[#ADABAA] leading-relaxed">
                  Your 365-day reward cycle starts automatically on your first completed supplement purchase in store.
                </p>
              ) : (
                <p className="text-sm sm:text-base text-[#ADABAA] leading-relaxed">
                  {loyalty.next_milestone
                    ? `You have ${formatINR(loyalty.next_milestone.remaining_paise)} remaining to unlock ${loyalty.next_milestone.title} (${loyalty.active_cycle?.days_remaining ?? 0} days left).`
                    : "All current cycle milestones unlocked!"}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                {profile ? (
                  <Link
                    href="/rewards"
                    className="inline-flex items-center gap-2 h-11 px-5 rounded-full border border-[#313030] bg-[#1C1B1B] text-xs sm:text-sm font-semibold text-white hover:border-[#FFB70F] transition-colors"
                  >
                    <span>View Rewards Timeline</span>
                  </Link>
                ) : (
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-2 h-11 px-5 rounded-full border border-[#313030] bg-[#1C1B1B] text-xs sm:text-sm font-semibold text-white hover:border-[#FFB70F] transition-colors"
                  >
                    <span>Sign In with Mobile</span>
                  </Link>
                )}

                <Link
                  href="/shop"
                  className="inline-flex items-center gap-2 h-11 px-6 rounded-full bg-[#FFB70F] text-black text-xs sm:text-sm font-bold hover:bg-[#E09F00] transition-colors"
                >
                  <span>Browse Store Catalogue</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>

            {/* Circular Progress Ring */}
            <div className="flex items-center justify-center shrink-0 lg:pr-4">
              <div className="relative h-52 w-52 sm:h-56 sm:w-56 flex items-center justify-center">
                <svg className="h-52 w-52 sm:h-56 sm:w-56 -rotate-90" viewBox="0 0 200 200">
                  <circle
                    cx="100"
                    cy="100"
                    r={radius}
                    fill="none"
                    stroke="#313030"
                    strokeWidth="12"
                  />
                  <circle
                    cx="100"
                    cy="100"
                    r={radius}
                    fill="none"
                    stroke="#FFB70F"
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    className="transition-all duration-700 ease-out"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                  <span className="font-mono-num text-xl sm:text-2xl font-bold text-white leading-tight">
                    {formatINR(currentSpend)}
                  </span>
                  <span className="font-mono-num text-[11px] sm:text-xs font-medium text-[#ADABAA] leading-tight mt-1">
                    / {formatINR(targetThreshold)}
                  </span>
                  <span className="font-mono-num text-xs font-semibold text-[#FFB70F] leading-tight mt-2.5">
                    {pct}% Completed
                  </span>
                  {profile && progress.nextMilestone && progress.milestoneNumber && (
                    <span className="text-[10px] text-[#ADABAA] leading-tight mt-1">
                      Milestone {progress.milestoneNumber}
                      {progress.totalMilestones > 0 ? ` of ${progress.totalMilestones}` : ""}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Category Pills + Quick Search */}
        <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
            <button
              type="button"
              onClick={() => setSelectedCategory("all")}
              className={`h-9 px-4 rounded-full text-xs font-bold shrink-0 border transition-colors ${
                selectedCategory === "all"
                  ? "bg-[#FFB70F] text-black border-[#FFB70F]"
                  : "bg-[#121212] text-[#ADABAA] border-[#313030] hover:text-white"
              }`}
            >
              All Supplements
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.slug)}
                className={`h-9 px-4 rounded-full text-xs font-semibold shrink-0 border transition-colors ${
                  selectedCategory === cat.slug
                    ? "bg-[#FFB70F] text-black border-[#FFB70F]"
                    : "bg-[#121212] text-[#ADABAA] border-[#313030] hover:text-white"
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 w-full lg:w-auto shrink-0">
            <div className="relative flex-1 lg:w-56">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#ADABAA]" />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Filter best sellers..."
                className="w-full h-9 pl-10 pr-4 rounded-full border border-[#313030] bg-[#121212] text-xs text-white placeholder:text-[#ADABAA] focus:outline-none focus:border-[#FFB70F]"
              />
            </div>
            <select
              aria-label="Sort best sellers"
              value={sortBy}
              onChange={(e) =>
                setSortBy(
                  e.target.value as
                    | "default"
                    | "price_asc"
                    | "price_desc"
                    | "discount_desc"
                    | "name_asc"
                )
              }
              className="h-9 px-3 rounded-full border border-[#313030] bg-[#121212] text-xs font-semibold text-white focus:outline-none focus:border-[#FFB70F] cursor-pointer shrink-0"
            >
              <option value="default">Sort: Featured</option>
              <option value="price_asc">Price: Low–High</option>
              <option value="price_desc">Price: High–Low</option>
              <option value="discount_desc">Top Discount</option>
              <option value="name_asc">Name: A–Z</option>
            </select>
          </div>
        </section>

        {/* Featured / Best Sellers Grid */}
        <section className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Best Sellers
            </h2>
            <div className="hidden sm:flex items-center gap-2">
              <Link
                href="/shop"
                className="inline-flex items-center gap-2 h-9 px-4 rounded-full border border-[#313030] bg-[#121212] text-xs font-semibold text-[#FFB70F] hover:border-[#FFB70F] transition-colors"
              >
                <Store className="w-3.5 h-3.5" />
                <span>Open Full Store</span>
              </Link>
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-8 text-center text-sm text-[#ADABAA]">
              No matching supplements found.
            </div>
          ) : (
            <div className="relative">
              <button
                type="button"
                aria-label="Scroll Best Sellers left"
                onClick={() => bestSellersRef.current?.scrollBy({ left: -320, behavior: "smooth" })}
                className="hidden sm:inline-flex items-center justify-center absolute -left-4 xl:-left-5 top-[38%] -translate-y-1/2 z-10 h-10 w-10 rounded-full border border-[#313030] bg-[#1C1B1B]/95 backdrop-blur-md text-white shadow-[0_8px_24px_rgba(0,0,0,0.65)] hover:bg-[#FFB70F] hover:text-black hover:border-[#FFB70F] transition-all duration-150"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div
                ref={bestSellersRef}
                className="flex gap-3 sm:gap-5 overflow-x-auto scroll-smooth snap-x snap-mandatory pb-2"
              >
                {filteredProducts.map((prod) => (
                  <div
                    key={prod.id}
                    className="w-[47%] min-w-[165px] sm:w-[250px] lg:w-[285px] shrink-0 snap-start"
                  >
                    <StorefrontProductCard
                      product={prod}
                      isActiveMember={isActiveMember}
                      isAuthenticated={Boolean(profile)}
                      wishlistedIds={wishlistedIds}
                      onWishlistChange={handleWishlistChange}
                    />
                  </div>
                ))}
              </div>

              <button
                type="button"
                aria-label="Scroll Best Sellers right"
                onClick={() => bestSellersRef.current?.scrollBy({ left: 320, behavior: "smooth" })}
                className="hidden sm:inline-flex items-center justify-center absolute -right-4 xl:-right-5 top-[38%] -translate-y-1/2 z-10 h-10 w-10 rounded-full border border-[#313030] bg-[#1C1B1B]/95 backdrop-blur-md text-white shadow-[0_8px_24px_rgba(0,0,0,0.65)] hover:bg-[#FFB70F] hover:text-black hover:border-[#FFB70F] transition-all duration-150"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          <Link
            href="/shop"
            className="sm:hidden w-full h-11 rounded-full border border-[#313030] bg-[#121212] text-xs font-semibold text-white inline-flex items-center justify-center gap-2 hover:border-[#FFB70F] transition-colors"
          >
            <Store className="w-4 h-4 text-[#FFB70F]" />
            <span>Explore Full Store Catalogue</span>
          </Link>
        </section>

        {/* Physical Store Pickup Banner */}
        {/* <section className="rounded-[20px] border border-[#313030] bg-[#121212] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB70F]">
              Physical Store Pickup Only
            </span>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              {storeInfo?.name || "GymSporties Flagship Store"}
            </h2>
            <p className="text-sm text-[#ADABAA]">
              Browse verified inventory online, add supplements to your cart, and present your Cart QR at our counter to complete your purchase.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="rounded-[12px] border border-[#313030] bg-[#1C1B1B] p-4 flex items-start gap-3">
              <MapPin className="w-4 h-4 text-[#FFB70F] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">Store Address</p>
                <p className="text-[#ADABAA] mt-0.5">
                  {storeInfo?.address || "Satved Platinum, Vasant Vihar 2, Naroda, Ahmedabad, Gujarat 382330"}
                </p>
              </div>
            </div>
            <div className="rounded-[12px] border border-[#313030] bg-[#1C1B1B] p-4 flex items-start gap-3">
              <Phone className="w-4 h-4 text-[#FFB70F] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">Store Desk</p>
                <p className="font-mono-num text-[#ADABAA] mt-0.5">
                  {storeInfo?.phone || "+919033091267"}
                </p>
              </div>
            </div>
          </div>
        </section> */}

        {/* Membership Plans */}
        {plans.length > 0 && (
          <section className="rounded-[20px] border border-[#313030] bg-[#121212] p-6 sm:p-8">
            <div
              className={
                plans.length === 1
                  ? "grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center"
                  : "space-y-6"
              }
            >
              <div className={plans.length === 1 ? "lg:col-span-6 space-y-3" : "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"}>
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB70F]">
                    <Tag className="w-3.5 h-3.5" />
                    <span>In-Store Membership Plans</span>
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-white leading-tight">
                    Unlock Member Pricing Across Every Brand
                  </h2>
                  {plans.length === 1 && (
                    <p className="text-sm text-[#ADABAA] leading-relaxed">
                      Join at the billing counter via Cash, UPI, or Card to unlock instant savings across every supplement in store.
                    </p>
                  )}
                </div>
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-[#313030] bg-[#1C1B1B] text-xs font-semibold text-[#ADABAA] w-fit">
                  <ShieldCheck className="w-4 h-4 text-[#FFB70F] shrink-0" />
                  <span>Activated instantly at POS</span>
                </div>
              </div>

              <div
                className={
                  plans.length === 1
                    ? "lg:col-span-6"
                    : `grid grid-cols-1 ${plans.length === 2 ? "md:grid-cols-2" : "md:grid-cols-2 lg:grid-cols-3"} gap-4`
                }
              >
                {plans.map((plan) => {
                  const unitRaw = plan.duration_unit.toLowerCase();
                  const unitClean =
                    plan.duration_value === 1 && unitRaw.endsWith("s")
                      ? unitRaw.slice(0, -1)
                      : unitRaw;
                  return (
                    <div
                      key={plan.id}
                      className="rounded-[18px] border border-[#FFB70F]/35 bg-gradient-to-br from-[#1C1B1B] to-[#121212] p-5 sm:p-6 flex flex-col justify-between gap-4"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="space-y-1">
                          <span className="inline-flex px-2.5 py-0.5 rounded-full bg-[#271900] border border-[#FFB70F]/40 text-[10px] font-bold uppercase tracking-wider text-[#FFB70F]">
                            {plan.duration_value} {unitClean} Pass
                          </span>
                          <h3 className="font-display font-bold text-xl text-white pt-1">
                            {plan.name}
                          </h3>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-mono-num text-2xl sm:text-3xl font-bold text-[#FFB70F] block leading-none">
                            {formatINR(plan.price_paise)}
                          </span>
                          <span className="text-[11px] text-[#ADABAA] mt-1 block">
                            / {plan.duration_value} {unitClean}
                          </span>
                        </div>
                      </div>

                      <div className="border-t border-[#313030] pt-3.5 space-y-2">
                        {plan.benefits.map((b, i) => (
                          <div key={i} className="flex items-start gap-2 text-xs text-[#E5E2E1]">
                            <CheckCircle2 className="w-4 h-4 text-[#2DD881] shrink-0 mt-0.5" />
                            <span>{b}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}
      </div>
    </StorefrontShell>
  );
}
