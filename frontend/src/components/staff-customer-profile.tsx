"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Award, CreditCard, Download, Edit3, FileText, RotateCcw, UserCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatDateTime, formatINR } from "@/lib/format";
import { useStaffAuth } from "@/lib/use-staff-auth";

export interface StaffCustomerProfileData {
  customer: {
    id: string;
    mobile: string;
    full_name: string | null;
    email: string | null;
    date_of_birth: string | null;
    height_cm: number | null;
    weight_kg: number | null;
    is_active: boolean;
    whatsapp_opt_in: boolean;
    created_at: string;
    addresses: Array<{ id: string; label: string; line1: string; city: string; state: string; pincode: string }>;
  };
  summary: {
    lifetime_spend_paise: number;
    lifetime_member_savings_paise: number;
    invoice_count: number;
    return_count: number;
    outstanding_dues_paise: number;
  };
  memberships: Array<{
    id: string;
    plan_name: string;
    status: string;
    price_paid_paise: number;
    starts_at: string;
    expires_at: string;
  }>;
  loyalty_cycles: Array<{
    id: string;
    cycle_number: number;
    start_date: string;
    end_date: string;
    eligible_spend_paise: number;
    status: string;
  }>;
  loyalty_events: Array<{
    id: string;
    source_type: string;
    amount_delta_paise: number;
    note: string | null;
    created_at: string;
  }>;
  rewards: Array<{
    id: string;
    title: string;
    reward_type: string;
    status: string;
    unlocked_at: string;
  }>;
  invoices: Array<{
    id: string;
    invoice_number: string;
    invoice_type: string;
    status: string;
    total_paise: number;
    paid_paise: number;
    credit_due_paise: number;
    member_savings_paise: number;
    issued_at: string;
    items: Array<{ sku: string; name: string; quantity: number; unit_applied_price_paise: number; line_total_paise: number }>;
  }>;
  returns: Array<{
    id: string;
    return_number: string;
    total_refund_paise: number;
    reason: string | null;
    created_at: string;
  }>;
  payments: Array<{
    id: string;
    method: string;
    amount_paise: number;
    reference: string | null;
    received_at: string;
  }>;
}

