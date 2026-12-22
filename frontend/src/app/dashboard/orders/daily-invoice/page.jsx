"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import Link from "next/link";
import useSWR from "swr";
import * as XLSX from "xlsx";
import {
  ArrowLeft, Printer, Download, ChevronDown, Table,
  FileSpreadsheet, Loader2, Calendar, Clock, Layers,
} from "lucide-react";
import {
  ordersService, productsService, storesService, siteSettingsService,
} from "@/app/dashboard/_lib/services";

// ── Helpers matching Internal Wholesale Invoice ──────────────────────────────
function formatClass(val) {
  if (!val) return "";
  const s = String(val).trim();
  const match = s.match(/class\s*([a-z0-9]+)/i);
  if (match) return match[1].toUpperCase();
  if (/^[a-z0-9]$/i.test(s)) return s.toUpperCase();
  return s.toUpperCase();
}

function cleanUnit(unit) {
  if (!unit) return "";
  const s = String(unit).trim();
  return s.replace(/^per\s+/i, "").trim().toUpperCase();
}

function getCategoryPriority(name = "") {
  const norm = String(name)
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (
    norm.includes("frutas y verduras") ||
    norm.includes("frutas") ||
    norm.includes("verduras") ||
    norm.includes("fruta") ||
    norm.includes("verdura") ||
    norm.includes("fruit")
  ) {
    return 0;
  }
  return 1;
}

