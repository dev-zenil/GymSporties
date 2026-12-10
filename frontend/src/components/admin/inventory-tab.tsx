"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowLeftRight, ClipboardList, Download, FolderPlus, PackagePlus, Plus, ShieldCheck, Upload } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatDateTime, formatINR } from "@/lib/format";

interface InventoryOverview {
  variants: Array<{
    variant_id: string;
    sku: string;
    product_name: string;
    variant_name: string;
    mrp_paise: number;
    regular_price_paise: number;
    member_price_paise: number;
    store_qty: number;
    warehouse_qty: number;
    low_stock_threshold: number;
  }>;
  batches: Array<{
    balance_id: string;
    batch_id: string;
    variant_id: string;
    sku: string;
    product_name: string;
    variant_name: string;
    location_id: string;
    location_type: string;
    batch_number: string;
    quantity: number;
    unit_cost_paise: number;
    expiry_date: string | null;
    days_to_expiry: number | null;
  }>;
  alerts: Array<{
    type: string;
    variant_id: string;
    sku?: string;
    batch_number?: string;
    store_qty?: number;
    quantity?: number;
    days_to_expiry?: number;
  }>;
  movements: Array<{
    id: string;
    sku: string;
    product_name: string;
    location_name: string;
    movement_type: string;
    quantity_delta: number;
    note: string | null;
    created_at: string;
  }>;
}

