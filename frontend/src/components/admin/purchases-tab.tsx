"use client";

import { useCallback, useEffect, useState } from "react";
import { PackageCheck, Plus } from "lucide-react";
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
  const [variants, setVariants] = useState<Array<{ variant_id: string; sku: string; product_name: string }>>([]);
  const [locations, setLocations] = useState<Array<{ id: string; code: string; name: string }>>([]);

  const [supName, setSupName] = useState("");
  const [supPhone, setSupPhone] = useState("");
  const [supGstin, setSupGstin] = useState("");

  // Quick GRN
  const [grnSupId, setGrnSupId] = useState("");
  const [grnLocId, setGrnLocId] = useState("");
  const [grnVarId, setGrnVarId] = useState("");
  const [grnBatch, setGrnBatch] = useState("");
  const [grnQty, setGrnQty] = useState("10");
  const [grnCostInr, setGrnCostInr] = useState("1800");
  const [grnExp, setGrnExp] = useState("2027-12-31");
  const [grnInvNo, setGrnInvNo] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [sRes, pRes, iRes, invOv, locRes] = await Promise.all([
      apiFetch<{ suppliers: typeof suppliers }>("/api/inventory/suppliers"),
      apiFetch<{ purchase_orders: PoSummary[] }>("/api/inventory/purchase-orders"),
      apiFetch<{ invoices: typeof invoices }>("/api/inventory/supplier-invoices"),
      apiFetch<{ variants: typeof variants }>("/api/inventory/overview"),
      apiFetch<{ locations: typeof locations }>("/api/inventory/locations"),
    ]);
    setSuppliers(sRes.suppliers);
    setPos(pRes.purchase_orders);
    setInvoices(iRes.invoices);
    setVariants(invOv.variants);
    setLocations(locRes.locations);
    if (sRes.suppliers[0] && !grnSupId) setGrnSupId(sRes.suppliers[0].id);
    if (locRes.locations[0] && !grnLocId) setGrnLocId(locRes.locations[0].id);
    if (invOv.variants[0] && !grnVarId) setGrnVarId(invOv.variants[0].variant_id);
  }, [grnSupId, grnLocId, grnVarId]);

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

  const handleReceiveGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<{ grn_number: string }>("/api/inventory/goods-receipts", {
      method: "POST",
      body: JSON.stringify({
        supplier_id: grnSupId,
        location_id: grnLocId,
        supplier_invoice_number: grnInvNo || null,
        items: [
          {
            variant_id: grnVarId,
            batch_number: grnBatch,
            quantity: Number(grnQty),
            unit_cost_paise: Math.round(Number(grnCostInr) * 100),
            expiry_date: grnExp || null,
          },
        ],
      }),
    });
    setGrnBatch("");
    setGrnInvNo("");
    setMsg(`Goods Receipt ${res.grn_number} posted.`);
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

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-lg font-bold">Purchasing, Suppliers & GRN</h2>
        <p className="text-xs text-[var(--gs-on-surface-variant)]">
          Manage suppliers, receive new inventory batches (GRN), and settle supplier payables.
        </p>
      </div>

      {msg && (
        <div className="p-3 rounded-[6px] bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)] text-xs font-semibold">
          {msg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form
          onSubmit={handleReceiveGrn}
          className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-3 text-xs"
        >
          <div className="flex items-center gap-1.5 font-display font-bold text-sm">
            <PackageCheck className="w-4 h-4 text-[var(--gs-primary)]" />
            <span>Receive Batch (GRN)</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select value={grnSupId} onChange={(e) => setGrnSupId(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <select value={grnLocId} onChange={(e) => setGrnLocId(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
              {locations.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
          </div>
          <select value={grnVarId} onChange={(e) => setGrnVarId(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
            {variants.map((v) => (
              <option key={v.variant_id} value={v.variant_id}>{v.sku} — {v.product_name}</option>
            ))}
          </select>
          <div className="grid grid-cols-3 gap-2">
            <input required placeholder="Batch No." value={grnBatch} onChange={(e) => setGrnBatch(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] font-mono-num" />
            <input required type="number" min="1" placeholder="Qty" value={grnQty} onChange={(e) => setGrnQty(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] font-mono-num" />
            <input required type="number" placeholder="Unit Cost ₹" value={grnCostInr} onChange={(e) => setGrnCostInr(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] font-mono-num" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input type="date" value={grnExp} onChange={(e) => setGrnExp(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)]" />
            <input placeholder="Supplier Invoice No. (optional)" value={grnInvNo} onChange={(e) => setGrnInvNo(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] font-mono-num" />
          </div>
          <button type="submit" className="px-4 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">
            Post Goods Receipt
          </button>
        </form>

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
