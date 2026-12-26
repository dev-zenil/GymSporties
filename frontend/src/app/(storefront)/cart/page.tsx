"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { Award, MapPin, Minus, Plus, QrCode, ShoppingBag, Store, Trash2 } from "lucide-react";
import { StorefrontShell } from "@/components/storefront-shell";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { resolveLoyaltyProgress } from "@/lib/loyalty";
import { useCustomerAuth } from "@/lib/use-customer-auth";

interface CartResponse {
  cart_id?: string;
  subtotal_paise: number;
  is_active_member: boolean;
  items: Array<{
    variant_id: string;
    sku: string;
    product_name: string;
    variant_name: string;
    quantity: number;
    unit_price_paise: number;
    line_total_paise: number;
    store_stock: number;
  }>;
}

interface LoyaltySummary {
  active_cycle: { eligible_spend_paise: number } | null;
  next_milestone: { title: string; threshold_paise: number } | null;
  milestones?: Array<{ id: string; title: string; threshold_paise: number; unlocked: boolean }>;
}

interface PublicStoreInfo {
  name: string;
  address: string;
  phone: string | null;
}

export default function CartPage() {
  const { profile, loading: authLoading } = useCustomerAuth();
  const [cart, setCart] = useState<CartResponse | null>(null);
  const [loyalty, setLoyalty] = useState<LoyaltySummary | null>(null);
  const [storeInfo, setStoreInfo] = useState<PublicStoreInfo | null>(null);
  const [qrToken, setQrToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<PublicStoreInfo>("/api/public/store")
      .then(setStoreInfo)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!profile) return;
    let cancelled = false;
    apiFetch<CartResponse>("/api/me/cart")
      .then((res) => {
        if (!cancelled) setCart(res);
      })
      .catch(() => {
        if (!cancelled) setCart(null);
      });
    apiFetch<LoyaltySummary>("/api/me/loyalty")
      .then((res) => {
        if (!cancelled) setLoyalty(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [profile]);

  const updateQty = async (variantId: string, nextQty: number) => {
    if (!cart) return;
    setBusy(true);
    try {
      const updated = cart.items
        .map((it) =>
          it.variant_id === variantId
            ? { variant_id: it.variant_id, quantity: nextQty }
            : { variant_id: it.variant_id, quantity: it.quantity }
        )
        .filter((it) => it.quantity > 0);
      const res = await apiFetch<CartResponse>("/api/me/cart", {
        method: "PUT",
        body: JSON.stringify({ items: updated }),
      });
      setCart(res);
      window.dispatchEvent(new Event("gs:storefront-counts"));
    } finally {
      setBusy(false);
    }
  };

  const generateQr = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ qr_token: string }>("/api/me/cart/qr", { method: "POST" });
      setQrToken(res.qr_token);
    } finally {
      setBusy(false);
    }
  };

  const progress = resolveLoyaltyProgress(loyalty);
  const currentSpend = progress.currentSpend;
  const projectedSpend = currentSpend + (cart?.subtotal_paise ?? 0);
  const targetThreshold = progress.targetThreshold;
  const impactPct =
    targetThreshold > 0 ? Math.min(100, Math.round((projectedSpend / targetThreshold) * 100)) : 0;

  return (
    <StorefrontShell>
      <div className="mx-auto max-w-[1280px] px-4 sm:px-8 py-6 sm:py-10 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#FFB70F]">
              In-Store Pickup Reservation
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-white mt-1">
              Store Pickup Cart
            </h1>
          </div>
          {cart && cart.items.length > 0 && (
            <span className="font-mono-num text-xs text-[#ADABAA]">
              {cart.items.reduce((s, i) => s + i.quantity, 0)} items saved
            </span>
          )}
        </div>

        {authLoading ? (
          <div className="p-8 text-sm text-[#ADABAA]">Loading cart...</div>
        ) : !profile ? (
          <div className="rounded-[20px] border border-[#313030] bg-[#121212] p-10 text-center space-y-4">
            <p className="font-display text-xl font-bold text-white">
              Sign in to view &amp; sync your Store Pickup Cart
            </p>
            <Link
              href="/login?next=/cart"
              className="inline-flex items-center h-11 px-6 rounded-full bg-[#FFB70F] text-black text-sm font-bold hover:bg-[#E09F00] transition-colors"
            >
              Sign in with OTP
            </Link>
          </div>
        ) : !cart || cart.items.length === 0 ? (
          <div className="rounded-[20px] border border-[#313030] bg-[#121212] p-12 text-center space-y-4">
            <ShoppingBag className="w-10 h-10 mx-auto text-[#FFB70F]" />
            <p className="font-display text-xl font-bold text-white">
              Your store pickup cart is empty
            </p>
            <Link
              href="/shop"
              className="inline-flex items-center h-11 px-6 rounded-full bg-[#FFB70F] text-black text-sm font-bold hover:bg-[#E09F00] transition-colors"
            >
              Browse Supplements
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Cart Items + Loyalty Milestone Impact */}
            <div className="lg:col-span-7 space-y-4">
              {cart.items.map((item) => (
                <div
                  key={item.variant_id}
                  className="rounded-[16px] border border-[#313030] bg-[#121212] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-[11px] font-mono-num">
                      <span className="text-[#ADABAA]">{item.sku}</span>
                      <span
                        className={`font-semibold ${
                          item.store_stock > 0 ? "text-[#2DD881]" : "text-[#FF5449]"
                        }`}
                      >
                        {item.store_stock > 0 ? "In Stock" : "Out of Stock"}
                      </span>
                    </div>
                    <h2 className="font-display font-bold text-base text-white">
                      {item.product_name}
                    </h2>
                    <p className="text-xs text-[#ADABAA]">
                      {item.variant_name} ·{" "}
                      <span className="font-mono-num">{formatINR(item.unit_price_paise)} each</span>
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                    <div className="inline-flex items-center rounded-full border border-[#313030] bg-[#1C1B1B] p-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateQty(item.variant_id, item.quantity - 1)}
                        className="h-7 w-7 rounded-full flex items-center justify-center text-white hover:bg-[#313030]"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-8 text-center font-mono-num text-xs font-bold text-white">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateQty(item.variant_id, item.quantity + 1)}
                        className="h-7 w-7 rounded-full flex items-center justify-center text-white hover:bg-[#313030]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <span className="font-mono-num font-bold text-base text-white w-20 text-right">
                      {formatINR(item.line_total_paise)}
                    </span>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => updateQty(item.variant_id, 0)}
                      aria-label="Remove item"
                      className="p-2 rounded-full text-[#ADABAA] hover:text-[#FF5449] hover:bg-[#1C1B1B] transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}

              {/* Loyalty Milestone Impact */}
              <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 text-sm font-bold text-white">
                    <Award className="w-4 h-4 text-[#FFB70F]" />
                    <span>Loyalty Milestone Impact</span>
                  </div>
                  {loyalty?.next_milestone && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#271900] border border-[#FFB70F]/40 text-[#FFB70F] text-[11px] font-bold">
                      {projectedSpend >= targetThreshold
                        ? "Milestone Reached"
                        : loyalty.next_milestone.title}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#ADABAA]">
                    Current Spend ({formatINR(currentSpend)}) + This Pickup
                  </span>
                  <span className="font-mono-num font-bold text-[#FFB70F]">
                    {formatINR(projectedSpend)} / {formatINR(targetThreshold)}
                  </span>
                </div>

                <div className="h-2.5 w-full rounded-full bg-[#313030] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#FFB70F] transition-all duration-500"
                    style={{ width: `${impactPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Right Column: Pickup Summary & QR */}
            <div className="lg:col-span-5 rounded-[20px] border border-[#313030] bg-[#121212] p-6 space-y-5">
              <h2 className="font-display text-xl font-bold text-white">Pickup Summary</h2>

              <div className="space-y-2.5 border-b border-[#313030] pb-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#ADABAA]">Pricing Tier</span>
                  <span className="font-semibold text-[#FFB70F]">
                    {cart.is_active_member ? "Active Member Rate" : "Regular Store Rate"}
                  </span>
                </div>
                <div className="flex items-baseline justify-between pt-1">
                  <span className="font-display font-bold text-base text-white">
                    Payable at Store
                  </span>
                  <span className="font-mono-num text-2xl font-bold text-[#FFB70F]">
                    {formatINR(cart.subtotal_paise)}
                  </span>
                </div>
                <p className="text-[11px] text-[#ADABAA]">
                  Pay via UPI, card, or cash at the billing counter during pickup.
                </p>
              </div>

              {storeInfo && (
                <div className="rounded-[12px] border border-[#313030] bg-[#1C1B1B] p-4 flex items-start gap-3 text-xs">
                  <MapPin className="w-4 h-4 text-[#FFB70F] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-semibold text-white">{storeInfo.name}</p>
                    <p className="text-[#ADABAA]">{storeInfo.address}</p>
                    {storeInfo.phone && (
                      <p className="font-mono-num text-[#2DD881]">{storeInfo.phone}</p>
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={generateQr}
                  className="w-full h-11 rounded-full bg-[#FFB70F] text-black text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-[#E09F00] transition-colors"
                >
                  <QrCode className="w-4 h-4" />
                  <span>{qrToken ? "Refresh Store Counter QR" : "Generate Counter QR"}</span>
                </button>
                <Link
                  href="/shop"
                  className="w-full h-11 rounded-full border border-[#313030] bg-[#1C1B1B] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 hover:border-[#FFB70F] transition-colors"
                >
                  <Store className="w-4 h-4" />
                  <span>Continue Browsing Store</span>
                </Link>
              </div>

              {qrToken && (
                <div className="p-5 rounded-[16px] border border-[#313030] bg-white text-center space-y-2.5">
                  <div className="inline-block p-2 bg-white rounded-[8px]">
                    <QRCodeSVG value={qrToken} size={160} />
                  </div>
                  <p className="text-[11px] font-medium text-neutral-700">
                    Present this QR at the counter (valid 15 minutes).
                  </p>
                  <details className="text-left">
                    <summary className="text-[11px] text-neutral-500 cursor-pointer">
                      Copyable QR token
                    </summary>
                    <p className="font-mono-num text-[10px] break-all mt-1 p-2 bg-neutral-100 text-neutral-800 rounded select-all">
                      {qrToken}
                    </p>
                  </details>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </StorefrontShell>
  );
}
