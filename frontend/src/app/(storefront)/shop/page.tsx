"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUpDown, Check, ChevronDown, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { StorefrontShell } from "@/components/storefront-shell";
import { LoadingScreen } from "@/components/loading-screen";
import {
  StorefrontProduct,
  StorefrontProductCard,
} from "@/components/storefront-product-card";
import { apiFetch } from "@/lib/api";
import { useCustomerAuth } from "@/lib/use-customer-auth";

type SortOption =
  | "featured"
  | "price_asc"
  | "price_desc"
  | "discount_desc"
  | "name_asc"
  | "name_desc";

const SORT_OPTIONS: Array<{ value: SortOption; label: string }> = [
  { value: "featured", label: "Featured" },
  { value: "price_asc", label: "Price: Low to High" },
  { value: "price_desc", label: "Price: High to Low" },
  { value: "discount_desc", label: "Biggest Discount" },
  { value: "name_asc", label: "Name: A to Z" },
  { value: "name_desc", label: "Name: Z to A" },
];

function getActivePrice(p: StorefrontProduct, isActiveMember: boolean): number {
  const v = p.variants[0];
  if (!v) return 0;
  return isActiveMember
    ? v.member_price_paise
    : (v.regular_price_paise ?? v.display_price_paise);
}

function getDiscountPct(p: StorefrontProduct, isActiveMember: boolean): number {
  const v = p.variants[0];
  if (!v || !v.mrp_paise) return 0;
  const price = getActivePrice(p, isActiveMember);
  return v.mrp_paise > price ? Math.round(((v.mrp_paise - price) / v.mrp_paise) * 100) : 0;
}

