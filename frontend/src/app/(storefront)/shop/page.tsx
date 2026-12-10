"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search, SlidersHorizontal } from "lucide-react";
import { StorefrontShell } from "@/components/storefront-shell";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatINR } from "@/lib/format";

interface ProductItem {
  id: string;
  name: string;
  slug: string;
  brand?: { name: string };
  category?: { name: string; slug: string };
  image?: { url: string; alt_text?: string };
  variants: Array<{
    id: string;
    sku: string;
    name: string;
    mrp_paise: number;
    member_price_paise: number;
    regular_price_paise?: number;
    display_price_paise: number;
    in_stock: boolean;
    stock_qty: number;
    estimated_restock_date?: string;
  }>;
}

const PRICE_RANGES = [
  { label: "All Prices", min: "", max: "" },
  { label: "Under ₹1,000", min: "", max: "100000" },
  { label: "₹1,000 – ₹2,500", min: "100000", max: "250000" },
  { label: "₹2,500+", min: "250000", max: "" },
];

function ShopContent() {
  const searchParams = useSearchParams();
  const initialCat = searchParams.get("category") || "all";

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState(initialCat);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [categories, setCategories] = useState<Array<{ id: string; name: string; slug: string }>>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [isActiveMember, setIsActiveMember] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<Array<{ id: string; name: string; slug: string }>>("/api/categories")
      .then(setCategories)
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (category && category !== "all") params.set("category", category);
    if (minPrice) params.set("minPrice", minPrice);
    if (maxPrice) params.set("maxPrice", maxPrice);

    queueMicrotask(() => {
      if (!cancelled) setLoading(true);
    });
    apiFetch<{ is_active_member: boolean; products: ProductItem[] }>(`/api/products?${params.toString()}`)
      .then((res) => {
        if (!cancelled) {
          setProducts(res.products);
          setIsActiveMember(res.is_active_member);
        }
      })
      .catch(() => {
        if (!cancelled) setProducts([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [search, category, minPrice, maxPrice]);

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold">Supplement Catalogue</h1>
        <p className="text-sm text-[var(--gs-on-surface-variant)]">
          Browse real-time Indiranagar store stock. Add in-stock items to your persistent cart or wishlist out-of-stock SKUs.
        </p>
      </div>

      {/* Filters Bar */}
      <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--gs-on-surface-variant)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search supplement, brand, SKU or barcode..."
              className="w-full pl-9 pr-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-sm focus:outline-none focus:border-[var(--gs-primary)]"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <SlidersHorizontal className="w-4 h-4 text-[var(--gs-on-surface-variant)]" />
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
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                    selected
                      ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)] border-[var(--gs-primary)]"
                      : "bg-[var(--gs-surface-low)] text-[var(--gs-on-surface)] border-[var(--gs-outline-variant)]"
                  }`}
                >
                  {pr.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={() => setCategory("all")}
            className={`px-3 py-1 rounded-full text-xs font-semibold border ${
              category === "all"
                ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)] border-[var(--gs-primary)]"
                : "bg-[var(--gs-surface-lowest)] border-[var(--gs-outline-variant)]"
            }`}
          >
            All Categories
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.slug)}
              className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                category === c.slug
                  ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)] border-[var(--gs-primary)]"
                  : "bg-[var(--gs-surface-lowest)] border-[var(--gs-outline-variant)]"
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="text-sm text-[var(--gs-on-surface-variant)] py-12 text-center">
          Loading supplements...
        </div>
      ) : products.length === 0 ? (
        <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-10 text-center space-y-2">
          <p className="font-display font-semibold">No matching supplements found</p>
          <p className="text-xs text-[var(--gs-on-surface-variant)]">
            Try clearing your search or adjusting the category and price filter.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {products.map((prod) => {
            const v = prod.variants[0];
            if (!v) return null;
            return (
              <Link
                key={prod.id}
                href={`/products/${prod.slug}`}
                className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 flex flex-col justify-between gap-3 hover:border-[var(--gs-primary)] transition-colors"
              >
                <div className="space-y-3">
                  <div className="aspect-[16/10] w-full rounded-[6px] overflow-hidden bg-[var(--gs-surface-low)] border border-[var(--gs-outline-variant)]">
                    {prod.image ? (
                      <img
                        src={prod.image.url}
                        alt={prod.image.alt_text || prod.name}
                        className="w-full h-full object-cover"
                      />
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-num text-[11px] px-1.5 py-0.5 rounded-[4px] bg-[var(--gs-surface-low)] border border-[var(--gs-outline-variant)]">
                      {v.sku}
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-[4px] ${
                        v.in_stock
                          ? "bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)]"
                          : "bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)]"
                      }`}
                    >
                      {v.in_stock ? `${v.stock_qty} in stock` : "Out of stock"}
                    </span>
                  </div>
                  <div>
                    <h2 className="font-display font-semibold text-base">{prod.name}</h2>
                    <p className="text-xs text-[var(--gs-on-surface-variant)]">
                      {prod.brand?.name ? `${prod.brand.name} · ` : ""}
                      {v.name}
                    </p>
                    {!v.in_stock && v.estimated_restock_date && (
                      <p className="text-[11px] text-[var(--gs-warning)] mt-1">
                        Est. restock: {formatDateShort(v.estimated_restock_date)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--gs-outline-variant)] flex items-baseline justify-between">
                  {isActiveMember ? (
                    <>
                      <span className="font-mono-num text-lg font-bold text-[var(--gs-primary)]">
                        {formatINR(v.member_price_paise)}
                      </span>
                      <span className="text-xs font-semibold text-[var(--gs-secondary)]">
                        Member price
                      </span>
                    </>
                  ) : (
                    <>
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono-num text-lg font-bold">
                          {formatINR(v.regular_price_paise ?? v.display_price_paise)}
                        </span>
                        <span className="font-mono-num text-xs line-through text-[var(--gs-on-surface-variant)]">
                          {formatINR(v.mrp_paise)}
                        </span>
                      </div>
                      <span className="font-mono-num text-xs font-semibold text-[var(--gs-secondary)]">
                        Member {formatINR(v.member_price_paise)}
                      </span>
                    </>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function ShopPage() {
  return (
    <StorefrontShell>
      <Suspense fallback={<div className="p-8 text-sm">Loading shop...</div>}>
        <ShopContent />
      </Suspense>
    </StorefrontShell>
  );
}
