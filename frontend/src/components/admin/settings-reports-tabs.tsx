"use client";

import { useCallback, useEffect, useState } from "react";
import { Boxes, Database, Download, Edit3, FileSpreadsheet, Filter, Plus, ScrollText, Shield, UserPlus, Users } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useStaffAuth } from "@/lib/use-staff-auth";

export function ReportsTab() {
  const { hasPerm } = useStaffAuth();
  const [events, setEvents] = useState<
    Array<{
      id: string;
      actor_type: string;
      actor_username?: string | null;
      actor_name?: string | null;
      action: string;
      entity_type: string;
      reason: string | null;
      created_at: string;
    }>
  >([]);
  const [exportErr, setExportErr] = useState<string | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  // Sales Export Filters
  const [salesStart, setSalesStart] = useState("");
  const [salesEnd, setSalesEnd] = useState("");
  const [salesStatus, setSalesStatus] = useState("ALL");
  const [salesType, setSalesType] = useState("ALL");
  const [salesPayStatus, setSalesPayStatus] = useState("ALL");

  // Stock Export Filters
  const [stockLoc, setStockLoc] = useState("ALL");
  const [stockStatus, setStockStatus] = useState("ALL");
  const [stockExpiryDays, setStockExpiryDays] = useState("0");

  // Customers Export Filters
  const [custMemStatus, setCustMemStatus] = useState("ALL");
  const [custDueStatus, setCustDueStatus] = useState("ALL");
  const [custSearch, setCustSearch] = useState("");

  useEffect(() => {
    apiFetch<{ events: typeof events }>("/api/admin/audit-logs")
      .then((r) => setEvents(r.events))
      .catch(() => {});
  }, []);

  const handleDownload = async (url: string, filename: string, key: string) => {
    setExportErr(null);
    setDownloadingKey(key);
    try {
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) {
        let detail = `Export failed (${res.status})`;
        try {
          const j = (await res.json()) as { detail?: string };
          if (j.detail) detail = j.detail;
        } catch {
          // ignore
        }
        throw new Error(detail);
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch (e: unknown) {
      setExportErr(e instanceof Error ? e.message : "Could not export report");
    } finally {
      setDownloadingKey(null);
    }
  };

  const buildSalesUrl = (fmt: "csv" | "xlsx" | "pdf") => {
    const params = new URLSearchParams({ fmt });
    if (salesStart) params.set("start_date", salesStart);
    if (salesEnd) params.set("end_date", salesEnd);
    if (salesStatus !== "ALL") params.set("status", salesStatus);
    if (salesType !== "ALL") params.set("invoice_type", salesType);
    if (salesPayStatus !== "ALL") params.set("payment_status", salesPayStatus);
    return `/api/admin/exports/sales?${params.toString()}`;
  };

  const buildStockUrl = (fmt: "csv" | "xlsx" | "pdf") => {
    const params = new URLSearchParams({ fmt });
    if (stockLoc !== "ALL") params.set("location_type", stockLoc);
    if (stockStatus !== "ALL") params.set("stock_status", stockStatus);
    if (Number(stockExpiryDays) > 0) params.set("expiring_within_days", stockExpiryDays);
    return `/api/admin/exports/stock?${params.toString()}`;
  };

  const buildCustomersUrl = (fmt: "csv" | "xlsx" | "pdf") => {
    const params = new URLSearchParams({ fmt });
    if (custMemStatus !== "ALL") params.set("membership_status", custMemStatus);
    if (custDueStatus !== "ALL") params.set("due_status", custDueStatus);
    if (custSearch.trim()) params.set("search", custSearch.trim());
    return `/api/admin/exports/customers?${params.toString()}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] shrink-0">
          <ScrollText className="w-5 h-5" />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold">Logs, Sales Reports, Stock &amp; Customer Reports</h2>
        </div>
      </div>

      {exportErr && (
        <div className="p-3 rounded-[6px] bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)] text-xs font-semibold">
          {exportErr}
        </div>
      )}

      {/* Report Export Cards with Filters */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="min-w-0 rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display font-bold text-sm">
              <FileSpreadsheet className="w-4 h-4 text-[var(--gs-primary)]" />
              <span>Sales &amp; Invoice Reports</span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--gs-on-surface-variant)]">
              <Filter className="w-3 h-3" /> Filters
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="text-[11px] font-semibold">From Date</span>
              <input
                type="date"
                value={salesStart}
                onChange={(e) => setSalesStart(e.target.value)}
                className="w-full px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-semibold">To Date</span>
              <input
                type="date"
                value={salesEnd}
                onChange={(e) => setSalesEnd(e.target.value)}
                className="w-full px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-semibold">Invoice Type</span>
              <select
                value={salesType}
                onChange={(e) => setSalesType(e.target.value)}
                className="w-full px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
              >
                <option value="ALL">All Types</option>
                <option value="SALE">Product Sale</option>
                <option value="MEMBERSHIP">Membership</option>
                <option value="EXCHANGE">Exchange</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-semibold">Status</span>
              <select
                value={salesStatus}
                onChange={(e) => setSalesStatus(e.target.value)}
                className="w-full px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
              >
                <option value="ALL">All Statuses</option>
                <option value="COMPLETED">Completed</option>
                <option value="VOIDED">Voided</option>
              </select>
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-[11px] font-semibold">Payment Filter</span>
              <select
                value={salesPayStatus}
                onChange={(e) => setSalesPayStatus(e.target.value)}
                className="w-full px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
              >
                <option value="ALL">All Invoices (Paid &amp; Credit Due)</option>
                <option value="PAID">Settled (No Credit Due)</option>
                <option value="CREDIT_DUE">Has Credit Due</option>
              </select>
            </label>
          </div>
          {hasPerm("reports.export") ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {(["csv", "xlsx", "pdf"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  disabled={downloadingKey === `sales-${fmt}`}
                  onClick={() => void handleDownload(buildSalesUrl(fmt), `sales-report.${fmt}`, `sales-${fmt}`)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-xs font-semibold uppercase hover:bg-[var(--gs-surface-container)] disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Sales {fmt}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-[var(--gs-on-surface-variant)]">Export restricted (`reports.export` required).</p>
          )}
        </div>

        <div className="min-w-0 rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display font-bold text-sm">
              <Boxes className="w-4 h-4 text-[var(--gs-primary)]" />
              <span>Stock, Batch &amp; Expiry Reports</span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--gs-on-surface-variant)]">
              <Filter className="w-3 h-3" /> Filters
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="text-[11px] font-semibold">Location</span>
              <select
                value={stockLoc}
                onChange={(e) => setStockLoc(e.target.value)}
                className="w-full px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
              >
                <option value="ALL">All Store Stock</option>
                <option value="STORE">Store Floor</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-semibold">Stock Level</span>
              <select
                value={stockStatus}
                onChange={(e) => setStockStatus(e.target.value)}
                className="w-full px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
              >
                <option value="ALL">All Batches</option>
                <option value="IN_STOCK">In Stock Only</option>
                <option value="LOW_STOCK">Low Stock Alerts</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-semibold">Expiry Window</span>
              <select
                value={stockExpiryDays}
                onChange={(e) => setStockExpiryDays(e.target.value)}
                className="w-full px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
              >
                <option value="0">All Expiry Dates</option>
                <option value="30">Expiring in 30 Days</option>
                <option value="60">Expiring in 60 Days</option>
                <option value="90">Expiring in 90 Days</option>
              </select>
            </label>
          </div>
          <p className="text-[11px] text-[var(--gs-on-surface-variant)]">
            Store batch quantities, purchase costs, and FEFO expiry schedules.
          </p>
          {hasPerm("reports.export") ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {(["csv", "xlsx", "pdf"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  disabled={downloadingKey === `stock-${fmt}`}
                  onClick={() => void handleDownload(buildStockUrl(fmt), `stock-report.${fmt}`, `stock-${fmt}`)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-xs font-semibold uppercase hover:bg-[var(--gs-surface-container)] disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Stock {fmt}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-[var(--gs-on-surface-variant)]">Export restricted (`reports.export` required).</p>
          )}
        </div>

        {/* Customers & Credit Report Card */}
        <div className="min-w-0 lg:col-span-2 rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display font-bold text-sm">
              <Users className="w-4 h-4 text-[var(--gs-primary)]" />
              <span>Customers, Memberships &amp; Credit Dues Report</span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--gs-on-surface-variant)]">
              <Filter className="w-3 h-3" /> Filters
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="text-[11px] font-semibold">Membership</span>
              <select
                value={custMemStatus}
                onChange={(e) => setCustMemStatus(e.target.value)}
                className="w-full px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
              >
                <option value="ALL">All Customers</option>
                <option value="ACTIVE">Active Members Only</option>
                <option value="NONE">Non-Members Only</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-semibold">Credit Dues</span>
              <select
                value={custDueStatus}
                onChange={(e) => setCustDueStatus(e.target.value)}
                className="w-full px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
              >
                <option value="ALL">All Balances</option>
                <option value="HAS_DUE">Outstanding Credit Due Only</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-semibold">Search Name / Mobile</span>
              <input
                type="text"
                placeholder="e.g. Arjun or 98765..."
                value={custSearch}
                onChange={(e) => setCustSearch(e.target.value)}
                className="w-full px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
              />
            </label>
          </div>
          {hasPerm("customers.import_export") ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {(["csv", "xlsx", "pdf"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  disabled={downloadingKey === `customers-${fmt}`}
                  onClick={() =>
                    void handleDownload(buildCustomersUrl(fmt), `customers-report.${fmt}`, `customers-${fmt}`)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-xs font-semibold uppercase hover:bg-[var(--gs-surface-container)] disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Customers {fmt}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-[var(--gs-on-surface-variant)]">
              Customer export restricted (`customers.import_export` required).
            </p>
          )}
        </div>
      </div>

      {/* Audit & System Logs */}
      <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] max-h-96 overflow-y-auto overflow-x-auto">
        <div className="sticky top-0 z-10 p-3 border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] flex items-center gap-2 font-display font-bold text-sm">
          <ScrollText className="w-4 h-4 text-[var(--gs-primary)]" />
          <span>Security &amp; Operational Audit Logs</span>
        </div>
        <table className="w-full min-w-[600px] text-left text-xs">
          <thead className="sticky top-11 z-10 border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]">
            <tr>
              <th className="p-3">Timestamp</th>
              <th className="p-3">Login Username / Actor</th>
              <th className="p-3">Action</th>
              <th className="p-3">Entity</th>
              <th className="p-3">Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--gs-outline-variant)]">
            {events.map((ev) => (
              <tr key={ev.id}>
                <td className="p-3 font-mono-num whitespace-nowrap">{formatDateTime(ev.created_at)}</td>
                <td className="p-3">
                  {ev.actor_username ? (
                    <span className="font-mono-num font-semibold">
                      {ev.actor_username}{" "}
                      <span className="font-sans font-normal text-[var(--gs-on-surface-variant)]">
                        ({ev.actor_name || ev.actor_type})
                      </span>
                    </span>
                  ) : (
                    <span>{ev.actor_type}</span>
                  )}
                </td>
                <td className="p-3 font-mono-num font-semibold">{ev.action}</td>
                <td className="p-3">{ev.entity_type}</td>
                <td className="p-3 text-[var(--gs-on-surface-variant)]">{ev.reason || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface RolesResponse {
  permissions: Array<{ key: string; module: string; description: string | null }>;
  roles: Array<{ id: string; name: string; description: string | null; is_system: boolean; permissions: string[] }>;
  users: Array<{
    id: string;
    username: string;
    full_name: string;
    mobile: string;
    is_owner: boolean;
    is_active: boolean;
    mfa_enabled: boolean;
    roles: string[];
    role_ids: string[];
  }>;
}

export function SettingsTab() {
  const [store, setStore] = useState<{
    name: string;
    legal_name: string;
    gstin: string;
    is_gst_registered: boolean;
    phone: string;
    email: string;
    address_line1: string;
    city: string;
    state: string;
    pincode: string;
    invoice_prefix: string;
    receipt_footer: string;
    allow_customer_profile_edit: boolean;
  } | null>(null);
  const [outbox, setOutbox] = useState<Array<{ id: string; channel: string; event_key: string; recipient: string; status: string; created_at: string }>>([]);
  const [backups, setBackups] = useState<Array<{ id: string; trigger_type: string; status: string; artifact_path: string | null; created_at: string }>>([]);
  const [rolesData, setRolesData] = useState<RolesResponse | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // User Login Create / Edit
  const [newUsername, setNewUsername] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newMobile, setNewMobile] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newUserRoleIds, setNewUserRoleIds] = useState<string[]>([]);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editUserActive, setEditUserActive] = useState(true);
  const [editUserPassword, setEditUserPassword] = useState("");
  const [editUserRoleIds, setEditUserRoleIds] = useState<string[]>([]);

  // Role Create / Edit
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [roleName, setRoleName] = useState("");
  const [roleDesc, setRoleDesc] = useState("");
  const [rolePerms, setRolePerms] = useState<string[]>([]);

  const load = useCallback(async () => {
    const [sRes, rRes] = await Promise.all([
      apiFetch<{ store: typeof store; notifications_outbox: typeof outbox; backups: typeof backups }>("/api/admin/settings"),
      apiFetch<RolesResponse>("/api/admin/roles").catch(() => null),
    ]);
    if (sRes.store) setStore(sRes.store);
    setOutbox(sRes.notifications_outbox);
    setBackups(sRes.backups);
    if (rRes) setRolesData(rRes);
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      load().catch(() => {});
    });
  }, [load]);

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!store) return;
    setMsg(null);
    setErr(null);
    try {
      await apiFetch("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify(store),
      });
      setMsg("Store identity & invoice settings saved.");
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Failed to save store settings");
    }
  };

  const handleRunBackup = async () => {
    const res = await apiFetch<{ status: string; artifact_path: string }>("/api/admin/backups/run", { method: "POST" });
    setMsg(`Backup completed: ${res.artifact_path}`);
    await load();
  };

  const handleCreateStaffUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      await apiFetch("/api/admin/users", {
        method: "POST",
        body: JSON.stringify({
          username: newUsername,
          full_name: newFullName,
          mobile: newMobile,
          password: newPassword,
          role_ids: newUserRoleIds,
        }),
      });
      setNewUsername("");
      setNewFullName("");
      setNewMobile("");
      setNewPassword("");
      setNewUserRoleIds([]);
      setMsg("Staff login created.");
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Failed to create user");
    }
  };

  const handleUpdateStaffUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUserId) return;
    setMsg(null);
    setErr(null);
    try {
      await apiFetch(`/api/admin/users/${editingUserId}`, {
        method: "PATCH",
        body: JSON.stringify({
          is_active: editUserActive,
          password: editUserPassword.trim() || undefined,
          role_ids: editUserRoleIds,
        }),
      });
      setEditingUserId(null);
      setEditUserPassword("");
      setMsg("Staff user updated.");
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Failed to update user");
    }
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      if (editingRoleId) {
        await apiFetch(`/api/admin/roles/${editingRoleId}`, {
          method: "PATCH",
          body: JSON.stringify({ name: roleName, description: roleDesc || null, permission_keys: rolePerms }),
        });
        setMsg("Role permissions updated.");
      } else {
        await apiFetch("/api/admin/roles", {
          method: "POST",
          body: JSON.stringify({ name: roleName, description: roleDesc || null, permission_keys: rolePerms }),
        });
        setMsg("Custom role created.");
      }
      setEditingRoleId(null);
      setRoleName("");
      setRoleDesc("");
      setRolePerms([]);
      await load();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : "Failed to save role");
    }
  };

  const permsByModule = (rolesData?.permissions || []).reduce<Record<string, Array<{ key: string; description: string | null }>>>((acc, p) => {
    (acc[p.module] ||= []).push({ key: p.key, description: p.description });
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold">Store Settings, User Logins, Roles & Backups</h2>
        </div>
        <button
          type="button"
          onClick={handleRunBackup}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
        >
          <Database className="w-3.5 h-3.5" />
          <span>Run Manual Backup</span>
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

      {/* Store Identity */}
      {store && (
        <form onSubmit={handleSaveStore} className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-3 text-xs">
          <h3 className="font-display font-bold text-sm">Store & Tax Identity</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input value={store.name || ""} onChange={(e) => setStore({ ...store, name: e.target.value })} placeholder="Store Name" className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
            <input value={store.legal_name || ""} onChange={(e) => setStore({ ...store, legal_name: e.target.value })} placeholder="Legal Entity Name" className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
            <input value={store.gstin || ""} onChange={(e) => setStore({ ...store, gstin: e.target.value })} placeholder="GSTIN" className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
            <input value={store.invoice_prefix || ""} onChange={(e) => setStore({ ...store, invoice_prefix: e.target.value })} placeholder="Invoice Prefix" className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
            <input value={store.phone || ""} onChange={(e) => setStore({ ...store, phone: e.target.value })} placeholder="Phone" className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
            <input value={store.email || ""} onChange={(e) => setStore({ ...store, email: e.target.value })} placeholder="Store Email" className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
            <input value={store.address_line1 || ""} onChange={(e) => setStore({ ...store, address_line1: e.target.value })} placeholder="Address Line 1" className="sm:col-span-2 px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
            <input value={store.city || ""} onChange={(e) => setStore({ ...store, city: e.target.value })} placeholder="City" className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
            <input value={store.state || ""} onChange={(e) => setStore({ ...store, state: e.target.value })} placeholder="State" className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
            <input value={store.pincode || ""} onChange={(e) => setStore({ ...store, pincode: e.target.value })} placeholder="Pincode" className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num" />
            <input value={store.receipt_footer || ""} onChange={(e) => setStore({ ...store, receipt_footer: e.target.value })} placeholder="Receipt Footer" className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]" />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(store.allow_customer_profile_edit)}
              onChange={(e) => setStore({ ...store, allow_customer_profile_edit: e.target.checked })}
            />
            <span>Allow storefront customers to edit their profile details</span>
          </label>
          <div>
            <button type="submit" className="px-4 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">
              Save Store Settings
            </button>
          </div>
        </form>
      )}

      {/* User Logins & Roles / Access Permission Levels */}
      {rolesData && (
        <div className="space-y-4">
          {/* Staff Users */}
          <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-4 text-xs">
            <div className="flex items-center gap-1.5 font-display font-bold text-sm">
              <UserPlus className="w-4 h-4 text-[var(--gs-primary)]" />
              <span>Staff User Logins & Role Assignments</span>
            </div>

            <form onSubmit={handleCreateStaffUser} className="grid grid-cols-1 sm:grid-cols-5 gap-2 p-3 rounded-[6px] bg-[var(--gs-surface-low)] border border-[var(--gs-outline-variant)]">
              <input required placeholder="Username" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)]" />
              <input required placeholder="Full Name" value={newFullName} onChange={(e) => setNewFullName(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)]" />
              <input required placeholder="Mobile" value={newMobile} onChange={(e) => setNewMobile(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] font-mono-num" />
              <input required type="password" minLength={6} placeholder="Password (min 6)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="px-2.5 py-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)]" />
              <button type="submit" className="px-3 py-2 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">
                Create Login
              </button>
              <div className="sm:col-span-5 flex flex-wrap gap-3 pt-1">
                <span className="font-semibold text-[var(--gs-on-surface-variant)]">Assign Roles:</span>
                {rolesData.roles.map((r) => (
                  <label key={r.id} className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newUserRoleIds.includes(r.id)}
                      onChange={(e) =>
                        setNewUserRoleIds((prev) =>
                          e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id)
                        )
                      }
                    />
                    <span>{r.name}</span>
                  </label>
                ))}
              </div>
            </form>

            <div className="divide-y divide-[var(--gs-outline-variant)]">
              {rolesData.users.map((u) => (
                <div key={u.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold">{u.full_name}</span>{" "}
                    <span className="font-mono-num text-[var(--gs-on-surface-variant)]">({u.username} · {u.mobile})</span>
                    <span className={`ml-2 px-1.5 py-0.5 rounded text-[10px] font-semibold ${u.is_active ? "bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)]" : "bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)]"}`}>
                      {u.is_active ? "Active" : "Disabled"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{u.is_owner ? "Owner (All Permissions)" : u.roles.join(", ") || "No Role"}</span>
                    {!u.is_owner && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingUserId(u.id);
                          setEditUserActive(u.is_active);
                          setEditUserRoleIds(u.role_ids);
                          setEditUserPassword("");
                        }}
                        className="px-2 py-1 rounded border border-[var(--gs-outline-variant)] font-semibold"
                      >
                        Manage
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {editingUserId && (
              <form onSubmit={handleUpdateStaffUser} className="p-3 rounded-[6px] border border-[var(--gs-primary)] bg-[var(--gs-surface-low)] space-y-2">
                <p className="font-bold">Edit Staff Login & Roles</p>
                <div className="flex flex-wrap gap-3 items-center">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={editUserActive} onChange={(e) => setEditUserActive(e.target.checked)} />
                    <span>Account Active</span>
                  </label>
                  <input
                    type="password"
                    minLength={6}
                    placeholder="New password (leave blank to keep)"
                    value={editUserPassword}
                    onChange={(e) => setEditUserPassword(e.target.value)}
                    className="px-2.5 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)]"
                  />
                </div>
                <div className="flex flex-wrap gap-3">
                  {rolesData.roles.map((r) => (
                    <label key={r.id} className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editUserRoleIds.includes(r.id)}
                        onChange={(e) =>
                          setEditUserRoleIds((prev) =>
                            e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id)
                          )
                        }
                      />
                      <span>{r.name}</span>
                    </label>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button type="submit" className="px-3 py-1.5 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">
                    Save User
                  </button>
                  <button type="button" onClick={() => setEditingUserId(null)} className="px-3 py-1.5 rounded border border-[var(--gs-outline-variant)]">
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Roles & Permission Matrix */}
          <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-display font-bold text-sm">
                <Shield className="w-4 h-4 text-[var(--gs-primary)]" />
                <span>Custom Roles & Access Permission Levels</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingRoleId(null);
                  setRoleName("");
                  setRoleDesc("");
                  setRolePerms(["pos.sale.create", "inventory.view"]);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--gs-outline-variant)] font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Role</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {rolesData.roles.map((r) => (
                <div key={r.id} className="p-3 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] flex items-center justify-between gap-2">
                  <div>
                    <p className="font-bold">{r.name}</p>
                    <p className="text-[var(--gs-on-surface-variant)]">{r.permissions.length} permission key(s)</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRoleId(r.id);
                      setRoleName(r.name);
                      setRoleDesc(r.description || "");
                      setRolePerms(r.permissions);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] font-semibold"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>Edit Permissions</span>
                  </button>
                </div>
              ))}
            </div>

            <form onSubmit={handleSaveRole} className="p-3 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] space-y-3">
              <p className="font-bold">
                {editingRoleId ? `Editing Role: ${roleName}` : "Create Custom Role"}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input required placeholder="Role Name (e.g. Store Manager)" value={roleName} onChange={(e) => setRoleName(e.target.value)} className="px-2.5 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)]" />
                <input placeholder="Description" value={roleDesc} onChange={(e) => setRoleDesc(e.target.value)} className="px-2.5 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)]" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-60 overflow-y-auto p-1">
                {Object.entries(permsByModule).map(([mod, plist]) => (
                  <div key={mod} className="p-2 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] space-y-1">
                    <p className="font-bold text-[11px] text-[var(--gs-primary)]">{mod}</p>
                    {plist.map((p) => (
                      <label key={p.key} className="flex items-start gap-1.5 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rolePerms.includes(p.key)}
                          onChange={(e) =>
                            setRolePerms((prev) =>
                              e.target.checked ? [...prev, p.key] : prev.filter((k) => k !== p.key)
                            )
                          }
                        />
                        <span className="font-mono-num">{p.key}</span>
                      </label>
                    ))}
                  </div>
                ))}
              </div>
              <button type="submit" className="px-4 py-2 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold">
                {editingRoleId ? "Update Role Permissions" : "Create Role"}
              </button>
            </form>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-2 text-xs max-h-64 overflow-y-auto">
          <h3 className="font-display font-bold text-sm">WhatsApp / SMS Notification Outbox</h3>
          {outbox.length === 0 ? (
            <p className="text-[var(--gs-on-surface-variant)]">No queued notifications yet.</p>
          ) : (
            outbox.map((n) => (
              <div key={n.id} className="flex justify-between gap-2 py-1 border-b border-[var(--gs-outline-variant)] last:border-none">
                <span>
                  {n.event_key} ({n.recipient}) ·{" "}
                  <span className="font-mono-num text-[var(--gs-on-surface-variant)]">{formatDateTime(n.created_at)}</span>
                </span>
                <span className="font-mono-num">{n.status}</span>
              </div>
            ))
          )}
        </div>

        <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-2 text-xs max-h-64 overflow-y-auto">
          <h3 className="font-display font-bold text-sm">Backup Jobs</h3>
          {backups.length === 0 ? (
            <p className="text-[var(--gs-on-surface-variant)]">No backups triggered yet.</p>
          ) : (
            backups.map((b) => (
              <div key={b.id} className="flex justify-between py-1 border-b border-[var(--gs-outline-variant)] last:border-none">
                <span>{b.trigger_type} · {formatDateTime(b.created_at)}</span>
                <span className="font-mono-num font-semibold">{b.status}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