function ShopContent() {
  const searchParams = useSearchParams();
  const initialCat = searchParams.get("category") || "all";
  const initialSearch = searchParams.get("search") || "";
  const { profile } = useCustomerAuth();

  const [search, setSearch] = useState(initialSearch);
  const [category, setCategory] = useState(initialCat);
  const [brand, setBrand] = useState("all");
  const [maxPriceLimit, setMaxPriceLimit] = useState(10000);
  const [priceMin, setPriceMin] = useState(0);
  const [priceMax, setPriceMax] = useState(10000);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>("featured");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const sortRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (sortRef.current && !sortRef.current.contains(e.target as Node)) {
        setSortOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const [categories, setCategories] = useState<Array<{ id: string; name: string; slug: string }>>([]);
  const [allBrands, setAllBrands] = useState<Array<{ name: string; slug: string }>>([]);
  const [products, setProducts] = useState<StorefrontProduct[]>([]);
  const [isActiveMember, setIsActiveMember] = useState(false);
  const [wishlistedIds, setWishlistedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<Array<{ id: string; name: string; slug: string }>>("/api/categories")
      .then(setCategories)
      .catch(() => {});
    apiFetch<{ products?: StorefrontProduct[]; items?: StorefrontProduct[] }>("/api/products")
      .then((res) => {
        const list = res.products ?? res.items ?? [];
        const brandMap = new Map<string, { name: string; slug: string }>();
        let highestPaise = 0;
        for (const p of list) {
          if (p.brand?.slug && !brandMap.has(p.brand.slug)) {
            brandMap.set(p.brand.slug, { name: p.brand.name, slug: p.brand.slug });
          }
          for (const v of p.variants) {
            const pVal = Math.max(v.display_price_paise || 0, v.mrp_paise || 0);
            if (pVal > highestPaise) highestPaise = pVal;
          }
        }
        setAllBrands(
          Array.from(brandMap.values()).sort((a, b) => a.name.localeCompare(b.name))
        );
        const computedMax = Math.max(5000, Math.ceil(highestPaise / 100 / 500) * 500);
        setMaxPriceLimit(computedMax);
        setPriceMax(computedMax);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!profile) return;
    apiFetch<{ items: Array<{ variant_id: string }> }>("/api/me/wishlist")
      .then((res) => setWishlistedIds(new Set(res.items.map((w) => w.variant_id))))
      .catch(() => {});
  }, [profile]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (category && category !== "all") params.set("category", category);
    if (priceMin > 0) params.set("minPrice", String(priceMin * 100));
    if (priceMax < maxPriceLimit) params.set("maxPrice", String(priceMax * 100));

    const timer = setTimeout(() => {
      apiFetch<{ products?: StorefrontProduct[]; items?: StorefrontProduct[]; is_active_member: boolean }>(
        `/api/products?${params.toString()}`
      )
        .then((res) => {
          if (cancelled) return;
          setProducts(res.products ?? res.items ?? []);
          setIsActiveMember(Boolean(res.is_active_member));
          setLoading(false);
        })
        .catch(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, category, priceMin, priceMax, maxPriceLimit]);

  const displayedProducts = useMemo(() => {
    const filtered = products.filter((p) => {
      if (brand !== "all" && p.brand?.slug !== brand) return false;
      if (inStockOnly && !p.variants.some((v) => v.in_stock)) return false;
      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case "price_asc":
          return getActivePrice(a, isActiveMember) - getActivePrice(b, isActiveMember);
        case "price_desc":
          return getActivePrice(b, isActiveMember) - getActivePrice(a, isActiveMember);
        case "discount_desc":
          return getDiscountPct(b, isActiveMember) - getDiscountPct(a, isActiveMember);
        case "name_asc":
          return a.name.localeCompare(b.name);
        case "name_desc":
          return b.name.localeCompare(a.name);
        case "featured":
        default: {
          const featDiff = Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured));
          return featDiff !== 0 ? featDiff : a.name.localeCompare(b.name);
        }
      }
    });
    return sorted;
  }, [products, brand, inStockOnly, sortBy, isActiveMember]);

  const hasPriceFilter = priceMin > 0 || priceMax < maxPriceLimit;

  const groupedFilterCount =
    (brand !== "all" ? 1 : 0) +
    (hasPriceFilter ? 1 : 0) +
    (inStockOnly ? 1 : 0);

  const activeFilterCount =
    (search.trim() ? 1 : 0) +
    (category !== "all" ? 1 : 0) +
    groupedFilterCount +
    (sortBy !== "featured" ? 1 : 0);

  const resetAllFilters = () => {
    setSearch("");
    setCategory("all");
    setBrand("all");
    setPriceMin(0);
    setPriceMax(maxPriceLimit);
    setInStockOnly(false);
    setSortBy("featured");
  };

  const handleWishlistChange = (variantId: string, added: boolean) => {
    setWishlistedIds((prev) => {
      const next = new Set(prev);
      if (added) next.add(variantId);
      else next.delete(variantId);
      return next;
    });
  };

  return (
    <div className="mx-auto max-w-[1280px] px-4 sm:px-8 py-6 sm:py-10 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#FFB70F]">
            Flagship Store Inventory
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white mt-1">
            Store Catalogue
          </h1>
        </div>
        <div className="flex items-center gap-3">
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-[#313030] bg-[#121212] text-[11px] font-semibold text-[#FFB70F] hover:border-[#FFB70F] transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset ({activeFilterCount})</span>
            </button>
          )}
          <span className="font-mono-num text-xs text-[#ADABAA]">
            {loading ? "Loading..." : `${displayedProducts.length} items available`}
          </span>
        </div>
      </div>

      {/* Minimal Grouped Search, Filters & Sort Controls */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          {/* Search Input */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#ADABAA]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search supplements, brand, SKU..."
              className="w-full h-10 pl-10 pr-9 rounded-full border border-[#313030] bg-[#121212] text-sm text-white placeholder:text-[#ADABAA] focus:outline-none focus:border-[#FFB70F]"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#ADABAA] hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Grouped Filter Drawer Toggle */}
            <button
              type="button"
              onClick={() => setFiltersOpen((prev) => !prev)}
              className={`inline-flex items-center gap-2 h-10 px-4 rounded-full border text-xs font-semibold transition-colors ${
                filtersOpen || groupedFilterCount > 0
                  ? "border-[#FFB70F] bg-[#271900] text-[#FFB70F]"
                  : "border-[#313030] bg-[#121212] text-white hover:border-[#FFB70F]"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#FFB70F] shrink-0" />
              <span>Filters</span>
              {groupedFilterCount > 0 && (
                <span className="h-4 min-w-[16px] px-1 rounded-full bg-[#FFB70F] text-black font-mono-num text-[10px] font-bold flex items-center justify-center">
                  {groupedFilterCount}
                </span>
              )}
            </button>

            {/* Custom Dark & Gold Sort Dropdown */}
            <div ref={sortRef} className="relative flex-1 sm:flex-none">
              <button
                type="button"
                aria-label="Sort products"
                aria-expanded={sortOpen}
                onClick={() => setSortOpen((prev) => !prev)}
                className={`w-full sm:w-auto inline-flex items-center justify-between gap-2 h-10 px-4 rounded-full border text-xs font-semibold transition-colors ${
                  sortOpen || sortBy !== "featured"
                    ? "border-[#FFB70F] bg-[#271900] text-[#FFB70F]"
                    : "border-[#313030] bg-[#121212] text-white hover:border-[#FFB70F]"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <ArrowUpDown className="w-3.5 h-3.5 text-[#FFB70F] shrink-0" />
                  <span>Sort: {SORT_OPTIONS.find((o) => o.value === sortBy)?.label}</span>
                </span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${sortOpen ? "rotate-180" : ""}`} />
              </button>

              {sortOpen && (
                <div className="absolute right-0 mt-2 w-52 rounded-[14px] border border-[#313030] bg-[#121212] p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.85)] z-30">
                  {SORT_OPTIONS.map((opt) => {
                    const active = sortBy === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setSortBy(opt.value);
                          setSortOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-[10px] text-xs font-semibold text-left transition-colors ${
                          active
                            ? "bg-[#FFB70F] text-black"
                            : "text-[#E5E2E1] hover:bg-[#1C1B1B]"
                        }`}
                      >
                        <span>{opt.label}</span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Grouped Filter Panel (Price, Brand, Availability) */}
        {filtersOpen && (
          <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-4 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
            <div className="space-y-2.5 flex-1 min-w-0 max-w-lg">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#ADABAA]">
                  Price Range
                </span>
                <div className="flex items-center gap-1.5">
                  <label className="inline-flex items-center gap-1 rounded-full border border-[#313030] bg-[#1C1B1B] px-2.5 h-7 text-xs focus-within:border-[#FFB70F]">
                    <span className="text-[#ADABAA]">₹</span>
                    <input
                      type="number"
                      aria-label="Minimum price input"
                      min={0}
                      max={Math.max(0, priceMax - 100)}
                      step={100}
                      value={priceMin}
                      onChange={(e) => {
                        const raw = Number(e.target.value);
                        if (Number.isNaN(raw)) return;
                        setPriceMin(Math.max(0, Math.min(raw, maxPriceLimit)));
                      }}
                      onBlur={() => {
                        if (priceMin > priceMax - 100) {
                          setPriceMin(Math.max(0, priceMax - 100));
                        }
                      }}
                      className="w-16 bg-transparent font-mono-num text-xs font-bold text-[#FFB70F] focus:outline-none"
                    />
                  </label>
                  <span className="text-xs text-[#ADABAA]">–</span>
                  <label className="inline-flex items-center gap-1 rounded-full border border-[#313030] bg-[#1C1B1B] px-2.5 h-7 text-xs focus-within:border-[#FFB70F]">
                    <span className="text-[#ADABAA]">₹</span>
                    <input
                      type="number"
                      aria-label="Maximum price input"
                      min={Math.min(maxPriceLimit, priceMin + 100)}
                      max={maxPriceLimit}
                      step={100}
                      value={priceMax}
                      onChange={(e) => {
                        const raw = Number(e.target.value);
                        if (Number.isNaN(raw)) return;
                        setPriceMax(Math.max(0, Math.min(raw, maxPriceLimit)));
                      }}
                      onBlur={() => {
                        if (priceMax < priceMin + 100) {
                          setPriceMax(Math.min(maxPriceLimit, priceMin + 100));
                        }
                      }}
                      className="w-16 bg-transparent font-mono-num text-xs font-bold text-[#FFB70F] focus:outline-none"
                    />
                  </label>
                </div>
              </div>
              <div
                onClick={(e) => {
                  if ((e.target as HTMLElement).tagName === "INPUT") return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                  const snapped = Math.round((ratio * maxPriceLimit) / 100) * 100;
                  if (Math.abs(snapped - priceMin) <= Math.abs(snapped - priceMax)) {
                    setPriceMin(Math.max(0, Math.min(snapped, priceMax - 100)));
                  } else {
                    setPriceMax(Math.min(maxPriceLimit, Math.max(snapped, priceMin + 100)));
                  }
                }}
                className="relative h-6 flex items-center cursor-pointer"
              >
                <div className="w-full h-1.5 rounded-full bg-[#313030]" />
                <div
                  className="absolute h-1.5 rounded-full bg-[#FFB70F] pointer-events-none"
                  style={{
                    left: `${(priceMin / maxPriceLimit) * 100}%`,
                    right: `${100 - (priceMax / maxPriceLimit) * 100}%`,
                  }}
                />
                <input
                  type="range"
                  aria-label="Minimum price"
                  min={0}
                  max={maxPriceLimit}
                  step={100}
                  value={priceMin}
                  onChange={(e) => {
                    const next = Math.min(Number(e.target.value), priceMax - 100);
                    setPriceMin(Math.max(0, next));
                  }}
                  className="gs-range-input absolute inset-x-0 w-full h-6 z-10"
                />
                <input
                  type="range"
                  aria-label="Maximum price"
                  min={0}
                  max={maxPriceLimit}
                  step={100}
                  value={priceMax}
                  onChange={(e) => {
                    const next = Math.max(Number(e.target.value), priceMin + 100);
                    setPriceMax(Math.min(maxPriceLimit, next));
                  }}
                  className="gs-range-input absolute inset-x-0 w-full h-6 z-20"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end gap-4 shrink-0">
              <div className="space-y-2 w-full sm:w-52">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[#ADABAA]">
                  Brand
                </span>
                <select
                  aria-label="Filter by brand"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  className="w-full h-9 px-3.5 rounded-full border border-[#313030] bg-[#1C1B1B] text-xs font-semibold text-white focus:outline-none focus:border-[#FFB70F] cursor-pointer"
                >
                  <option value="all" className="bg-[#121212] text-white">All Brands</option>
                  {allBrands.map((b) => (
                    <option key={b.slug} value={b.slug} className="bg-[#121212] text-white">
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2 shrink-0">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[#ADABAA]">
                  Availability
                </span>
                <button
                  type="button"
                  onClick={() => setInStockOnly((prev) => !prev)}
                  className={`w-full sm:w-auto h-9 px-4 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap ${
                    inStockOnly
                      ? "bg-[#FFB70F] text-black border-[#FFB70F]"
                      : "bg-[#1C1B1B] text-[#ADABAA] border-[#313030] hover:text-white"
                  }`}
                >
                  In Stock Only
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Single-Row Category Strip */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCategory("all")}
            className={`h-8 px-4 rounded-full text-xs font-bold shrink-0 border transition-colors whitespace-nowrap ${
              category === "all"
                ? "bg-[#FFB70F] text-black border-[#FFB70F]"
                : "bg-[#121212] text-[#ADABAA] border-[#313030] hover:text-white"
            }`}
          >
            All Supplements
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.slug)}
              className={`h-8 px-4 rounded-full text-xs font-semibold shrink-0 border transition-colors whitespace-nowrap ${
                category === c.slug
                  ? "bg-[#FFB70F] text-black border-[#FFB70F]"
                  : "bg-[#121212] text-[#ADABAA] border-[#313030] hover:text-white"
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      {/* Product Grid */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-80 rounded-[16px] border border-[#313030] bg-[#121212] animate-pulse"
            />
          ))}
        </div>
      ) : displayedProducts.length === 0 ? (
        <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-10 text-center space-y-3">
          <p className="text-sm text-[#ADABAA]">No supplements match your current filters.</p>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#FFB70F] text-black text-xs font-bold hover:bg-[#E09F00] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear All Filters</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
          {displayedProducts.map((prod) => (
            <StorefrontProductCard
              key={prod.id}
              product={prod}
              isActiveMember={isActiveMember}
              isAuthenticated={Boolean(profile)}
              wishlistedIds={wishlistedIds}
              onWishlistChange={handleWishlistChange}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function ShopPage() {
  return (
    <StorefrontShell>
      <Suspense fallback={<LoadingScreen fullScreen={false} label="Loading catalogue..." />}>
        <ShopContent />
      </Suspense>
    </StorefrontShell>
  );
}
