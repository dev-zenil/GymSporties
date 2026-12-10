"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Bookmark, Check, ShoppingCart } from "lucide-react";
import { StorefrontShell } from "@/components/storefront-shell";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatINR } from "@/lib/format";
import { useCustomerAuth } from "@/lib/use-customer-auth";

interface ProductDetail {
  id: string;
  name: string;
  slug: string;
  short_tagline?: string;
  description?: string;
  ingredients?: string;
  nutrition_facts?: Record<string, string>;
  hsn_code?: string;
  brand?: { name: string };
  category?: { name: string };
  image?: { url: string; alt_text?: string };
  is_active_member: boolean;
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
    barcodes?: string[];
  }>;
}

export default function ProductDetailPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const { profile } = useCustomerAuth();
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!params?.slug) return;
    apiFetch<ProductDetail>(`/api/products/${params.slug}`)
      .then((res) => {
        setProduct(res);
        if (res.variants.length > 0) setSelectedVariantId(res.variants[0].id);
      })
      .catch(() => setError("Product not found"));
  }, [params?.slug]);

  const variant = product?.variants.find((v) => v.id === selectedVariantId) || product?.variants[0];

  const handleAddToCart = async () => {
    if (!variant) return;
    if (!profile) {
      router.push(`/login?next=/products/${product?.slug}`);
      return;
    }
    setMessage(null);
    setError(null);
    try {
      const existing = await apiFetch<{ items: Array<{ variant_id: string; quantity: number }> }>("/api/me/cart");
      const merged = [...existing.items];
      const idx = merged.findIndex((i) => i.variant_id === variant.id);
      if (idx >= 0) {
        merged[idx] = { variant_id: variant.id, quantity: merged[idx].quantity + qty };
      } else {
        merged.push({ variant_id: variant.id, quantity: qty });
      }
      await apiFetch("/api/me/cart", {
        method: "PUT",
        body: JSON.stringify({ items: merged.map((m) => ({ variant_id: m.variant_id, quantity: m.quantity })) }),
      });
      setMessage("Saved to your store cart. Present your QR at the counter to check out.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not update cart");
    }
  };

  const handleAddWishlist = async () => {
    if (!variant) return;
    if (!profile) {
      router.push(`/login?next=/products/${product?.slug}`);
      return;
    }
    setMessage(null);
    setError(null);
    try {
      await apiFetch(`/api/me/wishlist/${variant.id}`, { method: "POST" });
      setMessage("Added to your out-of-stock restock wishlist.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not add to wishlist");
    }
  };

  return (
    <StorefrontShell>
      <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-6">
        <Link
          href="/shop"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--gs-on-surface-variant)] hover:text-[var(--gs-primary)]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Shop</span>
        </Link>

        {!product ? (
          <div className="p-8 rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] text-sm">
            {error || "Loading product..."}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Single Product Image (PRD O-23) */}
            <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4">
              <div className="aspect-square w-full rounded-[6px] overflow-hidden bg-[var(--gs-surface-low)] border border-[var(--gs-outline-variant)]">
                {product.image ? (
                  <img
                    src={product.image.url}
                    alt={product.image.alt_text || product.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-sm text-[var(--gs-on-surface-variant)]">
                    No product image
                  </div>
                )}
              </div>
            </div>

            {/* Product Details */}
            <div className="space-y-5">
              <div className="space-y-1.5">
                {product.brand && (
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--gs-primary)]">
                    {product.brand.name}
                  </span>
                )}
                <h1 className="font-display text-2xl font-bold">{product.name}</h1>
                {product.short_tagline && (
                  <p className="text-sm text-[var(--gs-on-surface-variant)]">{product.short_tagline}</p>
                )}
              </div>

              {/* Variants */}
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-[var(--gs-on-surface-variant)]">
                  Variant (Size / Flavour)
                </label>
                <div className="flex flex-wrap gap-2">
                  {product.variants.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVariantId(v.id)}
                      className={`px-3 py-2 rounded-[6px] border text-xs font-semibold ${
                        variant?.id === v.id
                          ? "border-[var(--gs-primary)] bg-[var(--gs-primary)] text-[var(--gs-on-primary)]"
                          : "border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)]"
                      }`}
                    >
                      {v.name}
                    </button>
                  ))}
                </div>
              </div>

              {variant && (
                <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono-num text-xs text-[var(--gs-on-surface-variant)]">
                      SKU: {variant.sku}
                    </span>
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-[4px] ${
                        variant.in_stock
                          ? "bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)]"
                          : "bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)]"
                      }`}
                    >
                      {variant.in_stock ? `${variant.stock_qty} units in store` : "Out of stock"}
                    </span>
                  </div>

                  {/* Price visibility rule (PRD T01/T02) */}
                  {product.is_active_member ? (
                    <div className="flex items-baseline gap-3">
                      <span className="font-mono-num text-2xl font-bold text-[var(--gs-primary)]">
                        {formatINR(variant.member_price_paise)}
                      </span>
                      <span className="px-2 py-0.5 rounded-[4px] bg-[var(--gs-secondary)] text-[var(--gs-on-secondary)] text-xs font-semibold">
                        Member Rate Applied
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono-num text-2xl font-bold">
                          {formatINR(variant.regular_price_paise ?? variant.display_price_paise)}
                        </span>
                        <span className="font-mono-num text-sm line-through text-[var(--gs-on-surface-variant)]">
                          MRP {formatINR(variant.mrp_paise)}
                        </span>
                      </div>
                      <span className="font-mono-num text-sm font-semibold text-[var(--gs-secondary)]">
                        Member price: {formatINR(variant.member_price_paise)}
                      </span>
                    </div>
                  )}

                  {!variant.in_stock && variant.estimated_restock_date && (
                    <p className="text-xs text-[var(--gs-warning)]">
                      Estimated restock: {formatDateShort(variant.estimated_restock_date)}
                    </p>
                  )}

                  {variant.in_stock ? (
                    <div className="flex items-center gap-3 pt-1">
                      <div className="inline-flex items-center border border-[var(--gs-outline-variant)] rounded-[6px] bg-[var(--gs-surface-low)]">
                        <button
                          type="button"
                          onClick={() => setQty((q) => Math.max(1, q - 1))}
                          className="px-3 py-2 text-sm font-semibold"
                        >
                          −
                        </button>
                        <span className="px-3 font-mono-num text-sm font-semibold">{qty}</span>
                        <button
                          type="button"
                          onClick={() => setQty((q) => Math.min(variant.stock_qty, q + 1))}
                          className="px-3 py-2 text-sm font-semibold"
                        >
                          +
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddToCart}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-sm font-semibold"
                      >
                        <ShoppingCart className="w-4 h-4" />
                        <span>Save to Cart</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleAddWishlist}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[6px] border border-[var(--gs-primary)] text-[var(--gs-primary)] text-sm font-semibold hover:bg-[var(--gs-surface-low)]"
                    >
                      <Bookmark className="w-4 h-4" />
                      <span>Save to Restock Wishlist</span>
                    </button>
                  )}

                  {message && (
                    <div className="flex items-center gap-2 p-2.5 rounded-[6px] bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)] text-xs font-medium">
                      <Check className="w-4 h-4 shrink-0" />
                      <span>{message}</span>
                    </div>
                  )}
                  {error && (
                    <div className="p-2.5 rounded-[6px] bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)] text-xs font-medium">
                      {error}
                    </div>
                  )}
                </div>
              )}

              {/* Optional metadata: NEVER render missing labels/empty blocks (PRD T18) */}
              {product.description && (
                <div className="space-y-1">
                  <h2 className="font-display text-sm font-bold">Overview</h2>
                  <p className="text-sm text-[var(--gs-on-surface-variant)] leading-relaxed">
                    {product.description}
                  </p>
                </div>
              )}

              {product.ingredients && (
                <div className="space-y-1">
                  <h2 className="font-display text-sm font-bold">Ingredients</h2>
                  <p className="text-xs text-[var(--gs-on-surface-variant)] leading-relaxed">
                    {product.ingredients}
                  </p>
                </div>
              )}

              {product.nutrition_facts && Object.keys(product.nutrition_facts).length > 0 && (
                <div className="space-y-2">
                  <h2 className="font-display text-sm font-bold">Nutrition Facts</h2>
                  <div className="rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] divide-y divide-[var(--gs-outline-variant)]">
                    {Object.entries(product.nutrition_facts).map(([k, val]) => (
                      <div key={k} className="px-3 py-2 flex items-center justify-between text-xs">
                        <span className="text-[var(--gs-on-surface-variant)]">{k}</span>
                        <span className="font-mono-num font-semibold">{val}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </StorefrontShell>
  );
}
