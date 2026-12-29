"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, FileSpreadsheet, Plus, Upload } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/format";

interface PoSummary {
  id: string;
  po_number: string;
  supplier_id: string;
  supplier_name: string;
  status: string;
  items: Array<{ id: string; variant_id: string; ordered_qty: number; received_qty: number; unit_cost_paise: number }>;
}

export function PurchasesTab() {
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string; phone: string | null; gstin: string | null; payable_paise: number }>>([]);
  const [pos, setPos] = useState<PoSummary[]>([]);
  const [invoices, setInvoices] = useState<Array<{ id: string; supplier_id: string; supplier_name: string; invoice_number: string; total_paise: number; paid_paise: number; status: string }>>([]);

  const [supName, setSupName] = useState("");
  const [supPhone, setSupPhone] = useState("");
  const [supGstin, setSupGstin] = useState("");

  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [excelSupId, setExcelSupId] = useState("");
  const [excelInvNo, setExcelInvNo] = useState("");
  const [uploadingExcel, setUploadingExcel] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [sRes, pRes, iRes] = await Promise.all([
      apiFetch<{ suppliers: typeof suppliers }>("/api/inventory/suppliers"),
      apiFetch<{ purchase_orders: PoSummary[] }>("/api/inventory/purchase-orders"),
      apiFetch<{ invoices: typeof invoices }>("/api/inventory/supplier-invoices"),
    ]);
    setSuppliers(sRes.suppliers);
    setPos(pRes.purchase_orders);
    setInvoices(iRes.invoices);
    if (sRes.suppliers[0] && !excelSupId) setExcelSupId(sRes.suppliers[0].id);
  }, [excelSupId]);

  useEffect(() => {
    queueMicrotask(() => {
      load().catch(() => {});
    });
  }, [load]);

  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch("/api/inventory/suppliers", {
      method: "POST",
      body: JSON.stringify({ name: supName, phone: supPhone || null, gstin: supGstin || null }),
    });
    setSupName("");
    setSupPhone("");
    setSupGstin("");
    setMsg("Supplier created.");
    await load();
  };

  const handlePaySupplier = async (inv: (typeof invoices)[0]) => {
    const balance = inv.total_paise - inv.paid_paise;
    if (balance <= 0) return;
    await apiFetch("/api/inventory/supplier-payments", {
      method: "POST",
      body: JSON.stringify({
        supplier_id: inv.supplier_id,
        supplier_invoice_id: inv.id,
        amount_paise: balance,
        payment_method: "BANK",
        reference: `PAY-${inv.invoice_number}`,
      }),
    });
    setMsg(`Recorded full payment for ${inv.invoice_number}.`);
    await load();
  };

  const handleImportPurchaseExcel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!excelFile) return;
    setUploadingExcel(true);
    setMsg(null);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append("file", excelFile);
      if (excelSupId) fd.append("supplier_id", excelSupId);
      if (excelInvNo.trim()) fd.append("supplier_invoice_number", excelInvNo.trim());
      const res = await fetch("/api/inventory/purchases/import-excel", {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `Import failed (${res.status})`);
      }
      const data = await res.json();
      setExcelFile(null);
      setExcelInvNo("");
      setMsg(
        `Purchase Excel imported (${data.grn_number}): ${data.added_items} item(s), ${data.total_qty} unit(s) added to Store Inventory${
          data.created_skus ? ` (${data.created_skus} new SKU(s) created)` : ""
        }.`
      );
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Purchase Excel import failed");
    } finally {
      setUploadingExcel(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-lg font-bold">Purchasing, Suppliers & GRN</h2>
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

      {/* Upload Purchase Excel -> Add all items directly to Store Inventory */}
      <form
        onSubmit={handleImportPurchaseExcel}
        className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-3 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-display font-bold text-sm">
            <FileSpreadsheet className="w-4 h-4 text-[var(--gs-primary)]" />
            <span>Upload Purchase Excel (.xlsx / .csv) → Add to Inventory</span>
          </div>
          <a
            href="/api/inventory/purchases/template-xlsx"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-semibold hover:border-[var(--gs-primary)]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Template</span>
          </a>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
          <select
            value={excelSupId}
            onChange={(e) => setExcelSupId(e.target.value)}
            className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
          >
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <input
            placeholder="Supplier Invoice No. (optional)"
            value={excelInvNo}
            onChange={(e) => setExcelInvNo(e.target.value)}
            className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num"
          />
          <input
            type="file"
            required
            accept=".xlsx,.csv"
            onChange={(e) => setExcelFile(e.target.files?.[0] || null)}
            className="px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
          />
          <button
            type="submit"
            disabled={uploadingExcel || !excelFile}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{uploadingExcel ? "Importing..." : "Upload & Add to Inventory"}</span>
          </button>
        </div>
      </form>

      <div>
        <form
          onSubmit={handleAddSupplier}
          className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-3 text-xs"
        >
          <div className="flex items-center gap-1.5 font-display font-bold text-sm">
            <Plus className="w-4 h-4 text-[var(--gs-primary)]" />
            <span>Add Supplier</span>
          </div>
          <input required placeholder="Supplier Legal Name" value={supName} onChange={(e) => setSupName(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="Phone" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
            <input placeholder="GSTIN" value={supGstin} onChange={(e) => setSupGstin(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
          </div>
          <button type="submit" className="px-4 py-2 rounded-[6px] border border-[var(--gs-primary)] text-[var(--gs-primary)] font-semibold">
            Save Supplier
          </button>
          <div className="pt-2 border-t border-[var(--gs-outline-variant)] space-y-1">
            {suppliers.map((s) => (
              <div key={s.id} className="flex justify-between">
                <span className="font-semibold">{s.name}</span>
                <span className="font-mono-num">Payable: {formatINR(s.payable_paise)}</span>
              </div>
            ))}
          </div>
        </form>
      </div>

      {/* Supplier Invoices */}
      <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
            <tr>
              <th className="p-3 font-semibold">Supplier Invoice</th>
              <th className="p-3 font-semibold">Supplier</th>
              <th className="p-3 font-semibold text-right">Total</th>
              <th className="p-3 font-semibold text-right">Paid</th>
              <th className="p-3 font-semibold">Status</th>
              <th className="p-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--gs-outline-variant)]">
            {invoices.map((inv) => (
              <tr key={inv.id}>
                <td className="p-3 font-mono-num font-semibold">{inv.invoice_number}</td>
                <td className="p-3">{inv.supplier_name}</td>
                <td className="p-3 text-right font-mono-num">{formatINR(inv.total_paise)}</td>
                <td className="p-3 text-right font-mono-num">{formatINR(inv.paid_paise)}</td>
                <td className="p-3">{inv.status}</td>
                <td className="p-3 text-right">
                  {inv.status !== "PAID" && (
                    <button
                      type="button"
                      onClick={() => handlePaySupplier(inv)}
                      className="px-2.5 py-1 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold"
                    >
                      Mark Paid
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Purchase Orders Summary */}
      {pos.length > 0 && (
        <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 text-xs space-y-1.5">
          <h3 className="font-display font-bold text-sm">Purchase Orders</h3>
          {pos.map((po) => (
            <div key={po.id} className="flex justify-between">
              <span className="font-mono-num font-semibold">{po.po_number} · {po.supplier_name}</span>
              <span>{po.status}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
