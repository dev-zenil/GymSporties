"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Search, SlidersHorizontal } from "lucide-react";
import { StorefrontShell } from "@/components/storefront-shell";
import {
  StorefrontProduct,
  StorefrontProductCard,
} from "@/components/storefront-product-card";
import { apiFetch } from "@/lib/api";
import { useCustomerAuth } from "@/lib/use-customer-auth";

const PRICE_RANGES = [
  { label: "All Prices", min: "", max: "" },
  { label: "Under ₹1,000", min: "", max: "100000" },
  { label: "₹1,000 – ₹2,500", min: "100000", max: "250000" },
  { label: "₹2,500+", min: "250000", max: "" },
];

function ShopContent() {
  const searchParams = useSearchParams();
  const initialCat = searchParams.get("category") || "all";
  const initialSearch = searchParams.get("search") || "";
  const { profile } = useCustomerAuth();

  const [search, setSearch] = useState(initialSearch);
  const [category, setCategory] = useState(initialCat);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [categories, setCategories] = useState<Array<{ id: string; name: string; slug: string }>>([]);
  const [products, setProducts] = useState<StorefrontProduct[]>([]);
  const [isActiveMember, setIsActiveMember] = useState(false);
  const [wishlistedIds, setWishlistedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<Array<{ id: string; name: string; slug: string }>>("/api/categories")
      .then(setCategories)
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
    if (minPrice) params.set("minPrice", minPrice);
    if (maxPrice) params.set("maxPrice", maxPrice);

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
  }, [search, category, minPrice, maxPrice]);

  const handleWishlistChange = (variantId: string, added: boolean) => {
    setWishlistedIds((prev) => {
      const next = new Set(prev);
      if (added) next.add(variantId);
      else next.delete(variantId);
      return next;
    });
  };

  return (
    <div className="mx-auto max-w-[1280px] px-4 sm:px-8 py-6 sm:py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#FFB70F]">
            Flagship Store Inventory
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white mt-1">
            Store Catalogue
          </h1>
        </div>
        <span className="font-mono-num text-xs text-[#ADABAA]">
          {loading ? "Loading..." : `${products.length} items available`}
        </span>
      </div>

      {/* Filters Bar */}
      <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-4 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#ADABAA]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search store catalogue, brand, SKU or barcode..."
              className="w-full h-10 pl-10 pr-4 rounded-full border border-[#313030] bg-[#1C1B1B] text-sm text-white placeholder:text-[#ADABAA] focus:outline-none focus:border-[#FFB70F]"
            />
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2">
            <span className="col-span-2 sm:col-span-1 inline-flex items-center gap-1.5 text-xs font-semibold text-[#ADABAA] sm:mr-1">
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-[#FFB70F]" />
              Price:
            </span>
            {PRICE_RANGES.map((pr) => {
              const selected = minPrice === pr.min && maxPrice === pr.max;
              return (
                <button
                  key={pr.label}
                  type="button"
                  onClick={() => {
                    setMinPrice(pr.min);
                    setMaxPrice(pr.max);
                  }}
                  className={`h-8 px-3.5 rounded-full text-xs font-semibold text-center border transition-colors whitespace-nowrap ${
                    selected
                      ? "bg-[#FFB70F] text-black border-[#FFB70F]"
                      : "bg-[#1C1B1B] text-[#ADABAA] border-[#313030] hover:text-white"
                  }`}
                >
                  {pr.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 pt-3 border-t border-[#313030]/70">
          <button
            type="button"
            onClick={() => setCategory("all")}
            className={`h-8 px-3.5 rounded-full text-xs font-bold text-center border transition-colors whitespace-nowrap ${
              category === "all"
                ? "bg-[#FFB70F] text-black border-[#FFB70F]"
                : "bg-[#1C1B1B] text-[#ADABAA] border-[#313030] hover:text-white"
            }`}
          >
            All Supplements
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.slug)}
              className={`h-8 px-3.5 rounded-full text-xs font-semibold text-center border transition-colors truncate ${
                category === c.slug
                  ? "bg-[#FFB70F] text-black border-[#FFB70F]"
                  : "bg-[#1C1B1B] text-[#ADABAA] border-[#313030] hover:text-white"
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
      ) : products.length === 0 ? (
        <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-10 text-center text-sm text-[#ADABAA]">
          No supplements match your current filters.
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
          {products.map((prod) => (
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
      <Suspense fallback={<div className="p-8 text-sm text-[#ADABAA]">Loading catalogue...</div>}>
        <ShopContent />
      </Suspense>
    </StorefrontShell>
  );
}
