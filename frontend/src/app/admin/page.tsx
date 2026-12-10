"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BarChart3, LineChart, PieChart } from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/format";

interface DashboardData {
  daily_series: Array<{
    date: string;
    label: string;
    sales_paise: number;
    gross_profit_paise: number;
    invoice_count: number;
  }>;
  payment_mix: {
    CASH: number;
    UPI: number;
    CARD: number;
    STORE_CREDIT: number;
    CREDIT_DUE: number;
  };
  collections: {
    today_cash_paise: number;
    today_online_paise: number;
    total_cash_paise: number;
    total_online_paise: number;
  };
  inventory_value_paise: number;
  customer_dues_paise: number;
  supplier_dues_paise: number;
  expenses_total_paise: number;
}

type ChartType = "BAR" | "LINE" | "DONUT";
type MetricMode = "SALES" | "PROFIT" | "BILLS";
type RangeMode = 7 | 14 | 30 | "CUSTOM";

export default function AdminDashboardPage() {
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [chartType, setChartType] = useState<ChartType>("BAR");
  const [metricMode, setMetricMode] = useState<MetricMode>("SALES");
  const [rangeMode, setRangeMode] = useState<RangeMode>(14);
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 13);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [dashErr, setDashErr] = useState<string | null>(null);

  useEffect(() => {
    let url = "/api/admin/dashboard";
    if (rangeMode === "CUSTOM") {
      if (!customStart || !customEnd || customStart > customEnd) return;
      url = `/api/admin/dashboard?start_date=${encodeURIComponent(customStart)}&end_date=${encodeURIComponent(customEnd)}`;
    }
    queueMicrotask(() => setDashErr(null));
    apiFetch<DashboardData>(url)
      .then(setDashboard)
      .catch((e: unknown) => setDashErr(e instanceof Error ? e.message : "Could not load dashboard"));
  }, [rangeMode, customStart, customEnd]);

  const slicedSeries = useMemo(() => {
    if (!dashboard) return [];
    if (rangeMode === "CUSTOM") return dashboard.daily_series;
    return dashboard.daily_series.slice(-rangeMode);
  }, [dashboard, rangeMode]);

  const periodStats = useMemo(() => {
    const sales = slicedSeries.reduce((acc, d) => acc + d.sales_paise, 0);
    const profit = slicedSeries.reduce((acc, d) => acc + d.gross_profit_paise, 0);
    const bills = slicedSeries.reduce((acc, d) => acc + d.invoice_count, 0);
    return {
      sales,
      profit,
      bills,
      avgOrder: bills > 0 ? Math.round(sales / bills) : 0,
    };
  }, [slicedSeries]);

  const renderChart = () => {
    if (!dashboard) return null;

    if (chartType === "DONUT") {
      const entries = [
        { label: "UPI", value: dashboard.payment_mix.UPI, stroke: "#0f766e", bg: "bg-[#0f766e]" },
        { label: "Cash", value: dashboard.payment_mix.CASH, stroke: "#15803d", bg: "bg-[#15803d]" },
        { label: "Card", value: dashboard.payment_mix.CARD, stroke: "#0284c7", bg: "bg-[#0284c7]" },
        { label: "Store Credit", value: dashboard.payment_mix.STORE_CREDIT, stroke: "#64748b", bg: "bg-[#64748b]" },
        { label: "Credit Due", value: dashboard.payment_mix.CREDIT_DUE, stroke: "#be123c", bg: "bg-[#be123c]" },
      ];
      const totalMix = Math.max(
        1,
        entries.reduce((acc, e) => acc + e.value, 0)
      );
      const radius = 58;
      const circumference = 2 * Math.PI * radius;
      let cumulativePct = 0;

      return (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center pt-2">
          <div className="md:col-span-5 flex flex-col items-center justify-center">
            <svg viewBox="0 0 160 160" className="w-44 h-44 -rotate-90">
              <circle
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke="var(--gs-surface-container)"
                strokeWidth="20"
              />
              {entries.map((entry) => {
                const frac = entry.value / totalMix;
                const dashLen = frac * circumference;
                const dashOffset = -cumulativePct * circumference;
                cumulativePct += frac;
                if (entry.value <= 0) return null;
                return (
                  <circle
                    key={entry.label}
                    cx="80"
                    cy="80"
                    r={radius}
                    fill="none"
                    stroke={entry.stroke}
                    strokeWidth="20"
                    strokeDasharray={`${dashLen} ${circumference}`}
                    strokeDashoffset={dashOffset}
                  >
                    <title>{`${entry.label}: ${formatINR(entry.value)}`}</title>
                  </circle>
                );
              })}
            </svg>
            <p className="text-xs text-[var(--gs-on-surface-variant)] -mt-2">
              Total Tracked:{" "}
              <strong className="font-mono-num text-[var(--gs-on-background)]">
                {formatINR(entries.reduce((a, e) => a + e.value, 0))}
              </strong>
            </p>
          </div>
          <div className="md:col-span-7 space-y-3">
            {entries.map((e) => {
              const pct = Math.round((e.value / totalMix) * 100);
              return (
                <div key={e.label} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="inline-flex items-center gap-2 font-semibold">
                      <span className={`w-2.5 h-2.5 rounded-full ${e.bg}`} />
                      <span>{e.label}</span>
                    </span>
                    <span className="font-mono-num font-bold">
                      {formatINR(e.value)} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-[4px] bg-[var(--gs-surface-container)] overflow-hidden">
                    <div className={`h-full ${e.bg}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    const points = slicedSeries.map((d) => ({
      label: d.label,
      value:
        metricMode === "SALES"
          ? d.sales_paise
          : metricMode === "PROFIT"
          ? d.gross_profit_paise
          : d.invoice_count,
    }));
    const maxVal = Math.max(1, ...points.map((p) => p.value));

    if (chartType === "LINE") {
      const width = 640;
      const height = 210;
      const padX = 24;
      const padY = 20;
      const plotW = width - padX * 2;
      const plotH = height - padY * 2;
      const stepX = points.length > 1 ? plotW / (points.length - 1) : plotW;

      const coords = points.map((p, idx) => {
        const x = padX + idx * stepX;
        const y = padY + plotH - (Math.max(0, p.value) / maxVal) * plotH;
        return { ...p, x, y };
      });
      const polyPoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
      const areaPoints =
        coords.length > 0
          ? `${padX},${padY + plotH} ${polyPoints} ${coords[coords.length - 1].x.toFixed(1)},${padY + plotH}`
          : "";
      const strokeColor =
        metricMode === "PROFIT" ? "#15803d" : metricMode === "BILLS" ? "#be123c" : "#0f766e";

      return (
        <div className="space-y-2 pt-2">
          <div className="w-full overflow-x-auto">
            <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-56 min-w-[460px]">
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = padY + plotH * frac;
                return (
                  <line
                    key={frac}
                    x1={padX}
                    y1={y}
                    x2={width - padX}
                    y2={y}
                    stroke="var(--gs-outline-variant)"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                );
              })}
              {areaPoints && (
                <polygon points={areaPoints} fill={strokeColor} fillOpacity="0.14" />
              )}
              {polyPoints && (
                <polyline
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={polyPoints}
                />
              )}
              {coords.map((c, idx) => (
                <g key={c.label}>
                  <circle cx={c.x} cy={c.y} r="3.5" fill={strokeColor}>
                    <title>
                      {`${c.label}: ${metricMode === "BILLS" ? `${c.value} bills` : formatINR(c.value)}`}
                    </title>
                  </circle>
                  {(points.length <= 14 || idx % 3 === 0 || idx === points.length - 1) && (
                    <text
                      x={c.x}
                      y={height - 3}
                      textAnchor="middle"
                      fontSize="9"
                      fill="var(--gs-on-surface-variant)"
                    >
                      {c.label}
                    </text>
                  )}
                </g>
              ))}
            </svg>
          </div>
          <div className="flex justify-between text-[11px] font-mono-num text-[var(--gs-on-surface-variant)]">
            <span>Peak: {metricMode === "BILLS" ? `${maxVal} bills` : formatINR(maxVal)}</span>
            <span>Showing {rangeMode === "CUSTOM" ? `${customStart} to ${customEnd}` : `last ${rangeMode} days`}</span>
          </div>
        </div>
      );
    }

    // BAR Chart
    return (
      <div className="pt-3 overflow-x-auto">
        <div className="min-w-[460px]">
          <div className="h-48 flex items-end gap-1.5 border-b border-[var(--gs-outline-variant)] pb-2">
            {points.map((b) => {
              const pct = Math.max(4, Math.round((Math.max(0, b.value) / maxVal) * 100));
              return (
                <div
                  key={b.label}
                  title={`${b.label}: ${metricMode === "BILLS" ? `${b.value} bills` : formatINR(b.value)}`}
                  className="flex-1 flex flex-col items-center justify-end h-full gap-1 min-w-0"
                >
                  {points.length <= 14 && (
                    <span className="font-mono-num text-[10px] text-[var(--gs-on-surface-variant)] truncate max-w-full">
                      {metricMode === "BILLS" ? b.value : b.value > 0 ? formatINR(b.value) : "0"}
                    </span>
                  )}
                  <div
                    className={`w-full max-w-[34px] rounded-t-[4px] transition-all duration-150 ${
                      metricMode === "PROFIT"
                        ? "bg-[var(--gs-success)]"
                        : metricMode === "BILLS"
                        ? "bg-[var(--gs-secondary)]"
                        : "bg-[var(--gs-primary)]"
                    }`}
                    style={{ height: `${b.value <= 0 ? 4 : pct}%` }}
                  />
                </div>
              );
            })}
          </div>
          <div className="flex gap-1.5 pt-1.5">
            {points.map((b, idx) => (
              <div
                key={b.label}
                className="flex-1 text-center font-mono-num text-[10px] text-[var(--gs-on-surface-variant)] truncate"
              >
                {points.length <= 14 || idx % 2 === 0 ? b.label : ""}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  return (
    <AdminShell title="Dashboard">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold">Retail Performance Overview</h2>
            <p className="text-xs text-[var(--gs-on-surface-variant)]">
              Interactive revenue, FEFO gross profit, order volume, and payment mix visualizations.
            </p>
          </div>
          <div className="flex gap-2">
            <Link
              href="/admin/sales"
              className="px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] text-xs font-semibold"
            >
              View Sales →
            </Link>
            <Link
              href="/pos"
              className="px-3 py-1.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
            >
              Open POS
            </Link>
          </div>
        </div>

        {dashboard && (
          <>
            {/* KPI Summary */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4">
                <p className="text-xs text-[var(--gs-on-surface-variant)]">Today Cash / Online</p>
                <p className="font-mono-num text-lg font-bold mt-1">
                  {formatINR(dashboard.collections.today_cash_paise)} / {formatINR(dashboard.collections.today_online_paise)}
                </p>
              </div>
              <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4">
                <p className="text-xs text-[var(--gs-on-surface-variant)]">Inventory Cost Value</p>
                <p className="font-mono-num text-lg font-bold mt-1 text-[var(--gs-primary)]">
                  {formatINR(dashboard.inventory_value_paise)}
                </p>
              </div>
              <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4">
                <p className="text-xs text-[var(--gs-on-surface-variant)]">Customer Credit Dues</p>
                <p className="font-mono-num text-lg font-bold mt-1 text-[var(--gs-secondary)]">
                  {formatINR(dashboard.customer_dues_paise)}
                </p>
              </div>
              <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4">
                <p className="text-xs text-[var(--gs-on-surface-variant)]">Supplier Payables</p>
                <p className="font-mono-num text-lg font-bold mt-1">
                  {formatINR(dashboard.supplier_dues_paise)}
                </p>
              </div>
            </div>

            {/* Interactive Chart Card */}
            <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                {/* Visualization Type Selector */}
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { key: "BAR", label: "Bar Chart", Icon: BarChart3 },
                    { key: "LINE", label: "Line / Area", Icon: LineChart },
                    { key: "DONUT", label: "Payment Mix", Icon: PieChart },
                  ].map(({ key, label, Icon }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setChartType(key as ChartType)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] text-xs font-semibold border ${
                        chartType === key
                          ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)] border-[var(--gs-primary)]"
                          : "bg-[var(--gs-surface-low)] border-[var(--gs-outline-variant)]"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                {chartType !== "DONUT" && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-wrap gap-1 border border-[var(--gs-outline-variant)] rounded-[6px] p-0.5 bg-[var(--gs-surface-low)]">
                      {([7, 14, 30] as const).map((days) => (
                        <button
                          key={days}
                          type="button"
                          onClick={() => setRangeMode(days)}
                          className={`px-2 py-1 rounded-[4px] font-mono-num text-[11px] font-semibold ${
                            rangeMode === days
                              ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)]"
                              : "text-[var(--gs-on-surface-variant)]"
                          }`}
                        >
                          {days}D
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setRangeMode("CUSTOM")}
                        className={`px-2 py-1 rounded-[4px] text-[11px] font-semibold ${
                          rangeMode === "CUSTOM"
                            ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)]"
                            : "text-[var(--gs-on-surface-variant)]"
                        }`}
                      >
                        Custom
                      </button>
                    </div>

                    {rangeMode === "CUSTOM" && (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <input
                          type="date"
                          value={customStart}
                          onChange={(e) => setCustomStart(e.target.value)}
                          className="px-2 py-1 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num text-[11px]"
                        />
                        <span className="text-[var(--gs-on-surface-variant)]">to</span>
                        <input
                          type="date"
                          value={customEnd}
                          onChange={(e) => setCustomEnd(e.target.value)}
                          className="px-2 py-1 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num text-[11px]"
                        />
                      </div>
                    )}

                    <div className="flex gap-1.5">
                      {[
                        { key: "SALES", label: "Revenue (₹)" },
                        { key: "PROFIT", label: "Gross Profit (₹)" },
                        { key: "BILLS", label: "Orders" },
                      ].map((m) => (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => setMetricMode(m.key as MetricMode)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                            metricMode === m.key
                              ? "border-[var(--gs-primary)] text-[var(--gs-primary)] bg-[var(--gs-surface-low)]"
                              : "border-[var(--gs-outline-variant)] text-[var(--gs-on-surface-variant)]"
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {dashErr && (
                <p className="text-xs text-[var(--gs-error)] font-semibold">{dashErr}</p>
              )}

              {renderChart()}

              {/* Period Totals Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[var(--gs-outline-variant)] text-xs">
                <div>
                  <span className="text-[var(--gs-on-surface-variant)]">
                    {rangeMode === "CUSTOM" ? "Custom" : `${rangeMode}D`} Sales
                  </span>
                  <p className="font-mono-num font-bold text-sm">{formatINR(periodStats.sales)}</p>
                </div>
                <div>
                  <span className="text-[var(--gs-on-surface-variant)]">
                    {rangeMode === "CUSTOM" ? "Custom" : `${rangeMode}D`} Gross Profit
                  </span>
                  <p className="font-mono-num font-bold text-sm text-[var(--gs-success)]">
                    {formatINR(periodStats.profit)}
                  </p>
                </div>
                <div>
                  <span className="text-[var(--gs-on-surface-variant)]">
                    {rangeMode === "CUSTOM" ? "Custom" : `${rangeMode}D`} Orders
                  </span>
                  <p className="font-mono-num font-bold text-sm">{periodStats.bills}</p>
                </div>
                <div>
                  <span className="text-[var(--gs-on-surface-variant)]">Avg Order Value</span>
                  <p className="font-mono-num font-bold text-sm">{formatINR(periodStats.avgOrder)}</p>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </AdminShell>
  );
}
