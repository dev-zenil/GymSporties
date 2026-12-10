"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { QrCode, ShoppingBag, Store, Trash2 } from "lucide-react";
import { StorefrontShell } from "@/components/storefront-shell";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/format";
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

export default function CartPage() {
  const { profile, loading: authLoading } = useCustomerAuth();
  const [cart, setCart] = useState<CartResponse | null>(null);
  const [qrToken, setQrToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
    return () => {
      cancelled = true;
    };
  }, [profile]);

  const updateQty = async (variantId: string, nextQty: number) => {
    if (!cart) return;
    setBusy(true);
    try {
      const updated = cart.items
        .map((it) => (it.variant_id === variantId ? { variant_id: it.variant_id, quantity: nextQty } : { variant_id: it.variant_id, quantity: it.quantity }))
        .filter((it) => it.quantity > 0);
      const res = await apiFetch<CartResponse>("/api/me/cart", {
        method: "PUT",
        body: JSON.stringify({ items: updated }),
      });
      setCart(res);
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

  return (
    <StorefrontShell>
      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h1 className="font-display text-2xl font-bold">Saved Store Cart</h1>
            <p className="text-xs text-[var(--gs-on-surface-variant)]">
              No online payment required — save your stack and show the QR at our Indiranagar billing counter. Items are not reserved until billed.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] bg-[var(--gs-surface-low)] border border-[var(--gs-outline-variant)] text-xs font-semibold">
            <Store className="w-3.5 h-3.5 text-[var(--gs-primary)]" />
            <span>In-Store Checkout Only</span>
          </span>
        </div>

        {authLoading ? (
          <div className="p-8 text-sm">Loading cart...</div>
        ) : !profile ? (
          <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-8 text-center space-y-3">
            <p className="font-display font-semibold">Sign in to view & sync your persistent cart</p>
            <Link
              href="/login?next=/cart"
              className="inline-flex items-center px-4 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-sm font-semibold"
            >
              Sign in with OTP
            </Link>
          </div>
        ) : !cart || cart.items.length === 0 ? (
          <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-10 text-center space-y-3">
            <ShoppingBag className="w-8 h-8 mx-auto text-[var(--gs-on-surface-variant)]" />
            <p className="font-display font-semibold">Your saved cart is empty</p>
            <Link
              href="/shop"
              className="inline-flex items-center px-4 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-sm font-semibold"
            >
              Browse Supplements
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-3">
              {cart.items.map((item) => (
                <div
                  key={item.variant_id}
                  className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 flex items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <span className="font-mono-num text-[11px] text-[var(--gs-on-surface-variant)]">
                      {item.sku} · {item.store_stock} in store
                    </span>
                    <h2 className="font-display font-semibold text-sm">
                      {item.product_name} · {item.variant_name}
                    </h2>
                    <p className="font-mono-num text-xs text-[var(--gs-on-surface-variant)]">
                      {formatINR(item.unit_price_paise)} each
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="inline-flex items-center border border-[var(--gs-outline-variant)] rounded-[6px] bg-[var(--gs-surface-low)]">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateQty(item.variant_id, item.quantity - 1)}
                        className="px-2.5 py-1 text-sm font-semibold"
                      >
                        −
                      </button>
                      <span className="px-2.5 font-mono-num text-sm font-semibold">{item.quantity}</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateQty(item.variant_id, item.quantity + 1)}
                        className="px-2.5 py-1 text-sm font-semibold"
                      >
                        +
                      </button>
                    </div>
                    <span className="font-mono-num font-bold text-sm w-20 text-right">
                      {formatINR(item.line_total_paise)}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => updateQty(item.variant_id, 0)}
                      aria-label="Remove item"
                      className="p-1.5 text-[var(--gs-on-surface-variant)] hover:text-[var(--gs-error)]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Summary & QR */}
            <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-5 space-y-4 h-fit">
              <div className="space-y-2 border-b border-[var(--gs-outline-variant)] pb-3">
                <div className="flex items-center justify-between text-xs text-[var(--gs-on-surface-variant)]">
                  <span>Pricing tier</span>
                  <span className="font-semibold text-[var(--gs-primary)]">
                    {cart.is_active_member ? "Active Member Rate" : "Regular Store Rate"}
                  </span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="font-display font-semibold text-sm">Estimated Counter Total</span>
                  <span className="font-mono-num text-xl font-bold">{formatINR(cart.subtotal_paise)}</span>
                </div>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={generateQr}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-sm font-semibold"
              >
                <QrCode className="w-4 h-4" />
                <span>{qrToken ? "Refresh Store QR" : "Generate Counter QR"}</span>
              </button>

              {qrToken && (
                <div className="p-4 rounded-[6px] border border-[var(--gs-outline-variant)] bg-white text-center space-y-2">
                  <div className="inline-block p-2 bg-white rounded">
                    <QRCodeSVG value={qrToken} size={160} />
                  </div>
                  <p className="text-[11px] text-neutral-600">
                    Valid for 15 minutes. Cashier confirms merge before billing.
                  </p>
                  <details className="text-left">
                    <summary className="text-[11px] text-neutral-500 cursor-pointer">
                      Copyable QR token (for manual lookup)
                    </summary>
                    <p className="font-mono-num text-[10px] break-all mt-1 p-1.5 bg-neutral-100 text-neutral-800 rounded select-all">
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
