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
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const handleExportSales = async (fmt: "csv" | "xlsx" | "pdf") => {
    setErr(null);
    try {
      const res = await fetch(`/api/admin/exports/sales?fmt=${fmt}`, { credentials: "include" });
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
    const res = await apiFetch<{ sales: SaleRow[] }>("/api/admin/sales");
    setSales(res.sales);
  }, []);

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

        <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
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
