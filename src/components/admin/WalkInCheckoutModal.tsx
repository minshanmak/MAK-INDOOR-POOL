"use client";

import React, { useEffect, useState } from "react";
import { X, CheckCircle2, AlertTriangle, Clock, KeyRound, Coins, Printer } from "lucide-react";
import { calculatePublicOverstay } from "@/lib/pricing";

interface HeldOrder {
  id: string;
  itemName: string;
  quantity: number;
  depositTotal: number;
  lockerNumber?: string | null;
}

export interface WalkInCheckoutTarget {
  id: string;
  source?: "WALKIN" | "ONLINE" | "MEMBER";
  customerName?: string | null;
  customerPhone?: string | null;
  visitorCount: number;
  durationHours?: number | null;
  ratePerHour?: number | null;
  collectedAmount: number;
  paymentMethod: string;
  checkInTime: string;
  plannedEndTime?: string | null;
  plannedEndTimeIso?: string | null;
  lockerNumber?: string | null;
  overdueMinutes?: number;
  projectedOverstayCharge?: number;
  isOverdue?: boolean;
  isGracePeriod?: boolean;
  addonOrders?: HeldOrder[];
}

interface WalkInCheckoutModalProps {
  walkIn: WalkInCheckoutTarget | null;
  onClose: () => void;
  onCompleted: (result: { walkIn: any; overstayCollected: number; depositRefunded: number }) => void;
  onOpenThermalSlip?: (
    walkIn: any,
    details: {
      overstayCollected: number;
      depositRefunded: number;
      overstayPaymentMethod: "CASH" | "UPI";
      depositRefundMethod: "CASH" | "UPI";
    }
  ) => void;
}

