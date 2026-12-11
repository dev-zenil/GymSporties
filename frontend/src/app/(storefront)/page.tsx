"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  QrCode,
  ShieldCheck,
  Sparkles,
  Tag,
  Zap,
} from "lucide-react";
import { StorefrontShell } from "@/components/storefront-shell";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { useCustomerAuth } from "@/lib/use-customer-auth";

interface VariantSummary {
  id: string;
  sku: string;
  name: string;
  mrp_paise: number;
  member_price_paise: number;
  regular_price_paise?: number;
  display_price_paise: number;
  in_stock: boolean;
  stock_qty: number;
}

interface ProductSummary {
  id: string;
  name: string;
  slug: string;
  short_tagline?: string;
  brand?: { name: string; slug: string };
  category?: { name: string; slug: string };
  image?: { url: string; alt_text?: string };
  is_active_member: boolean;
  variants: VariantSummary[];
}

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

const SLIDES = [
  {
    badge: "IN-STORE PICKUP & QR CART",
    title: "Build your supplement stack online. Check out in 30 seconds in store.",
    subtitle:
      "Save items to your persistent cart, scan your QR at our Indiranagar counter, and earn 365-day milestone rewards.",
    ctaLabel: "Browse Catalogue",
    ctaHref: "/shop",
  },
  {
    badge: "PRO MEMBER PRICING",
    title: "Flat member rate across every protein, creatine & recovery SKU.",
    subtitle:
      "Join or renew Pro Membership at the counter for instant member-only pricing on all variants.",
    ctaLabel: "View Featured",
    ctaHref: "/shop?featured=true",
  },
  {
    badge: "FEFO BATCH VERIFIED",
    title: "100% authentic batches with live expiry transparency.",
    subtitle:
      "Every tub is batch-tracked from supplier GRN to shelf with earliest-expiry-first (FEFO) dispensing.",
    ctaLabel: "Explore Shop",
    ctaHref: "/shop",
  },
];

