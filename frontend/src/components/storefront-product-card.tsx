"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Heart, ShoppingBag } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/format";

export interface StorefrontVariant {
  id: string;
  sku: string;
  name: string;
  mrp_paise: number;
  member_price_paise: number;
  regular_price_paise?: number | null;
  display_price_paise: number;
  in_stock: boolean;
  stock_qty: number;
  low_stock?: boolean;
}

export interface StorefrontProduct {
  id: string;
  name: string;
  slug: string;
  short_tagline?: string;
  brand?: { name: string; slug: string };
  category?: { name: string; slug: string };
  image?: { url: string; alt_text?: string };
  is_active_member: boolean;
  variants: StorefrontVariant[];
}

export function StorefrontProductCard({
  product,
  isActiveMember,
  isAuthenticated,
  wishlistedIds,
  onWishlistChange,
}: {
  product: StorefrontProduct;
  isActiveMember: boolean;
  isAuthenticated: boolean;
  wishlistedIds?: Set<string>;
  onWishlistChange?: (variantId: string, added: boolean) => void;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [addedFeedback, setAddedFeedback] = useState(false);
  const [togglingWish, setTogglingWish] = useState(false);

  const v = product.variants[0];
  if (!v) return null;

  const activePrice = isActiveMember
    ? v.member_price_paise
    : (v.regular_price_paise ?? v.display_price_paise);
  const savePct =
    v.mrp_paise > activePrice
      ? Math.round(((v.mrp_paise - activePrice) / v.mrp_paise) * 100)
      : 0;
  const isWishlisted = wishlistedIds?.has(v.id) ?? false;

  const handleAddToCart = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isAuthenticated) {
      router.push(`/login?next=/products/${product.slug}`);
      return;
    }
    setAdding(true);
    try {
      const existing = await apiFetch<{ items: Array<{ variant_id: string; quantity: number }> }>(
        "/api/me/cart"
      );
      const merged = [...existing.items];
      const idx = merged.findIndex((i) => i.variant_id === v.id);
      if (idx >= 0) {
        merged[idx] = { variant_id: v.id, quantity: merged[idx].quantity + 1 };
      } else {
        merged.push({ variant_id: v.id, quantity: 1 });
      }
      await apiFetch("/api/me/cart", {
        method: "PUT",
        body: JSON.stringify({
          items: merged.map((m) => ({ variant_id: m.variant_id, quantity: m.quantity })),
        }),
      });
      window.dispatchEvent(new Event("gs:storefront-counts"));
      setAddedFeedback(true);
      setTimeout(() => setAddedFeedback(false), 1800);
    } finally {
      setAdding(false);
    }
  };

  const handleToggleWishlist = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isAuthenticated) {
      router.push(`/login?next=/products/${product.slug}`);
      return;
    }
    setTogglingWish(true);
    try {
      if (isWishlisted) {
        await apiFetch(`/api/me/wishlist/${v.id}`, { method: "DELETE" });
        onWishlistChange?.(v.id, false);
      } else {
        await apiFetch(`/api/me/wishlist/${v.id}`, { method: "POST" });
        onWishlistChange?.(v.id, true);
      }
      window.dispatchEvent(new Event("gs:storefront-counts"));
    } finally {
      setTogglingWish(false);
    }
  };

  return (
    <div className="group min-w-0 rounded-[14px] sm:rounded-[16px] border border-[#313030] bg-[#121212] p-2.5 sm:p-4 flex flex-col justify-between gap-2.5 sm:gap-3.5 hover:border-[#FFB70F]/70 transition-colors duration-150">
      <div className="space-y-2.5 sm:space-y-3 min-w-0">
        <Link
          href={`/products/${product.slug}`}
          className="relative block aspect-square w-full rounded-[10px] sm:rounded-[12px] overflow-hidden bg-[#1C1B1B] border border-[#313030]"
        >
          {product.image ? (
            <img
              src={product.image.url}
              alt={product.image.alt_text || product.name}
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-[#ADABAA]">
              No image
            </div>
          )}

          {savePct > 0 && (
            <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-[#271900]/95 border border-[#FFB70F]/40 text-[#FFB70F] font-mono-num text-[10px] sm:text-[11px] font-bold">
              Save {savePct}%
            </span>
          )}

          <button
            type="button"
            disabled={togglingWish}
            onClick={handleToggleWishlist}
            aria-label={isWishlisted ? "Remove from wishlist" : "Save to wishlist"}
            className={`absolute top-2 right-2 h-7 w-7 sm:h-8 sm:w-8 rounded-full border flex items-center justify-center transition-colors ${
              isWishlisted
                ? "bg-[#FFB70F] border-[#FFB70F] text-black"
                : "bg-black/75 border-[#313030] text-white hover:border-[#FFB70F]"
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${isWishlisted ? "fill-black" : ""}`} />
          </button>
        </Link>

        <div className="space-y-0.5 sm:space-y-1 min-w-0">
          <p className="text-[10px] sm:text-[11px] font-semibold text-[#ADABAA] uppercase tracking-wider truncate">
            {product.brand?.name || "Gym Sporties"}
          </p>
          <Link href={`/products/${product.slug}`} className="block">
            <h3 className="font-display font-bold text-sm sm:text-base leading-snug text-white group-hover:text-[#FFB70F] transition-colors line-clamp-1">
              {product.name}
            </h3>
          </Link>
          <p className="text-[11px] sm:text-xs text-[#ADABAA] line-clamp-1">{v.name}</p>
        </div>

        <div className="space-y-0.5 sm:space-y-1">
          <div className="flex items-baseline gap-1.5 sm:gap-2 flex-wrap">
            <span className="font-mono-num text-base sm:text-lg font-bold text-white">
              {formatINR(activePrice)}
            </span>
            {v.mrp_paise > activePrice && (
              <span className="font-mono-num text-xs line-through text-[#ADABAA]">
                {formatINR(v.mrp_paise)}
              </span>
            )}
          </div>

          {isActiveMember ? (
            <p className="text-[11px] font-semibold text-[#FFB70F]">Member rate active</p>
          ) : (
            <p className="font-mono-num text-[11px] font-semibold text-[#FFB70F]">
              Member {formatINR(v.member_price_paise)}
            </p>
          )}

          <p
            className={`text-xs font-semibold ${
              !v.in_stock
                ? "text-[#FF5449]"
                : v.low_stock || v.stock_qty <= 5
                ? "text-[#FFB70F]"
                : "text-[#2DD881]"
            }`}
          >
            {v.in_stock
              ? v.low_stock || v.stock_qty <= 5
                ? `Low Stock (${v.stock_qty} left)`
                : `In Stock (${v.stock_qty} left)`
              : "Out of Stock"}
          </p>
        </div>
      </div>

      <div className="space-y-2 pt-1">
        <Link
          href={`/products/${product.slug}`}
          className="inline-block text-[11px] font-semibold text-[#ADABAA] underline underline-offset-4 hover:text-[#FFB70F]"
        >
          Nutrition &amp; Details
        </Link>

        {v.in_stock ? (
          <button
            type="button"
            disabled={adding}
            onClick={handleAddToCart}
            className="w-full h-9 sm:h-10 rounded-full bg-[#FFB70F] text-black text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-[#E09F00] transition-colors disabled:opacity-60"
          >
            {addedFeedback ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Added to Cart</span>
              </>
            ) : (
              <>
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>{adding ? "Adding..." : "Add to Cart"}</span>
              </>
            )}
          </button>
        ) : (
          <button
            type="button"
            disabled={togglingWish}
            onClick={handleToggleWishlist}
            className="w-full h-10 rounded-full border border-[#313030] bg-[#1C1B1B] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:border-[#FFB70F] transition-colors"
          >
            <Heart className={`w-3.5 h-3.5 ${isWishlisted ? "fill-[#FFB70F] text-[#FFB70F]" : ""}`} />
            <span>{isWishlisted ? "Saved in Wishlist" : "Save to Wishlist"}</span>
          </button>
        )}
      </div>
    </div>
  );
}
