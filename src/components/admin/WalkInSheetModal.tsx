"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  Users,
  Coins,
  CreditCard,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ArrowRight,
  ShieldAlert,
  Plus,
  Minus,
} from "lucide-react";
import { checkPublicCapacity } from "@/lib/pricing";
import { offlineStore } from "@/lib/offline-store";
import ThermalReceiptSlipModal, { ThermalSlipData } from "@/components/admin/ThermalReceiptSlip";
import AddonPickerGrid from "@/components/admin/AddonPickerGrid";
import { formatSlotTime, getPoolDate, getPoolTime } from "@/lib/timezone";
import { normalizeIndianPhone10, sanitizeIndianPhoneInput } from "@/lib/phone";

interface WalkInSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentOccupancy: number;
  maxCapacity?: number;
  ratePerHour?: number;
  openHour?: number;
  publicEndHour?: number;
  isPrivateSessionActive: boolean;
  isPoolClosed?: boolean;
  maintenanceMode?: boolean;
  maintenanceMessage?: string | null;
  nextPublicSessionText?: string;
  onSuccess: (newWalkIn: any) => void;
}

export default function WalkInSheetModal({
  isOpen,
  onClose,
  currentOccupancy,
  maxCapacity = 25,
  ratePerHour,
  openHour = 9,
  publicEndHour = 16,
  isPrivateSessionActive,
  isPoolClosed = false,
  maintenanceMode = false,
  maintenanceMessage = null,
  nextPublicSessionText = "Tomorrow at 9:00 AM",
  onSuccess,
}: WalkInSheetModalProps) {
  // Step 1: Guest count & duration, Step 2: Payment method, Step 3: Confirmed
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [guestCount, setGuestCount] = useState<number>(2);
  const [durationHours, setDurationHours] = useState<number>(1);
  const [liveRate, setLiveRate] = useState<number | null>(
    typeof ratePerHour === "number" && ratePerHour > 0 ? ratePerHour : null
  );
  const [configError, setConfigError] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<string>("STAFF");
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const [discountReason, setDiscountReason] = useState<string>("");
  const [customerName, setCustomerName] = useState<string>("");
  const [customerPhone, setCustomerPhone] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "UPI">("CASH");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<any[]>([]);
  const [selectedAddons, setSelectedAddons] = useState<Record<string, number>>({});
  const [lockerNumber, setLockerNumber] = useState<string>("");
  const [createdWalkIn, setCreatedWalkIn] = useState<any | null>(null);
  const [thermalSlip, setThermalSlip] = useState<ThermalSlipData | null>(null);

  const nowTimeStr = getPoolTime();
  const [curH, curM] = nowTimeStr.split(":").map(Number);
  const nowMinutes = (curH || 0) * 60 + (curM || 0);
  const cutoffMinutes = publicEndHour * 60;
  const maxRemainingHours = Math.max(0, (cutoffMinutes - nowMinutes) / 60);

  useEffect(() => {
    if (isOpen) {
      const freeCap = Math.max(1, maxCapacity - currentOccupancy);
      const defaultDur = maxRemainingHours >= 1 ? 1 : maxRemainingHours >= 0.5 ? 0.5 : 1;
      setStep(1);
      setGuestCount(Math.min(2, freeCap));
      setPaymentMethod("CASH");
      setErrorMsg(null);
      setCustomerName("");
      setCustomerPhone("");
      setDurationHours(defaultDur);
      setDiscountPercent(0);
      setDiscountReason("");
      setConfigError(null);
      setSelectedAddons({});
      setLockerNumber("");
      setCreatedWalkIn(null);
      if (typeof ratePerHour === "number" && ratePerHour > 0) {
        setLiveRate(ratePerHour);
      } else {
        fetch("/api/pool-config")
          .then(async (r) => {
            const cfg = await r.json().catch(() => ({}));
            if (!r.ok || typeof cfg?.defaultPublicRate !== "number") {
              throw new Error(cfg?.error || "Live walk-in rate unavailable.");
            }
            setLiveRate(cfg.defaultPublicRate);
          })
          .catch((err: any) => {
            setLiveRate(null);
            setConfigError(err?.message || "Live walk-in rate unavailable.");
          });
      }
      fetch("/api/auth/me")
        .then((r) => (r.ok ? r.json() : null))
        .then((me) => {
          if (me?.user?.role) setUserRole(me.user.role);
        })
        .catch(() => {});
      fetch("/api/admin/addons")
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((d) => setCatalog(d.items || []))
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, ratePerHour]);

  useEffect(() => {
    if (isOpen && step === 1) {
      const freeCap = Math.max(0, maxCapacity - currentOccupancy);
      if (freeCap > 0 && guestCount > freeCap) {
        setGuestCount(freeCap);
      }
    }
  }, [isOpen, step, maxCapacity, currentOccupancy, guestCount]);

  if (!isOpen) return null;

  const isOwnerRole = userRole === "POOL_OWNER" || userRole === "SUPER_ADMIN";
  const maxDiscountAllowed = isOwnerRole ? 100 : 20;
  const remainingCapacity = Math.max(0, maxCapacity - currentOccupancy);
  const pricePerHour = liveRate ?? 0;
  const baseSwimPrice = Math.round(guestCount * pricePerHour * durationHours * 100) / 100;
  const safeDiscountPct = Math.min(maxDiscountAllowed, Math.max(0, discountPercent));
  const swimPrice = Math.max(
    0,
    Math.round(baseSwimPrice * (1 - safeDiscountPct / 100) * 100) / 100
  );
  const addonFeeTotal = catalog.reduce(
    (s, item) => s + (selectedAddons[item.id] || 0) * (item.unitPrice || 0),
    0
  );
  const addonDepositTotal = catalog.reduce(
    (s, item) => s + (selectedAddons[item.id] || 0) * (item.depositAmount || 0),
    0
  );
  const totalPrice = Math.round((swimPrice + addonFeeTotal + addonDepositTotal) * 100) / 100;

  const capacityCheck = checkPublicCapacity(currentOccupancy, guestCount, maxCapacity);

  const handleChipSelect = (count: number) => {
    if (count <= remainingCapacity) {
      setGuestCount(count);
      setErrorMsg(null);
    }
  };

  const handleIncrement = () => {
    if (guestCount < remainingCapacity) {
      setGuestCount((prev) => prev + 1);
      setErrorMsg(null);
    }
  };

  const handleDecrement = () => {
    if (guestCount > 1) {
      setGuestCount((prev) => prev - 1);
      setErrorMsg(null);
    }
  };

  const handleSubmit = async () => {
    if (liveRate === null || liveRate <= 0 || configError) {
      setErrorMsg(configError || "Live walk-in rate unavailable. Cannot proceed without Settings rate.");
      return;
    }
    if (safeDiscountPct > 0 && discountReason.trim().length < 3) {
      setErrorMsg("Please enter a brief discount / waiver reason (min 3 characters).");
      return;
    }
    if ((safeDiscountPct > 20 || swimPrice <= 0.01) && !isOwnerRole && baseSwimPrice > 0) {
      setErrorMsg("Only Pool Owners can approve discounts above 20% or ₹0 free entries.");
      return;
    }
    if (guestCount <= 0 || !capacityCheck.allowed) {
      setErrorMsg(`Cannot exceed capacity limit of ${maxCapacity} swimmers.`);
      return;
    }
    if (nowMinutes + Math.round(durationHours * 60) > cutoffMinutes) {
      setErrorMsg(
        `Session exceeds public swimming cutoff (${formatSlotTime(`${String(publicEndHour).padStart(2, "0")}:00`)}). Select a shorter duration.`
      );
      return;
    }

    let cleanPhone: string | undefined;
    if (customerPhone.trim()) {
      const normalized = normalizeIndianPhone10(customerPhone.trim());
      if (!normalized) {
        setErrorMsg("Please enter a valid 10-digit Indian mobile number (or leave blank).");
        return;
      }
      cleanPhone = normalized;
    }

    setSubmitting(true);
    setErrorMsg(null);

    const addonSelections = Object.entries(selectedAddons)
      .filter(([, qty]) => qty > 0)
      .map(([addonId, quantity]) => ({
        addonId,
        quantity,
        lockerNumber: lockerNumber.trim() || undefined,
      }));

    const payload = {
      action: "CHECK_IN",
      visitorCount: guestCount,
      durationHours,
      ratePerHour: pricePerHour,
      collectedAmount: swimPrice,
      overrideCharge: safeDiscountPct > 0 ? swimPrice : undefined,
      overrideReason: safeDiscountPct > 0 ? discountReason.trim() : undefined,
      paymentMethod,
      customerName: customerName.trim() || `Walk-in (${guestCount} Guests)`,
      customerPhone: cleanPhone,
      lockerNumber: lockerNumber.trim() || undefined,
      addons: addonSelections,
    };

    // If offline, store locally in sync queue
    if (!offlineStore.isOnline()) {
      const offlineItem = offlineStore.enqueueAction("WALKIN_CREATE", payload);
      setSubmitting(false);
      const offlineEntry = {
        id: offlineItem.localReceiptNumber || `OFFLINE-${Date.now()}`,
        receiptNumber: offlineItem.localReceiptNumber,
        visitorCount: guestCount,
        durationHours,
        checkInTime: new Date(offlineItem.createdAt).toISOString(),
        customerName: payload.customerName,
        customerPhone: cleanPhone,
        paymentMethod,
        isOffline: true,
      };
      setCreatedWalkIn(offlineEntry);
      setStep(3);
      onSuccess(offlineEntry);
      return;
    }

    try {
      const res = await fetch("/api/admin/walkins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to record walk-in.");
      }

      setCreatedWalkIn(data.walkIn);
      setStep(3);
      onSuccess(data.walkIn);
    } catch (err: any) {
      setErrorMsg(err.message || "Could not complete walk-in check-in.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-sky-50/50">
          <div>
            <h3 className="text-base font-bold text-slate-900 tracking-tight">
              Walk-in Admission
            </h3>
            <p className="text-xs text-slate-500 font-medium">
              Rapid front-desk counter check-in
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-2xl bg-white border border-slate-200/80 hover:bg-slate-100 flex items-center justify-center text-slate-600 transition active:scale-95"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Lockout Guard: Maintenance, Pool Closed, or Private Session Active */}
          {maintenanceMode || isPoolClosed || isPrivateSessionActive ? (
            <div className="p-5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 space-y-3">
              <div className="flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-bold text-sm text-slate-900">
                    {maintenanceMode
                      ? "Walk-ins Disabled: Maintenance Mode"
                      : isPoolClosed
                      ? "Walk-ins Disabled: Outside Public Hours"
                      : "Walk-ins Disabled During Private Session"}
                  </h4>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    {maintenanceMode
                      ? maintenanceMessage || "Pool is temporarily closed for maintenance."
                      : isPoolClosed
                      ? `Public walk-ins are open from ${formatSlotTime(`${String(openHour).padStart(2, "0")}:00`)} to ${formatSlotTime(`${String(publicEndHour).padStart(2, "0")}:00`)}.`
                      : "Exclusive family session is currently active. The facility is 100% reserved and closed to public walk-in swimmers."}
                  </p>
                </div>
              </div>
              <div className="pt-2 border-t border-amber-200/80 flex items-center justify-between text-xs font-semibold">
                <span>Next Public Swimming Window:</span>
                <span className="font-bold text-slate-900">{nextPublicSessionText}</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[44px] bg-slate-900 text-white text-xs font-bold rounded-2xl hover:bg-slate-800 transition"
              >
                Return to Dashboard
              </button>
            </div>
          ) : (
            <>
              {errorMsg && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2 text-xs font-medium">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* STEP 1: Guests & Duration */}
              {step === 1 && (
                <div className="space-y-5">
                  {/* Capacity Remaining Banner */}
                  <div className="flex items-center justify-between p-3.5 rounded-2xl bg-sky-50 border border-sky-100 text-xs">
                    <span className="font-bold text-slate-700">Available Pool Capacity</span>
                    <span
                      className={`tabular-nums font-bold px-2.5 py-0.5 rounded-full ${
                        remainingCapacity <= 3
                          ? "bg-rose-100 text-rose-800"
                          : remainingCapacity <= 8
                          ? "bg-amber-100 text-amber-800"
                          : "bg-sky-100 text-[#0284C7]"
                      }`}
                    >
                      {remainingCapacity} of {maxCapacity} Spots Free
                    </span>
                  </div>

                  {/* Quick Chip Selection */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-2">
                      Number of Swimmers:
                    </label>
                    <div className="grid grid-cols-5 gap-2">
                      {[1, 2, 3, 4, 5].map((count) => {
                        const isOverflow = count > remainingCapacity;
                        const isSelected = guestCount === count;
                        return (
                          <button
                            key={count}
                            type="button"
                            disabled={isOverflow}
                            onClick={() => handleChipSelect(count)}
                            className={`min-h-[48px] rounded-2xl border text-sm font-bold transition flex items-center justify-center ${
                              isOverflow
                                ? "bg-slate-100 border-slate-200 text-slate-300 cursor-not-allowed"
                                : isSelected
                                ? "bg-[#0284C7] border-[#0284C7] text-white shadow-sm"
                                : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            {count}
                          </button>
                        );
                      })}
                    </div>

                    {/* Stepper for larger numbers */}
                    <div className="flex items-center justify-between mt-3 p-2 bg-slate-50 rounded-2xl border border-slate-200">
                      <span className="text-xs font-semibold text-slate-600 pl-2">
                        Larger Party / Custom Count:
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleDecrement}
                          disabled={guestCount <= 1}
                          className="w-10 h-10 rounded-xl bg-white border border-slate-200 text-slate-700 disabled:opacity-40 flex items-center justify-center active:scale-95 transition"
                          aria-label="Decrease"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="w-8 text-center tabular-nums font-bold text-slate-900 text-sm">
                          {guestCount}
                        </span>
                        <button
                          type="button"
                          onClick={handleIncrement}
                          disabled={guestCount >= remainingCapacity}
                          className="w-10 h-10 rounded-xl bg-white border border-slate-200 text-slate-700 disabled:opacity-40 flex items-center justify-center active:scale-95 transition"
                          aria-label="Increase"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Duration Selection (0.5h, 1h, or 2h bounded by publicEndHour) */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="block text-xs font-bold text-slate-800">
                        Duration:
                      </label>
                      <span className="text-xs font-medium text-slate-500">
                        Public cutoff {formatSlotTime(`${String(publicEndHour).padStart(2, "0")}:00`)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {[0.5, 1, 2].map((hrs) => {
                        const exceedsCutoff = nowMinutes + Math.round(hrs * 60) > cutoffMinutes;
                        return (
                          <button
                            key={hrs}
                            type="button"
                            disabled={exceedsCutoff}
                            onClick={() => setDurationHours(hrs)}
                            className={`min-h-[44px] rounded-2xl border text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                              exceedsCutoff
                                ? "bg-slate-100 border-slate-200 text-slate-300 cursor-not-allowed"
                                : durationHours === hrs
                                ? "bg-slate-900 border-slate-900 text-white shadow-sm"
                                : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            <Clock className="w-3.5 h-3.5" />
                            <span>{hrs === 0.5 ? "30 Min" : `${hrs} Hour${hrs > 1 ? "s" : ""}`}</span>
                          </button>
                        );
                      })}
                    </div>
                    {nowMinutes + Math.round(durationHours * 60) > cutoffMinutes && (
                      <p className="text-xs text-rose-600 font-semibold mt-1.5">
                        Selected duration extends past public cutoff. Choose a shorter session.
                      </p>
                    )}
                  </div>

                  {/* Price Preview */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
                    <div>
                      <span className="text-xs text-slate-500 font-medium block">
                        {liveRate !== null
                          ? `Calculated Charge (${guestCount} × ₹${pricePerHour} × ${durationHours}h)`
                          : configError || "Loading live pool rate..."}
                      </span>
                      <span className="text-2xl tabular-nums font-bold text-slate-900">
                        {liveRate !== null ? `₹${totalPrice}` : "—"}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={
                        liveRate === null ||
                        !!configError ||
                        !capacityCheck.allowed ||
                        nowMinutes + Math.round(durationHours * 60) > cutoffMinutes
                      }
                      onClick={() => setStep(2)}
                      className="min-h-[44px] px-5 bg-[#0284C7] hover:bg-[#0369a1] disabled:opacity-40 text-white text-xs font-bold rounded-2xl transition flex items-center gap-2 active:scale-95 shadow-sm"
                    >
                      <span>Select Payment</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 2: Payment Method */}
              {step === 2 && (
                <div className="space-y-5">
                  <div className="p-4 rounded-2xl bg-sky-50 border border-sky-100 flex items-center justify-between">
                    <div>
                      <span className="text-xs text-slate-500 font-medium block">Total Payable Now</span>
                      <span className="text-2xl tabular-nums font-bold text-[#0284C7]">₹{totalPrice}</span>
                    </div>
                    <div className="text-right text-xs">
                      <span className="font-bold text-slate-900 block">{guestCount} Swimmers</span>
                      <span className="text-slate-500">{durationHours} Hour session</span>
                    </div>
                  </div>

                  {/* Walk-in Discount Guard (Staff <= 20%, >20% or ₹0 Owner-only) */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        Counter Discount ({isOwnerRole ? "Owner — up to 100%" : "Staff limit: max 20%"})
                      </span>
                      {safeDiscountPct > 0 && (
                        <span className="text-xs font-bold text-amber-700 tabular-nums">
                          -{safeDiscountPct}% (Base ₹{baseSwimPrice})
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[0, 10, 20, ...(isOwnerRole ? [50, 100] : [])].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => {
                            setDiscountPercent(pct);
                            if (pct === 0) setDiscountReason("");
                          }}
                          className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition ${
                            safeDiscountPct === pct
                              ? "bg-slate-900 text-white border-slate-900"
                              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {pct === 0 ? "No Discount" : pct === 100 ? "₹0 Free Entry" : `${pct}% Off`}
                        </button>
                      ))}
                    </div>
                    {safeDiscountPct > 0 && (
                      <input
                        type="text"
                        required
                        minLength={3}
                        placeholder="Mandatory discount / free-entry reason *"
                        value={discountReason}
                        onChange={(e) => setDiscountReason(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-amber-300 rounded-xl text-xs font-medium text-slate-900"
                      />
                    )}
                  </div>

                  {/* Payment Method Selector */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-2">
                      Payment Method:
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod("CASH")}
                        className={`min-h-[52px] p-3 rounded-2xl border text-xs font-bold transition flex items-center justify-center gap-2.5 ${
                          paymentMethod === "CASH"
                            ? "bg-emerald-600 border-emerald-600 text-white shadow-sm"
                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <Coins className="w-5 h-5" />
                        <span>Cash at Counter</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPaymentMethod("UPI")}
                        className={`min-h-[52px] p-3 rounded-2xl border text-xs font-bold transition flex items-center justify-center gap-2.5 ${
                          paymentMethod === "UPI"
                            ? "bg-[#0284C7] border-[#0284C7] text-white shadow-sm"
                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <CreditCard className="w-5 h-5" />
                        <span>UPI QR Scan</span>
                      </button>
                    </div>
                  </div>

                  {/* Optional Guest Name, Phone, Add-ons & Locker */}
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    {catalog.length > 0 && (
                      <div className="space-y-2">
                        <label className="block text-xs font-bold text-slate-700">
                          Counter Rentals, Sales &amp; Locker Deposits (Optional):
                        </label>
                        <AddonPickerGrid
                          items={catalog}
                          quantities={selectedAddons}
                          onChange={setSelectedAddons}
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Name (Optional):
                        </label>
                        <input
                          type="text"
                          placeholder="Customer name (optional)"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          className="w-full min-h-[40px] px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Phone (Optional):
                        </label>
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={12}
                          placeholder="10-digit mobile"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(sanitizeIndianPhoneInput(e.target.value))}
                          className="w-full min-h-[40px] px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs tabular-nums font-semibold text-slate-800"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Locker / Band #:
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. L-12"
                          value={lockerNumber}
                          onChange={(e) => setLockerNumber(e.target.value)}
                          className="w-full min-h-[40px] px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs tabular-nums font-bold text-slate-800"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="min-h-[44px] px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleSubmit}
                      className="flex-1 min-h-[44px] bg-[#0284C7] hover:bg-[#0369a1] text-white font-bold text-xs rounded-2xl transition shadow-sm flex items-center justify-center gap-2"
                    >
                      {submitting ? "Processing..." : `Confirm & Admit (${guestCount} Swimmers)`}
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 3: Confirmed Screen */}
              {step === 3 && (
                <div className="text-center py-6 space-y-4">
                  <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-sm">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <div>
                    <h4 className="text-base font-bold text-slate-900">
                      {createdWalkIn?.isOffline ? "Saved to Offline Queue" : "Admission Successful!"}
                    </h4>
                    <p className="text-xs text-slate-500 mt-1">
                      {createdWalkIn?.isOffline
                        ? `Walk-in (${guestCount} swimmers, ${durationHours}h) queued locally (${createdWalkIn.receiptNumber}). Sync once back online.`
                        : `${guestCount} swimmers admitted for ${durationHours} hour(s). Session timer is now running.`}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs tabular-nums font-semibold text-slate-700">
                    Collected ₹{totalPrice} via {paymentMethod}
                    {addonDepositTotal > 0 ? ` (Includes ₹${addonDepositTotal} refundable deposit)` : ""}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setThermalSlip({
                          title: "WALK-IN ENTRY SLIP",
                          receiptNumber: createdWalkIn?.receiptNumber || undefined,
                          referenceId: createdWalkIn?.id || `WALKIN-${Date.now()}`,
                          customerName: customerName.trim() || `Walk-in (${guestCount} Guests)`,
                          customerPhone: customerPhone.trim() || null,
                          sessionType: "PUBLIC WALK-IN",
                          dateStr: getPoolDate(),
                          timeWindow: `${durationHours}h Session`,
                          guests: guestCount,
                          lockerNumber: lockerNumber.trim() || null,
                          lineItems: [
                            { label: `Pool Entry (${guestCount}x ${durationHours}h)`, amount: swimPrice },
                            ...catalog
                              .filter((item) => (selectedAddons[item.id] || 0) > 0)
                              .map((item) => ({
                                label: `${item.name} x${selectedAddons[item.id]}`,
                                amount:
                                  selectedAddons[item.id] *
                                  ((item.unitPrice || 0) + (item.depositAmount || 0)),
                              })),
                          ],
                          totalAmount: totalPrice,
                          paidAmount: totalPrice,
                          paymentMethod,
                          notes: addonDepositTotal > 0 ? `Includes ₹${addonDepositTotal} refundable deposit` : null,
                        })
                      }
                      className="flex-1 min-h-[44px] bg-white hover:bg-slate-50 border border-slate-200 text-slate-900 font-bold text-xs rounded-2xl transition"
                    >
                      Print 80mm Slip
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="flex-1 min-h-[44px] bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-2xl transition"
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
      <ThermalReceiptSlipModal slip={thermalSlip} onClose={() => setThermalSlip(null)} />
    </div>
  );
}

