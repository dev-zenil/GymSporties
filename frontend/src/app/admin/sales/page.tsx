"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { apiFetch } from "@/lib/api";
import { formatDateTime, formatINR } from "@/lib/format";
import { useStaffAuth } from "@/lib/use-staff-auth";

interface SaleRow {
  id: string;
  invoice_number: string;
  invoice_type: string;
  status: string;
  customer_id: string;
  customer_name: string | null;
  customer_mobile: string | null;
  total_paise: number;
  paid_paise: number;
  credit_due_paise: number;
  member_savings_paise: number;
  issued_at: string;
}

export default function AdminSalesPage() {
  const { hasPerm } = useStaffAuth();
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [invoiceType, setInvoiceType] = useState("ALL");
  const [paymentStatus, setPaymentStatus] = useState("ALL");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const buildFilterQuery = useCallback(() => {
    const params = new URLSearchParams();
    if (startDate) params.set("start_date", startDate);
    if (endDate) params.set("end_date", endDate);
    if (statusFilter !== "ALL") params.set("status", statusFilter);
    if (invoiceType !== "ALL") params.set("invoice_type", invoiceType);
    if (paymentStatus !== "ALL") params.set("payment_status", paymentStatus);
    if (searchQuery.trim()) params.set("search", searchQuery.trim());
    return params;
  }, [startDate, endDate, statusFilter, invoiceType, paymentStatus, searchQuery]);

  const handleExportSales = async (fmt: "csv" | "xlsx" | "pdf") => {
    setErr(null);
    try {
      const params = buildFilterQuery();
      params.set("fmt", fmt);
      const res = await fetch(`/api/admin/exports/sales?${params.toString()}`, { credentials: "include" });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = `sales-report.${fmt}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Could not export sales report");
    }
  };

  const load = useCallback(async () => {
    const params = buildFilterQuery();
    const qs = params.toString();
    const res = await apiFetch<{ sales: SaleRow[] }>(`/api/admin/sales${qs ? `?${qs}` : ""}`);
    setSales(res.sales);
  }, [buildFilterQuery]);

  useEffect(() => {
    queueMicrotask(() => {
      load().catch(() => {});
    });
  }, [load]);

  const handleVoidInvoice = async (invoiceId: string) => {
    const reason = window.prompt("Enter reason for voiding this invoice:");
    if (!reason || reason.trim().length < 3) return;
    await apiFetch(`/api/pos/invoices/${invoiceId}/void`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
    setMsg("Invoice voided and audited.");
    await load();
  };

  return (
    <AdminShell title="Sales History">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold">Sales & Membership Invoices</h2>
            <p className="text-xs text-[var(--gs-on-surface-variant)]">
              Click any customer name to inspect their full Admin/POS profile, purchase history, and dues.
            </p>
          </div>
          {hasPerm("reports.export") && (
            <div className="flex flex-wrap gap-1.5">
              {(["csv", "xlsx", "pdf"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => void handleExportSales(fmt)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] text-xs font-semibold uppercase hover:bg-[var(--gs-surface-low)]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Sales {fmt}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Sales Filters */}
        <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-3 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
          <input
            type="text"
            placeholder="Search invoice, name, mobile..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="px-2.5 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
          />
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            title="From date"
            className="px-2.5 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            title="To date"
            className="px-2.5 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num"
          />
          <select
            value={invoiceType}
            onChange={(e) => setInvoiceType(e.target.value)}
            className="px-2.5 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
          >
            <option value="ALL">All Types</option>
            <option value="SALE">Product Sale</option>
            <option value="MEMBERSHIP">Membership</option>
            <option value="EXCHANGE">Exchange</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
          >
            <option value="ALL">All Statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="VOIDED">Voided</option>
          </select>
          <select
            value={paymentStatus}
            onChange={(e) => setPaymentStatus(e.target.value)}
            className="px-2.5 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
          >
            <option value="ALL">All Payments</option>
            <option value="PAID">Settled (Paid)</option>
            <option value="CREDIT_DUE">Has Credit Due</option>
          </select>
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

        <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] max-h-[60vh] overflow-y-auto overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
              <tr>
                <th className="p-3">Invoice</th>
                <th className="p-3">Type</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Timestamp</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3 text-right">Due</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--gs-outline-variant)]">
              {sales.map((s) => (
                <tr key={s.id} className="hover:bg-[var(--gs-surface-low)]/50">
                  <td className="p-3 font-mono-num font-bold">{s.invoice_number}</td>
                  <td className="p-3">
                    <span className="px-2 py-0.5 rounded-[4px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-[10px] font-semibold">
                      {s.invoice_type}
                    </span>
                  </td>
                  <td className="p-3">
                    <Link
                      href={`/admin/customers/${s.customer_id}`}
                      className="font-semibold text-[var(--gs-primary)] hover:underline"
                    >
                      {s.customer_name || s.customer_mobile || "View Customer"}
                    </Link>
                    {s.customer_mobile && (
                      <span className="block font-mono-num text-[11px] text-[var(--gs-on-surface-variant)]">
                        {s.customer_mobile}
                      </span>
                    )}
                  </td>
                  <td className="p-3 font-mono-num whitespace-nowrap">{formatDateTime(s.issued_at)}</td>
                  <td className="p-3">{s.status}</td>
                  <td className="p-3 text-right font-mono-num font-bold">{formatINR(s.total_paise)}</td>
                  <td className="p-3 text-right font-mono-num text-[var(--gs-secondary)]">
                    {s.credit_due_paise > 0 ? formatINR(s.credit_due_paise) : "—"}
                  </td>
                  <td className="p-3 text-right">
                    {s.status === "COMPLETED" && hasPerm("pos.invoice.void") && (
                      <button
                        type="button"
                        onClick={() => handleVoidInvoice(s.id)}
                        className="px-2.5 py-1 rounded border border-[var(--gs-error)] text-[var(--gs-error)] font-semibold"
                      >
                        Void
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AdminShell>
  );
}
