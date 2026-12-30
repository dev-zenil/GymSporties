"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Bell,
  Bookmark,
  ChevronDown,
  CreditCard,
  Download,
  FileText,
  LogOut,
  ShieldAlert,
  User,
  X,
} from "lucide-react";
import { StorefrontShell } from "@/components/storefront-shell";
import { LoadingScreen } from "@/components/loading-screen";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatDateTime, formatINR } from "@/lib/format";
import { resolveLoyaltyProgress } from "@/lib/loyalty";
import { useCustomerAuth } from "@/lib/use-customer-auth";

type TabKey = "profile" | "membership" | "invoices" | "wishlist" | "notifications";

export default function ProfilePage() {
  const { profile, loading: authLoading, refresh, logout } = useCustomerAuth();
  const [tab, setTab] = useState<TabKey>("wishlist");

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [dob, setDob] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [waOptIn, setWaOptIn] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  // Account deletion safety guard
  const [dangerOpen, setDangerOpen] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");

  const [membership, setMembership] = useState<{
    active_membership: {
      plan_name: string;
      starts_at: string;
      expires_at: string;
      benefits: Array<{ title: string }>;
    } | null;
    total_member_savings_paise: number;
    history: Array<{ id: string; plan_name: string; status: string; price_paid_paise: number; starts_at: string; expires_at: string }>;
  } | null>(null);

  const [invoicesData, setInvoicesData] = useState<{
    invoices: Array<{
      id: string;
      invoice_number: string;
      status: string;
      issued_at: string;
      total_paise: number;
      paid_paise: number;
      credit_due_paise: number;
      member_savings_paise: number;
      items: Array<{ name: string; sku: string; quantity: number; line_total_paise: number }>;
    }>;
    returns: Array<{ id: string; return_number: string; total_refund_paise: number; reason: string; created_at: string }>;
  } | null>(null);

  const [wishlist, setWishlist] = useState<
    Array<{ variant_id: string; sku: string; product_name: string; slug: string | null; variant_name: string; estimated_restock_date: string | null }>
  >([]);

  const [notifications, setNotifications] = useState<
    Array<{ id: string; channel: string; event_key: string; status: string; created_at: string }>
  >([]);

  const [loyaltyMini, setLoyaltyMini] = useState<{
    active_cycle: { eligible_spend_paise: number } | null;
    next_milestone: { title: string; threshold_paise: number } | null;
    milestones?: Array<{ id: string; title: string; threshold_paise: number; unlocked: boolean }>;
  } | null>(null);

  const loadSubData = useCallback(async () => {
    if (!profile) return;
    setFullName(profile.full_name || "");
    setEmail(profile.email || "");
    setDob(profile.date_of_birth || "");
    setHeightCm(profile.height_cm !== null ? String(profile.height_cm) : "");
    setWeightKg(profile.weight_kg !== null ? String(profile.weight_kg) : "");
    setWaOptIn(profile.whatsapp_opt_in);
    Promise.all([
      apiFetch<typeof membership>("/api/me/membership").then(setMembership).catch(() => {}),
      apiFetch<typeof invoicesData>("/api/me/invoices").then(setInvoicesData).catch(() => {}),
      apiFetch<{ items: typeof wishlist }>("/api/me/wishlist").then((r) => setWishlist(r.items)).catch(() => {}),
      apiFetch<{ notifications: typeof notifications }>("/api/me/notifications").then((r) => setNotifications(r.notifications)).catch(() => {}),
      apiFetch<typeof loyaltyMini>("/api/me/loyalty").then(setLoyaltyMini).catch(() => {}),
    ]);
  }, [profile]);

  useEffect(() => {
    const qTab = new URLSearchParams(window.location.search).get("tab");
    if (qTab && ["profile", "membership", "invoices", "wishlist", "notifications"].includes(qTab)) {
      queueMicrotask(() => setTab(qTab as TabKey));
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      void loadSubData();
    });
  }, [loadSubData]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveMsg(null);
    setSaveErr(null);
    try {
      await apiFetch("/api/me/profile", {
        method: "PATCH",
        body: JSON.stringify({
          full_name: fullName,
          email: email || null,
          date_of_birth: dob || null,
          height_cm: heightCm ? Number(heightCm) : null,
          weight_kg: weightKg ? Number(weightKg) : null,
          whatsapp_opt_in: waOptIn,
        }),
      });
      setSaveMsg("Profile and notification preferences saved.");
      await refresh();
    } catch (e2: unknown) {
      setSaveErr(e2 instanceof Error ? e2.message : "Could not save profile");
    }
  };

  const handleDownloadInvoice = async (invoiceId: string, invoiceNumber: string) => {
    const res = await fetch(`/api/me/invoices/${invoiceId}/download`, { credentials: "include" });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${invoiceNumber}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleRemoveWishlist = async (variantId: string) => {
    await apiFetch(`/api/me/wishlist/${variantId}`, { method: "DELETE" });
    setWishlist((prev) => prev.filter((i) => i.variant_id !== variantId));
    window.dispatchEvent(new Event("gs:storefront-counts"));
  };

  const handleConfirmDeletion = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== "DELETE") return;
    await apiFetch("/api/me/account/deletion-request", { method: "POST" });
    setShowDeleteModal(false);
    await logout();
  };

  return (
    <StorefrontShell>
      <div className="mx-auto max-w-[1280px] px-4 sm:px-8 py-6 sm:py-10 space-y-6">
        {authLoading ? (
          <LoadingScreen fullScreen={false} label="Loading your account..." />
        ) : !profile ? (
          <div className="rounded-[20px] border border-[#313030] bg-[#121212] p-8 text-center space-y-3">
            <User className="w-8 h-8 mx-auto text-[#FFB70F]" />
            <h1 className="font-display text-xl font-bold text-white">My Account</h1>
            <p className="text-sm text-[#ADABAA]">Sign in to access your profile, membership &amp; invoices</p>
            <Link
              href="/login?next=/profile"
              className="inline-flex items-center h-11 px-6 rounded-full bg-[#FFB70F] text-black text-sm font-bold"
            >
              Sign in with Mobile
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Unified Member Card (no duplicate name/number) */}
            <aside className="lg:col-span-4 rounded-[20px] border border-[#313030] bg-[#121212] p-5 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="h-13 w-13 rounded-full bg-[#FFB70F] text-black flex items-center justify-center font-display font-bold text-lg shrink-0">
                    {(profile.full_name || "GS").slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <h1 className="font-display text-xl font-bold text-white truncate">
                      {profile.full_name || "Member"}
                    </h1>
                    <p className="font-mono-num text-xs text-[#ADABAA] truncate mt-0.5">
                      {profile.mobile}
                    </p>
                    <span className="inline-flex mt-1.5 px-2 py-0.5 rounded-full bg-[#1C1B1B] border border-[#313030] text-[10px] font-semibold text-[#FFB70F]">
                      {membership?.active_membership ? membership.active_membership.plan_name : "Standard"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Link
                  href="/rewards"
                  className="h-9 px-3 rounded-full border border-[#313030] bg-[#1C1B1B] text-xs font-semibold text-white inline-flex items-center justify-center hover:border-[#FFB70F] transition-colors"
                >
                  365-Day Rewards
                </Link>
                <button
                  type="button"
                  onClick={logout}
                  className="h-9 px-3 rounded-full border border-[#313030] bg-[#1C1B1B] text-xs font-semibold text-[#ADABAA] inline-flex items-center justify-center gap-1.5 hover:border-[#FF5449]/60 hover:text-[#FF5449] transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              </div>

              {/* Mini Loyalty Progress */}
              {(() => {
                const mini = resolveLoyaltyProgress(loyaltyMini);
                return (
                  <div className="rounded-[14px] border border-[#313030] bg-[#1C1B1B] p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#FFB70F]">
                        {mini.nextMilestone && mini.milestoneNumber
                          ? `Milestone ${mini.milestoneNumber} Progress`
                          : "Loyalty Progress"}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#271900] text-[#FFB70F] font-mono-num text-[10px] font-bold">
                        {mini.pct}% Done
                      </span>
                    </div>
                    <p className="font-mono-num text-sm font-bold text-white">
                      {formatINR(mini.currentSpend)}{" "}
                      <span className="text-xs font-medium text-[#ADABAA]">
                        / {formatINR(mini.targetThreshold)}
                      </span>
                    </p>
                    <div className="h-1.5 w-full rounded-full bg-[#313030] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#FFB70F] transition-all duration-500"
                        style={{ width: `${Math.min(100, Math.max(0, mini.pct))}%` }}
                      />
                    </div>
                  </div>
                );
              })()}

              {/* Recent In-Store Receipts */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">Recent In-Store Receipts</span>
                  <button
                    type="button"
                    onClick={() => setTab("invoices")}
                    className="text-[11px] font-semibold text-[#FFB70F] hover:underline"
                  >
                    View all
                  </button>
                </div>
                {(invoicesData?.invoices ?? []).slice(0, 2).length === 0 ? (
                  <p className="text-xs text-[#ADABAA]">No receipts yet.</p>
                ) : (
                  <div className="space-y-2">
                    {(invoicesData?.invoices ?? []).slice(0, 2).map((inv) => (
                      <div
                        key={inv.id}
                        className="rounded-[12px] border border-[#313030] bg-[#1C1B1B] p-3 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">#{inv.invoice_number}</p>
                          <p className="text-[11px] text-[#ADABAA]">{formatDateShort(inv.issued_at)}</p>
                        </div>
                        <span className="font-mono-num font-bold text-[#FFB70F] shrink-0">
                          {formatINR(inv.total_paise)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-[#313030]">
                <div className="rounded-[12px] bg-[#1C1B1B] p-3">
                  <p className="text-[10px] text-[#ADABAA]">Total Saved</p>
                  <p className="font-mono-num font-bold text-white mt-0.5">
                    {formatINR(membership?.total_member_savings_paise ?? 0)}
                  </p>
                </div>
                <div className="rounded-[12px] bg-[#1C1B1B] p-3">
                  <p className="text-[10px] text-[#ADABAA]">Balance Due</p>
                  <p className="font-mono-num font-bold text-[#FFB70F] mt-0.5">
                    {formatINR(profile.outstanding_dues_paise)}
                  </p>
                </div>
              </div>
            </aside>

            {/* Right Column: Tabs + Content */}
            <div className="lg:col-span-8 space-y-5 min-w-0">
              {/* Clean Segmented Tab Navigation */}
              <div className="flex flex-wrap gap-2">
                {[
                  { key: "wishlist", label: "Wishlist", icon: Bookmark },
                  { key: "invoices", label: "Invoices & Returns", icon: FileText },
                  { key: "profile", label: "Details & Preferences", icon: User },
                  { key: "membership", label: "Membership", icon: CreditCard },
                  { key: "notifications", label: "Notices", icon: Bell },
                ].map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setTab(t.key as TabKey)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border transition-colors ${
                        tab === t.key
                          ? "bg-[#FFB70F] text-black border-[#FFB70F]"
                          : "bg-[#121212] text-[#ADABAA] border-[#313030] hover:text-white"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

            {tab === "profile" && (() => {
              const canEditProfile = Boolean(profile.allow_profile_edit);
              return (
              <div className="space-y-6">
                <form
                  onSubmit={handleSaveProfile}
                  className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-6 space-y-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display font-bold text-base">Personal Information</h2>
                    {!canEditProfile && (
                      <span className="px-2.5 py-1 rounded-full bg-[#271900] border border-[#FFB70F]/40 text-[11px] font-semibold text-[#FFB70F]">
                        Read-Only (Locked by Store)
                      </span>
                    )}
                  </div>
                  {!canEditProfile && (
                    <p className="text-xs text-[#ADABAA] bg-[#1C1B1B] border border-[#313030] rounded-[8px] p-3">
                      Profile editing is currently disabled by the store. Please contact the store counter if you need to update your details.
                    </p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="space-y-1">
                      <span className="text-xs font-semibold">Mobile Number</span>
                      <input
                        type="text"
                        disabled
                        value={profile.mobile}
                        className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-container)] font-mono-num text-sm opacity-75"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs font-semibold">Full Name</span>
                      <input
                        type="text"
                        disabled={!canEditProfile}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-sm disabled:opacity-65 disabled:cursor-not-allowed"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs font-semibold">Email</span>
                      <input
                        type="email"
                        disabled={!canEditProfile}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-sm disabled:opacity-65 disabled:cursor-not-allowed"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs font-semibold">Date of Birth</span>
                      <input
                        type="date"
                        disabled={!canEditProfile}
                        value={dob}
                        onChange={(e) => setDob(e.target.value)}
                        className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-sm disabled:opacity-65 disabled:cursor-not-allowed"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs font-semibold">Height (cm, optional)</span>
                      <input
                        type="number"
                        step="0.5"
                        disabled={!canEditProfile}
                        value={heightCm}
                        onChange={(e) => setHeightCm(e.target.value)}
                        className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num text-sm disabled:opacity-65 disabled:cursor-not-allowed"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs font-semibold">Weight (kg, optional)</span>
                      <input
                        type="number"
                        step="0.5"
                        disabled={!canEditProfile}
                        value={weightKg}
                        onChange={(e) => setWeightKg(e.target.value)}
                        className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num text-sm disabled:opacity-65 disabled:cursor-not-allowed"
                      />
                    </label>
                  </div>

                  <label className={`flex items-center gap-2.5 text-xs font-medium pt-1 ${canEditProfile ? "cursor-pointer" : "opacity-65 cursor-not-allowed"}`}>
                    <input
                      type="checkbox"
                      disabled={!canEditProfile}
                      checked={waOptIn}
                      onChange={(e) => setWaOptIn(e.target.checked)}
                    />
                    <span>Send WhatsApp digital receipts, milestone unlocks & membership expiry reminders</span>
                  </label>

                  {saveMsg && (
                    <p className="text-xs text-[var(--gs-on-success-container)] bg-[var(--gs-success-container)] p-2.5 rounded-[6px]">
                      {saveMsg}
                    </p>
                  )}
                  {saveErr && (
                    <p className="text-xs text-[var(--gs-on-error-container)] bg-[var(--gs-error-container)] p-2.5 rounded-[6px]">
                      {saveErr}
                    </p>
                  )}

                  {canEditProfile && (
                    <button
                      type="submit"
                      className="px-5 py-2.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
                    >
                      Save Preferences
                    </button>
                  )}
                </form>

                {/* Protected Collapsible Danger Zone (prevents accidental clicks) */}
                {canEditProfile && (
                  <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setDangerOpen((v) => !v)}
                      className="w-full p-4 flex items-center justify-between text-xs font-semibold text-[var(--gs-on-surface-variant)] hover:bg-[var(--gs-surface-low)]"
                    >
                      <span>Account Security & Deactivation</span>
                      <ChevronDown className={`w-4 h-4 transition-transform ${dangerOpen ? "rotate-180" : ""}`} />
                    </button>
                    {dangerOpen && (
                      <div className="p-4 border-t border-[var(--gs-outline-variant)] flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[var(--gs-surface-low)]">
                        <div className="space-y-1">
                          <p className="text-xs font-bold text-[var(--gs-error)] flex items-center gap-1.5">
                            <ShieldAlert className="w-4 h-4" />
                            <span>Deactivate Account & Request Deletion</span>
                          </p>
                          <p className="text-xs text-[var(--gs-on-surface-variant)]">
                            Deactivates storefront login and submits a deletion request. Statutory GST/sales invoices remain retained by law.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteConfirmText("");
                            setShowDeleteModal(true);
                          }}
                          className="px-3.5 py-2 rounded-[6px] border border-[var(--gs-error)] text-[var(--gs-error)] text-xs font-semibold shrink-0"
                        >
                          Manage Account Deletion...
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              );
            })()}

            {tab === "membership" && (
              <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-6 space-y-5">
                {membership?.active_membership ? (
                  <div className="p-4 rounded-[6px] border border-[var(--gs-primary)] bg-[var(--gs-surface-low)] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-display font-bold text-lg text-[var(--gs-primary)]">
                        {membership.active_membership.plan_name}
                      </span>
                      <span className="text-xs font-semibold px-2.5 py-0.5 rounded-[4px] bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)]">
                        Active until {formatDateShort(membership.active_membership.expires_at)}
                      </span>
                    </div>
                    <ul className="text-xs text-[var(--gs-on-surface-variant)] space-y-1">
                      {membership.active_membership.benefits.map((b, i) => (
                        <li key={i}>• {b.title}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-sm text-[var(--gs-on-surface-variant)]">
                    No active membership. Ask at our store counter to join or renew.
                  </p>
                )}

                <div className="space-y-2">
                  <h3 className="font-display font-bold text-sm">Membership & Renewal History</h3>
                  {membership?.history.length === 0 ? (
                    <p className="text-xs text-[var(--gs-on-surface-variant)]">No prior plans.</p>
                  ) : (
                    membership?.history.map((h) => (
                      <div key={h.id} className="flex items-center justify-between text-xs py-2 border-b border-[var(--gs-outline-variant)] last:border-none">
                        <span>
                          <strong>{h.plan_name}</strong> ({h.status}) · {formatDateShort(h.starts_at)} – {formatDateShort(h.expires_at)}
                        </span>
                        <span className="font-mono-num font-semibold">{formatINR(h.price_paid_paise)}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {tab === "invoices" && (
              <div className="space-y-4">
                <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] divide-y divide-[var(--gs-outline-variant)]">
                  {!invoicesData || invoicesData.invoices.length === 0 ? (
                    <div className="p-6 text-sm text-[var(--gs-on-surface-variant)]">No purchase invoices yet.</div>
                  ) : (
                    invoicesData.invoices.map((inv) => (
                      <div key={inv.id} className="p-4 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="font-mono-num text-sm font-bold">{inv.invoice_number}</p>
                            <p className="text-xs text-[var(--gs-on-surface-variant)]">
                              <span className="font-mono-num">{formatDateTime(inv.issued_at)}</span> · {inv.status}
                              {inv.credit_due_paise > 0 ? ` · Credit Due ${formatINR(inv.credit_due_paise)}` : ""}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono-num font-bold text-sm">{formatINR(inv.total_paise)}</span>
                            <button
                              type="button"
                              onClick={() => handleDownloadInvoice(inv.id, inv.invoice_number)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download PDF</span>
                            </button>
                          </div>
                        </div>
                        {inv.items.length > 0 && (
                          <div className="pl-3 border-l-2 border-[var(--gs-outline-variant)] space-y-0.5 text-xs text-[var(--gs-on-surface-variant)]">
                            {inv.items.map((it, idx) => (
                              <div key={idx} className="flex justify-between">
                                <span>{it.name} × {it.quantity}</span>
                                <span className="font-mono-num">{formatINR(it.line_total_paise)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {invoicesData && invoicesData.returns.length > 0 && (
                  <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-2">
                    <h3 className="font-display font-bold text-sm">Returns & Refunds</h3>
                    {invoicesData.returns.map((r) => (
                      <div key={r.id} className="flex justify-between text-xs py-1.5 border-b border-[var(--gs-outline-variant)] last:border-none">
                        <span>{r.return_number} · {r.reason}</span>
                        <span className="font-mono-num font-bold">{formatINR(r.total_refund_paise)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === "wishlist" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-xl font-bold text-white">Saved Wishlist</h3>
                  <span className="font-mono-num text-xs text-[#ADABAA]">
                    {wishlist.length} items
                  </span>
                </div>
                {wishlist.length === 0 ? (
                  <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-8 text-center text-sm text-[#ADABAA]">
                    No items saved in your wishlist yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {wishlist.map((w) => (
                      <div
                        key={w.variant_id}
                        className="rounded-[16px] border border-[#313030] bg-[#121212] p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <Link
                            href={w.slug ? `/products/${w.slug}` : "/shop"}
                            className="font-display font-bold text-base text-white hover:text-[#FFB70F] transition-colors block"
                          >
                            {w.product_name}
                          </Link>
                          <p className="text-xs text-[#ADABAA]">{w.variant_name}</p>
                          <p className="font-mono-num text-[11px] text-[#ADABAA]">
                            SKU {w.sku}
                            {w.estimated_restock_date
                              ? ` · Est. restock ${formatDateShort(w.estimated_restock_date)}`
                              : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 pt-1">
                          <Link
                            href={w.slug ? `/products/${w.slug}` : "/shop"}
                            className="flex-1 h-9 rounded-full bg-[#FFB70F] text-black text-xs font-bold inline-flex items-center justify-center hover:bg-[#E09F00] transition-colors"
                          >
                            View Product
                          </Link>
                          <button
                            type="button"
                            onClick={() => handleRemoveWishlist(w.variant_id)}
                            className="h-9 px-3.5 rounded-full border border-[#313030] bg-[#1C1B1B] text-xs font-semibold text-[#FF5449] hover:border-[#FF5449]"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === "notifications" && (
              <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] divide-y divide-[var(--gs-outline-variant)]">
                {notifications.length === 0 ? (
                  <div className="p-6 text-sm text-[var(--gs-on-surface-variant)]">No notifications yet.</div>
                ) : (
                  notifications.map((n) => (
                    <div key={n.id} className="p-4 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-semibold">{n.event_key}</span>
                        <span className="text-[var(--gs-on-surface-variant)] ml-2">({n.channel})</span>
                      </div>
                      <span className="font-mono-num text-[var(--gs-on-surface-variant)]">
                        {n.status} · {formatDateTime(n.created_at)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
            </div>
          </div>
        )}
      </div>

      {/* Explicit Confirmation Modal for Account Deletion */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[8px] border border-[var(--gs-error)] bg-[var(--gs-surface-lowest)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-[var(--gs-error)]">
                Confirm Account Deactivation
              </h3>
              <button type="button" onClick={() => setShowDeleteModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--gs-on-surface-variant)] leading-relaxed">
              This will immediately deactivate your GymSporties login and submit a deletion request. Type{" "}
              <strong className="font-mono-num text-[var(--gs-on-surface)]">DELETE</strong> below to confirm.
            </p>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="Type DELETE"
              className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="px-4 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteConfirmText.trim().toUpperCase() !== "DELETE"}
                onClick={handleConfirmDeletion}
                className="px-4 py-2 rounded-[6px] bg-[var(--gs-error)] text-[var(--gs-on-error)] text-xs font-semibold disabled:opacity-40"
              >
                Confirm Deactivation
              </button>
            </div>
          </div>
        </div>
      )}
    </StorefrontShell>
  );
}
