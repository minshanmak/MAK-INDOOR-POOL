"use client";

import React, { useEffect, useState, useCallback } from "react";
import { X, Clock, Calendar, Users, AlertCircle, CheckCircle2, Trash2, RefreshCw } from "lucide-react";
import { formatPoolTime, formatSlotTime, getPoolDate, getPoolHour, getPoolTime } from "@/lib/timezone";

interface SlotHoldModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (hold: any) => void;
  onReleased?: () => void;
  holdTtlMinutes?: number;
  maxCapacity?: number;
}

export default function SlotHoldModal({
  isOpen,
  onClose,
  onSuccess,
  onReleased,
  holdTtlMinutes = 15,
  maxCapacity = 25,
}: SlotHoldModalProps) {
  const [bookingType, setBookingType] = useState<"PUBLIC" | "FAMILY">("FAMILY");
  const [date, setDate] = useState<string>(getPoolDate());
  const [startTime, setStartTime] = useState<string>(() => {
    const nextH = Math.min(22, Math.max(9, getPoolHour() + 1));
    return `${String(nextH).padStart(2, "0")}:00`;
  });
  const [endTime, setEndTime] = useState<string>(() => {
    const nextH = Math.min(22, Math.max(9, getPoolHour() + 1));
    return `${String(Math.min(23, nextH + 1)).padStart(2, "0")}:00`;
  });
  const [guestCount, setGuestCount] = useState<number>(Math.min(8, maxCapacity));
  const [callerName, setCallerName] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [holdSuccess, setHoldSuccess] = useState<any | null>(null);
  const [activeHolds, setActiveHolds] = useState<any[]>([]);
  const [loadingHolds, setLoadingHolds] = useState(false);
  const [releasingToken, setReleasingToken] = useState<string | null>(null);

  const fetchActiveHolds = useCallback(async () => {
    setLoadingHolds(true);
    try {
      const res = await fetch("/api/bookings/hold");
      if (res.ok) {
        const data = await res.json();
        setActiveHolds(Array.isArray(data.holds) ? data.holds : []);
      }
    } catch {
      // Non-fatal: keep modal usable if hold list fetch fails
    } finally {
      setLoadingHolds(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      const todayIst = getPoolDate();
      const nextH = Math.min(22, Math.max(9, getPoolHour() + 1));
      setHoldSuccess(null);
      setErrorMsg(null);
      setBookingType("FAMILY");
      setStartTime(`${String(nextH).padStart(2, "0")}:00`);
      setEndTime(`${String(Math.min(23, nextH + 1)).padStart(2, "0")}:00`);
      setGuestCount(Math.min(8, maxCapacity));
      setCallerName("");
      setDate(todayIst);
      fetchActiveHolds();
    }
  }, [isOpen, maxCapacity, fetchActiveHolds]);

  if (!isOpen) return null;

  const handleHoldSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);

    const todayIst = getPoolDate();
    const nowTimeIst = getPoolTime();
    if (date < todayIst || (date === todayIst && startTime <= nowTimeIst)) {
      setLoading(false);
      setErrorMsg("Cannot reserve a slot that has already started or passed (IST). Choose a future slot.");
      return;
    }

    try {
      const res = await fetch("/api/bookings/hold", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingType,
          date,
          startTime,
          endTime,
          guestCount,
          callerName: callerName.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to place slot hold.");
      }

      setHoldSuccess(data);
      fetchActiveHolds();
      onSuccess(data);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to hold slot.");
    } finally {
      setLoading(false);
    }
  };

  const handleReleaseHold = async (holdToken: string) => {
    setReleasingToken(holdToken);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/bookings/hold?holdToken=${encodeURIComponent(holdToken)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to release hold.");
      }
      await fetchActiveHolds();
      onReleased?.();
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to release hold.");
    } finally {
      setReleasingToken(null);
    }
  };

  const effectiveTtl = holdSuccess?.holdTtlMinutes || holdTtlMinutes;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-sky-50/50 shrink-0">
          <div>
            <h3 className="text-base font-bold text-slate-900 tracking-tight">
              {holdTtlMinutes}-Minute Soft Hold
            </h3>
            <p className="text-xs text-slate-500 font-medium">
              Reserve slot for phone enquiries (No payment required)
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

        <div className="overflow-y-auto flex-1">
        {holdSuccess ? (
          <div className="p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-sm">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h4 className="text-base font-bold text-slate-900">
                Slot Held for {effectiveTtl} Minutes
              </h4>
              <p className="text-xs text-slate-500 mt-1">
                The slot has been blocked across the system until{" "}
                <strong>{formatPoolTime(holdSuccess.expiresAt, true)}</strong>.
              </p>
              {holdSuccess.holdToken && (
                <div className="mt-3 p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Hold Reference Token</p>
                  <p className="text-xs tabular-nums font-bold text-slate-800 select-all mt-0.5 break-all">{holdSuccess.holdToken}</p>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] bg-slate-900 text-white font-bold text-xs rounded-2xl"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleHoldSubmit} className="p-6 space-y-4">
            {errorMsg && (
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2 text-xs font-medium">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Session Type
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBookingType("FAMILY")}
                  className={`min-h-[44px] rounded-2xl border text-xs font-bold transition ${
                    bookingType === "FAMILY"
                      ? "bg-[#0284C7] text-white border-[#0284C7]"
                      : "bg-white text-slate-700 border-slate-200"
                  }`}
                >
                  Exclusive Family
                </button>
                <button
                  type="button"
                  onClick={() => setBookingType("PUBLIC")}
                  className={`min-h-[44px] rounded-2xl border text-xs font-bold transition ${
                    bookingType === "PUBLIC"
                      ? "bg-[#0284C7] text-white border-[#0284C7]"
                      : "bg-white text-slate-700 border-slate-200"
                  }`}
                >
                  Public Swimming
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Start Time
                </label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full min-h-[44px] px-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs tabular-nums font-bold text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  End Time
                </label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full min-h-[44px] px-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs tabular-nums font-bold text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Date
                </label>
                <input
                  type="date"
                  min={getPoolDate()}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs tabular-nums font-bold text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Swimmers
                </label>
                <input
                  type="number"
                  min={1}
                  max={maxCapacity}
                  value={guestCount}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    setGuestCount(
                      Number.isFinite(parsed)
                        ? Math.min(maxCapacity, Math.max(1, parsed))
                        : 1
                    );
                  }}
                  className="w-full min-h-[44px] px-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs tabular-nums font-bold text-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Caller / Customer Name (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Faisal (Phone Enquiry)"
                value={callerName}
                onChange={(e) => setCallerName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-semibold text-slate-900"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[44px] bg-[#0284C7] hover:bg-[#0369a1] text-white text-xs font-bold rounded-2xl transition shadow-sm flex items-center justify-center gap-2"
            >
              {loading ? "Holding Slot..." : `Start ${holdTtlMinutes}-Minute Soft Hold`}
            </button>
          </form>
        )}

        {/* Active Soft Holds List with Early Release */}
        <div className="px-6 pb-5 pt-2 border-t border-slate-100 bg-slate-50/50 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
              Active Soft Holds ({activeHolds.length})
            </span>
            <button
              type="button"
              onClick={fetchActiveHolds}
              disabled={loadingHolds}
              className="text-xs font-bold text-[#0284C7] hover:text-[#0369a1] flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${loadingHolds ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
          {activeHolds.length === 0 ? (
            <p className="text-xs text-slate-400">No active phone enquiry holds right now.</p>
          ) : (
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
              {activeHolds.map((hold) => (
                <div
                  key={hold.holdToken}
                  className="p-2.5 rounded-2xl bg-white border border-slate-200/90 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">
                      {hold.callerName || "Phone Enquiry"} &bull; {hold.bookingType} ({hold.guestCount}p)
                    </div>
                    <div className="text-xs text-slate-500">
                      {hold.date} &bull; {formatSlotTime(hold.startTime)} – {formatSlotTime(hold.endTime)} &bull; Expires{" "}
                      {formatPoolTime(hold.expiresAt, true)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleReleaseHold(hold.holdToken)}
                    disabled={releasingToken === hold.holdToken}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs shrink-0 flex items-center gap-1 disabled:opacity-50"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{releasingToken === hold.holdToken ? "..." : "Release"}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}

