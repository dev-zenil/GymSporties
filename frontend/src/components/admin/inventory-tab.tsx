"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronUp, ClipboardList, Copy, Download, Edit3, FolderPlus, ImagePlus, PackagePlus, Plus, Search, ShieldCheck, Trash2, Upload, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatDateTime, formatINR } from "@/lib/format";
import { useStaffAuth } from "@/lib/use-staff-auth";

interface InventoryVariantItem {
  variant_id: string;
  product_id: string;
  sku: string;
  product_name: string;
  slug: string;
  brand_name: string | null;
  category_id: string | null;
  category_name: string | null;
  short_tagline: string | null;
  description: string | null;
  ingredients: string | null;
  hsn_code: string | null;
  gst_rate_bps: number;
  is_tax_inclusive: boolean;
  is_featured: boolean;
  image_url: string | null;
  is_active: boolean;
  variant_name: string;
  size_label: string | null;
  flavour_label: string | null;
  barcode: string | null;
  mrp_paise: number;
  regular_price_paise: number;
  member_price_paise: number;
  store_qty: number;
  warehouse_qty: number;
  low_stock_threshold: number;
  estimated_restock_date: string | null;
}

interface InventoryOverview {
  variants: InventoryVariantItem[];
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
  const { hasPerm } = useStaffAuth();
  const [data, setData] = useState<InventoryOverview | null>(null);
  const [locations, setLocations] = useState<Array<{ id: string; code: string; name: string; location_type: string }>>([]);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string; slug: string }>>([]);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [alertsMinimized, setAlertsMinimized] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showBulkEdit, setShowBulkEdit] = useState(false);
  const [bulkCatId, setBulkCatId] = useState("");
  const [bulkGst, setBulkGst] = useState("");
  const [bulkThresh, setBulkThresh] = useState("");
  const [editingItem, setEditingItem] = useState<{
    variant_id: string;
    name: string;
    slug: string;
    brand_name: string;
    category_id: string;
    short_tagline: string;
    description: string;
    ingredients: string;
    hsn_code: string;
    gst_pct: string;
    is_tax_inclusive: boolean;
    is_featured: boolean;
    image_url: string;
    is_active: boolean;
    variant_sku: string;
    variant_name: string;
    size_label: string;
    flavour_label: string;
    barcode: string;
    mrp_inr: string;
    reg_inr: string;
    mem_inr: string;
    low_stock_threshold: string;
    estimated_restock_date: string;
  } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const canManage = hasPerm("inventory.manage");
  const canImportExport = hasPerm("inventory.import_export");

  // Inventory search & filter state
  const [invSearch, setInvSearch] = useState("");
  const [invSearchField, setInvSearchField] = useState<
    "all" | "sku" | "name" | "brand" | "category" | "barcode" | "hsn" | "price" | "stock"
  >("all");
  const [invCategoryFilter, setInvCategoryFilter] = useState("ALL");
  const [invStockFilter, setInvStockFilter] = useState<"ALL" | "IN_STOCK" | "LOW" | "OUT">("ALL");

  // Bulk WebP Media Uploader state
  const [showBulkMedia, setShowBulkMedia] = useState(false);
  const [mediaUploading, setMediaUploading] = useState(false);
  const [mediaProvider, setMediaProvider] = useState<string | null>(null);
  const [uploadedMedia, setUploadedMedia] = useState<
    Array<{ filename: string; url: string; size_bytes: number }>
  >([]);
  const [mediaErrors, setMediaErrors] = useState<Array<{ filename: string; error: string }>>([]);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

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
  }, [npLocId, npSupplierId, npCategoryId]);

  useEffect(() => {
    queueMicrotask(() => {
      load().catch(() => {});
    });
  }, [load]);

  const buildProductSlug = () =>
    `${npName}-${npVariant}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

  const computeNextAutoSku = useCallback(() => {
    let maxNum = 1000;
    for (const v of data?.variants ?? []) {
      const m = /^GS-(\d+)$/i.exec(v.sku.trim());
      if (m) {
        maxNum = Math.max(maxNum, Number(m[1]));
      }
    }
    return `GS-${String(maxNum + 1).padStart(4, "0")}`;
  }, [data]);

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

  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState("");
  const [deletingCatId, setDeletingCatId] = useState<string | null>(null);

  const handleUpdateCategory = async (catId: string) => {
    if (!editingCatName.trim()) return;
    setMsg(null);
    setErr(null);
    try {
      const updated = await apiFetch<{ id: string; name: string; slug: string }>(
        `/api/inventory/categories/${catId}`,
        {
          method: "PATCH",
          body: JSON.stringify({ name: editingCatName.trim() }),
        }
      );
      setEditingCatId(null);
      setEditingCatName("");
      setMsg(`Category renamed to "${updated.name}" (synced to Store & POS).`);
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Failed to update category");
    }
  };

  const handleDeleteCategory = async (catId: string, catName: string) => {
    setMsg(null);
    setErr(null);
    try {
      await apiFetch(`/api/inventory/categories/${catId}`, { method: "DELETE" });
      setDeletingCatId(null);
      if (npCategoryId === catId) {
        setNpCategoryId("");
      }
      setMsg(`Category "${catName}" deleted.`);
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Failed to delete category");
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

  const filteredVariants = (data?.variants ?? []).filter((v) => {
    if (invCategoryFilter !== "ALL" && (v.category_id || "") !== invCategoryFilter) {
      return false;
    }
    if (invStockFilter === "IN_STOCK" && v.store_qty <= 0) return false;
    if (invStockFilter === "LOW" && (v.store_qty <= 0 || v.store_qty > v.low_stock_threshold)) return false;
    if (invStockFilter === "OUT" && v.store_qty > 0) return false;

    const q = invSearch.trim().toLowerCase();
    if (!q) return true;

    const priceValues = [
      String(v.mrp_paise / 100),
      String(v.regular_price_paise / 100),
      String(v.member_price_paise / 100),
    ].join(" ");

    switch (invSearchField) {
      case "sku":
        return v.sku.toLowerCase().includes(q);
      case "name":
        return `${v.product_name} ${v.variant_name} ${v.slug} ${v.size_label || ""} ${v.flavour_label || ""} ${v.short_tagline || ""}`
          .toLowerCase()
          .includes(q);
      case "brand":
        return (v.brand_name || "").toLowerCase().includes(q);
      case "category":
        return (v.category_name || "").toLowerCase().includes(q);
      case "barcode":
        return (v.barcode || "").toLowerCase().includes(q);
      case "hsn":
        return (v.hsn_code || "").toLowerCase().includes(q);
      case "price":
        return priceValues.includes(q);
      case "stock":
        return String(v.store_qty).includes(q);
      case "all":
      default: {
        const haystack = [
          v.sku,
          v.product_name,
          v.variant_name,
          v.slug,
          v.brand_name,
          v.category_name,
          v.size_label,
          v.flavour_label,
          v.barcode,
          v.hsn_code,
          v.short_tagline,
          v.description,
          v.ingredients,
          String(v.store_qty),
          priceValues,
          v.is_featured ? "best seller featured" : "",
          v.is_active ? "active" : "inactive",
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      }
    }
  });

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

  const handleBulkMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setMediaUploading(true);
    setMediaErrors([]);
    setErr(null);
    try {
      const fd = new FormData();
      Array.from(files).forEach((file) => fd.append("files", file));
      const res = await apiFetch<{
        provider: string;
        uploaded: Array<{ filename: string; url: string; size_bytes: number }>;
        errors: Array<{ filename: string; error: string }>;
      }>("/api/inventory/media/bulk-upload", {
        method: "POST",
        body: fd,
      });
      setMediaProvider(res.provider);
      setUploadedMedia((prev) => [...res.uploaded, ...prev]);
      setMediaErrors(res.errors || []);
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Bulk WebP upload failed");
    } finally {
      setMediaUploading(false);
      e.target.value = "";
    }
  };

  const copyMediaUrl = async (url: string) => {
    const fullUrl = url.startsWith("/") ? `${window.location.origin}${url}` : url;
    await navigator.clipboard.writeText(fullUrl);
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl((cur) => (cur === url ? null : cur)), 1600);
  };

  const copyAllMediaUrls = async () => {
    const lines = uploadedMedia.map((m) => {
      const fullUrl = m.url.startsWith("/") ? `${window.location.origin}${m.url}` : m.url;
      return `${m.filename}\t${fullUrl}`;
    });
    await navigator.clipboard.writeText(lines.join("\n"));
    setCopiedUrl("__ALL__");
    setTimeout(() => setCopiedUrl((cur) => (cur === "__ALL__" ? null : cur)), 1600);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold">Inventory, Batches & Transfers</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canImportExport && (
            <>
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
            </>
          )}
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => setShowBulkMedia((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border text-xs font-semibold ${
                  showBulkMedia
                    ? "border-[var(--gs-primary)] bg-[var(--gs-primary-container)] text-[var(--gs-on-primary-container)]"
                    : "border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)]"
                }`}
              >
                <ImagePlus className="w-3.5 h-3.5 text-[var(--gs-primary)]" />
                <span>Bulk WebP Upload</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setShowNewProd((v) => {
                    const next = !v;
                    if (next && !npSku.trim()) {
                      setNpSku(computeNextAutoSku());
                    }
                    return next;
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{showNewProd ? "Close Product Entry" : "New Product Entry"}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Bulk WebP CDN Uploader */}
      {showBulkMedia && (
        <div className="rounded-[8px] border border-[var(--gs-primary)] bg-[var(--gs-surface-lowest)] p-4 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gs-outline-variant)] pb-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 font-display font-bold text-sm text-[var(--gs-primary)]">
                <ImagePlus className="w-4 h-4" />
                <span>Bulk WebP Product Image Uploader</span>
                {mediaProvider && (
                  <span className="px-2 py-0.5 rounded-full bg-[var(--gs-surface-low)] border border-[var(--gs-outline-variant)] text-[10px] font-mono-num uppercase text-[var(--gs-on-surface)]">
                    {mediaProvider === "vercel_blob"
                      ? "Vercel Blob CDN"
                      : mediaProvider === "cloudinary"
                        ? "Cloudinary CDN"
                        : "Local Storage"}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--gs-on-surface-variant)]">
                Upload multiple .webp images at once (max 5 MB each), then copy links into your CSV/Excel{" "}
                <span className="font-mono-num">image_url</span> column.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {uploadedMedia.length > 0 && (
                <button
                  type="button"
                  onClick={() => void copyAllMediaUrls()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-semibold hover:border-[var(--gs-primary)]"
                >
                  {copiedUrl === "__ALL__" ? <Check className="w-3.5 h-3.5 text-[var(--gs-success)]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedUrl === "__ALL__" ? "Copied All!" : "Copy Filename + URLs"}</span>
                </button>
              )}
              <label className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{mediaUploading ? "Uploading..." : "Select WebP Files"}</span>
                <input
                  type="file"
                  multiple
                  accept=".webp,image/webp,.png,.jpg,.jpeg,.avif"
                  disabled={mediaUploading}
                  onChange={handleBulkMediaUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {mediaErrors.length > 0 && (
            <div className="p-2.5 rounded-[6px] border border-[var(--gs-error)] bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)] space-y-0.5">
              {mediaErrors.map((me, i) => (
                <p key={i}>
                  {me.filename}: {me.error}
                </p>
              ))}
            </div>
          )}

          {uploadedMedia.length > 0 && (
            <div className="max-h-72 overflow-y-auto divide-y divide-[var(--gs-outline-variant)] rounded-[6px] border border-[var(--gs-outline-variant)]">
              {uploadedMedia.map((item, idx) => (
                <div key={`${item.url}-${idx}`} className="p-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={item.url}
                      alt={item.filename}
                      className="h-10 w-10 rounded object-cover border border-[var(--gs-outline-variant)] shrink-0 bg-black"
                    />
                    <div className="min-w-0">
                      <p className="font-semibold truncate">
                        {item.filename}{" "}
                        <span className="font-mono-num text-[10px] text-[var(--gs-on-surface-variant)]">
                          ({Math.max(1, Math.round(item.size_bytes / 1024))} KB)
                        </span>
                      </p>
                      <p className="font-mono-num text-[11px] text-[var(--gs-on-surface-variant)] truncate">
                        {item.url}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyMediaUrl(item.url)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-semibold shrink-0 hover:border-[var(--gs-primary)]"
                  >
                    {copiedUrl === item.url ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--gs-success)]" />
                        <span className="text-[var(--gs-success)]">Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[var(--gs-primary)]" />
                        <span>Copy URL</span>
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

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
            <div
              key={cat.id}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--gs-surface-low)] border border-[var(--gs-outline-variant)] font-semibold"
            >
              {editingCatId === cat.id ? (
                <>
                  <input
                    type="text"
                    value={editingCatName}
                    onChange={(e) => setEditingCatName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleUpdateCategory(cat.id);
                      } else if (e.key === "Escape") {
                        setEditingCatId(null);
                      }
                    }}
                    className="w-28 px-1.5 py-0.5 rounded bg-[var(--gs-surface-lowest)] border border-[var(--gs-primary)] text-xs focus:outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    aria-label={`Save ${cat.name}`}
                    onClick={() => void handleUpdateCategory(cat.id)}
                    className="text-[var(--gs-success)] hover:opacity-80"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Cancel edit"
                    onClick={() => setEditingCatId(null)}
                    className="text-[var(--gs-on-surface-variant)] hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : deletingCatId === cat.id ? (
                <>
                  <span className="text-[var(--gs-error)]">Delete {cat.name}?</span>
                  <button
                    type="button"
                    onClick={() => void handleDeleteCategory(cat.id, cat.name)}
                    className="px-1.5 py-0.5 rounded bg-[var(--gs-error)] text-white text-[10px] font-bold"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingCatId(null)}
                    className="text-[var(--gs-on-surface-variant)] hover:text-white text-[10px]"
                  >
                    No
                  </button>
                </>
              ) : (
                <>
                  <span>{cat.name}</span>
                  <button
                    type="button"
                    aria-label={`Edit ${cat.name}`}
                    onClick={() => {
                      setDeletingCatId(null);
                      setEditingCatId(cat.id);
                      setEditingCatName(cat.name);
                    }}
                    className="text-[var(--gs-on-surface-variant)] hover:text-[var(--gs-primary)] transition-colors"
                  >
                    <Edit3 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${cat.name}`}
                    onClick={() => {
                      setEditingCatId(null);
                      setDeletingCatId(cat.id);
                    }}
                    className="text-[var(--gs-on-surface-variant)] hover:text-[var(--gs-error)] transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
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
              <button
                type="button"
                onClick={() => setNpFeatured((f) => !f)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                  npFeatured
                    ? "bg-[#FFB70F] text-black border-[#FFB70F]"
                    : "bg-[#1C1B1B] text-[#ADABAA] border-[#313030] hover:text-white"
                }`}
              >
                {npFeatured ? "★ Best Seller on Storefront" : "☆ Mark as Best Seller"}
              </button>
            </div>
          </div>

          {/* Section 2: Variant & Pricing */}
          <div className="space-y-2 border-t border-[var(--gs-outline-variant)] pt-3">
            <p className="font-semibold uppercase tracking-wider text-[11px] text-[var(--gs-on-surface-variant)]">
              2. Variant, Barcode & Pricing (INR)
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
              <label className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold">SKU (Auto) *</span>
                  <button
                    type="button"
                    onClick={() => setNpSku(computeNextAutoSku())}
                    className="text-[10px] font-bold text-[var(--gs-primary)] hover:underline"
                  >
                    Auto
                  </button>
                </div>
                <input
                  required
                  placeholder="GS-1001"
                  value={npSku}
                  onChange={(e) => setNpSku(e.target.value.toUpperCase())}
                  className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num"
                />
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

      {/* Minimizable Alerts */}
      {data && data.alerts.length > 0 && (
        <div className="rounded-[8px] border border-[var(--gs-warning)] bg-[var(--gs-warning-container)] text-[var(--gs-on-warning-container)] p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Active Inventory &amp; Expiry Alerts ({data.alerts.length})</span>
            </div>
            <button
              type="button"
              onClick={() => setAlertsMinimized((m) => !m)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/60 dark:bg-black/30 text-[11px] font-semibold"
            >
              {alertsMinimized ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              <span>{alertsMinimized ? "Expand" : "Minimize"}</span>
            </button>
          </div>
          {!alertsMinimized && (
            <div className="flex flex-wrap gap-2 text-xs max-h-32 overflow-y-auto">
              {data.alerts.map((a, i) => (
                <span key={i} className="px-2 py-0.5 rounded bg-white/70 dark:bg-black/30 font-mono-num">
                  {a.type}: {a.sku || a.batch_number} ({a.store_qty ?? a.quantity} units)
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Bulk Action Bar */}
      {canManage && selectedIds.length > 0 && (
        <div className="rounded-[8px] border border-[var(--gs-primary)] bg-[var(--gs-surface-low)] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold">{selectedIds.length} product(s) selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowBulkEdit(true)}
              className="px-3 py-1.5 rounded-[6px] border border-[var(--gs-primary)] text-[var(--gs-primary)] font-semibold"
            >
              Bulk Edit
            </button>
            <button
              type="button"
              onClick={async () => {
                setMsg(null);
                setErr(null);
                try {
                  await apiFetch("/api/inventory/bulk-action", {
                    method: "POST",
                    body: JSON.stringify({ variant_ids: selectedIds, action: "ACTIVATE" }),
                  });
                  setMsg(`Activated ${selectedIds.length} product(s).`);
                  setSelectedIds([]);
                  await load();
                } catch (e2: unknown) {
                  setErr(e2 instanceof Error ? e2.message : "Bulk activate failed");
                }
              }}
              className="px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] font-semibold"
            >
              Activate
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!window.confirm(`Remove/archive ${selectedIds.length} selected product(s)? Items with sales history will be archived.`)) return;
                setMsg(null);
                setErr(null);
                try {
                  const res = await apiFetch<{ deleted: number; archived: number }>("/api/inventory/bulk-action", {
                    method: "POST",
                    body: JSON.stringify({ variant_ids: selectedIds, action: "DELETE" }),
                  });
                  setMsg(`Bulk remove complete (${res.deleted} deleted, ${res.archived} archived).`);
                  setSelectedIds([]);
                  await load();
                } catch (e2: unknown) {
                  setErr(e2 instanceof Error ? e2.message : "Bulk remove failed");
                }
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[6px] border border-[var(--gs-error)] text-[var(--gs-error)] font-semibold"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Bulk Remove</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-2 py-1 text-[var(--gs-on-surface-variant)]"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Search & Filter Inventory Products by Every Field */}
      <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-3 flex flex-wrap items-center gap-2 text-xs">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--gs-on-surface-variant)]" />
          <input
            type="text"
            value={invSearch}
            onChange={(e) => setInvSearch(e.target.value)}
            placeholder="Search by SKU, product, brand, category, barcode, HSN, flavour, price, stock..."
            className="w-full pl-8 pr-7 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-xs focus:outline-none focus:border-[var(--gs-primary)]"
          />
          {invSearch && (
            <button
              type="button"
              aria-label="Clear inventory search"
              onClick={() => setInvSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--gs-on-surface-variant)] hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <select
          aria-label="Search field"
          value={invSearchField}
          onChange={(e) => setInvSearchField(e.target.value as typeof invSearchField)}
          className="px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-xs"
        >
          <option value="all">Field: All Fields</option>
          <option value="sku">Field: SKU</option>
          <option value="name">Field: Product / Variant / Flavour</option>
          <option value="brand">Field: Brand</option>
          <option value="category">Field: Category</option>
          <option value="barcode">Field: Barcode</option>
          <option value="hsn">Field: HSN Code</option>
          <option value="price">Field: Price (MRP / Reg / Mem)</option>
          <option value="stock">Field: Store Stock Qty</option>
        </select>
        <select
          aria-label="Filter by category"
          value={invCategoryFilter}
          onChange={(e) => setInvCategoryFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-xs"
        >
          <option value="ALL">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by stock status"
          value={invStockFilter}
          onChange={(e) => setInvStockFilter(e.target.value as typeof invStockFilter)}
          className="px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-xs"
        >
          <option value="ALL">All Stock</option>
          <option value="IN_STOCK">In Stock (&gt; 0)</option>
          <option value="LOW">Low Stock</option>
          <option value="OUT">Out of Stock (0)</option>
        </select>
        <span className="font-mono-num text-[11px] text-[var(--gs-on-surface-variant)] ml-auto">
          {filteredVariants.length} / {data?.variants.length ?? 0}
        </span>
      </div>

      {/* Variants Stock Table (Scrollable) */}
      <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] max-h-96 overflow-y-auto overflow-x-auto">
        <table className="w-full min-w-[700px] text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
            <tr>
              {canManage && (
                <th className="p-3 w-8">
                  <input
                    type="checkbox"
                    checked={Boolean(filteredVariants.length > 0 && filteredVariants.every((v) => selectedIds.includes(v.variant_id)))}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? filteredVariants.map((v) => v.variant_id) : [])
                    }
                  />
                </th>
              )}
              <th className="p-3 font-semibold">SKU</th>
              <th className="p-3 font-semibold">Product / Variant</th>
              <th className="p-3 font-semibold text-right">Store Stock</th>
              <th className="p-3 font-semibold text-right">Regular</th>
              <th className="p-3 font-semibold text-right">Member</th>
              {canManage && <th className="p-3 font-semibold text-right">Edit</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--gs-outline-variant)]">
            {filteredVariants.map((v) => (
              <tr key={v.variant_id} className={!v.is_active ? "opacity-60" : ""}>
                {canManage && (
                  <td className="p-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(v.variant_id)}
                      onChange={(e) =>
                        setSelectedIds((prev) =>
                          e.target.checked ? [...prev, v.variant_id] : prev.filter((id) => id !== v.variant_id)
                        )
                      }
                    />
                  </td>
                )}
                <td className="p-3 font-mono-num">{v.sku}</td>
                <td className="p-3">
                  <span className="font-semibold">{v.product_name}</span> · {v.variant_name}
                  {!v.is_active && (
                    <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)]">
                      Inactive
                    </span>
                  )}
                </td>
                <td className="p-3 text-right font-mono-num font-bold">{v.store_qty}</td>
                <td className="p-3 text-right font-mono-num">{formatINR(v.regular_price_paise)}</td>
                <td className="p-3 text-right font-mono-num text-[var(--gs-secondary)] font-semibold">
                  {formatINR(v.member_price_paise)}
                </td>
                {canManage && (
                  <td className="p-3 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingItem({
                          variant_id: v.variant_id,
                          name: v.product_name,
                          slug: v.slug || "",
                          brand_name: v.brand_name || "",
                          category_id: v.category_id || "",
                          short_tagline: v.short_tagline || "",
                          description: v.description || "",
                          ingredients: v.ingredients || "",
                          hsn_code: v.hsn_code || "",
                          gst_pct: (v.gst_rate_bps / 100).toString(),
                          is_tax_inclusive: v.is_tax_inclusive,
                          is_featured: v.is_featured,
                          image_url: v.image_url || "",
                          is_active: v.is_active,
                          variant_sku: v.sku,
                          variant_name: v.variant_name,
                          size_label: v.size_label || "",
                          flavour_label: v.flavour_label || "",
                          barcode: v.barcode || "",
                          mrp_inr: (v.mrp_paise / 100).toString(),
                          reg_inr: (v.regular_price_paise / 100).toString(),
                          mem_inr: (v.member_price_paise / 100).toString(),
                          low_stock_threshold: String(v.low_stock_threshold),
                          estimated_restock_date: v.estimated_restock_date || "",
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
            ))}
          </tbody>
        </table>
      </div>

      {/* Full Product & Variant Edit Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setMsg(null);
              setErr(null);
              try {
                await apiFetch(`/api/inventory/variants/${editingItem.variant_id}`, {
                  method: "PATCH",
                  body: JSON.stringify({
                    name: editingItem.name,
                    slug: editingItem.slug,
                    brand_name: editingItem.brand_name,
                    category_id: editingItem.category_id || null,
                    short_tagline: editingItem.short_tagline,
                    description: editingItem.description,
                    ingredients: editingItem.ingredients,
                    hsn_code: editingItem.hsn_code,
                    gst_rate_bps: Math.round(Number(editingItem.gst_pct || 0) * 100),
                    is_tax_inclusive: editingItem.is_tax_inclusive,
                    is_featured: editingItem.is_featured,
                    image_url: editingItem.image_url,
                    is_active: editingItem.is_active,
                    variant_sku: editingItem.variant_sku,
                    variant_name: editingItem.variant_name,
                    size_label: editingItem.size_label,
                    flavour_label: editingItem.flavour_label,
                    barcode: editingItem.barcode,
                    mrp_paise: Math.round(Number(editingItem.mrp_inr) * 100),
                    regular_price_paise: Math.round(Number(editingItem.reg_inr) * 100),
                    member_price_paise: Math.round(Number(editingItem.mem_inr) * 100),
                    low_stock_threshold: Number(editingItem.low_stock_threshold || 5),
                    estimated_restock_date: editingItem.estimated_restock_date || null,
                  }),
                });
                setMsg(`Updated "${editingItem.name} (${editingItem.variant_sku})".`);
                setEditingItem(null);
                await load();
              } catch (e2: unknown) {
                setErr(e2 instanceof Error ? e2.message : "Product update failed");
              }
            }}
            className="w-full max-w-2xl rounded-[8px] border border-[var(--gs-outline)] bg-[var(--gs-surface-lowest)] p-5 space-y-4 text-xs max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-[var(--gs-outline-variant)] pb-2">
              <h3 className="font-display font-bold text-base">Edit Full Product &amp; Variant</h3>
              <button type="button" onClick={() => setEditingItem(null)} className="font-semibold text-[var(--gs-on-surface-variant)]">
                Close
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold">Product Name *</span>
                <input required value={editingItem.name} onChange={(e) => setEditingItem({ ...editingItem, name: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Brand</span>
                <input value={editingItem.brand_name} onChange={(e) => setEditingItem({ ...editingItem, brand_name: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Category</span>
                <select value={editingItem.category_id} onChange={(e) => setEditingItem({ ...editingItem, category_id: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
                  <option value="">Uncategorized</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold">SKU *</span>
                <input required value={editingItem.variant_sku} onChange={(e) => setEditingItem({ ...editingItem, variant_sku: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Variant Name *</span>
                <input required value={editingItem.variant_name} onChange={(e) => setEditingItem({ ...editingItem, variant_name: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">MRP (₹)</span>
                <input type="number" step="0.01" value={editingItem.mrp_inr} onChange={(e) => setEditingItem({ ...editingItem, mrp_inr: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Regular Price (₹)</span>
                <input type="number" step="0.01" value={editingItem.reg_inr} onChange={(e) => setEditingItem({ ...editingItem, reg_inr: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Member Price (₹)</span>
                <input type="number" step="0.01" value={editingItem.mem_inr} onChange={(e) => setEditingItem({ ...editingItem, mem_inr: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">HSN Code</span>
                <input value={editingItem.hsn_code} onChange={(e) => setEditingItem({ ...editingItem, hsn_code: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">GST %</span>
                <input type="number" step="0.01" value={editingItem.gst_pct} onChange={(e) => setEditingItem({ ...editingItem, gst_pct: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Low Stock Alert</span>
                <input type="number" min="0" value={editingItem.low_stock_threshold} onChange={(e) => setEditingItem({ ...editingItem, low_stock_threshold: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Barcode</span>
                <input value={editingItem.barcode} onChange={(e) => setEditingItem({ ...editingItem, barcode: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold">Image URL</span>
                <input value={editingItem.image_url} onChange={(e) => setEditingItem({ ...editingItem, image_url: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
              </label>
              <label className="space-y-1 sm:col-span-3">
                <span className="font-semibold">Short Tagline</span>
                <input value={editingItem.short_tagline} onChange={(e) => setEditingItem({ ...editingItem, short_tagline: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
              </label>
              <label className="space-y-1 sm:col-span-3">
                <span className="font-semibold">Description</span>
                <textarea rows={2} value={editingItem.description} onChange={(e) => setEditingItem({ ...editingItem, description: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
              </label>
              <label className="space-y-1 sm:col-span-3">
                <span className="font-semibold">Ingredients</span>
                <textarea rows={2} value={editingItem.ingredients} onChange={(e) => setEditingItem({ ...editingItem, ingredients: e.target.value })} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
              </label>
            </div>
            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={editingItem.is_active} onChange={(e) => setEditingItem({ ...editingItem, is_active: e.target.checked })} />
                <span>Product Active</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={editingItem.is_tax_inclusive} onChange={(e) => setEditingItem({ ...editingItem, is_tax_inclusive: e.target.checked })} />
                <span>Tax Inclusive</span>
              </label>
              <button
                type="button"
                onClick={() => setEditingItem({ ...editingItem, is_featured: !editingItem.is_featured })}
                className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                  editingItem.is_featured
                    ? "bg-[#FFB70F] text-black border-[#FFB70F]"
                    : "bg-[#1C1B1B] text-[#ADABAA] border-[#313030] hover:text-white"
                }`}
              >
                {editingItem.is_featured ? "★ Best Seller on Storefront" : "☆ Mark as Best Seller"}
              </button>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingItem(null)} className="px-4 py-2 rounded border border-[var(--gs-outline-variant)] font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">Save Full Product</button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Edit Modal */}
      {showBulkEdit && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setMsg(null);
              setErr(null);
              try {
                await apiFetch("/api/inventory/bulk-action", {
                  method: "POST",
                  body: JSON.stringify({
                    variant_ids: selectedIds,
                    action: "UPDATE",
                    category_id: bulkCatId || null,
                    gst_rate_bps: bulkGst !== "" ? Math.round(Number(bulkGst) * 100) : null,
                    low_stock_threshold: bulkThresh !== "" ? Number(bulkThresh) : null,
                  }),
                });
                setMsg(`Bulk updated ${selectedIds.length} product(s).`);
                setShowBulkEdit(false);
                setSelectedIds([]);
                setBulkCatId("");
                setBulkGst("");
                setBulkThresh("");
                await load();
              } catch (e2: unknown) {
                setErr(e2 instanceof Error ? e2.message : "Bulk edit failed");
              }
            }}
            className="w-full max-w-md rounded-[8px] border border-[var(--gs-outline)] bg-[var(--gs-surface-lowest)] p-5 space-y-3 text-xs"
          >
            <h3 className="font-display font-bold text-base">Bulk Edit ({selectedIds.length} selected)</h3>
            <label className="block space-y-1">
              <span className="font-semibold">Set Category (leave blank to keep)</span>
              <select value={bulkCatId} onChange={(e) => setBulkCatId(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
                <option value="">Keep existing</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Set GST % (leave blank to keep)</span>
              <input type="number" step="0.01" placeholder="e.g. 18 or 0" value={bulkGst} onChange={(e) => setBulkGst(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Set Low-Stock Threshold (leave blank to keep)</span>
              <input type="number" min="0" placeholder="e.g. 5" value={bulkThresh} onChange={(e) => setBulkThresh(e.target.value)} className="w-full px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowBulkEdit(false)} className="px-3 py-2 rounded border border-[var(--gs-outline-variant)] font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">Apply Bulk Update</button>
            </div>
          </form>
        </div>
      )}

      {/* Recent Stock Movements Audit Log (Scrollable) */}
      {data && data.movements && data.movements.length > 0 && (
        <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] max-h-80 overflow-y-auto overflow-x-auto">
          <div className="sticky top-0 z-10 p-3 border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] flex items-center gap-1.5 font-display font-bold text-sm">
            <ClipboardList className="w-4 h-4 text-[var(--gs-primary)]" />
            <span>Recent Stock Movements &amp; Adjustments</span>
          </div>
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="sticky top-11 z-10 border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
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