function toDateInputValue(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function fmtSpanishDate(dateStr) {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-");
  if (!y || !m || !d) return dateStr;
  return `${d}/${m}/${y}`;
}

function getOrderSegment(order) {
  const ut = String(order?.user_type || order?.wholesale_user?.user_type || "").toUpperCase();
  if (ut === "RESTAURANT" || ut.includes("EXTERNAL")) return "RESTAURANT";
  if (ut === "WHOLESALER" || ut.includes("INTERNAL") || order?.is_wholesale_order) return "WHOLESALER";
  return "RETAIL";
}

function formatUnitSummary(unitTotalsMap) {
  if (!unitTotalsMap || unitTotalsMap.size === 0) return "";
  return Array.from(unitTotalsMap.entries())
    .map(([u, q]) => {
      const qtyStr = Number.isInteger(q) ? String(q) : parseFloat(q.toFixed(2)).toString();
      return u ? `${qtyStr} ${u}` : qtyStr;
    })
    .join(" + ");
}

const TIME_PRESETS = [
  { label: "Full Day", from: "00:00", to: "23:59" },
  { label: "Morning", from: "06:00", to: "12:00" },
  { label: "Afternoon", from: "12:00", to: "18:00" },
  { label: "Evening", from: "18:00", to: "23:59" },
];

export default function DailyCombinedInvoicePage() {
  const todayStr = useMemo(() => toDateInputValue(new Date()), []);
  const yesterdayStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return toDateInputValue(d);
  }, []);

  // ── Filters ────────────────────────────────────────────────────────────────
  const [dateMode, setDateMode] = useState("today"); // "today" | "yesterday" | "custom" | "range"
  const [fromDate, setFromDate] = useState(todayStr);
  const [toDate, setToDate] = useState(todayStr);
  const [fromTime, setFromTime] = useState("00:00");
  const [toTime, setToTime] = useState("23:59");
  const [segmentFilter, setSegmentFilter] = useState("ALL"); // ALL | WHOLESALER | RESTAURANT | RETAIL
  const [statusFilter, setStatusFilter] = useState("ACTIVE"); // ACTIVE | PENDING | PROCESSING | SHIPPED | DELIVERED
  const [storeFilter, setStoreFilter] = useState("ALL");
  const [viewMode, setViewMode] = useState("full"); // "full" | "ordered_only"
  const [showOrderList, setShowOrderList] = useState(false);

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    function handleOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  // ── Data fetching ──────────────────────────────────────────────────────────
  const { data: ordersRaw, isLoading: ordersLoading } = useSWR(
    "daily-invoice-orders",
    () => ordersService.list({ ordering: "-ordered_at" }),
    { revalidateOnFocus: false }
  );
  const { data: productsRaw, isLoading: productsLoading } = useSWR(
    "daily-invoice-products",
    () => productsService.list({ page_size: 1000 }),
    { revalidateOnFocus: false }
  );
  const { data: storesRaw } = useSWR(
    "daily-invoice-stores",
    () => storesService.list(),
    { revalidateOnFocus: false }
  );
  const { data: settingsRaw } = useSWR(
    "daily-invoice-settings",
    () => siteSettingsService.list({ page_size: 200 }),
    { revalidateOnFocus: false }
  );

  const allOrders = useMemo(
    () => (Array.isArray(ordersRaw) ? ordersRaw : ordersRaw?.results || []),
    [ordersRaw]
  );
  const allProducts = useMemo(
    () => (Array.isArray(productsRaw) ? productsRaw : productsRaw?.results || []),
    [productsRaw]
  );
  const stores = useMemo(
    () => (Array.isArray(storesRaw) ? storesRaw : storesRaw?.results || []),
    [storesRaw]
  );
  const settings = useMemo(
    () => (Array.isArray(settingsRaw) ? settingsRaw : settingsRaw?.results || []),
    [settingsRaw]
  );

  const storeName = useMemo(() => {
    if (storeFilter !== "ALL") {
      const matched = stores.find((s) => String(s.id) === String(storeFilter));
      if (matched?.name) return matched.name;
    }
    const found = settings.find((s) => s.key === "site_name" || s.key === "company_name");
    return found?.value || "EL-ARBOL";
  }, [storeFilter, stores, settings]);

  const activeFromDate = dateMode === "today" ? todayStr : dateMode === "yesterday" ? yesterdayStr : fromDate;
  const activeToDate = dateMode === "range" ? toDate : activeFromDate;

  // ── Filter matching orders by Date + Time window + Segment + Status + Store ─
  const filteredOrders = useMemo(() => {
    if (!activeFromDate || !activeToDate) return [];
    const startBound = new Date(`${activeFromDate}T${fromTime || "00:00"}:00`);
    const endBound = new Date(`${activeToDate}T${toTime || "23:59"}:59.999`);

    return allOrders.filter((order) => {
      if (!order.ordered_at) return false;
      const dt = new Date(order.ordered_at);
      if (isNaN(dt)) return false;
      if (dt < startBound || dt > endBound) return false;

      const st = String(order.status || "").toUpperCase();
      if (statusFilter === "ACTIVE") {
        if (st === "CANCELLED") return false;
      } else if (st !== statusFilter) {
        return false;
      }

      if (segmentFilter !== "ALL" && getOrderSegment(order) !== segmentFilter) return false;
      if (storeFilter !== "ALL" && String(order.fulfillment_store || "") !== String(storeFilter)) return false;

      return true;
    });
  }, [allOrders, activeFromDate, activeToDate, fromTime, toTime, statusFilter, segmentFilter, storeFilter]);

  // ── Combine quantities across all filtered orders per product ──────────────
  const { combinedByProductId, syntheticProducts, totalOrderedLines, totalQuantityCount, grandTotal } = useMemo(() => {
    const productLookup = new Map();
    allProducts.forEach((p) => {
      if (p?.id) productLookup.set(String(p.id), p);
    });

    const combinedMap = new Map();
    const synthetics = new Map();
    let totalQty = 0;
    let sumTotal = 0;

    filteredOrders.forEach((order) => {
      const orderNum = order.order_number || String(order.id);
      const oTotal = Number(order.total_amount);
      if (Number.isFinite(oTotal)) {
        sumTotal += oTotal;
      } else {
        const itemsSum = (order.items || []).reduce(
          (s, it) => s + Number(it?.quantity || 0) * Number(it?.unit_price || 0),
          0
        );
        sumTotal += itemsSum;
      }

      (order.items || []).forEach((item) => {
        const qty = Number(item?.quantity || 0);
        if (qty <= 0) return;
        totalQty += qty;

        const pid = item.product ? String(item.product) : null;
        const key = pid || (item.leftover_pack ? `pack-${item.leftover_pack}` : `item-${item.product_name || "unknown"}`);
        const prod = pid ? productLookup.get(pid) : null;

        const unitCode = cleanUnit(
          item.unit_name ||
          item.size_name ||
          prod?.wholesale_unit ||
          prod?.unit ||
          (item.leftover_pack ? "PACK" : "KG")
        );
        const classCode = formatClass(prod?.variant || item.variant || "");

        if (!combinedMap.has(key)) {
          combinedMap.set(key, {
            key,
            name: prod?.name || item.product_name || "Ordered Product",
            categoryName: (prod?.category?.name || prod?.category_name || (item.leftover_pack ? "LEFTOVER PACKS" : "FRUTAS Y VERDURAS")).trim(),
            subCategoryName: (prod?.sub_category?.name || prod?.sub_category_name || "General").trim(),
            classCode,
            unitTotals: new Map(),
            totalQty: 0,
            orders: new Set(),
          });
        }

        const entry = combinedMap.get(key);
        entry.totalQty += qty;
        entry.orders.add(orderNum);
        entry.unitTotals.set(unitCode, (entry.unitTotals.get(unitCode) || 0) + qty);

        if (!prod && !synthetics.has(key)) {
          synthetics.set(key, {
            id: key,
            name: entry.name,
            category_name: entry.categoryName,
            sub_category_name: entry.subCategoryName,
            variant: classCode,
            wholesale_unit: unitCode,
          });
        }
      });
    });

    return {
      combinedByProductId: combinedMap,
      syntheticProducts: Array.from(synthetics.values()),
      totalOrderedLines: combinedMap.size,
      totalQuantityCount: totalQty,
      grandTotal: Math.round((sumTotal + Number.EPSILON) * 100) / 100,
    };
  }, [filteredOrders, allProducts]);

  // ── Build grouped picking grid (exact Internal Wholesale structure) ────────
  const productsByCategoryAndSub = useMemo(() => {
    const baseProducts = viewMode === "ordered_only"
      ? allProducts.filter((p) => combinedByProductId.has(String(p.id)))
      : allProducts;
    const targetProducts = [...baseProducts, ...syntheticProducts];

    return targetProducts.reduce((acc, p) => {
      const cat = (p.category_name || p.category?.name || "FRUTAS Y VERDURAS").trim();
      const subcat = (p.sub_category_name || p.sub_category?.name || "General").trim();
      if (!acc[cat]) acc[cat] = {};
      if (!acc[cat][subcat]) acc[cat][subcat] = [];
      acc[cat][subcat].push(p);
      return acc;
    }, {});
  }, [allProducts, syntheticProducts, combinedByProductId, viewMode]);

  // ── Labels ─────────────────────────────────────────────────────────────────
  const dateLabel = activeFromDate === activeToDate
    ? fmtSpanishDate(activeFromDate)
    : `${fmtSpanishDate(activeFromDate)} - ${fmtSpanishDate(activeToDate)}`;
  const isFullDay = fromTime === "00:00" && toTime === "23:59";
  const timeLabel = isFullDay ? "Full Day" : `${fromTime} - ${toTime}`;
  const docCode = activeFromDate === activeToDate
    ? `DAILY-${activeFromDate.replaceAll("-", "")}`
    : `DAILY-${activeFromDate.replaceAll("-", "")}-${activeToDate.replaceAll("-", "")}`;

  const segmentBadgeText =
    segmentFilter === "WHOLESALER"
      ? "INTERNAL WHOLESALE"
      : segmentFilter === "RESTAURANT"
        ? "EXTERNAL WHOLESALE"
        : segmentFilter === "RETAIL"
          ? "RETAIL / GUEST"
          : "DAILY COMBINED";

  // ── Excel & CSV exports (no per-item price, matching Internal Wholesale) ───
  const buildExportRows = () => {
    const rows = Array.from(combinedByProductId.values())
      .sort((a, b) => {
        const pa = getCategoryPriority(a.categoryName);
        const pb = getCategoryPriority(b.categoryName);
        if (pa !== pb) return pa - pb;
        const cc = a.categoryName.localeCompare(b.categoryName);
        if (cc !== 0) return cc;
        return a.name.localeCompare(b.name);
      })
      .map((entry, idx) => ({
        "#": idx + 1,
        Category: entry.categoryName.toUpperCase(),
        Subcategory: entry.subCategoryName.toUpperCase(),
        Product: entry.name.toUpperCase(),
        Class: entry.classCode || "",
        "Combined Quantity": formatUnitSummary(entry.unitTotals),
        "Orders Count": entry.orders.size,
      }));
    return rows;
  };

  const handleDownloadExcel = () => {
    const rows = buildExportRows();
    const wb = XLSX.utils.book_new();
    const headerAoA = [
      [`TIENDA: ${storeName.toUpperCase()}`, segmentBadgeText, `#${docCode}`],
      [`Date: ${dateLabel}`, `Time: ${timeLabel}`, `Orders Combined: ${filteredOrders.length}`],
      [],
      ["#", "Category", "Subcategory", "Product", "Class", "Combined Quantity", "Orders Count"],
      ...rows.map((r) => [r["#"], r.Category, r.Subcategory, r.Product, r.Class, r["Combined Quantity"], r["Orders Count"]]),
      [],
      ["", "", "", "", "Total Ordered Products:", totalOrderedLines, ""],
      ["", "", "", "", "Total (€):", Number(grandTotal.toFixed(2)), ""],
    ];
    const ws = XLSX.utils.aoa_to_sheet(headerAoA);
    ws["!cols"] = [{ wch: 5 }, { wch: 24 }, { wch: 18 }, { wch: 30 }, { wch: 8 }, { wch: 20 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, ws, "Daily Invoice");
    XLSX.writeFile(wb, `ElArbol_${docCode}.xlsx`);
    setDropdownOpen(false);
  };

  const handleDownloadCSV = () => {
    const rows = buildExportRows();
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Note: "No orders in selected range" }]);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ElArbol_${docCode}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setDropdownOpen(false);
  };

  const isLoading = ordersLoading || productsLoading;

  return (
    <div className="space-y-4 w-full max-w-5xl mx-auto">
      {/* Top Action Bar (hidden when printing) */}
      <div className="print:hidden flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/dashboard/orders"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 no-underline"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Orders
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" /> Print / PDF
          </button>

          <div ref={dropdownRef} className="relative">
            <button
              type="button"
              onClick={() => setDropdownOpen((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-gray-900 text-white rounded-md hover:bg-gray-800 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" /> Download
              <ChevronDown className="w-3.5 h-3.5 opacity-70" />
            </button>
            {dropdownOpen && (
              <div className="absolute right-0 mt-1.5 w-44 bg-white border border-slate-200 rounded-md shadow-lg py-1 z-50">
                <button
                  type="button"
                  onClick={handleDownloadExcel}
                  className="w-full text-left px-3.5 py-2 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <Table className="w-4 h-4 text-green-600" /> Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCSV}
                  className="w-full text-left px-3.5 py-2 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-orange-500" /> CSV
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Filter Bar (hidden when printing) */}
      <div className="print:hidden bg-white border border-slate-200 rounded-lg p-3.5 space-y-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Date Mode */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 uppercase mr-1">
              <Calendar className="w-3.5 h-3.5" /> Date:
            </span>
            {[
              { id: "today", label: "Today" },
              { id: "yesterday", label: "Yesterday" },
              { id: "custom", label: "Single Date" },
              { id: "range", label: "Date Range" },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setDateMode(m.id);
                  if (m.id === "today") { setFromDate(todayStr); setToDate(todayStr); }
                  if (m.id === "yesterday") { setFromDate(yesterdayStr); setToDate(yesterdayStr); }
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded border cursor-pointer transition-colors ${
                  dateMode === m.id
                    ? "bg-[#00694C] text-white border-[#00694C]"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {m.label}
              </button>
            ))}

            {(dateMode === "custom" || dateMode === "range") && (
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  if (dateMode === "custom") setToDate(e.target.value);
                }}
                className="px-2 py-1 text-xs border border-slate-200 rounded bg-white text-slate-700"
              />
            )}
            {dateMode === "range" && (
              <>
                <span className="text-xs text-slate-400">to</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="px-2 py-1 text-xs border border-slate-200 rounded bg-white text-slate-700"
                />
              </>
            )}
          </div>

          {/* Time Window (Morning → Evening) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 uppercase mr-1">
              <Clock className="w-3.5 h-3.5" /> Time:
            </span>
            <input
              type="time"
              value={fromTime}
              onChange={(e) => setFromTime(e.target.value)}
              className="px-2 py-1 text-xs border border-slate-200 rounded bg-white text-slate-700 tabular-nums"
            />
            <span className="text-xs text-slate-400">–</span>
            <input
              type="time"
              value={toTime}
              onChange={(e) => setToTime(e.target.value)}
              className="px-2 py-1 text-xs border border-slate-200 rounded bg-white text-slate-700 tabular-nums"
            />
            <div className="hidden sm:flex items-center gap-1 ml-1">
              {TIME_PRESETS.map((tp) => {
                const active = fromTime === tp.from && toTime === tp.to;
                return (
                  <button
                    key={tp.label}
                    type="button"
                    onClick={() => { setFromTime(tp.from); setToTime(tp.to); }}
                    className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                      active
                        ? "bg-slate-800 text-white border-slate-800"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {tp.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={segmentFilter}
              onChange={(e) => setSegmentFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded bg-white text-slate-700"
            >
              <option value="ALL">All Order Types</option>
              <option value="WHOLESALER">Internal Wholesale</option>
              <option value="RESTAURANT">External Wholesale</option>
              <option value="RETAIL">Retail / Guest</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded bg-white text-slate-700"
            >
              <option value="ACTIVE">All Active (excl. Cancelled)</option>
              <option value="PENDING">Pending Only</option>
              <option value="PROCESSING">Processing Only</option>
              <option value="SHIPPED">Shipped Only</option>
              <option value="DELIVERED">Delivered Only</option>
            </select>

            {stores.length > 0 && (
              <select
                value={storeFilter}
                onChange={(e) => setStoreFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded bg-white text-slate-700"
              >
                <option value="ALL">All Stores</option>
                {stores.map((s) => (
                  <option key={s.id} value={String(s.id)}>{s.name}</option>
                ))}
              </select>
            )}

            <div className="inline-flex border border-slate-200 rounded bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("full")}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                  viewMode === "full" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                }`}
              >
                Full Grid
              </button>
              <button
                type="button"
                onClick={() => setViewMode("ordered_only")}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                  viewMode === "ordered_only" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                }`}
              >
                Ordered Only
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowOrderList((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00694C] hover:underline cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            {filteredOrders.length} {filteredOrders.length === 1 ? "order" : "orders"} combined
          </button>
        </div>

        {/* Optional expandable list of included orders */}
        {showOrderList && filteredOrders.length > 0 && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
            {filteredOrders.map((o) => (
              <Link
                key={o.order_number}
                href={`/dashboard/orders/${o.order_number}/invoice`}
                className="px-2 py-1 rounded bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-700 hover:border-[#00694C] hover:text-[#00694C] no-underline"
              >
                #{o.order_number} ({o.customer_name || "Guest"} · €{Number(o.total_amount || 0).toFixed(2)})
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Print isolation styles (same as Internal Wholesale invoice) */}
      <style>{`
        @media print {
          html, body {
            background-color: white !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body * {
            visibility: hidden !important;
          }
          #daily-invoice-print-area, #daily-invoice-print-area * {
            visibility: visible !important;
          }
          #daily-invoice-print-area {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          @page {
            margin: 10mm;
          }
        }
      `}</style>

      {/* Consolidated Picking-Grid Invoice (Exact Internal Wholesale Format) */}
      <div id="daily-invoice-print-area" className="w-full">
        <div className="bg-white border border-slate-200 rounded-lg shadow-sm max-w-4xl mx-auto print:shadow-none print:border-0 print:max-w-none">
          <div className="p-3 sm:p-4 print:p-6" style={{ minHeight: "297mm", margin: "0 auto" }}>
            {/* Header matching Internal Wholesale invoice */}
            <div className="flex flex-wrap justify-between items-end gap-2 border-b-2 border-black pb-1.5 mb-3">
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold text-black uppercase tracking-wide">
                  Tienda: {storeName}
                </h1>
                <span className="px-1.5 py-0.5 text-[9px] font-bold rounded uppercase tracking-wider bg-emerald-100 text-emerald-800">
                  {segmentBadgeText}
                </span>
              </div>
              <div className="text-xs font-bold text-black">
                #{docCode} | Fecha: {dateLabel} {!isFullDay && `(${timeLabel})`}
              </div>
            </div>

            {/* Items Grid */}
            {isLoading ? (
              <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="w-5 h-5 animate-spin" /> Loading orders &amp; catalog…
              </div>
            ) : Object.keys(productsByCategoryAndSub).length > 0 ? (
              <div className="mb-4 space-y-3">
                {Object.entries(productsByCategoryAndSub)
                  .sort(([catA, subA], [catB, subB]) => {
                    const prioA = getCategoryPriority(catA);
                    const prioB = getCategoryPriority(catB);
                    if (prioA !== prioB) return prioA - prioB;

                    const hasOrderedA = Object.values(subA).some((arr) =>
                      arr.some((p) => combinedByProductId.has(String(p.id)))
                    );
                    const hasOrderedB = Object.values(subB).some((arr) =>
                      arr.some((p) => combinedByProductId.has(String(p.id)))
                    );
                    if (hasOrderedA && !hasOrderedB) return -1;
                    if (!hasOrderedA && hasOrderedB) return 1;

                    return catA.localeCompare(catB);
                  })
                  .map(([category, subcategories]) => (
                    <div key={category} className="break-inside-avoid">
                      {/* Category Bar */}
                      <div className="bg-slate-200 print:bg-slate-200 border-b border-slate-300 px-2.5 py-0.5 mb-1.5 rounded-t-sm flex items-center justify-between">
                        <h4 className="text-[11px] font-black text-slate-800 uppercase tracking-widest">
                          {category}
                        </h4>
                      </div>

                      {Object.entries(subcategories)
                        .sort(([subA, prodsA], [subB, prodsB]) => {
                          const hasOrderedA = prodsA.some((p) => combinedByProductId.has(String(p.id)));
                          const hasOrderedB = prodsB.some((p) => combinedByProductId.has(String(p.id)));
                          if (hasOrderedA && !hasOrderedB) return -1;
                          if (!hasOrderedA && hasOrderedB) return 1;
                          if (subA === "General" || subA === "Others") return 1;
                          if (subB === "General" || subB === "Others") return -1;
                          return subA.localeCompare(subB);
                        })
                        .map(([subcat, prods]) => (
                          <div key={subcat} className="mb-2">
                            <div className="bg-slate-100 print:bg-slate-100 border border-b-0 border-slate-300 px-2 py-0.5 rounded-t-sm inline-block">
                              <h5 className="text-[9.5px] font-bold text-slate-700 uppercase tracking-wider">
                                {subcat}
                              </h5>
                            </div>

                            {/* 4-column picking grid */}
                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 border-l border-t border-slate-300">
                              {prods
                                .sort((p1, p2) => {
                                  const o1 = combinedByProductId.has(String(p1.id)) ? 1 : 0;
                                  const o2 = combinedByProductId.has(String(p2.id)) ? 1 : 0;
                                  if (o1 !== o2) return o2 - o1;
                                  return String(p1.name || "").localeCompare(String(p2.name || ""));
                                })
                                .map((p) => {
                                  const agg = combinedByProductId.get(String(p.id));
                                  const classCode = formatClass(p.variant || agg?.classCode || p.quality);
                                  const combinedQtyLabel = agg ? formatUnitSummary(agg.unitTotals) : "";

                                  return (
                                    <div
                                      key={p.id}
                                      className={`flex items-center justify-between border-r border-b border-slate-300 px-2 py-1 text-[11px] leading-tight ${
                                        agg ? "bg-slate-50 print:bg-slate-50 font-medium" : "bg-white"
                                      }`}
                                      style={{ minHeight: "30px" }}
                                    >
                                      <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1 py-0.5">
                                        <span
                                          className={`uppercase truncate ${
                                            agg ? "font-bold text-slate-900 text-[11px]" : "text-slate-700 text-[10.5px]"
                                          }`}
                                          title={p.name}
                                        >
                                          {p.name}
                                        </span>

                                        {agg && (
                                          <div className="inline-flex items-center gap-1 shrink-0">
                                            <span className="inline-flex items-center px-1.5 py-[1px] bg-slate-200/90 print:bg-slate-200 text-slate-900 rounded font-black text-[10px] whitespace-nowrap">
                                              {combinedQtyLabel}
                                            </span>

                                            {classCode && (
                                              <span className="inline-flex items-center px-1 py-[1px] bg-slate-800 print:bg-slate-800 text-white rounded font-black text-[9px] uppercase tracking-tight shrink-0">
                                                {classCode}
                                              </span>
                                            )}
                                          </div>
                                        )}
                                      </div>

                                      {!agg && (
                                        <div className="w-7 shrink-0 flex items-center justify-end pl-1">
                                          <span className="w-5 h-3.5 border border-dashed border-slate-300 rounded-[2px]" />
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                            </div>
                          </div>
                        ))}
                    </div>
                  ))}
              </div>
            ) : (
              <div className="p-8 text-center text-slate-400 border border-slate-200 rounded-lg text-sm">
                No orders found for {dateLabel} ({timeLabel}).
              </div>
            )}

            {/* Footer Totals (no per-item price, accurate combined total) */}
            <div className="mt-4 pt-2 border-t-2 border-black flex flex-wrap justify-between items-center gap-2 text-xs text-slate-800">
              <div className="flex flex-wrap items-center gap-3">
                <span>Orders: <strong className="text-black">{filteredOrders.length}</strong></span>
                <span>Total Items: <strong className="text-black">{totalOrderedLines}</strong></span>
                <span>Total Units: <strong className="text-black">{totalQuantityCount}</strong></span>
              </div>
              <div className="text-sm font-black text-black">
                Total: €{grandTotal.toFixed(2)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
