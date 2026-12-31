"use client";

import React, { useState, useEffect } from "react";
import {
  MessageSquareWarning,
  Plus,
  CheckCircle2,
  Star,
  ShieldCheck,
  AlertCircle,
} from "lucide-react";
import { sanitizeIndianPhoneInput } from "@/lib/phone";
import { formatPoolDate, getPoolDate } from "@/lib/timezone";

export default function AdminComplaintsPage() {
  const [complaints, setComplaints] = useState<any[]>([]);
  const [feedbacks, setFeedbacks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // New Complaint Form State
  const [showCreate, setShowCreate] = useState(false);
  const [category, setCategory] = useState("WATER_QUALITY");
  const [description, setDescription] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Resolve Modal State
  const [resolvingComplaint, setResolvingComplaint] = useState<any | null>(null);
  const [resolutionText, setResolutionText] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "OPEN" | "RESOLVED">("ALL");
  const [dateFilter, setDateFilter] = useState("");
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: "error" | "success"; msg: string } | null>(null);

  const formatAgeing = (dt?: string | Date | null) => {
    if (!dt) return "—";
    const days = Math.max(0, Math.floor((Date.now() - new Date(dt).getTime()) / 86400000));
    return days === 0 ? "Today" : `${days}d old`;
  };

  const filteredComplaints = complaints.filter((c) => {
    if (statusFilter !== "ALL" && c.status !== statusFilter) return false;
    if (dateFilter && c.createdAt && getPoolDate(new Date(c.createdAt)) !== dateFilter) return false;
    return true;
  });

  const fetchData = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/complaints");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load complaints.");
      setComplaints(json.complaints || []);
      setFeedbacks(json.feedbacks || []);
    } catch (err: any) {
      console.error(err);
      setFeedbackBanner({ type: "error", msg: err?.message || "Failed to load complaints." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleCreateComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedbackBanner(null);
    try {
      const res = await fetch("/api/admin/complaints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_COMPLAINT",
          category,
          description,
          customerName,
          customerPhone,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to create complaint.");
      setShowCreate(false);
      setDescription("");
      setCustomerName("");
      setCustomerPhone("");
      setFeedbackBanner({ type: "success", msg: "Complaint ticket logged." });
      fetchData();
    } catch (err: any) {
      setFeedbackBanner({ type: "error", msg: err?.message || "Failed to log complaint." });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolveComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingComplaint) return;
    setFeedbackBanner(null);
    try {
      const res = await fetch("/api/admin/complaints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RESOLVE_COMPLAINT",
          complaintId: resolvingComplaint.id,
          resolution: resolutionText,
          status: "RESOLVED",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to resolve complaint.");
      setResolvingComplaint(null);
      setResolutionText("");
      setFeedbackBanner({ type: "success", msg: "Complaint marked resolved." });
      fetchData();
    } catch (err: any) {
      setFeedbackBanner({ type: "error", msg: err?.message || "Failed to resolve complaint." });
    }
  };

  const handleToggleFeedbackApproval = async (feedbackId: string, currentApproval: boolean) => {
    setFeedbackBanner(null);
    try {
      const res = await fetch("/api/admin/complaints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "APPROVE_FEEDBACK",
          feedbackId,
          isApproved: !currentApproval,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to update review visibility.");
      fetchData();
    } catch (err: any) {
      setFeedbackBanner({ type: "error", msg: err?.message || "Failed to update feedback visibility." });
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-slate-400 text-xs">Loading feedback & complaints...</div>;
  }

  return (
    <div className="admin-page space-y-5">
      <header className="admin-page-head">
        <div>
          <p className="admin-eyebrow">Customer issue tickets and public feedback moderation</p>
          <h1 className="admin-title">Complaints &amp; feedback</h1>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(!showCreate)}
          className="admin-btn-primary"
        >
          <Plus className="w-4 h-4" />
          <span>Log complaint</span>
        </button>
      </header>

      {feedbackBanner && (
        <div
          className={`px-4 py-3 rounded-2xl text-xs font-semibold flex items-center justify-between gap-2 border ${
            feedbackBanner.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-800"
              : "bg-emerald-50 border-emerald-200 text-emerald-800"
          }`}
        >
          <span>{feedbackBanner.msg}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="underline text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* New Complaint Form */}
      {showCreate && (
        <form onSubmit={handleCreateComplaint} className="admin-card p-6 space-y-4 text-xs">
          <h3 className="font-bold text-slate-900 text-sm">Log New Customer Complaint Ticket</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Category *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
              >
                <option value="WATER_QUALITY">Water Quality / Temperature</option>
                <option value="FACILITY">Facility & Cleanliness</option>
                <option value="STAFF">Staff Behavior</option>
                <option value="BILLING">Billing / Refund Issue</option>
                <option value="OTHER">Other Operational Issue</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Customer Name *</label>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Customer Phone *</label>
              <input
                type="tel"
                required
                inputMode="numeric"
                maxLength={12}
                value={customerPhone}
                onChange={(e) => setCustomerPhone(sanitizeIndianPhoneInput(e.target.value))}
                placeholder="10-digit mobile number"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Description of Issue *</label>
            <textarea
              required
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Detailed customer remark or incident..."
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-1.5 rounded-lg bg-ocean-600 text-white font-bold"
            >
              {submitting ? "Logging..." : "Create Ticket"}
            </button>
          </div>
        </form>
      )}

      {/* Complaints List */}
      <div className="admin-card overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-[#182638] text-base">
            Complaint tickets ({filteredComplaints.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 font-semibold tabular-nums"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 font-semibold"
            >
              <option value="ALL">All tickets</option>
              <option value="OPEN">Open only</option>
              <option value="RESOLVED">Resolved</option>
            </select>
            {(statusFilter !== "ALL" || dateFilter) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("ALL");
                  setDateFilter("");
                }}
                className="text-rose-600 font-semibold hover:underline"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {filteredComplaints.length > 0 ? (
          <>
            <div className="md:hidden divide-y divide-slate-100 text-xs">
              {filteredComplaints.map((c) => (
                <div key={`mob-cmp-${c.id}`} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-bold text-[#245bcb] tabular-nums">{c.ticketNumber}</span>
                      <span className="text-slate-400 mx-1.5">&bull;</span>
                      <span className="font-semibold text-slate-800">{c.category}</span>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {c.createdAt ? formatPoolDate(c.createdAt) : "—"} · {formatAgeing(c.createdAt)}
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded text-xs font-bold uppercase ${
                      c.status === "RESOLVED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                    }`}>
                      {c.status}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-900">{c.customerName}</span>
                    <span className="text-slate-500 ml-1.5 tabular-nums">{c.customerPhone}</span>
                  </div>
                  <p className="text-slate-600">{c.description}</p>
                  {c.resolution && (
                    <p className="text-emerald-700 font-semibold">Resolution: {c.resolution}</p>
                  )}
                  {c.status !== "RESOLVED" && (
                    <button
                      onClick={() => setResolvingComplaint(c)}
                      className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs"
                    >
                      Resolve Ticket
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs text-[#182638]">
                <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
                  <tr>
                    <th className="px-4 py-3">Ticket ID</th>
                    <th className="px-4 py-3">Date &amp; Ageing</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredComplaints.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 tabular-nums font-bold text-ocean-700">{c.ticketNumber}</td>
                      <td className="px-4 py-3 tabular-nums text-slate-600">
                        <div>{c.createdAt ? formatPoolDate(c.createdAt) : "—"}</div>
                        <div className="text-[11px] font-semibold text-amber-700">{formatAgeing(c.createdAt)}</div>
                      </td>
                      <td className="px-4 py-3 font-semibold">{c.category}</td>
                      <td className="px-4 py-3">
                        <div>{c.customerName}</div>
                        <div className="text-xs text-slate-400">{c.customerPhone}</div>
                      </td>
                      <td className="px-4 py-3 max-w-xs truncate text-slate-600">
                        {c.description}
                        {c.resolution && (
                          <div className="text-emerald-700 font-semibold text-xs mt-0.5">
                            Resolution: {c.resolution}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded text-xs font-bold uppercase ${
                          c.status === "RESOLVED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                        }`}>
                          {c.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {c.status !== "RESOLVED" && (
                          <button
                            onClick={() => setResolvingComplaint(c)}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-2.5 py-1 rounded text-xs"
                          >
                            Resolve Ticket
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="p-8 text-center text-slate-400 text-xs">No complaint tickets match current filters.</div>
        )}
      </div>

      {/* Customer Feedback & Public Testimonials Moderation */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <Star className="w-4 h-4 text-amber-500" />
            <span>Customer Reviews &amp; Public Website Moderation ({feedbacks.length})</span>
          </h2>
        </div>

        {feedbacks.length > 0 ? (
          <div className="divide-y divide-slate-100 text-xs">
            {feedbacks.map((f) => (
              <div key={f.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900">{f.customerName}</span>
                    <span className="inline-flex items-center gap-0.5 text-amber-600 font-bold">
                      {Array.from({ length: Math.min(5, Math.max(1, f.rating || 5)) }).map((_, i) => (
                        <Star key={i} className="w-3 h-3 fill-amber-400 text-amber-400" />
                      ))}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-bold uppercase ${
                        f.isApprovedForPublic
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {f.isApprovedForPublic ? "Published" : "Hidden"}
                    </span>
                  </div>
                  <p className="text-slate-600">{f.comment}</p>
                </div>

                <button
                  type="button"
                  onClick={() => handleToggleFeedbackApproval(f.id, f.isApprovedForPublic)}
                  className={`px-3 py-1.5 rounded-xl font-bold text-xs shrink-0 transition ${
                    f.isApprovedForPublic
                      ? "bg-slate-100 hover:bg-slate-200 text-slate-700"
                      : "bg-emerald-600 hover:bg-emerald-700 text-white"
                  }`}
                >
                  {f.isApprovedForPublic ? "Unpublish Review" : "Approve for Website"}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-6 text-center text-slate-400 text-xs">
            No customer feedback reviews submitted yet.
          </div>
        )}
      </div>

      {/* Resolve Modal */}
      {resolvingComplaint && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleResolveComplaint} className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs">
            <h3 className="font-bold text-slate-900 text-base">Resolve Complaint: {resolvingComplaint.ticketNumber}</h3>
            <p className="text-slate-600">{resolvingComplaint.description}</p>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Resolution Actions Taken *</label>
              <textarea
                required
                rows={3}
                value={resolutionText}
                onChange={(e) => setResolutionText(e.target.value)}
                placeholder="e.g. Cleaned changing room immediately / chemical dosing corrected / customer contacted"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setResolvingComplaint(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-bold"
              >
                Mark Ticket Resolved
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

