"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Search, Star } from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/format";

interface BestSellerProduct {
  id: string;
  name: string;
  category_id: string | null;
  category_name: string;
  brand_name: string | null;
  is_featured: boolean;
  skus: string[];
  regular_price_paise: number;
}

export default function AdminBestSellersPage() {
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [products, setProducts] = useState<BestSellerProduct[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch<{
      categories: Array<{ id: string; name: string }>;
      products: BestSellerProduct[];
    }>("/api/inventory/best-sellers");
    setCategories(res.categories);
    setProducts(res.products);
    setSelectedIds(new Set(res.products.filter((p) => p.is_featured).map((p) => p.id)));
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      load().catch(() => {});
    });
  }, [load]);

  const toggleProduct = (id: string) => {
    setMsg(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await apiFetch<{ ok: boolean; featured_count: number }>("/api/inventory/best-sellers", {
        method: "PUT",
        body: JSON.stringify({ product_ids: Array.from(selectedIds) }),
      });
      setMsg(`Saved ${res.featured_count} Best Seller product(s) for the Storefront.`);
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Failed to save Best Sellers");
    } finally {
      setSaving(false);
    }
  };

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = products.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.brand_name || "").toLowerCase().includes(q) ||
        p.skus.some((s) => s.toLowerCase().includes(q))
    );

    const groups: Array<{ key: string; name: string; items: BestSellerProduct[] }> = [];
    for (const c of categories) {
      const items = filtered.filter((p) => p.category_id === c.id);
      if (items.length > 0) {
        groups.push({ key: c.id, name: c.name, items });
      }
    }
    const uncat = filtered.filter((p) => !p.category_id || !categories.some((c) => c.id === p.category_id));
    if (uncat.length > 0) {
      groups.push({ key: "uncategorized", name: "Other / Uncategorized", items: uncat });
    }
    return groups;
  }, [categories, products, search]);

  return (
    <AdminShell title="Best Sellers">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Storefront Best Sellers by Category</h2>
            <p className="text-xs text-[#ADABAA]">
              Select which products from your inventory appear in the Homepage Best Sellers section for each category.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="px-3 py-1.5 rounded-full border border-[#313030] bg-[#121212] font-mono-num text-xs font-semibold text-[#FFB70F]">
              {selectedIds.size} Selected
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 h-9 px-5 rounded-full bg-[#FFB70F] text-black text-xs font-bold hover:bg-[#E09F00] transition-colors disabled:opacity-60"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? "Saving..." : "Save Best Sellers"}</span>
            </button>
          </div>
        </div>

        <div className="relative max-w-md">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#ADABAA]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter inventory by product, brand, or SKU..."
            className="w-full h-10 pl-10 pr-4 rounded-full border border-[#313030] bg-[#121212] text-xs text-white placeholder:text-[#ADABAA] focus:outline-none focus:border-[#FFB70F]"
          />
        </div>

        {msg && (
          <div className="p-3 rounded-[12px] border border-[#2DD881]/40 bg-[#2DD881]/10 text-[#2DD881] text-xs font-semibold">
            {msg}
          </div>
        )}
        {err && (
          <div className="p-3 rounded-[12px] border border-[#FF5449]/40 bg-[#FF5449]/10 text-[#FF5449] text-xs font-semibold">
            {err}
          </div>
        )}

        <div className="space-y-4">
          {grouped.length === 0 ? (
            <div className="rounded-[16px] border border-[#313030] bg-[#121212] p-8 text-center text-xs text-[#ADABAA]">
              No matching inventory products found.
            </div>
          ) : (
            grouped.map((grp) => {
              const selectedInGroup = grp.items.filter((i) => selectedIds.has(i.id)).length;
              return (
                <div
                  key={grp.key}
                  className="rounded-[16px] border border-[#313030] bg-[#121212] p-5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-bold text-white">{grp.name}</h3>
                    <span className="font-mono-num text-[11px] font-semibold text-[#FFB70F]">
                      {selectedInGroup} / {grp.items.length} Best Sellers
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-80 overflow-y-auto pr-1">
                    {grp.items.map((p) => {
                      const active = selectedIds.has(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => toggleProduct(p.id)}
                          className={`text-left rounded-[12px] border p-3.5 flex items-center justify-between gap-3 transition-colors ${
                            active
                              ? "border-[#FFB70F] bg-[#271900]/50"
                              : "border-[#313030] bg-[#1C1B1B] hover:border-[#ADABAA]/50"
                          }`}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-semibold text-xs text-white truncate">{p.name}</p>
                            <p className="text-[11px] text-[#ADABAA] truncate">
                              {p.brand_name || "GymSporties"} ·{" "}
                              <span className="font-mono-num">{p.skus.join(", ")}</span>
                            </p>
                            <p className="font-mono-num text-xs font-bold text-[#FFB70F]">
                              {formatINR(p.regular_price_paise)}
                            </p>
                          </div>
                          <span
                            className={`h-8 px-2.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 shrink-0 ${
                              active
                                ? "bg-[#FFB70F] text-black"
                                : "border border-[#313030] bg-[#121212] text-[#ADABAA]"
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${active ? "fill-black" : ""}`} />
                            <span>{active ? "Best Seller" : "Select"}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </AdminShell>
  );
}