export function StaffCustomerProfileView({
  apiUrl,
  primaryActionHref = "/pos",
  primaryActionLabel = "Back to POS",
}: {
  apiUrl: string;
  primaryActionHref?: string;
  primaryActionLabel?: string;
}) {
  const { hasPerm } = useStaffAuth();
  const [data, setData] = useState<StaffCustomerProfileData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showEdit, setShowEdit] = useState(false);
  const [editName, setEditName] = useState("");
  const [editMobile, setEditMobile] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editDob, setEditDob] = useState("");
  const [editActive, setEditActive] = useState(true);
  const [editWaOptIn, setEditWaOptIn] = useState(true);
  const [editErr, setEditErr] = useState<string | null>(null);
  const [editBusy, setEditBusy] = useState(false);

  const loadProfile = () => {
    apiFetch<StaffCustomerProfileData>(apiUrl)
      .then(setData)
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : "Could not load customer profile"));
  };

  useEffect(() => {
    let cancelled = false;
    apiFetch<StaffCustomerProfileData>(apiUrl)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e: unknown) => {
        if (!cancelled) setErr(e instanceof Error ? e.message : "Could not load customer profile");
      });
    return () => {
      cancelled = true;
    };
  }, [apiUrl]);

  const openEditModal = () => {
    if (!data) return;
    setEditName(data.customer.full_name || "");
    setEditMobile(data.customer.mobile || "");
    setEditEmail(data.customer.email || "");
    setEditDob(data.customer.date_of_birth || "");
    setEditActive(data.customer.is_active);
    setEditWaOptIn(data.customer.whatsapp_opt_in);
    setEditErr(null);
    setShowEdit(true);
  };

  const handleSaveCustomerEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setEditBusy(true);
    setEditErr(null);
    try {
      await apiFetch(`/api/admin/customers/${data.customer.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          full_name: editName,
          mobile: editMobile,
          email: editEmail,
          date_of_birth: editDob || null,
          is_active: editActive,
          whatsapp_opt_in: editWaOptIn,
        }),
      });
      setShowEdit(false);
      loadProfile();
    } catch (e2: unknown) {
      setEditErr(e2 instanceof Error ? e2.message : "Could not update customer");
    } finally {
      setEditBusy(false);
    }
  };

  if (err) {
    return (
      <div className="p-4 rounded-[8px] bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)] text-sm">
        {err}
      </div>
    );
  }
  if (!data) {
    return <div className="p-6 text-sm">Loading customer profile...</div>;
  }

  return (
    <div className="space-y-6">
      {/* Customer Header Card */}
      <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <UserCheck className="w-5 h-5 text-[var(--gs-primary)]" />
            <h2 className="font-display text-xl font-bold">
              {data.customer.full_name || "Registered Customer"}
            </h2>
            <span
              className={`px-2 py-0.5 rounded-[4px] text-[11px] font-semibold ${
                data.customer.is_active
                  ? "bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)]"
                  : "bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)]"
              }`}
            >
              {data.customer.is_active ? "Active" : "Deactivated"}
            </span>
          </div>
          <p className="font-mono-num text-xs text-[var(--gs-on-surface-variant)]">
            {data.customer.mobile} {data.customer.email ? `· ${data.customer.email}` : ""} · Joined{" "}
            {formatDateTime(data.customer.created_at)}
          </p>
          <p className="text-xs text-[var(--gs-on-surface-variant)]">
            WhatsApp Opt-In: <strong>{data.customer.whatsapp_opt_in ? "Yes" : "No"}</strong>
            {data.customer.date_of_birth ? ` · DOB: ${formatDateShort(data.customer.date_of_birth)}` : ""}
            {data.customer.height_cm ? ` · Height: ${data.customer.height_cm} cm` : ""}
            {data.customer.weight_kg ? ` · Weight: ${data.customer.weight_kg} kg` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          {hasPerm("customers.edit") && (
            <button
              type="button"
              onClick={openEditModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-xs font-semibold"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Customer</span>
            </button>
          )}
          <Link
            href={primaryActionHref}
            className="px-4 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold text-center"
          >
            {primaryActionLabel}
          </Link>
        </div>
      </div>

      {showEdit && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCustomerEdit}
            className="w-full max-w-md rounded-[8px] border border-[var(--gs-outline)] bg-[var(--gs-surface-lowest)] p-5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[var(--gs-outline-variant)] pb-2">
              <h3 className="font-display font-bold text-base">Edit Customer Details</h3>
              <button type="button" onClick={() => setShowEdit(false)} className="text-[var(--gs-on-surface-variant)] font-semibold">
                Close
              </button>
            </div>
            {editErr && (
              <div className="p-2 rounded bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)] font-semibold">
                {editErr}
              </div>
            )}
            <label className="block space-y-1">
              <span className="font-semibold">Full Name</span>
              <input value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full px-3 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Mobile *</span>
              <input required value={editMobile} onChange={(e) => setEditMobile(e.target.value)} className="w-full px-3 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Email</span>
              <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full px-3 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Date of Birth</span>
              <input type="date" value={editDob} onChange={(e) => setEditDob(e.target.value)} className="w-full px-3 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
            </label>
            <div className="flex gap-4 pt-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={editActive} onChange={(e) => setEditActive(e.target.checked)} />
                <span>Account Active</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={editWaOptIn} onChange={(e) => setEditWaOptIn(e.target.checked)} />
                <span>WhatsApp Opt-In</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowEdit(false)} className="px-3 py-2 rounded border border-[var(--gs-outline-variant)] font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={editBusy} className="px-4 py-2 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">
                {editBusy ? "Saving..." : "Save Changes (Audited)"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#ADABAA]">Lifetime Spend</p>
          <p className="font-mono-num font-bold text-xl text-white mt-1">
            {formatINR(data.summary.lifetime_spend_paise)}
          </p>
        </div>
        <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#ADABAA]">Member Savings</p>
          <p className="font-mono-num font-bold text-xl text-[#2DD881] mt-1">
            {formatINR(data.summary.lifetime_member_savings_paise)}
          </p>
        </div>
        <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#ADABAA]">Invoices / Returns</p>
          <p className="font-mono-num font-bold text-xl text-white mt-1">
            {data.summary.invoice_count} / {data.summary.return_count}
          </p>
        </div>
        <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#ADABAA]">Credit Dues</p>
          <p className="font-mono-num font-bold text-xl text-[#FFB70F] mt-1">
            {formatINR(data.summary.outstanding_dues_paise)}
          </p>
        </div>
      </div>

      {/* Memberships & Loyalty */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-display font-bold text-base text-white">
              <CreditCard className="w-4 h-4 text-[#FFB70F]" />
              <span>Membership History</span>
            </div>
            <span className="font-mono-num text-[11px] text-[#ADABAA]">{data.memberships.length} plan(s)</span>
          </div>
          {data.memberships.length === 0 ? (
            <p className="text-[#ADABAA] py-2">No memberships purchased.</p>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {data.memberships.map((m) => (
                <div
                  key={m.id}
                  className="rounded-[12px] border border-[#313030] bg-[#1C1B1B] p-3 flex items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white truncate">{m.plan_name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          m.status === "ACTIVE"
                            ? "bg-[#2DD881]/15 text-[#2DD881]"
                            : "bg-[#313030] text-[#ADABAA]"
                        }`}
                      >
                        {m.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#ADABAA] font-mono-num">
                      {formatDateShort(m.starts_at)} – {formatDateShort(m.expires_at)}
                    </p>
                  </div>
                  <span className="font-mono-num font-bold text-sm text-[#FFB70F] shrink-0">
                    {formatINR(m.price_paid_paise)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-display font-bold text-base text-white">
              <Award className="w-4 h-4 text-[#FFB70F]" />
              <span>365-Day Loyalty Cycles &amp; Rewards</span>
            </div>
            <span className="font-mono-num text-[11px] text-[#ADABAA]">{data.loyalty_cycles.length} cycle(s)</span>
          </div>
          {data.loyalty_cycles.length === 0 ? (
            <p className="text-[#ADABAA] py-2">No loyalty cycle started yet.</p>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {data.loyalty_cycles.map((cy) => (
                <div
                  key={cy.id}
                  className="rounded-[12px] border border-[#313030] bg-[#1C1B1B] p-3 flex items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white">Cycle #{cy.cycle_number}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          cy.status === "ACTIVE"
                            ? "bg-[#2DD881]/15 text-[#2DD881]"
                            : "bg-[#313030] text-[#ADABAA]"
                        }`}
                      >
                        {cy.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#ADABAA] font-mono-num">
                      {formatDateShort(cy.start_date)} – {formatDateShort(cy.end_date)}
                    </p>
                  </div>
                  <span className="font-mono-num font-bold text-sm text-[#FFB70F] shrink-0">
                    {formatINR(cy.eligible_spend_paise)}
                  </span>
                </div>
              ))}
              {data.rewards.map((rw) => (
                <div
                  key={rw.id}
                  className="rounded-[10px] border border-[#313030] bg-[#1C1B1B]/60 px-3 py-2 flex items-center justify-between text-[11px]"
                >
                  <span className="text-white font-medium truncate">{rw.title}</span>
                  <span className="px-2 py-0.5 rounded-full bg-[#271900] text-[#FFB70F] font-semibold shrink-0">
                    {rw.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Full Purchase History */}
      <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-display font-bold text-base text-white">
            <FileText className="w-4 h-4 text-[#FFB70F]" />
            <span>All Purchase &amp; Membership Invoices ({data.invoices.length})</span>
          </div>
        </div>
        {data.invoices.length === 0 ? (
          <p className="text-xs text-[#ADABAA]">No invoices found.</p>
        ) : (
          <div className="space-y-3 max-h-[28rem] overflow-y-auto pr-1">
            {data.invoices.map((inv) => (
              <div
                key={inv.id}
                className="rounded-[14px] border border-[#313030] bg-[#1C1B1B] p-4 text-xs space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-num font-bold text-sm text-white">{inv.invoice_number}</span>
                    <span className="px-2 py-0.5 rounded-full bg-[#121212] border border-[#313030] text-[10px] font-semibold uppercase text-[#ADABAA]">
                      {inv.invoice_type}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        inv.status === "COMPLETED"
                          ? "bg-[#2DD881]/15 text-[#2DD881]"
                          : "bg-[#FF5449]/15 text-[#FF5449]"
                      }`}
                    >
                      {inv.status}
                    </span>
                    <span className="font-mono-num text-[11px] text-[#ADABAA]">
                      {formatDateTime(inv.issued_at)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="font-mono-num text-right">
                      <span className="font-bold text-sm text-[#FFB70F]">
                        {formatINR(inv.total_paise)}
                      </span>
                      <span className="text-[11px] text-[#ADABAA] ml-2">
                        Paid {formatINR(inv.paid_paise)}
                        {inv.credit_due_paise > 0 ? ` · Due ${formatINR(inv.credit_due_paise)}` : ""}
                      </span>
                    </div>
                    <a
                      href={`/api/pos/invoices/${inv.id}/pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-[#313030] bg-[#121212] text-[11px] font-semibold text-white hover:border-[#FFB70F] hover:text-[#FFB70F] transition-colors"
                    >
                      <Download className="w-3 h-3" />
                      <span>PDF (QR)</span>
                    </a>
                  </div>
                </div>
                <div className="rounded-[10px] bg-[#121212] border border-[#313030]/70 px-3 py-2 space-y-1.5">
                  {inv.items.map((it, i) => (
                    <div key={i} className="flex justify-between gap-3 text-[11px]">
                      <span className="text-[#E5E2E1]">
                        {it.name}{" "}
                        <span className="font-mono-num text-[#ADABAA]">({it.sku})</span> × {it.quantity}
                      </span>
                      <span className="font-mono-num font-semibold text-white shrink-0">
                        {formatINR(it.line_total_paise)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Payments, Returns & Loyalty Events */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
        <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-5 space-y-3">
          <h3 className="font-display font-bold text-base text-white">Payments Received</h3>
          {data.payments.length === 0 ? (
            <p className="text-[#ADABAA]">None</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {data.payments.map((p) => (
                <div
                  key={p.id}
                  className="rounded-[10px] border border-[#313030] bg-[#1C1B1B] px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-white block">{p.method}</span>
                    <span className="font-mono-num text-[11px] text-[#ADABAA] block truncate">
                      {formatDateTime(p.received_at)}
                    </span>
                  </div>
                  <span className="font-mono-num font-bold text-[#2DD881] shrink-0">
                    {formatINR(p.amount_paise)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-5 space-y-3">
          <div className="flex items-center gap-1.5 font-display font-bold text-base text-white">
            <RotateCcw className="w-4 h-4 text-[#FFB70F]" />
            <span>Returns &amp; Refunds</span>
          </div>
          {data.returns.length === 0 ? (
            <p className="text-[#ADABAA]">None</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {data.returns.map((r) => (
                <div
                  key={r.id}
                  className="rounded-[10px] border border-[#313030] bg-[#1C1B1B] px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="font-mono-num font-semibold text-white block">
                      {r.return_number}
                    </span>
                    <span className="text-[11px] text-[#ADABAA] block truncate">
                      {r.reason || "Return"} · {formatDateTime(r.created_at)}
                    </span>
                  </div>
                  <span className="font-mono-num font-bold text-[#FF5449] shrink-0">
                    {formatINR(r.total_refund_paise)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-5 space-y-3">
          <h3 className="font-display font-bold text-base text-white">Loyalty Spend Events</h3>
          {data.loyalty_events.length === 0 ? (
            <p className="text-[#ADABAA]">None</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {data.loyalty_events.slice(0, 12).map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-[10px] border border-[#313030] bg-[#1C1B1B] px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-white block truncate">
                      {ev.source_type}
                      {ev.note ? ` · ${ev.note}` : ""}
                    </span>
                    <span className="font-mono-num text-[11px] text-[#ADABAA] block">
                      {formatDateTime(ev.created_at)}
                    </span>
                  </div>
                  <span
                    className={`font-mono-num font-bold shrink-0 ${
                      ev.amount_delta_paise >= 0 ? "text-[#2DD881]" : "text-[#FF5449]"
                    }`}
                  >
                    {ev.amount_delta_paise >= 0 ? "+" : ""}
                    {formatINR(ev.amount_delta_paise)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
