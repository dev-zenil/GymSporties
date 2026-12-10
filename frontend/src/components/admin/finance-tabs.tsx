"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, Edit3, Plus, Search, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatINR } from "@/lib/format";
import { useStaffAuth } from "@/lib/use-staff-auth";

export function CustomersTab() {
  const { hasPerm } = useStaffAuth();
  const [customers, setCustomers] = useState<
    Array<{
      id: string;
      mobile: string;
      full_name: string | null;
      email?: string | null;
      is_active?: boolean;
      active_plan: string | null;
      loyalty_spend_paise: number;
      outstanding_dues_paise: number;
    }>
  >([]);
  const [receivables, setReceivables] = useState<Array<{ id: string; customer_id: string; customer_name: string | null; customer_mobile: string | null; invoice_number: string | null; outstanding_paise: number; overdue_days: number; status: string }>>([]);
  const [custSearch, setCustSearch] = useState("");
  const [memFilter, setMemFilter] = useState<"ALL" | "ACTIVE" | "NONE">("ALL");
  const [dueFilter, setDueFilter] = useState<"ALL" | "HAS_DUE">("ALL");
  const [editingCust, setEditingCust] = useState<{
    id: string;
    full_name: string;
    mobile: string;
    email: string;
    is_active: boolean;
  } | null>(null);
  const [collectingRec, setCollectingRec] = useState<{
    id: string;
    invoice_number: string | null;
    customer_name: string;
    outstanding_paise: number;
  } | null>(null);
  const [collectMethod, setCollectMethod] = useState<"UPI" | "CASH" | "CARD" | "BANK">("UPI");
  const [collectAmountInr, setCollectAmountInr] = useState("");
  const [collectRef, setCollectRef] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const canCollect = hasPerm("customers.credit.collect");
  const canEditCustomer = hasPerm("customers.edit");

  const filteredCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    return customers.filter((c) => {
      if (memFilter === "ACTIVE" && !c.active_plan) return false;
      if (memFilter === "NONE" && c.active_plan) return false;
      if (dueFilter === "HAS_DUE" && c.outstanding_dues_paise <= 0) return false;
      if (!q) return true;
      return (
        (c.full_name || "").toLowerCase().includes(q) ||
        (c.mobile || "").toLowerCase().includes(q) ||
        (c.email || "").toLowerCase().includes(q)
      );
    });
  }, [customers, custSearch, memFilter, dueFilter]);

  const load = useCallback(async () => {
    const [cRes, rRes] = await Promise.all([
      apiFetch<{ customers: typeof customers }>("/api/admin/customers"),
      apiFetch<{ receivables: typeof receivables }>("/api/admin/receivables").catch(() => ({ receivables: [] })),
    ]);
    setCustomers(cRes.customers);
    setReceivables(rRes.receivables);
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      load().catch(() => {});
    });
  }, [load]);

  const handleOpenCollectPrompt = (r: (typeof receivables)[number]) => {
    setErr(null);
    setMsg(null);
    setCollectingRec({
      id: r.id,
      invoice_number: r.invoice_number,
      customer_name: r.customer_name || r.customer_mobile || "Customer",
      outstanding_paise: r.outstanding_paise,
    });
    setCollectMethod("UPI");
    setCollectAmountInr((r.outstanding_paise / 100).toFixed(2));
    setCollectRef("");
  };

  const handleSubmitCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectingRec) return;
    const amountPaise = Math.round(Number(collectAmountInr || 0) * 100);
    if (amountPaise <= 0) {
      setErr("Collection amount must be greater than zero.");
      return;
    }
    setMsg(null);
    setErr(null);
    try {
      await apiFetch("/api/admin/receivables/collect", {
        method: "POST",
        body: JSON.stringify({
          receivable_id: collectingRec.id,
          amount_paise: amountPaise,
          method: collectMethod,
          reference: collectRef.trim() || `${collectMethod}-CREDIT-COLLECT`,
        }),
      });
      const fullyCollected = amountPaise >= collectingRec.outstanding_paise;
      setMsg(
        fullyCollected
          ? `Collected ${formatINR(amountPaise)} via ${collectMethod} for ${collectingRec.customer_name}. Cleared from due list & logged to customer record.`
          : `Collected ${formatINR(amountPaise)} via ${collectMethod}. Remaining balance updated on due list & customer record.`
      );
      setCollectingRec(null);
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Collection failed");
    }
  };

  const handleSaveCustomerEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCust) return;
    setMsg(null);
    setErr(null);
    try {
      await apiFetch(`/api/admin/customers/${editingCust.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          full_name: editingCust.full_name,
          mobile: editingCust.mobile,
          email: editingCust.email,
          is_active: editingCust.is_active,
        }),
      });
      setMsg(`Updated customer "${editingCust.full_name || editingCust.mobile}" (audit log recorded).`);
      setEditingCust(null);
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Could not update customer");
    }
  };

  const handleExportCustomers = async (fmt: "csv" | "xlsx" | "pdf") => {
    setErr(null);
    try {
      const params = new URLSearchParams({ fmt });
      if (memFilter !== "ALL") params.set("membership_status", memFilter);
      if (dueFilter !== "ALL") params.set("due_status", dueFilter);
      if (custSearch.trim()) params.set("search", custSearch.trim());
      const res = await fetch(`/api/admin/exports/customers?${params.toString()}`, { credentials: "include" });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = `customers-report.${fmt}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Could not export customer report");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold">Customers &amp; Credit Receivables</h2>
          <p className="text-xs text-[var(--gs-on-surface-variant)]">
            Click any customer name to open their full Staff Profile (purchase history, loyalty ledger, memberships, and dues).
          </p>
        </div>
        {hasPerm("customers.import_export") && (
          <div className="flex flex-wrap items-center gap-1.5">
            {(["csv", "xlsx", "pdf"] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => void handleExportCustomers(fmt)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] text-xs font-semibold uppercase hover:bg-[var(--gs-surface-low)]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export {fmt}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {msg && (
        <div className="p-3 rounded-[6px] bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)] text-xs font-semibold">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-[6px] bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)] text-xs font-semibold">
          {err}
        </div>
      )}

      {/* Search & Filter Controls */}
      <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-3 grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
        <div className="relative sm:col-span-2">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--gs-on-surface-variant)]" />
          <input
            type="text"
            placeholder="Search customer by name, mobile, or email..."
            value={custSearch}
            onChange={(e) => setCustSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
          />
        </div>
        <select
          value={memFilter}
          onChange={(e) => setMemFilter(e.target.value as "ALL" | "ACTIVE" | "NONE")}
          className="px-2.5 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
        >
          <option value="ALL">All Memberships</option>
          <option value="ACTIVE">Active Members Only</option>
          <option value="NONE">Standard (No Active Plan)</option>
        </select>
        <select
          value={dueFilter}
          onChange={(e) => setDueFilter(e.target.value as "ALL" | "HAS_DUE")}
          className="px-2.5 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
        >
          <option value="ALL">All Credit Balances</option>
          <option value="HAS_DUE">Has Outstanding Credit Due</option>
        </select>
      </div>

      <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] max-h-96 overflow-y-auto overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
            <tr>
              <th className="p-3 font-semibold">Customer</th>
              <th className="p-3 font-semibold">Mobile</th>
              <th className="p-3 font-semibold">Membership</th>
              <th className="p-3 font-semibold text-right">365-Day Spend</th>
              <th className="p-3 font-semibold text-right">Credit Due</th>
              {canEditCustomer && <th className="p-3 font-semibold text-right">Edit</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--gs-outline-variant)]">
            {filteredCustomers.length === 0 ? (
              <tr>
                <td colSpan={canEditCustomer ? 6 : 5} className="p-4 text-center text-[var(--gs-on-surface-variant)]">
                  No customers match the current search/filter.
                </td>
              </tr>
            ) : (
              filteredCustomers.map((c) => (
                <tr key={c.id} className="hover:bg-[var(--gs-surface-low)]/50">
                  <td className="p-3 font-semibold">
                    <Link href={`/admin/customers/${c.id}`} className="text-[var(--gs-primary)] hover:underline">
                      {c.full_name || "Customer"}
                    </Link>
                    {c.is_active === false && (
                      <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)]">
                        Inactive
                      </span>
                    )}
                  </td>
                  <td className="p-3 font-mono-num">{c.mobile}</td>
                  <td className="p-3">{c.active_plan || "Standard"}</td>
                  <td className="p-3 text-right font-mono-num">{formatINR(c.loyalty_spend_paise)}</td>
                  <td className="p-3 text-right font-mono-num text-[var(--gs-secondary)]">{formatINR(c.outstanding_dues_paise)}</td>
                  {canEditCustomer && (
                    <td className="p-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setEditingCust({
                            id: c.id,
                            full_name: c.full_name || "",
                            mobile: c.mobile,
                            email: c.email || "",
                            is_active: c.is_active ?? true,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--gs-outline-variant)] hover:bg-[var(--gs-surface-low)] font-semibold"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Edit Customer Modal */}
      {editingCust && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCustomerEdit}
            className="w-full max-w-md rounded-[8px] border border-[var(--gs-outline)] bg-[var(--gs-surface-lowest)] p-5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[var(--gs-outline-variant)] pb-2">
              <h3 className="font-display font-bold text-base">Edit Customer Details</h3>
              <button
                type="button"
                onClick={() => setEditingCust(null)}
                className="text-xs font-semibold text-[var(--gs-on-surface-variant)]"
              >
                Close
              </button>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">Full Name</span>
              <input
                value={editingCust.full_name}
                onChange={(e) => setEditingCust({ ...editingCust, full_name: e.target.value })}
                className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Mobile *</span>
              <input
                required
                value={editingCust.mobile}
                onChange={(e) => setEditingCust({ ...editingCust, mobile: e.target.value })}
                className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Email</span>
              <input
                type="email"
                value={editingCust.email}
                onChange={(e) => setEditingCust({ ...editingCust, email: e.target.value })}
                className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
              />
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={editingCust.is_active}
                onChange={(e) => setEditingCust({ ...editingCust, is_active: e.target.checked })}
              />
              <span>Account Active</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingCust(null)}
                className="px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold"
              >
                Save Changes (Audited)
              </button>
            </div>
          </form>
        </div>
      )}

      {receivables.length > 0 && (
        <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] max-h-80 overflow-y-auto overflow-x-auto">
          <div className="sticky top-0 z-10 p-3 border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] font-display font-bold text-sm">
            Open Credit Receivables
          </div>
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead className="sticky top-11 z-10 border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
              <tr>
                <th className="p-3">Invoice</th>
                <th className="p-3">Customer</th>
                <th className="p-3 text-right">Outstanding</th>
                <th className="p-3 text-right">Overdue</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--gs-outline-variant)]">
              {receivables.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 font-mono-num">{r.invoice_number}</td>
                  <td className="p-3">
                    <Link href={`/admin/customers/${r.customer_id}`} className="text-[var(--gs-primary)] hover:underline">
                      {r.customer_name || r.customer_mobile}
                    </Link>
                  </td>
                  <td className="p-3 text-right font-mono-num font-bold">{formatINR(r.outstanding_paise)}</td>
                  <td className="p-3 text-right font-mono-num">{r.overdue_days}d</td>
                  <td className="p-3 text-right">
                    {r.status !== "SETTLED" && r.outstanding_paise > 0 && canCollect && (
                      <button
                        type="button"
                        onClick={() => handleOpenCollectPrompt(r)}
                        className="px-2.5 py-1 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold"
                      >
                        Collect Payment
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Payment Mode Collection Prompt */}
      {collectingRec && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitCollect}
            className="w-full max-w-md rounded-[8px] border border-[var(--gs-outline)] bg-[var(--gs-surface-lowest)] p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[var(--gs-outline-variant)] pb-2">
              <h3 className="font-display font-bold text-base">Collect Customer Credit</h3>
              <button
                type="button"
                onClick={() => setCollectingRec(null)}
                className="text-xs font-semibold text-[var(--gs-on-surface-variant)]"
              >
                Close
              </button>
            </div>
            <div className="p-3 rounded-[6px] bg-[var(--gs-surface-low)] space-y-1">
              <p>
                Customer: <strong>{collectingRec.customer_name}</strong>
              </p>
              <p>
                Invoice: <span className="font-mono-num font-semibold">{collectingRec.invoice_number || "—"}</span> ·
                Due:{" "}
                <span className="font-mono-num font-bold text-[var(--gs-secondary)]">
                  {formatINR(collectingRec.outstanding_paise)}
                </span>
              </p>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">Payment Mode *</span>
              <select
                value={collectMethod}
                onChange={(e) => setCollectMethod(e.target.value as "UPI" | "CASH" | "CARD" | "BANK")}
                className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
              >
                <option value="UPI">UPI</option>
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="BANK">Bank Transfer / NEFT</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Amount Collected (INR) *</span>
              <input
                type="number"
                step="0.01"
                min="1"
                max={(collectingRec.outstanding_paise / 100).toFixed(2)}
                required
                value={collectAmountInr}
                onChange={(e) => setCollectAmountInr(e.target.value)}
                className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Payment Reference / UTR (optional)</span>
              <input
                type="text"
                placeholder="e.g. UTR-482910 or Cash Register"
                value={collectRef}
                onChange={(e) => setCollectRef(e.target.value)}
                className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCollectingRec(null)}
                className="px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold"
              >
                Confirm Collection
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

interface CouponSummary {
  id: string;
  code: string;
  discount_type: string;
  discount_value: number;
  member_only: boolean;
  stack_with_member_price?: boolean;
  is_active?: boolean;
}

interface PlanSummary {
  id: string;
  code: string;
  name: string;
  duration_value: number;
  duration_unit: string;
  price_paise: number;
  allow_membership_coupon?: boolean;
  cancellation_refundable?: boolean;
  is_active?: boolean;
  benefits: string[];
}

export function MembershipsAdminTab() {
  const [plans, setPlans] = useState<PlanSummary[]>([]);
  const [coupons, setCoupons] = useState<CouponSummary[]>([]);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [durVal, setDurVal] = useState("6");
  const [durUnit, setDurUnit] = useState("MONTHS");
  const [priceInr, setPriceInr] = useState("599");
  const [benefitsText, setBenefitsText] = useState("Common Member Rate on all variants");
  const [allowCoupon, setAllowCoupon] = useState(false);
  const [cancelRefund, setCancelRefund] = useState(false);

  // Edit plan state
  const [editingPlan, setEditingPlan] = useState<{
    id: string;
    code: string;
    name: string;
    duration_value: string;
    duration_unit: string;
    price_inr: string;
    allow_membership_coupon: boolean;
    cancellation_refundable: boolean;
    is_active: boolean;
    benefits_text: string;
  } | null>(null);

  // Create / Edit coupon state
  const [cpCode, setCpCode] = useState("");
  const [cpType, setCpType] = useState<"PERCENT" | "FIXED">("PERCENT");
  const [cpValue, setCpValue] = useState("10");
  const [cpMemberOnly, setCpMemberOnly] = useState(false);
  const [cpStackMember, setCpStackMember] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<{
    id: string;
    code: string;
    discount_type: string;
    discount_value: string;
    member_only: boolean;
    stack_with_member_price: boolean;
    is_active: boolean;
  } | null>(null);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch<{ plans: PlanSummary[]; coupons: CouponSummary[] }>("/api/admin/memberships/plans");
    setPlans(res.plans);
    setCoupons(res.coupons);
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      load().catch(() => {});
    });
  }, [load]);

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      await apiFetch("/api/admin/memberships/plans", {
        method: "POST",
        body: JSON.stringify({
          code,
          name,
          duration_value: Number(durVal),
          duration_unit: durUnit,
          price_paise: Math.round(Number(priceInr) * 100),
          allow_membership_coupon: allowCoupon,
          cancellation_refundable: cancelRefund,
          benefits: benefitsText
            .split(/[\n,]/)
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      setCode("");
      setName("");
      setMsg("Membership plan created.");
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Could not create membership plan");
    }
  };

  const handleSavePlanEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;
    setMsg(null);
    setErr(null);
    try {
      await apiFetch(`/api/admin/memberships/plans/${editingPlan.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editingPlan.name,
          duration_value: Number(editingPlan.duration_value),
          duration_unit: editingPlan.duration_unit,
          price_paise: Math.round(Number(editingPlan.price_inr) * 100),
          allow_membership_coupon: editingPlan.allow_membership_coupon,
          cancellation_refundable: editingPlan.cancellation_refundable,
          is_active: editingPlan.is_active,
          benefits: editingPlan.benefits_text
            .split(/[\n,]/)
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      setMsg(`Updated membership plan "${editingPlan.name}".`);
      setEditingPlan(null);
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Could not update membership plan");
    }
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      await apiFetch("/api/admin/coupons", {
        method: "POST",
        body: JSON.stringify({
          code: cpCode,
          discount_type: cpType,
          discount_value: cpType === "FIXED" ? Math.round(Number(cpValue) * 100) : Number(cpValue),
          member_only: cpMemberOnly,
          stack_with_member_price: cpStackMember,
        }),
      });
      setCpCode("");
      setMsg("Coupon created.");
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Could not create coupon");
    }
  };

  const handleSaveCouponEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCoupon) return;
    setMsg(null);
    setErr(null);
    try {
      await apiFetch(`/api/admin/coupons/${editingCoupon.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          discount_type: editingCoupon.discount_type,
          discount_value: Number(editingCoupon.discount_value),
          member_only: editingCoupon.member_only,
          stack_with_member_price: editingCoupon.stack_with_member_price,
          is_active: editingCoupon.is_active,
        }),
      });
      setMsg(`Updated coupon "${editingCoupon.code}".`);
      setEditingCoupon(null);
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Could not update coupon");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-lg font-bold">Membership Plans &amp; Coupons</h2>
        <p className="text-xs text-[var(--gs-on-surface-variant)]">
          Add or edit membership plans, duration, pricing, benefits, and coupon settings.
        </p>
      </div>

      {msg && (
        <div className="p-3 rounded-[6px] bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)] text-xs font-semibold">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-[6px] bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)] text-xs font-semibold">
          {err}
        </div>
      )}

      <form onSubmit={handleCreatePlan} className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-3 text-xs">
        <p className="font-display font-bold text-sm">Add Membership Plan</p>
        <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
          <input required placeholder="Code (e.g. HALF-YR)" value={code} onChange={(e) => setCode(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
          <input required placeholder="Plan Name" value={name} onChange={(e) => setName(e.target.value)} className="sm:col-span-2 px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
          <input required type="number" min="1" value={durVal} onChange={(e) => setDurVal(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
          <select value={durUnit} onChange={(e) => setDurUnit(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
            <option value="DAYS">DAYS</option>
            <option value="MONTHS">MONTHS</option>
            <option value="YEARS">YEARS</option>
          </select>
          <div className="flex gap-2">
            <input required type="number" value={priceInr} onChange={(e) => setPriceInr(e.target.value)} placeholder="₹" className="w-20 px-2 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
            <button type="submit" className="flex-1 px-3 py-2 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">Add</button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
          <input
            placeholder="Benefits (comma-separated)"
            value={benefitsText}
            onChange={(e) => setBenefitsText(e.target.value)}
            className="px-2.5 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
          />
          <div className="flex flex-wrap gap-4">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={allowCoupon} onChange={(e) => setAllowCoupon(e.target.checked)} />
              <span>Allow Coupons on Membership</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={cancelRefund} onChange={(e) => setCancelRefund(e.target.checked)} />
              <span>Cancellation Refundable</span>
            </label>
          </div>
        </div>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {plans.map((p) => (
          <div key={p.id} className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-display font-bold text-sm">{p.name}</span>
                {p.is_active === false && (
                  <span className="px-1.5 py-0.5 rounded bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)] text-[10px] font-semibold">
                    Inactive
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono-num font-bold text-[var(--gs-primary)]">{formatINR(p.price_paise)}</span>
                <button
                  type="button"
                  onClick={() =>
                    setEditingPlan({
                      id: p.id,
                      code: p.code,
                      name: p.name,
                      duration_value: String(p.duration_value),
                      duration_unit: p.duration_unit,
                      price_inr: (p.price_paise / 100).toFixed(0),
                      allow_membership_coupon: Boolean(p.allow_membership_coupon),
                      cancellation_refundable: Boolean(p.cancellation_refundable),
                      is_active: p.is_active ?? true,
                      benefits_text: p.benefits.join(", "),
                    })
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--gs-outline-variant)] hover:bg-[var(--gs-surface-low)] font-semibold"
                >
                  <Edit3 className="w-3 h-3" />
                  <span>Edit</span>
                </button>
              </div>
            </div>
            <p className="text-[var(--gs-on-surface-variant)]">
              Code: <span className="font-mono-num">{p.code}</span> · {p.duration_value} {p.duration_unit}
              {p.allow_membership_coupon ? " · Coupon eligible" : ""}
              {p.cancellation_refundable ? " · Refundable" : ""}
            </p>
            <ul className="space-y-0.5">
              {p.benefits.map((b, i) => <li key={i}>• {b}</li>)}
            </ul>
          </div>
        ))}
      </div>

      {/* Edit Membership Plan Modal */}
      {editingPlan && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePlanEdit}
            className="w-full max-w-md rounded-[8px] border border-[var(--gs-outline)] bg-[var(--gs-surface-lowest)] p-5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[var(--gs-outline-variant)] pb-2">
              <h3 className="font-display font-bold text-base">Edit Plan ({editingPlan.code})</h3>
              <button type="button" onClick={() => setEditingPlan(null)} className="text-[var(--gs-on-surface-variant)] font-semibold">
                Close
              </button>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">Plan Name *</span>
              <input required value={editingPlan.name} onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })} className="w-full px-3 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="font-semibold">Duration</span>
                <input required type="number" min="1" value={editingPlan.duration_value} onChange={(e) => setEditingPlan({ ...editingPlan, duration_value: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Unit</span>
                <select value={editingPlan.duration_unit} onChange={(e) => setEditingPlan({ ...editingPlan, duration_unit: e.target.value })} className="w-full px-2 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
                  <option value="DAYS">DAYS</option>
                  <option value="MONTHS">MONTHS</option>
                  <option value="YEARS">YEARS</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Price (₹)</span>
                <input required type="number" min="0" value={editingPlan.price_inr} onChange={(e) => setEditingPlan({ ...editingPlan, price_inr: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">Benefits (comma-separated)</span>
              <input value={editingPlan.benefits_text} onChange={(e) => setEditingPlan({ ...editingPlan, benefits_text: e.target.value })} className="w-full px-3 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
            </label>
            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={editingPlan.is_active} onChange={(e) => setEditingPlan({ ...editingPlan, is_active: e.target.checked })} />
                <span>Active</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={editingPlan.allow_membership_coupon} onChange={(e) => setEditingPlan({ ...editingPlan, allow_membership_coupon: e.target.checked })} />
                <span>Allow Coupons</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={editingPlan.cancellation_refundable} onChange={(e) => setEditingPlan({ ...editingPlan, cancellation_refundable: e.target.checked })} />
                <span>Refundable</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingPlan(null)} className="px-3 py-2 rounded border border-[var(--gs-outline-variant)] font-semibold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">
                Save Plan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Coupons Management (Create & Edit) */}
      <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 text-xs space-y-3">
        <h3 className="font-display font-bold text-sm">Coupons</h3>
        <form onSubmit={handleCreateCoupon} className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-center">
          <input required placeholder="Code (e.g. FIT10)" value={cpCode} onChange={(e) => setCpCode(e.target.value.toUpperCase())} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
          <select value={cpType} onChange={(e) => setCpType(e.target.value as "PERCENT" | "FIXED")} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
            <option value="PERCENT">Percent (%)</option>
            <option value="FIXED">Fixed (₹)</option>
          </select>
          <input required type="number" min="1" value={cpValue} onChange={(e) => setCpValue(e.target.value)} placeholder={cpType === "PERCENT" ? "%" : "₹"} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={cpMemberOnly} onChange={(e) => setCpMemberOnly(e.target.checked)} />
            <span>Member Only</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={cpStackMember} onChange={(e) => setCpStackMember(e.target.checked)} />
            <span>Stack Member</span>
          </label>
          <button type="submit" className="px-3 py-2 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">Add Coupon</button>
        </form>

        {coupons.length > 0 && (
          <div className="divide-y divide-[var(--gs-outline-variant)] border-t border-[var(--gs-outline-variant)] pt-2">
            {coupons.map((c) => (
              <div key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono-num font-semibold">{c.code}</span>
                  <span className="ml-2 text-[var(--gs-on-surface-variant)]">
                    {c.discount_type === "PERCENT" ? `${c.discount_value}%` : formatINR(c.discount_value)} ·{" "}
                    {c.member_only ? "Member Only" : "All Customers"}
                    {c.stack_with_member_price ? " · Stackable" : ""}
                    {c.is_active === false ? " · Inactive" : ""}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setEditingCoupon({
                      id: c.id,
                      code: c.code,
                      discount_type: c.discount_type,
                      discount_value: String(c.discount_value),
                      member_only: c.member_only,
                      stack_with_member_price: Boolean(c.stack_with_member_price),
                      is_active: c.is_active ?? true,
                    })
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--gs-outline-variant)] hover:bg-[var(--gs-surface-low)] font-semibold"
                >
                  <Edit3 className="w-3 h-3" />
                  <span>Edit</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Edit Coupon Modal */}
      {editingCoupon && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCouponEdit}
            className="w-full max-w-sm rounded-[8px] border border-[var(--gs-outline)] bg-[var(--gs-surface-lowest)] p-5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[var(--gs-outline-variant)] pb-2">
              <h3 className="font-display font-bold text-base">Edit Coupon ({editingCoupon.code})</h3>
              <button type="button" onClick={() => setEditingCoupon(null)} className="text-[var(--gs-on-surface-variant)] font-semibold">
                Close
              </button>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">Discount Type</span>
              <select value={editingCoupon.discount_type} onChange={(e) => setEditingCoupon({ ...editingCoupon, discount_type: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
                <option value="PERCENT">PERCENT (%)</option>
                <option value="FIXED">FIXED (paise)</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Value ({editingCoupon.discount_type === "PERCENT" ? "%" : "paise"})</span>
              <input required type="number" min="1" value={editingCoupon.discount_value} onChange={(e) => setEditingCoupon({ ...editingCoupon, discount_value: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
            </label>
            <div className="flex flex-col gap-1.5">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={editingCoupon.is_active} onChange={(e) => setEditingCoupon({ ...editingCoupon, is_active: e.target.checked })} />
                <span>Active</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={editingCoupon.member_only} onChange={(e) => setEditingCoupon({ ...editingCoupon, member_only: e.target.checked })} />
                <span>Member Only</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={editingCoupon.stack_with_member_price} onChange={(e) => setEditingCoupon({ ...editingCoupon, stack_with_member_price: e.target.checked })} />
                <span>Stack with Member Price</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingCoupon(null)} className="px-3 py-2 rounded border border-[var(--gs-outline-variant)] font-semibold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">
                Save Coupon
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

interface RuleVersionData {
  id: string;
  version_number: number;
  name: string;
  effective_from: string;
  is_active: boolean;
  milestones: Array<{
    id: string;
    title: string;
    threshold_paise: number;
    rewards: Array<{
      id: string;
      title: string;
      description?: string | null;
      reward_type: string;
      reward_value_paise: number | null;
      expiry_days_after_unlock?: number | null;
    }>;
  }>;
}

interface EditableMilestone {
  title: string;
  threshold_inr: string;
  rewards: Array<{
    title: string;
    reward_type: string;
    reward_value_inr: string;
    expiry_days: string;
  }>;
}

export function RewardsAdminTab() {
  const [versions, setVersions] = useState<RuleVersionData[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const [ruleName, setRuleName] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(new Date().toISOString().slice(0, 10));
  const [milestones, setMilestones] = useState<EditableMilestone[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch<{ versions: RuleVersionData[] }>("/api/admin/loyalty/rules");
    setVersions(res.versions);
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      load().catch(() => {});
    });
  }, [load]);

  const startEdit = (v: RuleVersionData) => {
    setIsCreating(false);
    setEditingId(v.id);
    setRuleName(v.name);
    setEffectiveFrom(v.effective_from);
    setMilestones(
      v.milestones.map((m) => ({
        title: m.title,
        threshold_inr: String(Math.round(m.threshold_paise / 100)),
        rewards: m.rewards.map((r) => ({
          title: r.title,
          reward_type: r.reward_type,
          reward_value_inr: r.reward_value_paise ? String(Math.round(r.reward_value_paise / 100)) : "",
          expiry_days: r.expiry_days_after_unlock ? String(r.expiry_days_after_unlock) : "90",
        })),
      }))
    );
  };

  const startNew = () => {
    setEditingId(null);
    setIsCreating(true);
    setRuleName("Annual Supplement Progress (New)");
    setEffectiveFrom(new Date().toISOString().slice(0, 10));
    setMilestones([
      {
        title: "Starter · ₹10,000",
        threshold_inr: "10000",
        rewards: [{ title: "₹500 Store Credit", reward_type: "STORE_CREDIT", reward_value_inr: "500", expiry_days: "90" }],
      },
    ]);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    const payload = {
      name: ruleName,
      effective_from: effectiveFrom,
      apply_to_active_cycles: true,
      milestones: milestones.map((m) => ({
        title: m.title,
        threshold_paise: Math.round(Number(m.threshold_inr) * 100),
        rewards: m.rewards.map((r) => ({
          title: r.title,
          reward_type: r.reward_type,
          reward_value_paise: r.reward_value_inr ? Math.round(Number(r.reward_value_inr) * 100) : null,
          expiry_days_after_unlock: r.expiry_days ? Number(r.expiry_days) : 90,
        })),
      })),
    };
    try {
      if (editingId) {
        await apiFetch(`/api/admin/loyalty/rules/${editingId}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        setMsg("Milestone rule version updated.");
      } else {
        await apiFetch("/api/admin/loyalty/rules", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setMsg("New milestone rule version created.");
      }
      setEditingId(null);
      setIsCreating(false);
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Failed to save rule");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold">Loyalty Milestones & Reward Rules</h2>
          <p className="text-xs text-[var(--gs-on-surface-variant)]">
            Edit existing 365-day milestone thresholds and rewards, or publish a new rule version.
          </p>
        </div>
        <button
          type="button"
          onClick={startNew}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Rule Version</span>
        </button>
      </div>

      {msg && (
        <div className="p-3 rounded-[6px] bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)] text-xs font-semibold">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-[6px] bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)] text-xs font-semibold">
          {err}
        </div>
      )}

      {(editingId || isCreating) && (
        <form onSubmit={handleSaveRule} className="rounded-[8px] border border-[var(--gs-primary)] bg-[var(--gs-surface-lowest)] p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-sm text-[var(--gs-primary)]">
              {editingId ? "Edit Milestone Rule Version" : "Create New Milestone Rule Version"}
            </h3>
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setIsCreating(false);
              }}
              className="text-xs font-semibold"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="font-semibold">Rule Version Name</span>
              <input required value={ruleName} onChange={(e) => setRuleName(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Effective From</span>
              <input required type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
            </label>
          </div>

          <div className="space-y-3">
            {milestones.map((m, mIdx) => (
              <div key={mIdx} className="p-3 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] space-y-2">
                <div className="flex flex-wrap gap-2 items-center">
                  <input
                    required
                    placeholder="Milestone Title"
                    value={m.title}
                    onChange={(e) => {
                      const next = [...milestones];
                      next[mIdx] = { ...next[mIdx], title: e.target.value };
                      setMilestones(next);
                    }}
                    className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)]"
                  />
                  <input
                    required
                    type="number"
                    placeholder="Threshold ₹"
                    value={m.threshold_inr}
                    onChange={(e) => {
                      const next = [...milestones];
                      next[mIdx] = { ...next[mIdx], threshold_inr: e.target.value };
                      setMilestones(next);
                    }}
                    className="w-32 px-2.5 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] font-mono-num"
                  />
                  <button
                    type="button"
                    onClick={() => setMilestones((prev) => prev.filter((_, i) => i !== mIdx))}
                    className="p-1.5 text-[var(--gs-error)]"
                    title="Remove milestone"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="pl-3 space-y-1.5">
                  {m.rewards.map((r, rIdx) => (
                    <div key={rIdx} className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-center">
                      <input
                        required
                        placeholder="Reward Title"
                        value={r.title}
                        onChange={(e) => {
                          const next = [...milestones];
                          const rws = [...next[mIdx].rewards];
                          rws[rIdx] = { ...rws[rIdx], title: e.target.value };
                          next[mIdx] = { ...next[mIdx], rewards: rws };
                          setMilestones(next);
                        }}
                        className="sm:col-span-2 px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)]"
                      />
                      <select
                        value={r.reward_type}
                        onChange={(e) => {
                          const next = [...milestones];
                          const rws = [...next[mIdx].rewards];
                          rws[rIdx] = { ...rws[rIdx], reward_type: e.target.value };
                          next[mIdx] = { ...next[mIdx], rewards: rws };
                          setMilestones(next);
                        }}
                        className="px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)]"
                      >
                        <option value="STORE_CREDIT">STORE_CREDIT</option>
                        <option value="COUPON">COUPON</option>
                        <option value="FREE_PRODUCT">FREE_PRODUCT</option>
                        <option value="GIFT">GIFT</option>
                        <option value="CUSTOM">CUSTOM</option>
                      </select>
                      <input
                        type="number"
                        placeholder="Value ₹"
                        value={r.reward_value_inr}
                        onChange={(e) => {
                          const next = [...milestones];
                          const rws = [...next[mIdx].rewards];
                          rws[rIdx] = { ...rws[rIdx], reward_value_inr: e.target.value };
                          next[mIdx] = { ...next[mIdx], rewards: rws };
                          setMilestones(next);
                        }}
                        className="px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] font-mono-num"
                      />
                      <div className="flex gap-1">
                        <input
                          type="number"
                          placeholder="Exp days"
                          value={r.expiry_days}
                          onChange={(e) => {
                            const next = [...milestones];
                            const rws = [...next[mIdx].rewards];
                            rws[rIdx] = { ...rws[rIdx], expiry_days: e.target.value };
                            next[mIdx] = { ...next[mIdx], rewards: rws };
                            setMilestones(next);
                          }}
                          className="w-full px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] font-mono-num"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = [...milestones];
                            next[mIdx] = { ...next[mIdx], rewards: next[mIdx].rewards.filter((_, j) => j !== rIdx) };
                            setMilestones(next);
                          }}
                          className="px-2 text-[var(--gs-error)]"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...milestones];
                      next[mIdx] = {
                        ...next[mIdx],
                        rewards: [...next[mIdx].rewards, { title: "", reward_type: "GIFT", reward_value_inr: "", expiry_days: "90" }],
                      };
                      setMilestones(next);
                    }}
                    className="text-[11px] font-semibold text-[var(--gs-primary)] hover:underline"
                  >
                    + Add Reward to Milestone
                  </button>
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setMilestones((prev) => [
                  ...prev,
                  {
                    title: "New Milestone",
                    threshold_inr: "25000",
                    rewards: [{ title: "Milestone Gift", reward_type: "GIFT", reward_value_inr: "500", expiry_days: "90" }],
                  },
                ])
              }
              className="px-3 py-1.5 rounded border border-[var(--gs-outline-variant)] font-semibold"
            >
              + Add Milestone
            </button>
          </div>

          <button type="submit" className="px-4 py-2 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">
            {editingId ? "Save Changes" : "Publish Rule Version"}
          </button>
        </form>
      )}

      {versions.map((v) => (
        <div key={v.id} className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display font-bold text-sm">v{v.version_number} · {v.name}</h3>
              <span className="text-xs text-[var(--gs-on-surface-variant)]">Effective {formatDateShort(v.effective_from)}</span>
            </div>
            <button
              type="button"
              onClick={() => startEdit(v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] text-xs font-semibold hover:bg-[var(--gs-surface-low)]"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Rules</span>
            </button>
          </div>
          <div className="space-y-2">
            {v.milestones.map((m) => (
              <div key={m.id} className="p-3 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-bold">{m.title}</p>
                  <p className="text-[var(--gs-on-surface-variant)]">
                    Rewards: {m.rewards.map((r) => `${r.title} (${r.reward_type})`).join(", ")}
                  </p>
                </div>
                <span className="font-mono-num font-bold">{formatINR(m.threshold_paise)}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function AccountingTab() {
  const [summary, setSummary] = useState<{
    cash_balance_paise: number;
    payment_accounts: Array<{ id: string; name: string; account_type: string; identifier: string | null }>;
    expenses: Array<{ id: string; category: string; description: string; amount_paise: number; payment_method: string; expense_date: string }>;
    cash_movements: Array<{ id: string; movement_type: string; amount_paise: number; reason: string; created_at: string }>;
    shifts: Array<{ id: string; status: string; opening_cash_paise: number; expected_cash_paise: number | null; counted_cash_paise: number | null; variance_paise: number | null; opened_at: string }>;
  } | null>(null);

  const [expCat, setExpCat] = useState("Store Rent");
  const [expDesc, setExpDesc] = useState("");
  const [expAmt, setExpAmt] = useState("");
  const [expMethod, setExpMethod] = useState("CASH");
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch<typeof summary>("/api/admin/accounting/summary");
    setSummary(res);
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      load().catch(() => {});
    });
  }, [load]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await apiFetch("/api/admin/expenses", {
        method: "POST",
        body: JSON.stringify({
          category: expCat,
          description: expDesc,
          amount_paise: Math.round(Number(expAmt) * 100),
          payment_method: expMethod,
          expense_date: new Date().toISOString().slice(0, 10),
        }),
      });
      setExpDesc("");
      setExpAmt("");
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Failed to log expense");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold">Cashbook, Expenses & Settlements</h2>
          <p className="text-xs text-[var(--gs-on-surface-variant)]">
            Basic cash drawer tracking, owner cash movements, shift history, and operational expenses.
          </p>
        </div>
        <div className="rounded-[8px] border border-[var(--gs-primary)] bg-[var(--gs-surface-lowest)] px-4 py-2">
          <span className="text-[11px] text-[var(--gs-on-surface-variant)] block">Net Cash Balance</span>
          <span className="font-mono-num text-lg font-bold text-[var(--gs-primary)]">
            {formatINR(summary?.cash_balance_paise ?? 0)}
          </span>
        </div>
      </div>

      {err && (
        <div className="p-3 rounded-[6px] bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)] text-xs font-semibold">
          {err}
        </div>
      )}

      <form onSubmit={handleAddExpense} className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
        <input required placeholder="Category" value={expCat} onChange={(e) => setExpCat(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
        <input required placeholder="Description" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} className="sm:col-span-2 px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
        <input required type="number" placeholder="Amount ₹" value={expAmt} onChange={(e) => setExpAmt(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
        <div className="flex gap-2">
          <select value={expMethod} onChange={(e) => setExpMethod(e.target.value)} className="px-2 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
            <option value="CASH">CASH</option>
            <option value="UPI">UPI</option>
            <option value="BANK">BANK</option>
          </select>
          <button type="submit" className="flex-1 px-3 py-2 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">
            Log Expense
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-2 text-xs">
          <h3 className="font-display font-bold text-sm">Recent Expenses</h3>
          {summary?.expenses.length === 0 ? (
            <p className="text-[var(--gs-on-surface-variant)]">No expenses logged.</p>
          ) : (
            summary?.expenses.map((ex) => (
              <div key={ex.id} className="flex justify-between py-1.5 border-b border-[var(--gs-outline-variant)] last:border-none">
                <span>
                  <strong>{ex.category}</strong> · {ex.description} ({ex.payment_method})
                </span>
                <span className="font-mono-num font-bold">{formatINR(ex.amount_paise)}</span>
              </div>
            ))
          )}
        </div>

        <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-2 text-xs">
          <h3 className="font-display font-bold text-sm">Register Shifts & Cash Movements</h3>
          {summary?.shifts.map((s) => (
            <div key={s.id} className="flex justify-between py-1.5 border-b border-[var(--gs-outline-variant)] last:border-none">
              <span>{formatDateShort(s.opened_at)} · {s.status}</span>
              <span className="font-mono-num">
                Open {formatINR(s.opening_cash_paise)}
                {s.counted_cash_paise !== null ? ` → Counted ${formatINR(s.counted_cash_paise)}` : ""}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
