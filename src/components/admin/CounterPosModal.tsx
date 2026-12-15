"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  KeyRound,
  Package,
  Printer,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import { AddonCatalogItemDTO, getAddonStockStatus } from "@/lib/addon-presets";
import { AddonItemThumbnail } from "@/components/admin/AddonItemPhoto";
import { ThermalSlipData } from "@/components/admin/ThermalReceiptSlip";

export interface PosTargetSession {
  id: string;
  sessionId: string;
  source: "WALKIN" | "ONLINE" | "MEMBER";
  customerName: string;
  customerPhone?: string | null;
  lockerNumber?: string | null;
}

interface CounterPosModalProps {
  isOpen: boolean;
  session: PosTargetSession | null; // null => Standalone Quick POS Sale
  onClose: () => void;
  onSuccess: (msg: string, slip?: ThermalSlipData) => void;
  onError: (msg: string) => void;
  onDepositUpdated?: () => void;
}

export default function CounterPosModal({
  isOpen,
  session,
  onClose,
  onSuccess,
  onError,
  onDepositUpdated,
}: CounterPosModalProps) {
  const [catalog, setCatalog] = useState<AddonCatalogItemDTO[]>([]);
  const [sessionOrders, setSessionOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryTab, setCategoryTab] = useState<"ALL" | "SALE" | "RENTAL" | "DEPOSIT">("ALL");

  // Cart State
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<"CASH" | "UPI">("CASH");
  const [lockerNumber, setLockerNumber] = useState("");
  const [customerName, setCustomerName] = useState("Walk-up Customer");
  const [settlingOrderId, setSettlingOrderId] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (session?.source === "WALKIN") qs.set("walkInId", session.id);
      if (session?.source === "ONLINE") qs.set("bookingId", session.id);
      if (session?.source === "MEMBER") qs.set("memberCheckInId", session.id);

      const res = await fetch(`/api/admin/addons${qs.toString() ? `?${qs.toString()}` : ""}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "Could not load counter catalog.");
      }
      const json = await res.json();
      setCatalog(json.items || []);
      setSessionOrders(json.sessionOrders || []);
    } catch (err: any) {
      onError(err?.message || "Failed to load counter catalog.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setQuantities({});
    setMethod("CASH");
    setSearchQuery("");
    setCategoryTab("ALL");
    setLockerNumber(session?.lockerNumber || "");
    setCustomerName(session?.customerName || "Walk-up Customer");
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, session?.id, session?.source]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalog.filter((item) => {
      if (categoryTab !== "ALL" && item.category !== categoryTab) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.sku || "").toLowerCase().includes(q)
      );
    });
  }, [catalog, categoryTab, searchQuery]);

  const cartSummary = useMemo(() => {
    const lines: {
      item: AddonCatalogItemDTO;
      qty: number;
      fee: number;
      deposit: number;
    }[] = [];
    let feeTotal = 0;
    let depositTotal = 0;
    let requiresLockerHint = false;

    for (const item of catalog) {
      const qty = quantities[item.id] || 0;
      if (qty <= 0) continue;
      const fee = Math.round((item.unitPrice || 0) * qty * 100) / 100;
      const deposit = Math.round((item.depositAmount || 0) * qty * 100) / 100;
      feeTotal += fee;
      depositTotal += deposit;
      if (item.trackLocker) requiresLockerHint = true;
      lines.push({ item, qty, fee, deposit });
    }

    return {
      lines,
      feeTotal: Math.round(feeTotal * 100) / 100,
      depositTotal: Math.round(depositTotal * 100) / 100,
      grandTotal: Math.round((feeTotal + depositTotal) * 100) / 100,
      requiresLockerHint,
    };
  }, [catalog, quantities]);

  if (!isOpen) return null;

  const setItemQty = (item: AddonCatalogItemDTO, nextQty: number) => {
    const maxAllowed = item.trackStock ? Math.max(0, item.stockQty) : 50;
    const clamped = Math.max(0, Math.min(maxAllowed, nextQty));
    setQuantities((prev) => ({ ...prev, [item.id]: clamped }));
  };

  const handleCheckout = async (withSlip: boolean) => {
    if (cartSummary.lines.length === 0) return;
    setSubmitting(true);
    try {
      const addons = cartSummary.lines.map((l) => ({
        addonId: l.item.id,
        quantity: l.qty,
        lockerNumber: lockerNumber.trim() || undefined,
      }));

      const res = await fetch("/api/admin/addons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ADD_CHARGE",
          walkInId: session?.source === "WALKIN" ? session.id : undefined,
          bookingId: session?.source === "ONLINE" ? session.id : undefined,
          memberCheckInId: session?.source === "MEMBER" ? session.id : undefined,
          standaloneSale: !session,
          customerName: !session ? customerName.trim() || "Walk-up Customer" : undefined,
          addons,
          paymentMethod: method,
          lockerNumber: lockerNumber.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to charge add-ons.");

      const totalCollected = (json.addonFeeTotal || 0) + (json.depositTotal || 0);
      const buyer = session?.customerName || customerName.trim() || "Walk-up Customer";

      let slip: ThermalSlipData | undefined;
      if (withSlip) {
        const nowStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        slip = {
          title: session ? "COUNTER ADD-ON SLIP" : "COUNTER POS RECEIPT",
          referenceId: session ? session.id : `POS-${Date.now().toString().slice(-6)}`,
          customerName: buyer,
          customerPhone: session?.customerPhone || null,
          sessionType: session ? `${session.source} ADD-ON` : "DIRECT COUNTER SALE",
          dateStr: nowStr,
          lockerNumber: lockerNumber.trim() || session?.lockerNumber || null,
          lineItems: cartSummary.lines.map((l) => ({
            label: `${l.item.name} x${l.qty}${l.deposit > 0 ? " (+Dep)" : ""}`,
            amount: l.fee + l.deposit,
          })),
          totalAmount: totalCollected,
          paidAmount: totalCollected,
          paymentMethod: method,
          notes:
            json.depositTotal > 0
              ? `Includes ₹${json.depositTotal} refundable rental/locker deposit.`
              : undefined,
        };
      }

      onSuccess(`Charged ₹${totalCollected} (${method}) for ${buyer}.`, slip);
    } catch (err: any) {
      onError(err.message || "Failed to record POS sale.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSettleExistingOrder = async (
    orderId: string,
    action: "RETURN_DEPOSIT" | "FORFEIT_DEPOSIT",
    refundMethod: "CASH" | "UPI" = "CASH"
  ) => {
    setSettlingOrderId(orderId);
    try {
      const res = await fetch("/api/admin/addons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, orderId, refundMethod }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Deposit update failed.");
      await loadData();
      onDepositUpdated?.();
    } catch (err: any) {
      onError(err.message || "Deposit settlement failed.");
    } finally {
      setSettlingOrderId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-sm">
      <div
        className="w-full max-w-3xl bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]"
        role="dialog"
        aria-modal="true"
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0284C7] text-white flex items-center justify-center shrink-0">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {session ? `Counter POS · ${session.customerName}` : "Quick Counter POS Sale"}
              </h3>
              <p className="text-xs text-slate-500">
                {session
                  ? `Attach gear sales, rentals, or deposits to ${session.source} session`
                  : "Sell shampoo, goggles, tubes, or rentals directly without swim admission"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body Split */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-slate-200">
          {/* Left: Product Grid & Search */}
          <div className="md:col-span-7 p-4 space-y-3">
            {/* Search & Category Tabs */}
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search shampoo, tube, goggles, SKU..."
                  className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                />
              </div>
              <div className="flex items-center gap-1 overflow-x-auto text-xs">
                {(["ALL", "SALE", "RENTAL", "DEPOSIT"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setCategoryTab(tab)}
                    className={`px-2.5 py-1.5 rounded-lg font-bold border whitespace-nowrap ${
                      categoryTab === tab
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {tab === "ALL" ? "All" : tab.charAt(0) + tab.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="py-12 text-center text-xs text-slate-400">
                Loading counter catalog &amp; inventory...
              </div>
            ) : filteredCatalog.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">
                No matching items found. Add items in Settings / Counter Add-ons.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {filteredCatalog.map((item) => {
                  const qty = quantities[item.id] || 0;
                  const unitTotal = (item.unitPrice || 0) + (item.depositAmount || 0);
                  const stockStatus = getAddonStockStatus(item);
                  const isOut = stockStatus === "OUT";
                  const atMax = item.trackStock && qty >= item.stockQty;

                  return (
                    <div
                      key={item.id}
                      className={`p-3 rounded-xl border transition-colors flex flex-col justify-between gap-2 ${
                        isOut
                          ? "bg-slate-50 border-slate-200 opacity-60"
                          : qty > 0
                          ? "bg-sky-50/70 border-[#0284C7]"
                          : "bg-white border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <div
                        onClick={() => {
                          if (!isOut && !atMax) setItemQty(item, qty + 1);
                        }}
                        className={`flex items-start gap-2.5 ${
                          !isOut && !atMax ? "cursor-pointer" : ""
                        }`}
                      >
                        <AddonItemThumbnail
                          name={item.name}
                          imageUrl={item.imageUrl}
                          category={item.category}
                          trackLocker={item.trackLocker}
                          size="lg"
                        />

                        <div className="flex-1 min-w-0 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 truncate">
                              {item.name}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                              <span
                                className={`text-xs font-bold px-1.5 py-0.5 rounded ${
                                  item.category === "SALE"
                                    ? "bg-emerald-50 text-emerald-700"
                                    : item.category === "RENTAL"
                                    ? "bg-indigo-50 text-indigo-700"
                                    : "bg-amber-50 text-amber-800"
                                }`}
                              >
                                {item.category}
                              </span>
                              {item.trackStock && (
                                <span
                                  className={`text-xs font-bold px-1.5 py-0.5 rounded tabular-nums ${
                                    stockStatus === "OUT"
                                      ? "bg-rose-100 text-rose-700"
                                      : stockStatus === "LOW"
                                      ? "bg-amber-100 text-amber-800"
                                      : "bg-slate-100 text-slate-600"
                                  }`}
                                >
                                  {isOut ? "OUT" : `${item.stockQty} left`}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="text-xs tabular-nums font-bold text-slate-900">
                              ₹{unitTotal}
                            </div>
                            {item.depositAmount > 0 && (
                              <div className="text-xs text-slate-500">
                                +₹{item.depositAmount} dep
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t border-slate-100/80">
                        <button
                          type="button"
                          disabled={isOut || atMax}
                          onClick={() => setItemQty(item, qty + 1)}
                          className="text-xs font-bold text-[#0284C7] hover:underline disabled:opacity-40 disabled:no-underline"
                        >
                          {isOut ? "Out of stock" : qty === 0 ? "+ Quick Add" : `${qty} selected`}
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={qty <= 0}
                            onClick={() => setItemQty(item, qty - 1)}
                            className="w-7 h-7 rounded-lg border border-slate-200 bg-white font-bold text-xs disabled:opacity-40"
                          >
                            -
                          </button>
                          <span className="w-6 text-center tabular-nums font-bold text-xs tabular-nums">
                            {qty}
                          </span>
                          <button
                            type="button"
                            disabled={isOut || atMax}
                            onClick={() => setItemQty(item, qty + 1)}
                            className="w-7 h-7 rounded-lg border border-slate-200 bg-white font-bold text-xs disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Existing Session Add-ons & Quick Deposit Return */}
            {session && sessionOrders.length > 0 && (
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-slate-500" />
                  <span>Already Attached to {session.customerName} ({sessionOrders.length})</span>
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {sessionOrders.map((ord) => (
                    <div
                      key={ord.id}
                      className="px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-slate-800">
                          {ord.itemName} ×{ord.quantity}
                        </span>
                        {ord.lockerNumber && (
                          <span className="ml-1.5 tabular-nums text-xs text-slate-500">
                            (#{ord.lockerNumber})
                          </span>
                        )}
                        <div className="text-xs text-slate-500 tabular-nums">
                          Fee ₹{ord.feeTotal} · Deposit ₹{ord.depositTotal} ({ord.depositStatus})
                        </div>
                      </div>
                      {ord.depositStatus === "HELD" && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={settlingOrderId === ord.id}
                            onClick={() =>
                              handleSettleExistingOrder(ord.id, "RETURN_DEPOSIT", "CASH")
                            }
                            className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
                          >
                            Cash
                          </button>
                          <button
                            type="button"
                            disabled={settlingOrderId === ord.id}
                            onClick={() =>
                              handleSettleExistingOrder(ord.id, "RETURN_DEPOSIT", "UPI")
                            }
                            className="px-2 py-1 rounded border border-emerald-200 text-emerald-700 hover:bg-emerald-50 font-bold text-xs"
                          >
                            UPI
                          </button>
                          <button
                            type="button"
                            disabled={settlingOrderId === ord.id}
                            onClick={() =>
                              handleSettleExistingOrder(ord.id, "FORFEIT_DEPOSIT")
                            }
                            className="px-2 py-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold text-xs"
                          >
                            Forfeit
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right: Cart & Payment */}
          <div className="md:col-span-5 p-4 bg-slate-50/70 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">
                  Order Summary ({cartSummary.lines.length})
                </span>
                {cartSummary.lines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setQuantities({})}
                    className="text-xs font-semibold text-slate-500 hover:text-rose-600 inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Clear
                  </button>
                )}
              </div>

              {cartSummary.lines.length === 0 ? (
                <div className="p-6 rounded-xl border border-dashed border-slate-200 bg-white text-center text-xs text-slate-400">
                  Tap items on the left to build a counter order.
                </div>
              ) : (
                <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-48 overflow-y-auto text-xs">
                  {cartSummary.lines.map((line) => (
                    <div
                      key={line.item.id}
                      className="px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          {line.item.name} ×{line.qty}
                        </div>
                        {line.deposit > 0 && (
                          <div className="text-xs text-amber-700">
                            Fee ₹{line.fee} + Dep ₹{line.deposit}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="tabular-nums font-bold text-slate-900">
                          ₹{line.fee + line.deposit}
                        </span>
                        <button
                          type="button"
                          onClick={() => setItemQty(line.item, 0)}
                          className="text-slate-400 hover:text-rose-600"
                          title="Remove item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Buyer & Locker Fields */}
              <div className="space-y-2.5 text-xs">
                {!session && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Customer Label (Optional)
                    </label>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Walk-up Customer"
                      className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg font-medium"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1">
                      <KeyRound className="w-3 h-3 text-slate-500" />
                      Locker / Band #
                    </span>
                    {cartSummary.requiresLockerHint && !lockerNumber.trim() && (
                      <span className="text-xs text-amber-700 font-semibold inline-flex items-center gap-0.5">
                        <AlertTriangle className="w-3 h-3" /> Recommended
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. L-14"
                    value={lockerNumber}
                    onChange={(e) => setLockerNumber(e.target.value)}
                    className={`w-full h-9 px-3 bg-white border rounded-lg tabular-nums font-bold ${
                      cartSummary.requiresLockerHint && !lockerNumber.trim()
                        ? "border-amber-300"
                        : "border-slate-200"
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Payment Method
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(["CASH", "UPI"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMethod(m)}
                        className={`h-9 rounded-lg border text-xs font-bold ${
                          method === m
                            ? "bg-slate-900 text-white border-slate-900"
                            : "bg-white text-slate-700 border-slate-200"
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Totals & Submit */}
            <div className="pt-3 border-t border-slate-200 space-y-2.5 text-xs">
              <div className="space-y-1">
                <div className="flex justify-between text-slate-500">
                  <span>Sales &amp; Rental Fees</span>
                  <span className="tabular-nums font-semibold text-slate-800">
                    ₹{cartSummary.feeTotal}
                  </span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>Refundable Deposit Held</span>
                  <span className="tabular-nums font-semibold text-amber-700">
                    ₹{cartSummary.depositTotal}
                  </span>
                </div>
                <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-slate-200">
                  <span>Collect Now ({method})</span>
                  <span className="tabular-nums">₹{cartSummary.grandTotal}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={submitting || cartSummary.grandTotal <= 0}
                  onClick={() => handleCheckout(false)}
                  className="h-10 rounded-lg bg-[#0284C7] hover:bg-[#0369a1] disabled:opacity-40 text-white font-bold text-xs"
                >
                  {submitting ? "Saving..." : `Charge ₹${cartSummary.grandTotal}`}
                </button>
                <button
                  type="button"
                  disabled={submitting || cartSummary.grandTotal <= 0}
                  onClick={() => handleCheckout(true)}
                  className="h-10 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Charge &amp; Slip</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
