"use client";

import React, { useState, useEffect } from "react";
import { formatPoolDate, formatSlotTime } from "@/lib/timezone";
import CancelBookingModal from "@/components/admin/CancelBookingModal";
import {
  XCircle,
  CheckCircle2,
  AlertTriangle,
  IndianRupee,
  ShieldAlert,
  ArrowRight,
  ChevronRight,
  X,
  RotateCcw,
} from "lucide-react";

export default function AdminCancellationsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [userRole, setUserRole] = useState<string>("POOL_OWNER");
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Active Tab: "REQUESTS" | "REFUNDS" | "ALL"
  const [activeTab, setActiveTab] = useState<"REQUESTS" | "REFUNDS" | "ALL">("REQUESTS");

  // Selected Booking for Cancel / Release Modal
  const [selectedBookingForCancel, setSelectedBookingForCancel] = useState<any | null>(null);

  // Refund Decision Modal State
  const [selectedRefund, setSelectedRefund] = useState<any | null>(null);
  const [approvedAmount, setApprovedAmount] = useState<number>(0);
  const [refundChannel, setRefundChannel] = useState<"CASH" | "UPI" | "GATEWAY">("CASH");
  const [refundRefNote, setRefundRefNote] = useState("");
  const [processing, setProcessing] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/cancellations");
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Failed to load cancellations & refunds.");
      }
      setData(json);
    } catch (err: any) {
      console.error("Error fetching cancellations", err);
      setError(err?.message || "Failed to load cancellations & refunds.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    fetch("/api/auth/me")
      .then((res) => res.json())
      .then((d) => {
        if (d?.user?.role) setUserRole(d.user.role);
      })
      .catch(() => {});
  }, []);

  const handleDismissRequest = async (bookingId: string) => {
    setError(null);
    setActionSuccess(null);
    try {
      const res = await fetch("/api/admin/cancellations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REJECT_CANCELLATION",
          bookingId,
        }),
      });
      const resJson = await res.json();
      if (!res.ok) {
        throw new Error(resJson.error || "Failed to dismiss cancellation request.");
      }
      setActionSuccess("Cancellation request dismissed. Booking kept active.");
      fetchData();
    } catch (err: any) {
      setError(err.message || "Failed to dismiss request.");
    }
  };

  const handleDecideRefund = async (decision: "APPROVE" | "REJECT" | "MARK_PROCESSED") => {
    if (!selectedRefund) return;
    setProcessing(true);
    setError(null);
    setActionSuccess(null);
    try {
      const res = await fetch("/api/admin/cancellations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "DECIDE_REFUND",
          refundId: selectedRefund.id,
          decision,
          approvedAmount,
          refundChannel,
          transactionRef: refundRefNote.trim() || `REFUND-TXN-${Date.now()}`,
        }),
      });
      const resJson = await res.json();
      if (!res.ok) {
        throw new Error(resJson.error || "Failed to submit refund decision.");
      }
      setActionSuccess(`Refund decision [${decision}] recorded successfully.`);
      setSelectedRefund(null);
      fetchData();
    } catch (err: any) {
      setError(err.message || "Error processing refund.");
    } finally {
      setProcessing(false);
    }
  };

  const { cancellationRequests = [], refunds = [] } = data || {};
  const pendingRequests = cancellationRequests.filter((b: any) => b.status === "CONFIRMED");
  const visibleRequests = activeTab === "REQUESTS" ? pendingRequests : cancellationRequests;
  const isOwnerOrAdmin = userRole === "POOL_OWNER" || userRole === "SUPER_ADMIN";

  return (
    <div className="space-y-4 max-w-7xl mx-auto pb-12">
      {actionSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-semibold">{actionSuccess}</span>
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 text-red-700 rounded-2xl text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
          <span className="font-semibold">{error}</span>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setActiveTab("REQUESTS")}
          className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all ${
            activeTab === "REQUESTS"
              ? "bg-[#1D68BD] text-white shadow-md shadow-blue-600/20"
              : "bg-white text-slate-600 hover:text-slate-900 border border-slate-200 shadow-sm"
          }`}
        >
          Pending Requests ({pendingRequests.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("REFUNDS")}
          className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all ${
            activeTab === "REFUNDS"
              ? "bg-[#1D68BD] text-white shadow-md shadow-blue-600/20"
              : "bg-white text-slate-600 hover:text-slate-900 border border-slate-200 shadow-sm"
          }`}
        >
          Refunds ({refunds.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("ALL")}
          className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all ${
            activeTab === "ALL"
              ? "bg-[#1D68BD] text-white shadow-md shadow-blue-600/20"
              : "bg-white text-slate-600 hover:text-slate-900 border border-slate-200 shadow-sm"
          }`}
        >
          All History ({cancellationRequests.length})
        </button>
      </div>

      {/* Main Table Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-slate-400 text-xs">Loading cancellations ledger...</div>
        ) : activeTab === "REQUESTS" || activeTab === "ALL" ? (
          <div className="overflow-x-auto">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
              <span className="font-extrabold text-xs text-slate-800">
                {activeTab === "ALL" ? "All Cancellation Records" : "Pending Requests Queue"}
              </span>
              <span className="text-[11px] text-slate-400">
                Authorized review releases slot &amp; determines refund
              </span>
            </div>
            {visibleRequests.length > 0 ? (
              <table className="w-full text-left text-xs text-slate-700">
                <thead className="bg-slate-50/70 border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  <tr>
                    <th className="px-5 py-3.5">Request ID</th>
                    <th className="px-5 py-3.5">Booking</th>
                    <th className="px-5 py-3.5">Customer</th>
                    <th className="px-5 py-3.5">Reason</th>
                    <th className="px-5 py-3.5">Date &amp; Time</th>
                    <th className="px-5 py-3.5">Paid Online</th>
                    <th className="px-5 py-3.5">Status</th>
                    <th className="px-5 py-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRequests.map((b: any, idx: number) => (
                    <tr key={b.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3.5 font-mono font-bold text-slate-700">
                        CR-{1008 + idx}
                      </td>
                      <td className="px-5 py-3.5 font-mono font-extrabold text-[#1D68BD]">
                        {b.id}
                      </td>
                      <td className="px-5 py-3.5 font-bold text-slate-900">
                        {b.customerName}
                        <span className="block text-[11px] font-normal text-slate-500 tabular-nums">
                          {b.customerPhone}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 max-w-xs">
                        <span className="line-clamp-2">
                          {b.cancellationReason || "Customer schedule change"}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 font-medium">
                        <div>{b.bookingDate}</div>
                        <div className="text-[11px] text-slate-400">
                          {formatSlotTime(b.startTime)} – {formatSlotTime(b.endTime)}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 font-extrabold text-emerald-700 tabular-nums">
                        ₹{b.totalPaid || 0}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`px-3 py-1 rounded-full text-[10px] font-extrabold ${
                            b.status === "CONFIRMED"
                              ? "bg-amber-50 text-amber-700 border border-amber-200/80"
                              : "bg-slate-100 text-slate-600 border border-slate-200"
                          }`}
                        >
                          {b.status === "CONFIRMED" ? "Pending Review" : "Cancelled"}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        {b.status === "CONFIRMED" ? (
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <button
                              type="button"
                              onClick={() => setSelectedBookingForCancel(b)}
                              className="bg-rose-600 hover:bg-rose-700 active:scale-95 text-white text-[11px] font-bold px-3 py-1.5 rounded-xl shadow-sm transition"
                            >
                              Review &amp; Release
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDismissRequest(b.id)}
                              title="Dismiss request and keep booking active"
                              className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold px-2.5 py-1.5 rounded-xl border border-slate-200 transition"
                            >
                              Dismiss
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400 text-[10px] font-semibold">Slot Released</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-8 text-center text-slate-400 text-xs">
                No cancellation requests in queue.
              </div>
            )}
          </div>
        ) : null}

        {/* Refunds Sub-Table */}
        {(activeTab === "REFUNDS" || activeTab === "ALL") && (
          <div className="overflow-x-auto border-t border-slate-100">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
              <span className="font-extrabold text-xs text-slate-800">
                Refund Requests &amp; Settlements
              </span>
              <span className="text-[11px] text-slate-400">
                Owner approval strictly enforced
              </span>
            </div>
            {refunds.length > 0 ? (
              <table className="w-full text-left text-xs text-slate-700">
                <thead className="bg-slate-50/70 border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  <tr>
                    <th className="px-5 py-3.5">Booking ID</th>
                    <th className="px-5 py-3.5">Requested Amount</th>
                    <th className="px-5 py-3.5">Approved Amount</th>
                    <th className="px-5 py-3.5">Refund Status</th>
                    <th className="px-5 py-3.5">Reason</th>
                    <th className="px-5 py-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {refunds.map((r: any) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3.5 font-mono font-bold text-[#1D68BD]">
                        {r.bookingId}
                      </td>
                      <td className="px-5 py-3.5 font-bold text-slate-900 tabular-nums">
                        ₹{r.requestedAmount}
                      </td>
                      <td className="px-5 py-3.5 font-bold text-emerald-700 tabular-nums">
                        ₹{r.approvedAmount}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`px-3 py-1 rounded-full text-[10px] font-extrabold ${
                            r.status === "APPROVED"
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : r.status === "PROCESSED"
                              ? "bg-blue-50 text-blue-700 border border-blue-200"
                              : r.status === "REJECTED"
                              ? "bg-rose-50 text-rose-700 border border-rose-200"
                              : "bg-amber-50 text-amber-700 border border-amber-200"
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 max-w-xs truncate">
                        {r.reason || "Customer refund"}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {r.status === "PENDING" ? (
                          isOwnerOrAdmin ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedRefund(r);
                                setApprovedAmount(r.requestedAmount);
                                setRefundChannel("CASH");
                                setRefundRefNote("");
                              }}
                              className="bg-[#1D68BD] hover:bg-[#155299] active:scale-95 text-white text-[11px] font-bold px-3 py-1 rounded-xl shadow-sm transition"
                            >
                              Review Refund
                            </button>
                          ) : (
                            <span className="text-amber-700 text-[10px] font-semibold">Owner Review Only</span>
                          )
                        ) : r.status === "APPROVED" ? (
                          isOwnerOrAdmin ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedRefund(r);
                                setApprovedAmount(r.approvedAmount);
                                setRefundChannel("CASH");
                                setRefundRefNote("");
                              }}
                              className="bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-[11px] font-bold px-3 py-1 rounded-xl shadow-sm transition"
                            >
                              Settle / Mark Paid
                            </button>
                          ) : (
                            <span className="text-emerald-700 text-[10px] font-semibold">Approved</span>
                          )
                        ) : r.status === "REJECTED" ? (
                          <span className="text-rose-600 text-[10px] font-semibold">Rejected</span>
                        ) : (
                          <span className="text-slate-400 text-[10px]">Processed</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-8 text-center text-slate-400 text-xs">
                No refund requests recorded.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Cancel & Release Modal */}
      <CancelBookingModal
        booking={selectedBookingForCancel}
        isOpen={!!selectedBookingForCancel}
        userRole={userRole}
        onClose={() => setSelectedBookingForCancel(null)}
        onSuccess={() => {
          setSelectedBookingForCancel(null);
          setActionSuccess("Cancellation approved and pool slot successfully released!");
          fetchData();
        }}
      />

      {/* Review Refund Modal */}
      {selectedRefund && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900 text-sm">Owner Refund Decision</h3>
              <button
                onClick={() => setSelectedRefund(null)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-50 p-3 rounded-2xl space-y-1.5 text-xs text-slate-600 border border-slate-100">
              <div className="flex justify-between font-semibold">
                <span>Booking ID:</span>
                <span className="font-mono text-[#1D68BD]">{selectedRefund.bookingId}</span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>Requested:</span>
                <span className="font-bold text-slate-900">₹{selectedRefund.requestedAmount}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">Approved Amount (₹)</label>
              <input
                type="number"
                min={0}
                max={selectedRefund.requestedAmount}
                disabled={selectedRefund.status === "APPROVED"}
                value={approvedAmount}
                onChange={(e) => {
                  const parsed = parseFloat(e.target.value);
                  setApprovedAmount(
                    Number.isFinite(parsed)
                      ? Math.max(0, Math.min(selectedRefund.requestedAmount, parsed))
                      : 0
                  );
                }}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 text-sm disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">Payout Channel</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(["CASH", "UPI", "GATEWAY"] as const).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setRefundChannel(ch)}
                    className={`py-2 rounded-xl border text-[11px] font-bold transition ${
                      refundChannel === ch
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-slate-50 text-slate-700 border-slate-200"
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
              <input
                type="text"
                placeholder="Payout ref / UTR (optional)"
                value={refundRefNote}
                onChange={(e) => setRefundRefNote(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900"
              />
            </div>

            <div className="flex items-center gap-2 pt-2">
              {selectedRefund.status === "PENDING" && (
                <>
                  <button
                    type="button"
                    disabled={processing}
                    onClick={() => handleDecideRefund("REJECT")}
                    className="flex-1 py-2.5 rounded-xl bg-rose-50 text-rose-700 font-bold hover:bg-rose-100 text-xs"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={processing}
                    onClick={() => handleDecideRefund("APPROVE")}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 text-xs"
                  >
                    Approve
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={processing}
                onClick={() => handleDecideRefund("MARK_PROCESSED")}
                className="flex-1 py-2.5 rounded-xl bg-[#1D68BD] text-white font-bold hover:bg-[#155299] text-xs"
              >
                {selectedRefund.status === "APPROVED" ? "Mark Paid / Processed" : "Processed"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
