"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { Plus, Trash2, Search, Loader2, Save, X, AlertCircle } from "lucide-react";
import api from "@/app/dashboard/_lib/api";
import { DEFAULT_INVOICE_LOGO } from "./InvoiceLayouts";

function toNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function fmtEur(n) {
  return Number(n || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function buildInitialHeader(order) {
  const sub = toNum(order?.cart_subtotal, 0);
  const tot = toNum(order?.total_amount, 0);
  const promo = toNum(order?.promo_discount, 0);
  const derivedShip = Math.max(0, Math.round((tot - Math.max(0, sub - promo)) * 100) / 100);
  return {
    customer_name: order?.customer_name || "",
    customer_email: order?.customer_email || "",
    customer_phone: order?.customer_phone || "",
    street_address: order?.street_address || "",
    city: order?.city || "",
    postcode: order?.postcode || "",
    status: String(order?.status || "PENDING").toUpperCase(),
    payment_method: order?.payment_method || "cash",
    payment_status: String(order?.payment_status || "PENDING").toUpperCase(),
    tracking_number: order?.tracking_number || "",
    delivery_date: order?.delivery_date || "",
    delivery_slot_label: order?.delivery_slot_label || "",
    shipping_fee: derivedShip.toFixed(2),
  };
}

function buildInitialRows(order) {
  const items = Array.isArray(order?.items) ? order.items : [];
  return items.map((it, idx) => ({
    rowKey: `row-${it.id || idx}`,
    id: it.id || null,
    product: it.product || null,
    name: it.product_name || `Product #${it.product}`,
    unit_name: it.unit_name || it.size_name || "",
    quantity: String(it.quantity ?? 1),
    unit_price: Number(it.unit_price || 0).toFixed(2),
    line_total_override:
      it.line_total_override !== null && it.line_total_override !== undefined
        ? Number(it.line_total_override).toFixed(2)
        : "",
  }));
}

export default function InvoiceEditor({
  order,
  storeName = "El-Arbol",
  logoUrl = DEFAULT_INVOICE_LOGO,
  contactEmail = "",
  contactPhone = "",
  contactAddress = "",
  onCancel,
  onSaved,
}) {
  const [header, setHeader] = useState(() => buildInitialHeader(order));
  const [rows, setRows] = useState(() => buildInitialRows(order));
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [showAdd, setShowAdd] = useState(false);
  const [search, setSearch] = useState("");
  const [catalog, setCatalog] = useState([]);
  const [units, setUnits] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const nextIdRef = useRef(1);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get("/api/products/display-units/").catch(() => []),
      api.get("/api/products/products/", { page_size: 500 }).catch(() => []),
    ]).then(([uRes, pRes]) => {
      if (!active) return;
      setUnits(Array.isArray(uRes) ? uRes : uRes?.results || []);
      setCatalog(Array.isArray(pRes) ? pRes : pRes?.results || []);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleToggleAdd = () => {
    setShowAdd((v) => !v);
    if (!catalog.length) {
      setLoadingCatalog(true);
      api
        .get("/api/products/products/", { page_size: 500 })
        .then((res) => setCatalog(Array.isArray(res) ? res : res?.results || []))
        .catch(() => {})
        .finally(() => setLoadingCatalog(false));
    }
  };

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q ? catalog.filter((p) => String(p.name || "").toLowerCase().includes(q)) : catalog;
    return list.slice(0, 15);
  }, [catalog, search]);

  const addProductRow = (prod) => {
    const isWs = Boolean(order?.is_wholesale_order);
    const defaultPrice = isWs
      ? Number(prod.wholesale_discount_price || prod.wholesale_price || prod.discount_price || prod.price || 0)
      : Number(prod.discount_price || prod.price || 0);
    const defaultUnit = (isWs ? prod.wholesale_unit : prod.unit) || prod.unit || "";
    const rowId = nextIdRef.current++;
    setRows((prev) => [
      ...prev,
      {
        rowKey: `new-${rowId}`,
        id: null,
        product: prod.id,
        name: prod.name,
        unit_name: String(defaultUnit).replace(/^per\s+/i, "").trim().toUpperCase(),
        quantity: "1",
        unit_price: defaultPrice.toFixed(2),
        line_total_override: "",
      },
    ]);
    setSearch("");
    setShowAdd(false);
  };

  const updateRow = (idx, field, value) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, [field]: value } : r)));
  };

  const removeRow = (idx) => {
    setRows((prev) => prev.filter((_, i) => i !== idx));
  };

  const lineAmount = (row) => {
    if (row.line_total_override !== "" && row.line_total_override !== null) {
      return toNum(row.line_total_override, 0);
    }
    return Math.round(Math.max(0, toNum(row.quantity, 0)) * Math.max(0, toNum(row.unit_price, 0)) * 100) / 100;
  };

  const subtotal = useMemo(
    () => Math.round(rows.reduce((sum, r) => sum + lineAmount(r), 0) * 100) / 100,
    [rows]
  );
  const promo = toNum(order?.promo_discount, 0);
  const shipping = Math.max(0, toNum(header.shipping_fee, 0));
  const total = Math.round((Math.max(0, subtotal - promo) + shipping) * 100) / 100;

  const handleSave = async () => {
    setError("");
    if (rows.length === 0) {
      setError("Invoice must contain at least one line item.");
      return;
    }
    for (const r of rows) {
      if (toNum(r.quantity, 0) < 1) {
        setError(`Quantity must be at least 1 for "${r.name}".`);
        return;
      }
      if (toNum(r.unit_price, -1) < 0) {
        setError(`Unit price cannot be negative for "${r.name}".`);
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        ...header,
        shipping_fee: header.shipping_fee === "" ? "0.00" : header.shipping_fee,
        reason: reason.trim(),
        items: rows.map((r) => ({
          ...(r.id ? { id: r.id } : {}),
          product: r.product,
          unit_name: r.unit_name,
          quantity: Math.round(toNum(r.quantity, 1)),
          unit_price: r.unit_price,
          line_total_override: r.line_total_override === "" ? null : r.line_total_override,
        })),
      };
      const updated = await api.post(
        `/api/orders/${encodeURIComponent(order.order_number)}/admin-invoice-edit/`,
        payload
      );
      onSaved?.(updated);
    } catch (err) {
      setError(err?.message || "Failed to save invoice changes.");
    } finally {
      setSaving(false);
    }
  };

  const formattedDate = order?.ordered_at
    ? new Date(order.ordered_at).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" })
    : "—";
  const resolvedLogo = logoUrl || DEFAULT_INVOICE_LOGO;

  const inputCls =
    "w-full px-2 py-1 text-xs text-slate-900 bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-sm";

  return (
    <div className="bg-white border border-slate-300 max-w-[210mm] mx-auto text-slate-900">
      {/* Top Edit Mode Bar */}
      <div className="bg-slate-50 border-b border-slate-300 px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold text-slate-700">
          Editing Invoice #{order?.order_number} <span className="text-slate-400 font-normal">· Admin only · All changes audited</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer disabled:opacity-50"
          >
            <X className="w-3.5 h-3.5" /> Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#00694C] hover:bg-[#085041] text-white cursor-pointer disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Invoice
          </button>
        </div>
      </div>

      <div className="p-6 sm:p-10 space-y-6">
        {error && (
          <div className="flex items-center gap-2 px-3 py-2 text-xs text-red-700 bg-red-50 border border-red-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start gap-6 pb-5 border-b-2 border-slate-900">
          <div className="flex items-start gap-4">
            <img src={resolvedLogo} alt={storeName} className="w-[64px] h-[64px] object-contain shrink-0" />
            <div className="leading-snug">
              <h1 className="text-lg font-bold tracking-wide uppercase">{storeName}</h1>
              <p className="text-xs text-slate-700">Frutas y Verduras S.L.</p>
              <div className="mt-1 text-xs text-slate-600">
                {contactAddress && <p>{contactAddress}</p>}
                {[contactEmail, contactPhone].filter(Boolean).join(" · ")}
              </div>
            </div>
          </div>

          <div className="sm:text-right w-full sm:w-56 space-y-1.5 text-xs">
            <h2 className="text-xl font-bold tracking-widest uppercase">Invoice</h2>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Invoice No.</span>
              <span className="font-semibold tabular-nums">#{order?.order_number}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Date</span>
              <span className="tabular-nums">{formattedDate}</span>
            </div>
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <label className="text-slate-500 shrink-0">Status</label>
              <select
                value={header.status}
                onChange={(e) => setHeader((h) => ({ ...h, status: e.target.value }))}
                className="px-2 py-1 text-xs bg-white border border-slate-300 rounded-sm focus:border-slate-900 focus:outline-none"
              >
                <option value="PENDING">Pending</option>
                <option value="PROCESSING">Processing</option>
                <option value="SHIPPED">Shipped</option>
                <option value="DELIVERED">Delivered</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>
          </div>
        </div>

        {/* Bill To & Payment Details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 text-xs">
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider pb-1 border-b border-slate-300">
              Bill To
            </p>
            <input
              type="text"
              value={header.customer_name}
              onChange={(e) => setHeader((h) => ({ ...h, customer_name: e.target.value }))}
              placeholder="Customer Name"
              className={inputCls}
            />
            <input
              type="email"
              value={header.customer_email}
              onChange={(e) => setHeader((h) => ({ ...h, customer_email: e.target.value }))}
              placeholder="Customer Email"
              className={inputCls}
            />
            <input
              type="text"
              value={header.customer_phone}
              onChange={(e) => setHeader((h) => ({ ...h, customer_phone: e.target.value }))}
              placeholder="Phone Number"
              className={inputCls}
            />
            <input
              type="text"
              value={header.street_address}
              onChange={(e) => setHeader((h) => ({ ...h, street_address: e.target.value }))}
              placeholder="Street Address"
              className={inputCls}
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={header.city}
                onChange={(e) => setHeader((h) => ({ ...h, city: e.target.value }))}
                placeholder="City"
                className={inputCls}
              />
              <input
                type="text"
                value={header.postcode}
                onChange={(e) => setHeader((h) => ({ ...h, postcode: e.target.value }))}
                placeholder="Postcode"
                className={inputCls}
              />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider pb-1 border-b border-slate-300">
              Payment Details
            </p>
            <div className="grid grid-cols-[110px_1fr] items-center gap-2">
              <label className="text-slate-500">Method</label>
              <input
                type="text"
                value={header.payment_method}
                onChange={(e) => setHeader((h) => ({ ...h, payment_method: e.target.value }))}
                placeholder="cash / card / tpv"
                className={inputCls}
              />
            </div>
            <div className="grid grid-cols-[110px_1fr] items-center gap-2">
              <label className="text-slate-500">Payment Status</label>
              <select
                value={header.payment_status}
                onChange={(e) => setHeader((h) => ({ ...h, payment_status: e.target.value }))}
                className={inputCls}
              >
                <option value="PENDING">Pending</option>
                <option value="UNPAID">Unpaid</option>
                <option value="PAID">Paid</option>
                <option value="FAILED">Failed</option>
                <option value="REFUNDED">Refunded</option>
              </select>
            </div>
            <div className="grid grid-cols-[110px_1fr] items-center gap-2">
              <label className="text-slate-500">Tracking No.</label>
              <input
                type="text"
                value={header.tracking_number}
                onChange={(e) => setHeader((h) => ({ ...h, tracking_number: e.target.value }))}
                placeholder="Optional"
                className={inputCls}
              />
            </div>
            <div className="grid grid-cols-[110px_1fr] items-center gap-2">
              <label className="text-slate-500">Delivery Date</label>
              <input
                type="text"
                value={header.delivery_date}
                onChange={(e) => setHeader((h) => ({ ...h, delivery_date: e.target.value }))}
                placeholder="YYYY-MM-DD"
                className={inputCls}
              />
            </div>
            <div className="grid grid-cols-[110px_1fr] items-center gap-2">
              <label className="text-slate-500">Delivery Slot</label>
              <input
                type="text"
                value={header.delivery_slot_label}
                onChange={(e) => setHeader((h) => ({ ...h, delivery_slot_label: e.target.value }))}
                placeholder="e.g. 12:00 - 14:00"
                className={inputCls}
              />
            </div>
          </div>
        </div>

        {/* Unit datalist for quick selection */}
        <datalist id="invoice-edit-units">
          {units.map((u) => (
            <option key={u.id} value={u.abbreviation || u.name}>
              {u.name}
            </option>
          ))}
        </datalist>

        {/* Editable Items Table */}
        <div className="space-y-2">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-xs border-collapse">
              <thead>
                <tr className="border-y border-slate-900 text-[11px] font-bold uppercase tracking-wider">
                  <th className="py-2 pr-2 text-left w-8">#</th>
                  <th className="py-2 px-2 text-left">Description</th>
                  <th className="py-2 px-2 text-center w-24">Unit</th>
                  <th className="py-2 px-2 text-center w-20">Qty</th>
                  <th className="py-2 px-2 text-right w-24">Unit Price (€)</th>
                  <th className="py-2 px-2 text-right w-28">Amount (€)</th>
                  <th className="py-2 pl-2 text-center w-10"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr key={row.rowKey} className="border-b border-slate-200">
                    <td className="py-2 pr-2 text-slate-500 tabular-nums">{idx + 1}</td>
                    <td className="py-2 px-2 font-medium text-slate-900">{row.name}</td>
                    <td className="py-2 px-2">
                      <input
                        type="text"
                        list="invoice-edit-units"
                        value={row.unit_name}
                        onChange={(e) => updateRow(idx, "unit_name", e.target.value)}
                        placeholder="KG"
                        className={`${inputCls} text-center uppercase`}
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={row.quantity}
                        onChange={(e) => updateRow(idx, "quantity", e.target.value)}
                        className={`${inputCls} text-center tabular-nums`}
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.unit_price}
                        onChange={(e) => updateRow(idx, "unit_price", e.target.value)}
                        className={`${inputCls} text-right tabular-nums`}
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.line_total_override}
                        onChange={(e) => updateRow(idx, "line_total_override", e.target.value)}
                        placeholder={fmtEur(toNum(row.quantity, 0) * toNum(row.unit_price, 0))}
                        title="Leave blank for auto (Qty × Price), or enter override"
                        className={`${inputCls} text-right tabular-nums font-semibold`}
                      />
                    </td>
                    <td className="py-2 pl-2 text-center">
                      <button
                        type="button"
                        onClick={() => removeRow(idx)}
                        disabled={rows.length <= 1}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                        title="Remove line"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Add Product */}
          <div className="relative">
            <button
              type="button"
              onClick={handleToggleAdd}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-dashed border-slate-400 hover:border-slate-900 text-slate-700 hover:text-slate-900 bg-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Product Line
            </button>

            {showAdd && (
              <div className="mt-2 p-2.5 border border-slate-300 bg-white shadow-lg max-w-md">
                <div className="relative mb-2">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search product name..."
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-300 focus:border-slate-900 focus:outline-none"
                    autoFocus
                  />
                </div>
                {loadingCatalog ? (
                  <div className="py-4 text-center text-xs text-slate-400 flex items-center justify-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading products...
                  </div>
                ) : (
                  <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                    {filteredCatalog.length > 0 ? (
                      filteredCatalog.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => addProductRow(p)}
                          className="w-full flex items-center justify-between gap-2 px-2 py-2 text-left text-xs hover:bg-slate-50 cursor-pointer"
                        >
                          <span className="font-medium text-slate-900 truncate">{p.name}</span>
                          <span className="text-slate-500 tabular-nums shrink-0">
                            €{Number(order?.is_wholesale_order ? (p.wholesale_discount_price || p.wholesale_price || p.price) : (p.discount_price || p.price)).toFixed(2)}
                          </span>
                        </button>
                      ))
                    ) : (
                      <div className="py-4 text-center text-xs text-slate-400">No products found</div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Totals & Audit Reason */}
        <div className="flex flex-col sm:flex-row justify-between items-start gap-6 pt-2">
          <div className="w-full sm:max-w-xs space-y-1.5 text-xs">
            <label className="block font-bold uppercase tracking-wider text-slate-700 text-[11px]">
              Reason / Audit Note (Optional)
            </label>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Updated final weight & customer phone"
              className={inputCls}
            />
          </div>

          <table className="w-full sm:w-72 text-xs border-collapse">
            <tbody>
              <tr>
                <td className="py-1.5 text-slate-600">Subtotal (Excl. Tax)</td>
                <td className="py-1.5 text-right tabular-nums">€{fmtEur(subtotal / 1.21)}</td>
              </tr>
              <tr>
                <td className="py-1.5 text-slate-600">IVA (21%)</td>
                <td className="py-1.5 text-right tabular-nums">€{fmtEur(subtotal - subtotal / 1.21)}</td>
              </tr>
              <tr className="border-t border-slate-200">
                <td className="py-1.5 text-slate-600">Subtotal (Incl. Tax)</td>
                <td className="py-1.5 text-right font-medium tabular-nums">€{fmtEur(subtotal)}</td>
              </tr>
              {promo > 0 && (
                <tr>
                  <td className="py-1.5 text-slate-600">Discount</td>
                  <td className="py-1.5 text-right tabular-nums text-red-700">-€{fmtEur(promo)}</td>
                </tr>
              )}
              <tr>
                <td className="py-1.5 text-slate-600">Shipping (€)</td>
                <td className="py-1.5 text-right w-28">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={header.shipping_fee}
                    onChange={(e) => setHeader((h) => ({ ...h, shipping_fee: e.target.value }))}
                    className={`${inputCls} text-right tabular-nums`}
                  />
                </td>
              </tr>
              <tr className="border-t-2 border-b-2 border-slate-900">
                <td className="py-2.5 text-sm font-bold uppercase tracking-wide">Total</td>
                <td className="py-2.5 text-right text-base font-bold tabular-nums">€{fmtEur(total)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
