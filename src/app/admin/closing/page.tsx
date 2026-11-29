"use client";

import React, { useState, useEffect } from "react";
import { getPoolDate } from "@/lib/timezone";
import {
  FileCheck2,
  IndianRupee,
  AlertTriangle,
  CheckCircle2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";

export default function AdminClosingPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [targetDate, setTargetDate] = useState("");
  const [userRole, setUserRole] = useState<string>("STAFF");

  useEffect(() => {
    setTargetDate(getPoolDate());
    fetch("/api/auth/me")
      .then((res) => res.json())
      .then((d) => {
        if (d?.user?.role) setUserRole(d.user.role);
      })
      .catch(() => {});
  }, []);

  // Reconciliation inputs (never pre-filled before submission so counter staff physically counts drawer)
  const [actualCash, setActualCash] = useState<number | string>("");
  const [actualUpi, setActualUpi] = useState<number | string>("");
  const [varianceReason, setVarianceReason] = useState("");
  const [closingNotes, setClosingNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; msg: string } | null>(null);

  const fetchClosingData = async (dateStr: string) => {
    if (!dateStr) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/closing?date=${dateStr}`);
      const json = await res.json();
      setData(json);

      if (json.closingRecord) {
        setActualCash(json.closingRecord.actualCash);
        setActualUpi(json.closingRecord.actualUpi);
        setVarianceReason(json.closingRecord.varianceReason || "");
        setClosingNotes(json.closingRecord.notes || "");
      } else {
        setActualCash("");
        setActualUpi("");
        setVarianceReason("");
        setClosingNotes("");
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (targetDate) {
      fetchClosingData(targetDate);
    }
  }, [targetDate]);

  const expectedCash = data?.expectedCollections?.cash || 0;
  const expectedUpi = data?.expectedCollections?.upi || 0;
  const expectedGateway = data?.expectedCollections?.gateway || 0;
  const hasClosingSubmitted = Boolean(data?.closingRecord);
  const isClosingReviewed = data?.closingRecord?.status === "REVIEWED";
  const isOwnerOrAdmin = userRole === "POOL_OWNER" || userRole === "SUPER_ADMIN";

  const hasEnteredCash = actualCash !== "" && actualCash !== null && actualCash !== undefined;
  const hasEnteredUpi = actualUpi !== "" && actualUpi !== null && actualUpi !== undefined;
  const actCashNum = hasEnteredCash ? Number(actualCash) || 0 : 0;
  const actUpiNum = hasEnteredUpi ? Number(actualUpi) || 0 : 0;

  const cashVariance = hasEnteredCash ? Math.round((actCashNum - expectedCash) * 100) / 100 : 0;
  const upiVariance = hasEnteredUpi ? Math.round((actUpiNum - expectedUpi) * 100) / 100 : 0;
  const totalVariance = Math.round((cashVariance + upiVariance) * 100) / 100;

  const handleReviewLock = async () => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/closing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REVIEW_CLOSING", date: targetDate }),
      });
      const resJson = await res.json();
      if (!res.ok) throw new Error(resJson.error || "Failed to review closing.");
      setFeedback({ type: "success", msg: "Daily closing verified and locked by Owner." });
      fetchClosingData(targetDate);
    } catch (err: any) {
      setFeedback({ type: "error", msg: err.message || "Failed to lock closing." });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/closing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: targetDate,
          actualCash: actCashNum,
          actualUpi: actUpiNum,
          varianceReason,
          notes: closingNotes,
        }),
      });
      const resJson = await res.json();
      if (!res.ok) {
        throw new Error(resJson.error || "Failed to submit closing.");
      }
      setFeedback({ type: "success", msg: "Daily closing reconciliation submitted and recorded!" });
      fetchClosingData(targetDate);
    } catch (err: any) {
      setFeedback({ type: "error", msg: err.message || "Failed to submit closing." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto pb-12">
      {/* Date Selector Row */}
      <div className="flex justify-end items-center gap-2 text-xs">
        <label className="font-bold text-slate-700">Reconciliation Date:</label>
        <input
          type="date"
          value={targetDate}
          onChange={(e) => setTargetDate(e.target.value)}
          className="px-3.5 py-2 bg-white border border-white shadow-[0_2px_10px_rgba(20,60,110,0.04)] rounded-2xl text-xs font-bold text-slate-800"
        />
      </div>

      {feedback && (
        <div className={`p-4 rounded-2xl text-xs flex items-center gap-2.5 shadow-sm ${
          feedback.type === "success"
            ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
            : "bg-red-50 border border-red-200 text-red-700"
        }`}>
          {feedback.type === "success" ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>{feedback.msg}</span>
        </div>
      )}

      {loading ? (
        <div className="p-8 text-center text-slate-400 text-xs">Calculating daily financial totals...</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Main Reconciliation Sheet (Apple Inset Card) */}
          <div className="lg:col-span-8 bg-white rounded-3xl border border-black/[0.04] shadow-[0_2px_16px_rgba(0,0,0,0.03)] p-6 space-y-6">
            <div className="border-b border-slate-100 pb-3 flex justify-between items-center text-xs">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-cyan-700" />
                Collection Reconciliation Form ({targetDate})
              </h2>
              {data?.closingRecord && (
                <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold uppercase px-2 py-0.5 rounded">
                  {data.closingRecord.status} by {data.closingRecord.closedByUser?.name || "Staff"}
                </span>
              )}
            </div>

            {/* Expected Summary Matrix (Blind until staff submits or Owner views) */}
            <div className="grid grid-cols-3 gap-3">
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                <span className="text-slate-500 block text-[11px]">System Expected Cash</span>
                <strong className="text-base text-slate-900 block mt-0.5 tabular-nums">
                  {hasClosingSubmitted || isOwnerOrAdmin ? `₹${expectedCash}` : "Hidden until submit"}
                </strong>
              </div>
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                <span className="text-slate-500 block text-[11px]">System Expected UPI</span>
                <strong className="text-base text-slate-900 block mt-0.5 tabular-nums">
                  {hasClosingSubmitted || isOwnerOrAdmin ? `₹${expectedUpi}` : "Hidden until submit"}
                </strong>
              </div>
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                <span className="text-slate-500 block text-[11px]">Online Gateway</span>
                <strong className="text-base text-cyan-700 block mt-0.5 tabular-nums">₹{expectedGateway}</strong>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Physical Cash Counted in Drawer (₹) *
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={actualCash}
                    onChange={(e) => setActualCash(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                  <div className="mt-1 flex items-center gap-1 text-[11px]">
                    <span className="text-slate-500">Cash Variance:</span>
                    <strong className={cashVariance === 0 ? "text-emerald-700" : "text-rose-600"}>
                      ₹{cashVariance}
                    </strong>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Actual UPI Bank Statement Total (₹) *
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={actualUpi}
                    onChange={(e) => setActualUpi(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                  <div className="mt-1 flex items-center gap-1 text-[11px]">
                    <span className="text-slate-500">UPI Variance:</span>
                    <strong className={upiVariance === 0 ? "text-emerald-700" : "text-rose-600"}>
                      ₹{upiVariance}
                    </strong>
                  </div>
                </div>
              </div>

              {totalVariance !== 0 && (
                <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-lg space-y-1">
                  <label className="block font-bold text-amber-900 text-xs">
                    Mandatory Discrepancy Explanation (Net Variance: ₹{totalVariance}) *
                  </label>
                  <p className="text-[11px] text-amber-800">
                    Rule: When physical cash or bank UPI does not match system collections, a documented reason is required for auditing.
                  </p>
                  <textarea
                    required
                    rows={2}
                    value={varianceReason}
                    onChange={(e) => setVarianceReason(e.target.value)}
                    placeholder="e.g. Returned ₹150 change from previous shift / delayed bank settlement"
                    className="w-full px-3 py-1.5 border border-amber-300 bg-white rounded-lg text-xs"
                  />
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Closing Notes</label>
                <textarea
                  rows={2}
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  placeholder="General remarks on shift operations, pool footfall, or weather..."
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={submitting || (isClosingReviewed && !isOwnerOrAdmin)}
                  className="flex-1 bg-[#007AFF] hover:bg-[#0066DD] disabled:opacity-50 active:scale-[0.98] text-white font-bold py-3 rounded-2xl text-xs transition shadow-sm"
                >
                  {submitting
                    ? "Submitting..."
                    : isClosingReviewed && !isOwnerOrAdmin
                    ? "Reviewed & Locked by Owner"
                    : "Submit & Sign Off Daily Closing"}
                </button>
                {isOwnerOrAdmin && data?.closingRecord?.status === "SUBMITTED" && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleReviewLock}
                    className="px-4 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm transition"
                  >
                    Owner Verify &amp; Lock
                  </button>
                )}
              </div>
            </form>
          </div>

          {/* Operational Day Summary */}
          <div className="lg:col-span-4 bg-white rounded-3xl border border-black/[0.04] shadow-[0_2px_16px_rgba(0,0,0,0.03)] p-5 space-y-4 text-xs">
            <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2">
              Operational Statistics ({targetDate})
            </h3>

            <div className="space-y-2.5 text-slate-600">
              <div className="flex justify-between">
                <span>Bookings Count:</span>
                <strong className="text-slate-900">{data.bookingsCount} Sessions</strong>
              </div>
              <div className="flex justify-between">
                <span>Walk-in Swimmers:</span>
                <strong className="text-slate-900">{data.walkInsCount} Groups</strong>
              </div>
              <div className="flex justify-between">
                <span>Total Swimmers Today:</span>
                <strong className="text-emerald-700 font-bold">{data.totalGuests} Swimmers</strong>
              </div>
              <div className="pt-2 border-t border-slate-100 flex justify-between text-sm font-bold text-slate-900">
                <span>Total Collections:</span>
                <span className="text-cyan-700 tabular-nums">
                  ₹{expectedCash + expectedUpi + expectedGateway}
                </span>
              </div>
            </div>

            {/* Recent Closings */}
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <span className="font-bold text-slate-700 block text-[11px]">Recent Daily Closings</span>
              <div className="space-y-1">
                {data.recentClosings?.map((rc: any) => (
                  <button
                    key={rc.id}
                    onClick={() => setTargetDate(rc.date)}
                    className="w-full text-left p-2 rounded-lg bg-slate-50 hover:bg-slate-100 flex justify-between items-center text-[11px] transition"
                  >
                    <span className="font-semibold text-slate-800">{rc.date}</span>
                    <span className="text-emerald-700 font-bold tabular-nums">₹{rc.totalCollections}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