export function InventoryTab() {
  const [data, setData] = useState<InventoryOverview | null>(null);
  const [locations, setLocations] = useState<Array<{ id: string; code: string; name: string; location_type: string }>>([]);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string; slug: string }>>([]);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Bidirectional Transfer form (Store <-> Warehouse)
  const [trDirection, setTrDirection] = useState<"WH_TO_STORE" | "STORE_TO_WH">("WH_TO_STORE");
  const [trBatchId, setTrBatchId] = useState("");
  const [trQty, setTrQty] = useState("1");
  const [trReason, setTrReason] = useState("Store replenishment from warehouse");

  // Audited Adjustment form
  const [adjKey, setAdjKey] = useState("");
  const [adjDelta, setAdjDelta] = useState("0");
  const [adjReason, setAdjReason] = useState("");

  // Optimized New Product + Initial Stock Entry UI
  const [showNewProd, setShowNewProd] = useState(false);
  const [npName, setNpName] = useState("");
  const [npBrand, setNpBrand] = useState("");
  const [npCategoryId, setNpCategoryId] = useState("");
  const [npEnableTax, setNpEnableTax] = useState(false);
  const [npHsn, setNpHsn] = useState("");
  const [npGst, setNpGst] = useState("18");
  const [npTaxIncl, setNpTaxIncl] = useState(true);
  const [npConflicts, setNpConflicts] = useState<string[]>([]);
  const [checkingDup, setCheckingDup] = useState(false);
  const [npFeatured, setNpFeatured] = useState(false);
  const [npImg, setNpImg] = useState("");
  const [npTagline, setNpTagline] = useState("");
  const [npIngredients, setNpIngredients] = useState("");

  const [npSku, setNpSku] = useState("");
  const [npVariant, setNpVariant] = useState("1 kg");
  const [npBarcode, setNpBarcode] = useState("");
  const [npMrp, setNpMrp] = useState("2999");
  const [npReg, setNpReg] = useState("2699");
  const [npMem, setNpMem] = useState("2399");
  const [npLowThresh, setNpLowThresh] = useState("5");

  const [npAddStock, setNpAddStock] = useState(true);
  const [npSupplierId, setNpSupplierId] = useState("");
  const [npLocId, setNpLocId] = useState("");
  const [npBatch, setNpBatch] = useState("");
  const [npInitQty, setNpInitQty] = useState("10");
  const [npCostInr, setNpCostInr] = useState("1800");
  const [npExpiry, setNpExpiry] = useState("2027-12-31");
  const [npSupInv, setNpSupInv] = useState("");

  const load = useCallback(async () => {
    const [ov, locRes, supRes, catRes] = await Promise.all([
      apiFetch<InventoryOverview>("/api/inventory/overview"),
      apiFetch<{ locations: typeof locations }>("/api/inventory/locations"),
      apiFetch<{ suppliers: Array<{ id: string; name: string }> }>("/api/inventory/suppliers").catch(() => ({ suppliers: [] })),
      apiFetch<Array<{ id: string; name: string; slug: string }>>("/api/categories").catch(() => []),
    ]);
    setData(ov);
    setLocations(locRes.locations);
    setSuppliers(supRes.suppliers);
    setCategories(catRes);

    if (catRes.length > 0 && !npCategoryId) {
      setNpCategoryId(catRes[0].id);
    }
    if (locRes.locations.length > 0 && !npLocId) {
      setNpLocId(locRes.locations[0].id);
    }
    if (supRes.suppliers.length > 0 && !npSupplierId) {
      setNpSupplierId(supRes.suppliers[0].id);
    }
    if (ov.batches.length > 0 && !adjKey) {
      setAdjKey(`${ov.batches[0].batch_id}|${ov.batches[0].location_id}`);
    }
  }, [adjKey, npLocId, npSupplierId, npCategoryId]);

  useEffect(() => {
    queueMicrotask(() => {
      load().catch(() => {});
    });
  }, [load]);

  const storeLoc = locations.find((l) => l.location_type === "STORE");
  const whLoc = locations.find((l) => l.location_type === "WAREHOUSE");

  const transferableBatches =
    data?.batches.filter((b) =>
      trDirection === "WH_TO_STORE" ? b.location_type === "WAREHOUSE" : b.location_type === "STORE"
    ) || [];

  const selectedTransferBatch =
    transferableBatches.find((b) => b.batch_id === trBatchId) || transferableBatches[0];

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTransferBatch || !storeLoc || !whLoc) return;
    setMsg(null);
    setErr(null);
    const fromId = trDirection === "WH_TO_STORE" ? whLoc.id : storeLoc.id;
    const toId = trDirection === "WH_TO_STORE" ? storeLoc.id : whLoc.id;
    try {
      await apiFetch("/api/inventory/transfers", {
        method: "POST",
        body: JSON.stringify({
          variant_id: selectedTransferBatch.variant_id,
          batch_id: selectedTransferBatch.batch_id,
          from_location_id: fromId,
          to_location_id: toId,
          quantity: Number(trQty),
          reason: trReason,
        }),
      });
      setMsg(
        `Transferred ${trQty} × ${selectedTransferBatch.sku} (${trDirection === "WH_TO_STORE" ? "Warehouse → Store" : "Store → Warehouse"}).`
      );
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Transfer failed");
    }
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data || !adjKey) return;
    setMsg(null);
    setErr(null);
    const [batchId, locationId] = adjKey.split("|");
    const batch = data.batches.find((b) => b.batch_id === batchId && b.location_id === locationId);
    if (!batch) return;
    try {
      await apiFetch("/api/inventory/adjustments", {
        method: "POST",
        body: JSON.stringify({
          variant_id: batch.variant_id,
          batch_id: batch.batch_id,
          location_id: batch.location_id,
          quantity_delta: Number(adjDelta),
          reason: adjReason,
        }),
      });
      setMsg(`Audited adjustment recorded for ${batch.sku} (${Number(adjDelta) >= 0 ? "+" : ""}${adjDelta}).`);
      setAdjReason("");
      setAdjDelta("0");
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Adjustment failed");
    }
  };

  const buildProductSlug = () =>
    `${npName}-${npVariant}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    setMsg(null);
    setErr(null);
    try {
      const created = await apiFetch<{ id: string; name: string; slug: string }>("/api/inventory/categories", {
        method: "POST",
        body: JSON.stringify({ name: newCategoryName.trim() }),
      });
      setNewCategoryName("");
      setNpCategoryId(created.id);
      setMsg(`Category "${created.name}" ready (synced to Store & POS).`);
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Failed to create category");
    }
  };

  const runDuplicateCheck = async (): Promise<boolean> => {
    setCheckingDup(true);
    try {
      const slug = buildProductSlug();
      const dup = await apiFetch<{ has_conflicts: boolean; conflicts: string[] }>("/api/inventory/check-duplicate", {
        method: "POST",
        body: JSON.stringify({
          name: npName.trim() || null,
          slug: slug || null,
          variant_sku: npSku.trim() || null,
          barcode: npBarcode.trim() || null,
        }),
      });
      setNpConflicts(dup.conflicts);
      if (dup.has_conflicts) {
        setErr(`Database conflict check failed: ${dup.conflicts.join(" | ")}`);
        return false;
      }
      return true;
    } finally {
      setCheckingDup(false);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    setNpConflicts([]);
    try {
      const slug = buildProductSlug();
      const okToProceed = await runDuplicateCheck();
      if (!okToProceed) return;

      const chosenCat = categories.find((c) => c.id === npCategoryId);
      await apiFetch("/api/inventory/products", {
        method: "POST",
        body: JSON.stringify({
          name: npName,
          slug,
          brand_name: npBrand || null,
          category_id: npCategoryId || null,
          category_name: chosenCat?.name || null,
          short_tagline: npTagline || null,
          ingredients: npIngredients || null,
          hsn_code: npEnableTax && npHsn ? npHsn : null,
          gst_rate_bps: npEnableTax ? Math.round(Number(npGst || 0) * 100) : 0,
          is_tax_inclusive: npEnableTax ? npTaxIncl : true,
          is_featured: npFeatured,
          image_url: npImg || null,
          variant_sku: npSku,
          variant_name: npVariant,
          barcode: npBarcode || null,
          mrp_paise: Math.round(Number(npMrp) * 100),
          regular_price_paise: Math.round(Number(npReg) * 100),
          member_price_paise: Math.round(Number(npMem) * 100),
          low_stock_threshold: Number(npLowThresh || 5),
          supplier_id: npAddStock && npSupplierId ? npSupplierId : null,
          location_id: npAddStock && npLocId ? npLocId : null,
          batch_number: npAddStock ? npBatch || `B-${Date.now().toString().slice(-4)}` : null,
          initial_qty: npAddStock ? Number(npInitQty || 0) : 0,
          unit_cost_paise: npAddStock ? Math.round(Number(npCostInr || 0) * 100) : 0,
          expiry_date: npAddStock && npExpiry ? npExpiry : null,
          supplier_invoice_number: npAddStock && npSupInv ? npSupInv : null,
        }),
      });
      setShowNewProd(false);
      setNpName("");
      setNpSku("");
      setNpBarcode("");
      setNpBatch("");
      setNpSupInv("");
      setNpConflicts([]);
      setMsg("Database verified & product, variant, and initial batch saved.");
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Create failed");
    }
  };

  const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMsg(null);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiFetch<{ total_rows: number; success_rows: number }>("/api/inventory/import-csv", {
        method: "POST",
        body: fd,
      });
      setMsg(`CSV imported: ${res.success_rows} of ${res.total_rows} rows updated.`);
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "CSV import failed");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold">Inventory, Batches & Transfers</h2>
          <p className="text-xs text-[var(--gs-on-surface-variant)]">
            Store vs Backroom Warehouse balances, bidirectional transfers, audited adjustments, and product onboarding.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/inventory/export-csv"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Full CSV</span>
          </a>
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] text-xs font-semibold cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Import Full CSV</span>
            <input type="file" accept=".csv" onChange={handleCsvImport} className="hidden" />
          </label>
          <button
            type="button"
            onClick={() => setShowNewProd((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showNewProd ? "Close Product Entry" : "New Product Entry"}</span>
          </button>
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

      {/* Dynamic Category Management Strip (updates Storefront & POS live) */}
      <form
        onSubmit={handleCreateCategory}
        className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 font-display font-bold mr-1">
            <FolderPlus className="w-4 h-4 text-[var(--gs-primary)]" />
            <span>Categories ({categories.length}):</span>
          </span>
          {categories.map((cat) => (
            <span
              key={cat.id}
              className="px-2.5 py-0.5 rounded-full bg-[var(--gs-surface-low)] border border-[var(--gs-outline-variant)] font-semibold"
            >
              {cat.name}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input
            placeholder="New category name..."
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            className="px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-xs"
          />
          <button
            type="submit"
            className="px-3 py-1.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold"
          >
            Add Category
          </button>
        </div>
      </form>

      {/* Optimized Structured New Product Entry UI */}
      {showNewProd && (
        <form
          onSubmit={handleCreateProduct}
          className="rounded-[8px] border border-[var(--gs-primary)] bg-[var(--gs-surface-lowest)] p-5 space-y-5 text-xs"
        >
          <div className="flex items-center justify-between border-b border-[var(--gs-outline-variant)] pb-3">
            <div className="flex items-center gap-2 font-display font-bold text-sm text-[var(--gs-primary)]">
              <PackagePlus className="w-4 h-4" />
              <span>Optimized New Product &amp; Initial Purchase Batch Entry</span>
            </div>
            <span className="text-[11px] text-[var(--gs-on-surface-variant)]">
              Blank optional fields remain empty · Cross-checked against DB before save
            </span>
          </div>

          {npConflicts.length > 0 && (
            <div className="p-3 rounded-[6px] border border-[var(--gs-error)] bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)] space-y-1">
              <p className="font-bold">Duplicate Entry Detected in Database:</p>
              <ul className="list-disc pl-4">
                {npConflicts.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Section 1: Product & Optional Tax */}
          <div className="space-y-2">
            <p className="font-semibold uppercase tracking-wider text-[11px] text-[var(--gs-on-surface-variant)]">
              1. Product Identity &amp; Category (Tax Optional)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <label className="sm:col-span-2 space-y-1">
                <span className="font-semibold">Product Name *</span>
                <input required placeholder="e.g. Whey Isolate 2 kg" value={npName} onChange={(e) => setNpName(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Brand</span>
                <input placeholder="e.g. Gym Sporties Pro" value={npBrand} onChange={(e) => setNpBrand(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Category *</span>
                <select
                  value={npCategoryId}
                  onChange={(e) => setNpCategoryId(e.target.value)}
                  className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
                >
                  <option value="">Uncategorized</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold">HSN Code {npEnableTax ? "" : "(Optional)"}</span>
                <input
                  disabled={!npEnableTax}
                  placeholder={npEnableTax ? "21069099" : "Skipped"}
                  value={npHsn}
                  onChange={(e) => setNpHsn(e.target.value)}
                  className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num disabled:opacity-50"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">GST % {npEnableTax ? "" : "(0%)"}</span>
                <input
                  type="number"
                  disabled={!npEnableTax}
                  value={npEnableTax ? npGst : "0"}
                  onChange={(e) => setNpGst(e.target.value)}
                  className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num disabled:opacity-50"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <label className="space-y-1">
                <span className="font-semibold">Short Tagline (optional)</span>
                <input placeholder="27g pure isolate per scoop" value={npTagline} onChange={(e) => setNpTagline(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Ingredients (optional)</span>
                <input placeholder="Whey Protein Isolate..." value={npIngredients} onChange={(e) => setNpIngredients(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Single Product Image URL (optional)</span>
                <input placeholder="https://..." value={npImg} onChange={(e) => setNpImg(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
              </label>
            </div>
            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                <input type="checkbox" checked={npEnableTax} onChange={(e) => setNpEnableTax(e.target.checked)} />
                <span>Apply GST / HSN Tax (optional)</span>
              </label>
              {npEnableTax && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={npTaxIncl} onChange={(e) => setNpTaxIncl(e.target.checked)} />
                  <span>Tax-Inclusive Selling Price</span>
                </label>
              )}
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={npFeatured} onChange={(e) => setNpFeatured(e.target.checked)} />
                <span>Feature on Homepage</span>
              </label>
            </div>
          </div>

          {/* Section 2: Variant & Pricing */}
          <div className="space-y-2 border-t border-[var(--gs-outline-variant)] pt-3">
            <p className="font-semibold uppercase tracking-wider text-[11px] text-[var(--gs-on-surface-variant)]">
              2. Variant, Barcode & Pricing (INR)
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
              <label className="space-y-1">
                <span className="font-semibold">SKU *</span>
                <input required placeholder="GS-ISO-2KG" value={npSku} onChange={(e) => setNpSku(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Variant / Flavour *</span>
                <input required placeholder="2 kg · Mocha" value={npVariant} onChange={(e) => setNpVariant(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Barcode (auto if blank)</span>
                <input placeholder="89012..." value={npBarcode} onChange={(e) => setNpBarcode(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">MRP (₹) *</span>
                <input required type="number" value={npMrp} onChange={(e) => setNpMrp(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Regular (₹) *</span>
                <input required type="number" value={npReg} onChange={(e) => setNpReg(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Member Rate (₹) *</span>
                <input required type="number" value={npMem} onChange={(e) => setNpMem(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Low Stock Alert</span>
                <input type="number" min="0" value={npLowThresh} onChange={(e) => setNpLowThresh(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
            </div>
          </div>

          {/* Section 3: Optional Initial Batch / Supplier Purchase */}
          <div className="space-y-2 border-t border-[var(--gs-outline-variant)] pt-3">
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input type="checkbox" checked={npAddStock} onChange={(e) => setNpAddStock(e.target.checked)} />
              <span>3. Also Receive Initial Opening Batch / Supplier Stock Now</span>
            </label>
            {npAddStock && (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 pt-1">
                <label className="space-y-1">
                  <span className="font-semibold">Supplier</span>
                  <select value={npSupplierId} onChange={(e) => setNpSupplierId(e.target.value)} className="w-full px-2 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Stock Location</span>
                  <select value={npLocId} onChange={(e) => setNpLocId(e.target.value)} className="w-full px-2 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Batch Number</span>
                  <input placeholder="B26-12A" value={npBatch} onChange={(e) => setNpBatch(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Initial Qty</span>
                  <input type="number" min="0" value={npInitQty} onChange={(e) => setNpInitQty(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Unit Cost (₹)</span>
                  <input type="number" min="0" value={npCostInr} onChange={(e) => setNpCostInr(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Expiry Date</span>
                  <input type="date" value={npExpiry} onChange={(e) => setNpExpiry(e.target.value)} className="w-full px-2 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Supplier Inv No.</span>
                  <input placeholder="Optional" value={npSupInv} onChange={(e) => setNpSupInv(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
                </label>
              </div>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowNewProd(false)} className="px-4 py-2 rounded border border-[var(--gs-outline-variant)] font-semibold">
              Cancel
            </button>
            <button
              type="button"
              onClick={async () => {
                setErr(null);
                setMsg(null);
                const ok = await runDuplicateCheck();
                if (ok) setMsg("Database check passed — no duplicate SKU, product name, or barcode found.");
              }}
              disabled={checkingDup}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded border border-[var(--gs-primary)] text-[var(--gs-primary)] font-semibold"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{checkingDup ? "Checking..." : "Cross-Check DB"}</span>
            </button>
            <button type="submit" disabled={checkingDup} className="px-5 py-2 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">
              Verify &amp; Save Product
            </button>
          </div>
        </form>
      )}

      {/* Alerts */}
      {data && data.alerts.length > 0 && (
        <div className="rounded-[8px] border border-[var(--gs-warning)] bg-[var(--gs-warning-container)] text-[var(--gs-on-warning-container)] p-4 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-bold">
            <AlertTriangle className="w-4 h-4" />
            <span>Active Inventory & Expiry Alerts ({data.alerts.length})</span>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {data.alerts.map((a, i) => (
              <span key={i} className="px-2 py-0.5 rounded bg-white/70 dark:bg-black/30 font-mono-num">
                {a.type}: {a.sku || a.batch_number} ({a.store_qty ?? a.quantity} units)
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Variants Stock Table */}
      <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
            <tr>
              <th className="p-3 font-semibold">SKU</th>
              <th className="p-3 font-semibold">Product / Variant</th>
              <th className="p-3 font-semibold text-right">Store Stock</th>
              <th className="p-3 font-semibold text-right">Warehouse Stock</th>
              <th className="p-3 font-semibold text-right">Regular</th>
              <th className="p-3 font-semibold text-right">Member</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--gs-outline-variant)]">
            {data?.variants.map((v) => (
              <tr key={v.variant_id}>
                <td className="p-3 font-mono-num">{v.sku}</td>
                <td className="p-3">
                  <span className="font-semibold">{v.product_name}</span> · {v.variant_name}
                </td>
                <td className="p-3 text-right font-mono-num font-bold">{v.store_qty}</td>
                <td className="p-3 text-right font-mono-num">{v.warehouse_qty}</td>
                <td className="p-3 text-right font-mono-num">{formatINR(v.regular_price_paise)}</td>
                <td className="p-3 text-right font-mono-num text-[var(--gs-secondary)] font-semibold">
                  {formatINR(v.member_price_paise)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Bidirectional Transfer & Audited Adjustment Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form
          onSubmit={handleTransfer}
          className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-display font-bold text-sm">
              <ArrowLeftRight className="w-4 h-4 text-[var(--gs-primary)]" />
              <span>Transfer Stock (Store ↔ Warehouse)</span>
            </div>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => {
                  setTrDirection("WH_TO_STORE");
                  setTrBatchId("");
                }}
                className={`px-2 py-1 rounded text-[11px] font-semibold border ${
                  trDirection === "WH_TO_STORE"
                    ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)] border-[var(--gs-primary)]"
                    : "border-[var(--gs-outline-variant)]"
                }`}
              >
                Warehouse → Store
              </button>
              <button
                type="button"
                onClick={() => {
                  setTrDirection("STORE_TO_WH");
                  setTrBatchId("");
                }}
                className={`px-2 py-1 rounded text-[11px] font-semibold border ${
                  trDirection === "STORE_TO_WH"
                    ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)] border-[var(--gs-primary)]"
                    : "border-[var(--gs-outline-variant)]"
                }`}
              >
                Store → Warehouse
              </button>
            </div>
          </div>

          <select
            value={selectedTransferBatch?.batch_id || ""}
            onChange={(e) => setTrBatchId(e.target.value)}
            className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
          >
            {transferableBatches.map((b) => (
              <option key={`${b.batch_id}-${b.location_id}`} value={b.batch_id}>
                {b.sku} · {b.product_name} · Batch {b.batch_number} ({b.quantity} avail) · Exp {formatDateShort(b.expiry_date)}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-3 gap-2">
            <input
              type="number"
              min="1"
              max={selectedTransferBatch?.quantity || 9999}
              value={trQty}
              onChange={(e) => setTrQty(e.target.value)}
              className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num"
            />
            <input
              type="text"
              value={trReason}
              onChange={(e) => setTrReason(e.target.value)}
              placeholder="Transfer note"
              className="col-span-2 px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
            />
          </div>
          <button
            type="submit"
            disabled={!selectedTransferBatch}
            className="px-4 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold disabled:opacity-50"
          >
            Execute Stock Transfer
          </button>
        </form>

        <form
          onSubmit={handleAdjust}
          className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-3 text-xs"
        >
          <h3 className="font-display font-bold text-sm">Audited Stock Adjustment</h3>
          <select
            value={adjKey}
            onChange={(e) => setAdjKey(e.target.value)}
            className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
          >
            {data?.batches.map((b) => (
              <option key={`${b.batch_id}-${b.location_id}`} value={`${b.batch_id}|${b.location_id}`}>
                [{b.location_type}] {b.sku} · {b.product_name} · Batch {b.batch_number} (Qty: {b.quantity})
              </option>
            ))}
          </select>
          <div className="grid grid-cols-3 gap-2">
            <input
              type="number"
              value={adjDelta}
              onChange={(e) => setAdjDelta(e.target.value)}
              placeholder="+/- Qty"
              className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num"
            />
            <input
              type="text"
              required
              minLength={3}
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Required audit reason (e.g. Damaged tub)"
              className="col-span-2 px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-[6px] border border-[var(--gs-primary)] text-[var(--gs-primary)] font-semibold"
          >
            Record Audited Adjustment
          </button>
        </form>
      </div>

      {/* Recent Stock Movements Audit Log */}
      {data && data.movements && data.movements.length > 0 && (
        <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] overflow-x-auto">
          <div className="p-3 border-b border-[var(--gs-outline-variant)] flex items-center gap-1.5 font-display font-bold text-sm">
            <ClipboardList className="w-4 h-4 text-[var(--gs-primary)]" />
            <span>Recent Stock Movements & Adjustments</span>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
              <tr>
                <th className="p-2.5">Timestamp</th>
                <th className="p-2.5">SKU / Product</th>
                <th className="p-2.5">Location</th>
                <th className="p-2.5">Type</th>
                <th className="p-2.5 text-right">Delta</th>
                <th className="p-2.5">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--gs-outline-variant)]">
              {data.movements.slice(0, 12).map((m) => (
                <tr key={m.id}>
                  <td className="p-2.5 font-mono-num text-[var(--gs-on-surface-variant)] whitespace-nowrap">
                    {formatDateTime(m.created_at)}
                  </td>
                  <td className="p-2.5">
                    <span className="font-mono-num font-semibold">{m.sku}</span> · {m.product_name}
                  </td>
                  <td className="p-2.5">{m.location_name}</td>
                  <td className="p-2.5 font-mono-num">{m.movement_type}</td>
                  <td className={`p-2.5 text-right font-mono-num font-bold ${m.quantity_delta >= 0 ? "text-[var(--gs-success)]" : "text-[var(--gs-secondary)]"}`}>
                    {m.quantity_delta >= 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                  </td>
                  <td className="p-2.5 text-[var(--gs-on-surface-variant)]">{m.note || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