export default function HomePage() {
  const { profile } = useCustomerAuth();
  const [slideIdx, setSlideIdx] = useState(0);
  const [categories, setCategories] = useState<Array<{ id: string; name: string; slug: string }>>([]);
  const [featured, setFeatured] = useState<ProductSummary[]>([]);
  const [plans, setPlans] = useState<Array<{ id: string; name: string; price_paise: number; duration_value: number; duration_unit: string; benefits: string[] }>>([]);
  const [loyalty, setLoyalty] = useState<LoyaltyData | null>(null);
  const [isActiveMember, setIsActiveMember] = useState(false);

  useEffect(() => {
    apiFetch<Array<{ id: string; name: string; slug: string }>>("/api/categories")
      .then(setCategories)
      .catch(() => {});
    apiFetch<{ is_active_member: boolean; products: ProductSummary[] }>("/api/products?featured=true")
      .then((res) => {
        setFeatured(res.products);
        setIsActiveMember(res.is_active_member);
      })
      .catch(() => {});
    apiFetch<{ plans: Array<{ id: string; name: string; price_paise: number; duration_value: number; duration_unit: string; benefits: string[] }> }>(
      "/api/public/membership-plans"
    )
      .then((res) => setPlans(res.plans))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!profile) {
      queueMicrotask(() => setLoyalty(null));
      return;
    }
    apiFetch<LoyaltyData>("/api/me/loyalty")
      .then(setLoyalty)
      .catch(() => setLoyalty(null));
  }, [profile]);

  const slide = SLIDES[slideIdx];
  const currentSpend = loyalty?.active_cycle?.eligible_spend_paise ?? 0;
  const targetThreshold = loyalty?.next_milestone?.threshold_paise ?? 2000000;
  const pct = Math.min(100, Math.round((currentSpend / Math.max(1, targetThreshold)) * 100));

  return (
    <StorefrontShell>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 space-y-8">
        {/* Prominent 365-Day Purchase-Progress Tracker (PRD Essential Homepage Requirement) */}
        <section className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-5">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--gs-primary)]">
                <Award className="w-3.5 h-3.5" />
                <span>365-Day Annual Purchase Progress</span>
              </div>

              {!profile ? (
                <>
                  <h2 className="font-display text-lg font-bold">
                    Sign in with mobile OTP to track your annual supplement rewards
                  </h2>
                  <p className="text-sm text-[var(--gs-on-surface-variant)]">
                    Every completed product purchase starts a 365-day reward cycle with store credit, shakers, and free protein milestones.
                  </p>
                </>
              ) : !loyalty?.has_started_cycle ? (
                <>
                  <h2 className="font-display text-lg font-bold">
                    Ready to start your first 365-day cycle, {profile.full_name || profile.mobile}
                  </h2>
                  <p className="text-sm text-[var(--gs-on-surface-variant)]">
                    Your 365-day tracker begins automatically on your first completed supplement purchase in store.
                  </p>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-baseline gap-3">
                    <span className="font-display text-2xl font-bold font-mono-num">
                      {formatINR(currentSpend)}
                    </span>
                    <span className="text-sm text-[var(--gs-on-surface-variant)] font-mono-num">
                      / {formatINR(targetThreshold)} target
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-[4px] bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)] text-xs font-semibold font-mono-num">
                      {loyalty.active_cycle?.days_remaining} days left
                    </span>
                  </div>
                  <p className="text-sm text-[var(--gs-on-surface-variant)]">
                    {loyalty.next_milestone
                      ? `${formatINR(loyalty.next_milestone.remaining_paise)} more to unlock ${loyalty.next_milestone.title}`
                      : "All current cycle milestones unlocked!"}
                  </p>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!profile ? (
                <Link
                  href="/login"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-sm font-semibold"
                >
                  <span>Sign in with OTP</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              ) : (
                <Link
                  href="/rewards"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-sm font-semibold hover:bg-[var(--gs-surface-container)]"
                >
                  <span>View Rewards Timeline</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              )}
            </div>
          </div>

          {profile && loyalty?.has_started_cycle && (
            <div className="mt-4 space-y-2">
              <div className="h-2.5 w-full rounded-full bg-[var(--gs-surface-container)] overflow-hidden border border-[var(--gs-outline-variant)]">
                <div
                  className="h-full bg-[var(--gs-primary)] transition-all duration-200"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-[var(--gs-on-surface-variant)]">
                {loyalty.milestones.map((m) => (
                  <span
                    key={m.id}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border ${
                      m.unlocked
                        ? "border-[var(--gs-success)] bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)] font-semibold"
                        : "border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
                    }`}
                  >
                    <span>{m.title}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Modern Website Intro & Interactive Hero */}
        <section className="relative overflow-hidden rounded-[12px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-6 sm:p-10">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-[var(--gs-primary)]/10 blur-3xl animate-gs-float"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-[var(--gs-secondary)]/10 blur-3xl"
          />

          <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-5 animate-gs-fade-up">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--gs-surface-low)] border border-[var(--gs-outline-variant)] text-[11px] font-semibold tracking-wider uppercase text-[var(--gs-primary)]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{slide.badge}</span>
              </div>

              <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-[1.1]">
                {slide.title}
              </h1>

              <p className="text-sm sm:text-base text-[var(--gs-on-surface-variant)] max-w-xl leading-relaxed">
                {slide.subtitle}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href={slide.ctaHref}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[8px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-sm font-semibold shadow-sm hover:opacity-95 transition-opacity"
                >
                  <span>{slide.ctaLabel}</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  href="/cart"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-sm font-semibold hover:border-[var(--gs-primary)] transition-colors"
                >
                  <QrCode className="w-4 h-4 text-[var(--gs-primary)]" />
                  <span>My Cart QR</span>
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-xs font-medium text-[var(--gs-on-surface-variant)]">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--gs-primary)]" />
                  100% Authentic Batches
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-[var(--gs-secondary)]" />
                  Live Counter Stock
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--gs-primary)]" />
                  Instant Member Pricing
                </span>
              </div>
            </div>

            <div className="lg:col-span-5 animate-gs-delay-1">
              <div className="rounded-[10px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono-num font-semibold uppercase tracking-wider text-[var(--gs-on-surface-variant)]">
                    Highlight 0{slideIdx + 1} / 0{SLIDES.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Previous slide"
                      onClick={() => setSlideIdx((i) => (i - 1 + SLIDES.length) % SLIDES.length)}
                      className="p-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] hover:border-[var(--gs-primary)] transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next slide"
                      onClick={() => setSlideIdx((i) => (i + 1) % SLIDES.length)}
                      className="p-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] hover:border-[var(--gs-primary)] transition-colors"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-3.5">
                    <p className="text-[11px] text-[var(--gs-on-surface-variant)]">Catalogue</p>
                    <p className="font-display text-lg font-bold mt-0.5">{categories.length || 4}+ Categories</p>
                  </div>
                  <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-3.5">
                    <p className="text-[11px] text-[var(--gs-on-surface-variant)]">Rewards</p>
                    <p className="font-display text-lg font-bold mt-0.5 text-[var(--gs-primary)]">365-Day Cycle</p>
                  </div>
                  <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-3.5 col-span-2 flex items-center justify-between">
                    <div>
                      <p className="text-[11px] text-[var(--gs-on-surface-variant)]">In-Store Pickup</p>
                      <p className="font-display text-sm font-bold mt-0.5">Reserve via Cart QR & Pay at Counter</p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--gs-primary)] shrink-0" />
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  {SLIDES.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      aria-label={`Slide ${idx + 1}`}
                      onClick={() => setSlideIdx(idx)}
                      className={`h-1.5 rounded-full transition-all duration-300 ${
                        idx === slideIdx
                          ? "w-8 bg-[var(--gs-primary)]"
                          : "w-2 bg-[var(--gs-outline-variant)] hover:bg-[var(--gs-on-surface-variant)]"
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Categories */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold">Shop by Category</h2>
            <Link href="/shop" className="text-xs font-semibold text-[var(--gs-primary)] hover:underline">
              View all
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/shop"
              className="px-3.5 py-2 rounded-full border border-[var(--gs-primary)] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
            >
              All Supplements
            </Link>
            {categories.map((cat) => (
              <Link
                key={cat.id}
                href={`/shop?category=${cat.slug}`}
                className="px-3.5 py-2 rounded-full border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] text-xs font-semibold text-[var(--gs-on-surface)] hover:bg-[var(--gs-surface-low)]"
              >
                {cat.name}
              </Link>
            ))}
          </div>
        </section>

        {/* Featured Products */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold">Featured Supplements</h2>
              <p className="text-xs text-[var(--gs-on-surface-variant)]">
                {isActiveMember
                  ? "Showing your active Member Rate across every SKU"
                  : "Regular & Pro Member pricing displayed transparently"}
              </p>
            </div>
            <Link href="/shop" className="text-xs font-semibold text-[var(--gs-primary)] hover:underline">
              Full catalogue →
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {featured.map((prod) => {
              const v = prod.variants[0];
              if (!v) return null;
              return (
                <Link
                  key={prod.id}
                  href={`/products/${prod.slug}`}
                  className="group rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-3.5 flex flex-col justify-between gap-3 hover:border-[var(--gs-primary)] transition-colors duration-100"
                >
                  <div className="space-y-3">
                    <div className="aspect-[4/3] w-full rounded-[6px] overflow-hidden bg-[var(--gs-surface-low)] border border-[var(--gs-outline-variant)]">
                      {prod.image ? (
                        <img
                          src={prod.image.url}
                          alt={prod.image.alt_text || prod.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-xs text-[var(--gs-on-surface-variant)]">
                          No image
                        </div>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-num text-[11px] px-1.5 py-0.5 rounded-[4px] bg-[var(--gs-surface-low)] border border-[var(--gs-outline-variant)] text-[var(--gs-on-surface-variant)]">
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
                      <h3 className="font-display font-semibold text-sm group-hover:text-[var(--gs-primary)]">
                        {prod.name}
                      </h3>
                      <p className="text-xs text-[var(--gs-on-surface-variant)]">{v.name}</p>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[var(--gs-outline-variant)] flex items-baseline justify-between gap-2">
                    {isActiveMember ? (
                      <>
                        <span className="font-mono-num text-base font-bold text-[var(--gs-primary)]">
                          {formatINR(v.member_price_paise)}
                        </span>
                        <span className="text-[11px] font-semibold text-[var(--gs-secondary)]">
                          Member rate
                        </span>
                      </>
                    ) : (
                      <>
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono-num text-base font-bold">
                            {formatINR(v.regular_price_paise ?? v.display_price_paise)}
                          </span>
                          <span className="font-mono-num text-xs line-through text-[var(--gs-on-surface-variant)]">
                            {formatINR(v.mrp_paise)}
                          </span>
                        </div>
                        <span className="font-mono-num text-[11px] font-semibold text-[var(--gs-secondary)]">
                          Member {formatINR(v.member_price_paise)}
                        </span>
                      </>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Membership Promotion */}
        <section className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--gs-secondary)]">
                <Tag className="w-3.5 h-3.5" />
                <span>In-Store Membership Plans</span>
              </div>
              <h2 className="font-display text-lg font-bold">
                Unlock Common Member Pricing Across Every Brand
              </h2>
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--gs-on-surface-variant)]">
              <ShieldCheck className="w-4 h-4 text-[var(--gs-primary)]" />
              <span>Single account, instant savings</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {plans.map((plan) => (
              <div
                key={plan.id}
                className="rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display font-bold text-base">{plan.name}</h3>
                    <span className="font-mono-num text-base font-bold text-[var(--gs-primary)]">
                      {formatINR(plan.price_paise)}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--gs-on-surface-variant)]">
                    Duration: {plan.duration_value} {plan.duration_unit.toLowerCase()} · Sold in store at POS
                  </p>
                  <ul className="space-y-1 text-xs text-[var(--gs-on-surface)] pt-1">
                    {plan.benefits.map((b, i) => (
                      <li key={i}>• {b}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </StorefrontShell>
  );
}
