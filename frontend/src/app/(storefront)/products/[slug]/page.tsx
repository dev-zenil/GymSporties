"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Check, Heart, Minus, Plus, ShoppingCart } from "lucide-react";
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
    size_label?: string;
    flavour_label?: string;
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
  const [wishlistedIds, setWishlistedIds] = useState<Set<string>>(new Set());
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

  useEffect(() => {
    if (!profile) return;
    apiFetch<{ items: Array<{ variant_id: string }> }>("/api/me/wishlist")
      .then((res) => setWishlistedIds(new Set(res.items.map((w) => w.variant_id))))
      .catch(() => {});
  }, [profile]);

  const variant = product?.variants.find((v) => v.id === selectedVariantId) || product?.variants[0];
  const isActiveMember = Boolean(product?.is_active_member);
  const activePrice = variant
    ? isActiveMember
      ? variant.member_price_paise
      : (variant.regular_price_paise ?? variant.display_price_paise)
    : 0;
  const savePct =
    variant && variant.mrp_paise > activePrice
      ? Math.round(((variant.mrp_paise - activePrice) / variant.mrp_paise) * 100)
      : 0;
  const isWishlisted = variant ? wishlistedIds.has(variant.id) : false;

  const handleAddToCart = async () => {
    if (!variant) return;
    if (!profile) {
      router.push(`/login?next=/products/${product?.slug}`);
      return;
    }
    setMessage(null);
    setError(null);
    try {
      const existing = await apiFetch<{ items: Array<{ variant_id: string; quantity: number }> }>(
        "/api/me/cart"
      );
      const merged = [...existing.items];
      const idx = merged.findIndex((i) => i.variant_id === variant.id);
      if (idx >= 0) {
        merged[idx] = { variant_id: variant.id, quantity: merged[idx].quantity + qty };
      } else {
        merged.push({ variant_id: variant.id, quantity: qty });
      }
      await apiFetch("/api/me/cart", {
        method: "PUT",
        body: JSON.stringify({
          items: merged.map((m) => ({ variant_id: m.variant_id, quantity: m.quantity })),
        }),
      });
      window.dispatchEvent(new Event("gs:storefront-counts"));
      setMessage("Saved to your Store Pickup Cart. Present your Cart QR at the counter.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not update cart");
    }
  };

  const handleToggleWishlist = async () => {
    if (!variant) return;
    if (!profile) {
      router.push(`/login?next=/products/${product?.slug}`);
      return;
    }
    setMessage(null);
    setError(null);
    try {
      if (isWishlisted) {
        await apiFetch(`/api/me/wishlist/${variant.id}`, { method: "DELETE" });
        setWishlistedIds((prev) => {
          const next = new Set(prev);
          next.delete(variant.id);
          return next;
        });
        setMessage("Removed from your wishlist.");
      } else {
        await apiFetch(`/api/me/wishlist/${variant.id}`, { method: "POST" });
        setWishlistedIds((prev) => new Set(prev).add(variant.id));
        setMessage("Saved to your wishlist.");
      }
      window.dispatchEvent(new Event("gs:storefront-counts"));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not update wishlist");
    }
  };

  return (
    <StorefrontShell>
      <div className="mx-auto max-w-[1280px] px-4 sm:px-8 py-6 sm:py-10 space-y-6">
        <Link
          href="/shop"
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#ADABAA] hover:text-[#FFB70F] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Store Catalogue</span>
        </Link>

        {error && !product && (
          <div className="rounded-[16px] border border-[#FF5449]/40 bg-[#FF5449]/10 p-6 text-sm text-[#FF5449]">
            {error}
          </div>
        )}

        {product && variant && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Studio Product Image */}
            <div className="lg:col-span-5">
              <div className="relative aspect-square rounded-[20px] border border-[#313030] bg-[#121212] overflow-hidden">
                {product.image ? (
                  <img
                    src={product.image.url}
                    alt={product.image.alt_text || product.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-sm text-[#ADABAA]">
                    No product image
                  </div>
                )}
                {savePct > 0 && (
                  <span className="absolute top-4 left-4 px-3 py-1 rounded-full bg-[#271900]/95 border border-[#FFB70F]/40 text-[#FFB70F] font-mono-num text-xs font-bold">
                    Save {savePct}%
                  </span>
                )}
              </div>
            </div>

            {/* Product Details & Controls */}
            <div className="lg:col-span-7 space-y-5">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-[0.12em] text-[#FFB70F]">
                    {product.brand?.name || "Gym Sporties"}
                    {product.category ? ` · ${product.category.name}` : ""}
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      variant.in_stock ? "text-[#2DD881]" : "text-[#FF5449]"
                    }`}
                  >
                    {variant.in_stock
                      ? `In Stock · ${variant.stock_qty} left at Store`
                      : variant.estimated_restock_date
                      ? `Out of Stock · Est. restock ${formatDateShort(variant.estimated_restock_date)}`
                      : "Out of Stock"}
                  </span>
                </div>

                <h1 className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight">
                  {product.name}
                </h1>
                {product.short_tagline && (
                  <p className="text-sm text-[#ADABAA]">{product.short_tagline}</p>
                )}
              </div>

              {/* Transparent PRD Pricing */}
              <div className="space-y-1">
                <div className="flex items-baseline gap-3 flex-wrap">
                  <span className="font-mono-num text-3xl font-bold text-white">
                    {formatINR(activePrice)}
                  </span>
                  {variant.mrp_paise > activePrice && (
                    <span className="font-mono-num text-base line-through text-[#ADABAA]">
                      {formatINR(variant.mrp_paise)}
                    </span>
                  )}
                </div>
                {isActiveMember ? (
                  <p className="text-xs font-semibold text-[#FFB70F]">
                    Active Member Rate applied
                  </p>
                ) : (
                  <p className="font-mono-num text-xs font-semibold text-[#FFB70F]">
                    Member Price: {formatINR(variant.member_price_paise)} · SKU {variant.sku}
                  </p>
                )}
              </div>

              {/* Variant & Quantity Selector */}
              <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-5 space-y-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#ADABAA]">Select Variant</p>
                  <div className="flex flex-wrap gap-2">
                    {product.variants.map((v) => {
                      const active = v.id === variant.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            setSelectedVariantId(v.id);
                            setQty(1);
                          }}
                          className={`h-9 px-4 rounded-full text-xs font-bold border transition-colors ${
                            active
                              ? "bg-[#FFB70F] text-black border-[#FFB70F]"
                              : "bg-[#1C1B1B] text-[#ADABAA] border-[#313030] hover:text-white"
                          }`}
                        >
                          {v.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {variant.in_stock && (
                  <div className="flex items-center justify-between pt-2 border-t border-[#313030]/70">
                    <span className="text-xs font-semibold text-[#ADABAA]">Quantity</span>
                    <div className="inline-flex items-center rounded-full border border-[#313030] bg-[#1C1B1B] p-1">
                      <button
                        type="button"
                        onClick={() => setQty((q) => Math.max(1, q - 1))}
                        className="h-7 w-7 rounded-full flex items-center justify-center text-white hover:bg-[#313030]"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-8 text-center font-mono-num text-xs font-bold text-white">
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQty((q) => Math.min(variant.stock_qty, q + 1))}
                        className="h-7 w-7 rounded-full flex items-center justify-center text-white hover:bg-[#313030]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Primary Pill Actions */}
              <div className="flex items-center gap-3">
                {variant.in_stock ? (
                  <button
                    type="button"
                    onClick={handleAddToCart}
                    className="flex-1 h-12 rounded-full bg-[#FFB70F] text-black text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-[#E09F00] transition-colors"
                  >
                    <ShoppingCart className="w-4 h-4" />
                    <span>Add to Cart for Store Pickup</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleToggleWishlist}
                    className="flex-1 h-12 rounded-full bg-[#1C1B1B] border border-[#313030] text-white text-sm font-bold inline-flex items-center justify-center gap-2 hover:border-[#FFB70F] transition-colors"
                  >
                    <Heart
                      className={`w-4 h-4 ${isWishlisted ? "fill-[#FFB70F] text-[#FFB70F]" : ""}`}
                    />
                    <span>{isWishlisted ? "Saved in Wishlist" : "Save to Wishlist for Restock"}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleToggleWishlist}
                  aria-label="Toggle wishlist"
                  className={`h-12 w-12 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                    isWishlisted
                      ? "bg-[#FFB70F] border-[#FFB70F] text-black"
                      : "bg-[#121212] border-[#313030] text-white hover:border-[#FFB70F]"
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isWishlisted ? "fill-black" : ""}`} />
                </button>
              </div>

              {message && (
                <div className="rounded-[12px] border border-[#2DD881]/40 bg-[#2DD881]/10 px-4 py-3 text-xs font-semibold text-[#2DD881] flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-2">
                    <Check className="w-4 h-4 shrink-0" />
                    {message}
                  </span>
                  <Link href="/cart" className="underline text-white shrink-0">
                    Open Cart
                  </Link>
                </div>
              )}

              {error && (
                <div className="rounded-[12px] border border-[#FF5449]/40 bg-[#FF5449]/10 px-4 py-3 text-xs font-semibold text-[#FF5449]">
                  {error}
                </div>
              )}

              {/* Nutrition Information Grid */}
              {product.nutrition_facts && Object.keys(product.nutrition_facts).length > 0 && (
                <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display font-bold text-base text-white">
                      Nutrition Information
                    </h2>
                    {product.hsn_code && (
                      <span className="font-mono-num text-[11px] text-[#ADABAA]">
                        HSN {product.hsn_code}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {Object.entries(product.nutrition_facts).map(([key, val]) => (
                      <div
                        key={key}
                        className="rounded-[12px] border border-[#313030] bg-[#1C1B1B] p-3"
                      >
                        <p className="text-[11px] text-[#ADABAA] capitalize">
                          {key.replaceAll("_", " ")}
                        </p>
                        <p className="font-mono-num text-base font-bold text-[#FFB70F] mt-1">
                          {val}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(product.description || product.ingredients) && (
                <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-5 space-y-3 text-xs text-[#ADABAA] leading-relaxed">
                  {product.description && (
                    <div>
                      <p className="font-semibold text-white mb-1">Overview</p>
                      <p>{product.description}</p>
                    </div>
                  )}
                  {product.ingredients && (
                    <div>
                      <p className="font-semibold text-white mb-1">Ingredients</p>
                      <p>{product.ingredients}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </StorefrontShell>
  );
}