export default function WalkInCheckoutModal({
  walkIn,
  onClose,
  onCompleted,
  onOpenThermalSlip,
}: WalkInCheckoutModalProps) {
  const [overstayAmount, setOverstayAmount] = useState<number>(0);
  const [hasEditedOverstay, setHasEditedOverstay] = useState(false);
  const [overstayMethod, setOverstayMethod] = useState<"CASH" | "UPI">("CASH");
  const [waiveOverstay, setWaiveOverstay] = useState(false);
  const [waiveReason, setWaiveReason] = useState("");
  const [depositAction, setDepositAction] = useState<"REFUNDED" | "FORFEITED">("REFUNDED");
  const [depositMethod, setDepositMethod] = useState<"CASH" | "UPI">("CASH");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [tickMs, setTickMs] = useState<number>(() => Date.now());

  const heldOrders = (walkIn?.addonOrders || []).filter(
    (o: any) => !o.depositStatus || o.depositStatus === "HELD"
  ).filter((o: any) => (o.depositTotal || 0) > 0);

  const totalHeldDeposit = heldOrders.reduce((s, o) => s + (o.depositTotal || 0), 0);

  useEffect(() => {
    if (!walkIn) return;
    setTickMs(Date.now());
    const timer = setInterval(() => setTickMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [walkIn]);

  // Recalculate elapsed overdue minutes matching backend calculatePublicOverstay (1h blocks, floor mins)
  const rawEndTimestamp = walkIn?.plannedEndTimeIso || walkIn?.plannedEndTime;
  const parsedPlannedEnd =
    rawEndTimestamp && !Number.isNaN(new Date(rawEndTimestamp).getTime())
      ? new Date(rawEndTimestamp).getTime()
      : null;
  const liveOverdueMinutes = parsedPlannedEnd
    ? Math.max(walkIn?.overdueMinutes || 0, Math.max(0, Math.floor((tickMs - parsedPlannedEnd) / 60000)))
    : walkIn?.overdueMinutes || 0;
  const liveRate = walkIn?.ratePerHour || 150;
  const computedWalkInOverstay =
    parsedPlannedEnd && walkIn?.source !== "MEMBER" && walkIn?.source !== "ONLINE"
      ? calculatePublicOverstay(liveOverdueMinutes, walkIn?.visitorCount || 1, liveRate).projectedCharge
      : walkIn?.projectedOverstayCharge || 0;
  const liveProjectedCharge = Math.max(walkIn?.projectedOverstayCharge || 0, computedWalkInOverstay);
  const liveIsOverdue =
    (Boolean(walkIn?.isOverdue) || liveOverdueMinutes > 5) && walkIn?.source !== "MEMBER";
  const liveIsGracePeriod =
    !liveIsOverdue && (Boolean(walkIn?.isGracePeriod) || liveOverdueMinutes > 0);

  useEffect(() => {
    if (walkIn) {
      setOverstayAmount(walkIn.projectedOverstayCharge || 0);
      setHasEditedOverstay(false);
      setOverstayMethod("CASH");
      setWaiveOverstay(false);
      setWaiveReason("");
      setDepositAction("REFUNDED");
      setDepositMethod("CASH");
      setErrorMsg(null);
    }
  }, [walkIn]);

  useEffect(() => {
    if (walkIn && !hasEditedOverstay && !waiveOverstay && liveProjectedCharge > overstayAmount) {
      setOverstayAmount(liveProjectedCharge);
    }
  }, [liveProjectedCharge, walkIn, hasEditedOverstay, waiveOverstay, overstayAmount]);

  if (!walkIn) return null;

  const effectiveOverstayCollect = waiveOverstay
    ? 0
    : Math.max(0, Number.isFinite(Number(overstayAmount)) ? Number(overstayAmount) : 0);
  const effectiveDepositRefund = depositAction === "REFUNDED" ? totalHeldDeposit : 0;
  const sessionSource = walkIn.source || "WALKIN";
  const isReducedOrWaived =
    liveIsOverdue && liveProjectedCharge > 0 && effectiveOverstayCollect < liveProjectedCharge - 0.01;

  const handleConfirm = async (printSlipAfter: boolean) => {
    if (isReducedOrWaived && !waiveReason.trim()) {
      setErrorMsg("Please enter a short reason to waive or reduce the suggested overstay fee.");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const endpoint =
        sessionSource === "MEMBER"
          ? "/api/admin/memberships"
          : sessionSource === "ONLINE"
          ? "/api/admin/bookings"
          : "/api/admin/walkins";
      const payload =
        sessionSource === "MEMBER"
          ? {
              action: "CHECK_OUT_MEMBER",
              checkInId: walkIn.id,
              depositAction: totalHeldDeposit > 0 ? depositAction : undefined,
              depositRefundMethod: totalHeldDeposit > 0 ? depositMethod : undefined,
            }
          : sessionSource === "ONLINE"
          ? {
              action: "CHECK_OUT_BOOKING",
              bookingId: walkIn.id,
              overstayCollected: effectiveOverstayCollect,
              overstayPaymentMethod: overstayMethod,
              waiveOverstay: isReducedOrWaived,
              overrideReason: waiveReason.trim() || undefined,
              depositAction: totalHeldDeposit > 0 ? depositAction : undefined,
              depositRefundMethod: totalHeldDeposit > 0 ? depositMethod : undefined,
            }
          : {
              action: "CHECK_OUT",
              walkInId: walkIn.id,
              overstayCollected: effectiveOverstayCollect,
              overstayPaymentMethod: overstayMethod,
              waiveOverstay: isReducedOrWaived,
              overrideReason: waiveReason.trim() || undefined,
              depositAction: totalHeldDeposit > 0 ? depositAction : undefined,
              depositRefundMethod: totalHeldDeposit > 0 ? depositMethod : undefined,
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Check-out failed.");
      }

      const settledEntity = data.walkIn || data.booking || data.checkIn || walkIn;
      onCompleted({
        walkIn: settledEntity,
        overstayCollected: effectiveOverstayCollect,
        depositRefunded: effectiveDepositRefund,
      });

      if (printSlipAfter && onOpenThermalSlip) {
        onOpenThermalSlip(
          { ...settledEntity, receiptNumber: data.receiptNumber || settledEntity.receiptNumber },
          {
            overstayCollected: effectiveOverstayCollect,
            depositRefunded: effectiveDepositRefund,
            overstayPaymentMethod: overstayMethod,
            depositRefundMethod: depositMethod,
          }
        );
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to settle check-out.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
      <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">Physical Exit &amp; Settlement</h3>
            <p className="text-xs text-slate-500">
              {walkIn.customerName || `Walk-in (${walkIn.visitorCount} Guests)`} • {walkIn.visitorCount} Swimmers
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs">
          {errorMsg && (
            <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Timing & Overstay Card */}
          <div
            className={`p-4 rounded-2xl border space-y-2 ${
              liveIsOverdue
                ? "bg-rose-50/80 border-rose-200 text-rose-950"
                : liveIsGracePeriod
                ? "bg-amber-50/80 border-amber-200 text-amber-950"
                : "bg-emerald-50/70 border-emerald-200 text-emerald-950"
            }`}
          >
            <div className="flex items-center justify-between font-bold">
              <span className="flex items-center gap-1.5">
                <Clock className="w-4 h-4" />
                {liveIsOverdue
                  ? `Overdue by ${liveOverdueMinutes} mins`
                  : liveIsGracePeriod
                  ? `Grace Period (${liveOverdueMinutes}m / 5m)`
                  : "Within Scheduled Time"}
              </span>
              <span className="font-mono font-bold">
                {liveIsOverdue ? `Suggested: ₹${liveProjectedCharge}` : "₹0 Overstay"}
              </span>
            </div>

            {liveIsOverdue && (
              <div className="pt-2 border-t border-rose-200/70 space-y-2.5">
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={waiveOverstay}
                    onChange={(e) => setWaiveOverstay(e.target.checked)}
                    className="rounded border-rose-300"
                  />
                  <span>Waive / Override Overstay Fee</span>
                </label>

                {waiveOverstay ? (
                  <input
                    type="text"
                    placeholder="Reason for waiving overstay fee (required)"
                    value={waiveReason}
                    onChange={(e) => setWaiveReason(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-rose-200 rounded-xl text-xs font-medium"
                  />
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold uppercase mb-1">Collect Extra (₹)</label>
                        <input
                          type="number"
                          min={0}
                          value={overstayAmount}
                          onChange={(e) => {
                            setHasEditedOverstay(true);
                            const parsed = parseFloat(e.target.value);
                            setOverstayAmount(Number.isFinite(parsed) ? Math.max(0, parsed) : 0);
                          }}
                          className="w-full px-3 py-2 bg-white border border-rose-200 rounded-xl font-bold font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase mb-1">Method</label>
                        <select
                          value={overstayMethod}
                          onChange={(e) => setOverstayMethod(e.target.value === "UPI" ? "UPI" : "CASH")}
                          className="w-full px-3 py-2 bg-white border border-rose-200 rounded-xl font-bold"
                        >
                          <option value="CASH">Cash Counter</option>
                          <option value="UPI">UPI</option>
                        </select>
                      </div>
                    </div>
                    {isReducedOrWaived && (
                      <input
                        type="text"
                        placeholder="Reason for reducing overstay fee (required)"
                        value={waiveReason}
                        onChange={(e) => setWaiveReason(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-rose-200 rounded-xl text-xs font-medium"
                      />
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Held Locker / Equipment Deposit Section */}
          {totalHeldDeposit > 0 && (
            <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2.5">
              <div className="flex items-center justify-between font-bold text-indigo-950">
                <span className="flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-indigo-600" />
                  <span>
                    Held Security Deposit {walkIn.lockerNumber ? `(Locker #${walkIn.lockerNumber})` : ""}
                  </span>
                </span>
                <span className="font-mono font-bold text-indigo-900">₹{totalHeldDeposit}</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDepositAction("REFUNDED")}
                  className={`py-2 px-3 rounded-xl font-bold border text-[11px] transition ${
                    depositAction === "REFUNDED"
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-white text-slate-700 border-slate-200"
                  }`}
                >
                  Return ₹{totalHeldDeposit} to Guest
                </button>
                <button
                  type="button"
                  onClick={() => setDepositAction("FORFEITED")}
                  className={`py-2 px-3 rounded-xl font-bold border text-[11px] transition ${
                    depositAction === "FORFEITED"
                      ? "bg-rose-600 text-white border-rose-600"
                      : "bg-white text-slate-700 border-slate-200"
                  }`}
                >
                  Forfeit (Lost Key/Item)
                </button>
              </div>

              {depositAction === "REFUNDED" && (
                <div>
                  <label className="block text-[10px] font-bold uppercase text-indigo-800 mb-1">
                    Return Payout Channel
                  </label>
                  <select
                    value={depositMethod}
                    onChange={(e) => setDepositMethod(e.target.value === "UPI" ? "UPI" : "CASH")}
                    className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl font-bold"
                  >
                    <option value="CASH">Cash Drawer Payout</option>
                    <option value="UPI">UPI Refund</option>
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Summary Bar */}
          <div className="p-3.5 rounded-2xl bg-slate-900 text-white flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Coins className="w-4 h-4 text-amber-400" />
              <span className="font-bold">Net Settlement at Exit:</span>
            </div>
            <div className="font-mono font-bold text-sm">
              {effectiveOverstayCollect - effectiveDepositRefund >= 0
                ? `Collect ₹${effectiveOverstayCollect - effectiveDepositRefund}`
                : `Refund ₹${effectiveDepositRefund - effectiveOverstayCollect}`}
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-slate-100 bg-slate-50 flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleConfirm(true)}
            className="flex-1 py-3 bg-white hover:bg-slate-100 border border-slate-200 text-slate-900 font-bold rounded-2xl text-xs flex items-center justify-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5 text-[#1D68BD]" />
            <span>Check Out &amp; Print 80mm</span>
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleConfirm(false)}
            className="flex-1 py-3 bg-[#1D68BD] hover:bg-[#155299] text-white font-bold rounded-2xl text-xs flex items-center justify-center gap-1.5 shadow-sm"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{submitting ? "Settling..." : "Confirm Check Out"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
