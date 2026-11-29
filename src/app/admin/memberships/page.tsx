"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Ticket,
  Plus,
  Search,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  QrCode,
  Printer,
  LogIn,
  LogOut,
  X,
  Calendar,
  Sparkles,
  Ban,
} from "lucide-react";
import MemberPassCardModal from "@/components/admin/MemberPassCardModal";
import ThermalReceiptSlipModal, { ThermalSlipData } from "@/components/admin/ThermalReceiptSlip";
import { formatPoolTime, getPoolDate } from "@/lib/timezone";

export default function AdminMembershipsPage() {
  const [plans, setPlans] = useState<any[]>([]);
  const [passes, setPasses] = useState<any[]>([]);
  const [activeCheckIns, setActiveCheckIns] = useState<any[]>([]);
  const [stats, setStats] = useState({ activeCount: 0, expiringSoonCount: 0, inPoolNow: 0, totalPasses: 0 });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"ALL" | "ACTIVE" | "EXPIRING" | "IN_POOL" | "PLANS">("ALL");
  const [search, setSearch] = useState("");
  const [userRole, setUserRole] = useState("STAFF");
  const [toast, setToast] = useState<{ type: "success" | "error"; msg: string } | null>(null);

  // Modals
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [renewTarget, setRenewTarget] = useState<any | null>(null);
  const [cardTarget, setCardTarget] = useState<any | null>(null);
  const [thermalSlip, setThermalSlip] = useState<ThermalSlipData | null>(null);

  // Issue Pass Form
  const [issueForm, setIssueForm] = useState({
    planId: "",
    customerName: "",
    customerPhone: "",
    customerPlace: "",
    paymentMethod: "CASH" as "CASH" | "UPI",
    notes: "",
  });
  const [submitting, setSubmitting] = useState(false);

  // Renew Form
  const [renewPlanId, setRenewPlanId] = useState("");
  const [renewMethod, setRenewMethod] = useState<"CASH" | "UPI">("CASH");

  // Create Plan Form (Owner only)
  const [newPlan, setNewPlan] = useState({
    name: "",
    planType: "SESSION_PACK",
    validityDays: 30,
    totalSessions: 10,
    sessionDurationHours: 1,
    price: 1200,
  });

  const isOwner = userRole === "POOL_OWNER" || userRole === "SUPER_ADMIN";

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [res, meRes] = await Promise.all([
        fetch("/api/admin/memberships?allPlans=true"),
        fetch("/api/auth/me"),
      ]);
      if (meRes.ok) {
        const me = await meRes.json();
        if (me?.user?.role) setUserRole(me.user.role);
      }
      if (res.ok) {
        const json = await res.json();
        setPlans(json.plans || []);
        setPasses(json.passes || []);
        setActiveCheckIns(json.activeCheckIns || []);
        if (json.stats) setStats(json.stats);
        if (!issueForm.planId && json.plans?.length > 0) {
          const firstActive = json.plans.find((p: any) => p.isActive);
          if (firstActive) setIssueForm((f) => ({ ...f, planId: firstActive.id }));
        }
      }
    } catch (err) {
      console.error("Failed loading memberships", err);
    } finally {
      setLoading(false);
    }
  }, [issueForm.planId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const openPassThermalSlip = (p: any, title = "MEMBER PASS RECEIPT") => {
    setThermalSlip({
      title,
      receiptNumber: p.receiptNumber || p.receipts?.[0]?.receiptNumber || undefined,
      referenceId: p.id,
      customerName: p.customerName,
      customerPhone: p.customerPhone,
      sessionType: p.plan?.name || "MEMBERSHIP",
      dateStr: getPoolDate(),
      timeWindow: `${p.startDate} to ${p.expiryDate}`,
      lineItems: [
        {
          label: `${p.plan?.name || "Membership"}${
            p.totalSessions ? ` (${p.remainingSessions}/${p.totalSessions} left)` : " (Unlim.)"
          }`,
          amount: p.amountPaid,
        },
      ],
      totalAmount: p.amountPaid,
      paidAmount: p.amountPaid,
      paymentMethod: p.paymentMethod || "CASH",
    });
  };

  const handleIssuePass = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ISSUE_PASS", ...issueForm }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to issue pass");
      setShowIssueModal(false);
      setIssueForm((f) => ({ ...f, customerName: "", customerPhone: "", customerPlace: "", notes: "" }));
      setToast({ type: "success", msg: `Issued pass ${json.pass.id} to ${json.pass.customerName}.` });
      setCardTarget(json.pass);
      fetchData();
    } catch (err: any) {
      setToast({ type: "error", msg: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRenewPass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewTarget) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RENEW_PASS",
          memberPassId: renewTarget.id,
          planId: renewPlanId || renewTarget.planId,
          paymentMethod: renewMethod,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to renew pass");
      setRenewTarget(null);
      setToast({ type: "success", msg: `Pass ${json.pass.id} renewed until ${json.pass.expiryDate}.` });
      openPassThermalSlip(json.pass, "MEMBER RENEWAL SLIP");
      fetchData();
    } catch (err: any) {
      setToast({ type: "error", msg: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckInMember = async (passId: string) => {
    try {
      const res = await fetch("/api/admin/memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CHECK_IN_MEMBER", memberPassId: passId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Check-in rejected");
      setToast({ type: "success", msg: `Member ${passId} admitted into pool!` });
      fetchData();
    } catch (err: any) {
      setToast({ type: "error", msg: err.message });
    }
  };

  const handleCheckOutMember = async (checkInId: string) => {
    try {
      const res = await fetch("/api/admin/memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CHECK_OUT_MEMBER", checkInId }),
      });
      if (!res.ok) throw new Error("Check-out failed");
      setToast({ type: "success", msg: "Member checked out of pool." });
      fetchData();
    } catch (err: any) {
      setToast({ type: "error", msg: err.message });
    }
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/admin/memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CREATE_PLAN", ...newPlan }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create plan");
      setNewPlan({
        name: "",
        planType: "SESSION_PACK",
        validityDays: 30,
        totalSessions: 10,
        sessionDurationHours: 1,
        price: 1200,
      });
      setToast({ type: "success", msg: `Created plan '${json.plan.name}'.` });
      fetchData();
    } catch (err: any) {
      setToast({ type: "error", msg: err.message });
    }
  };

  const handleToggleSuspend = async (memberPassId: string) => {
    try {
      const res = await fetch("/api/admin/memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "TOGGLE_SUSPEND", memberPassId }),
      });
      if (res.ok) fetchData();
    } catch {}
  };

  const todayStr = getPoolDate();
  const soonDate = (() => {
    const dt = new Date(`${todayStr}T12:00:00+05:30`);
    dt.setUTCDate(dt.getUTCDate() + 5);
    return getPoolDate(dt);
  })();

  const filteredPasses = passes.filter((p) => {
    if (tab === "ACTIVE" && p.status !== "ACTIVE") return false;
    if (
      tab === "EXPIRING" &&
      !(
        p.status === "ACTIVE" &&
        (p.expiryDate <= soonDate || (p.remainingSessions !== null && p.remainingSessions <= 2))
      )
    ) {
      return false;
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        p.id.toLowerCase().includes(q) ||
        p.customerName.toLowerCase().includes(q) ||
        p.customerPhone.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-4 max-w-7xl mx-auto pb-12">
      {toast && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 ${
            toast.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <span className="flex items-center gap-2">
            {toast.type === "success" ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            {toast.msg}
          </span>
          <button type="button" onClick={() => setToast(null)} className="underline text-[11px]">
            Dismiss
          </button>
        </div>
      )}

      {/* Top KPI Ribbon */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-3xl p-4 border border-white shadow-sm">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">Active Passes</span>
          <span className="text-2xl font-black text-slate-900 font-mono">{stats.activeCount}</span>
        </div>
        <div className="bg-white rounded-3xl p-4 border border-white shadow-sm">
          <span className="text-[10px] font-bold uppercase text-amber-600 block">Expiring Soon / Low</span>
          <span className="text-2xl font-black text-amber-700 font-mono">{stats.expiringSoonCount}</span>
        </div>
        <div className="bg-white rounded-3xl p-4 border border-white shadow-sm">
          <span className="text-[10px] font-bold uppercase text-emerald-600 block">Members In Pool Now</span>
          <span className="text-2xl font-black text-emerald-700 font-mono">{stats.inPoolNow}</span>
        </div>
        <div className="bg-white rounded-3xl p-4 border border-white shadow-sm flex items-center justify-between gap-2">
          <div>
            <span className="text-[10px] font-bold uppercase text-slate-400 block">New Member</span>
            <span className="text-xs font-bold text-slate-700">Issue QR Pass</span>
          </div>
          <button
            type="button"
            onClick={() => setShowIssueModal(true)}
            className="px-3.5 py-2.5 bg-[#1D68BD] hover:bg-[#155299] text-white rounded-2xl text-xs font-bold flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Issue Pass</span>
          </button>
        </div>
      </div>

      {/* Sub-navigation + Search */}
      <div className="bg-white rounded-3xl p-4 border border-white shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 text-xs">
          {[
            { id: "ALL", label: `All Passes (${passes.length})` },
            { id: "ACTIVE", label: `Active (${stats.activeCount})` },
            { id: "EXPIRING", label: `Expiring (${stats.expiringSoonCount})` },
            { id: "IN_POOL", label: `In Pool (${activeCheckIns.length})` },
            ...(isOwner ? [{ id: "PLANS", label: `Plans Setup (${plans.length})` }] : []),
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as any)}
              className={`px-3 py-1.5 rounded-xl font-bold transition ${
                tab === t.id
                  ? "bg-[#1D68BD] text-white"
                  : "bg-slate-100 text-slate-600 hover:text-slate-900"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search Pass ID, Name, Phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
            />
          </div>
          <button
            type="button"
            onClick={fetchData}
            className="p-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-600"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Tab Content */}
      {tab === "IN_POOL" ? (
        <div className="bg-white rounded-3xl border border-white shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 font-extrabold text-sm text-slate-900">
            Active Members Currently In Pool ({activeCheckIns.length})
          </div>
          {activeCheckIns.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No members are currently checked into the pool.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {activeCheckIns.map((ci) => (
                <div key={ci.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-bold text-slate-900">
                      {ci.memberPass?.customerName} ({ci.memberPass?.id})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {ci.memberPass?.plan?.name} • Entered {formatPoolTime(new Date(ci.checkInTime), true)}
                      {ci.lockerNumber ? ` • Locker #${ci.lockerNumber}` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCheckOutMember(ci.id)}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl flex items-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Check Out</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : tab === "PLANS" && isOwner ? (
        <div className="space-y-4">
          <form
            onSubmit={handleCreatePlan}
            className="bg-white rounded-3xl p-5 border border-white shadow-sm grid grid-cols-1 sm:grid-cols-6 gap-3 text-xs items-end"
          >
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Plan Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Kids Summer 15-Pack"
                value={newPlan.name}
                onChange={(e) => setNewPlan({ ...newPlan, name: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Type</label>
              <select
                value={newPlan.planType}
                onChange={(e) => setNewPlan({ ...newPlan, planType: e.target.value })}
                className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
              >
                <option value="UNLIMITED_MONTHLY">Unlimited Days</option>
                <option value="SESSION_PACK">Session Punch Pack</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Days / Sessions</label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={1}
                  value={newPlan.validityDays}
                  onChange={(e) => setNewPlan({ ...newPlan, validityDays: Number(e.target.value) })}
                  className="w-1/2 px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold"
                  title="Validity Days"
                />
                {newPlan.planType === "SESSION_PACK" && (
                  <input
                    type="number"
                    min={1}
                    value={newPlan.totalSessions}
                    onChange={(e) =>
                      setNewPlan({ ...newPlan, totalSessions: Number(e.target.value) })
                    }
                    className="w-1/2 px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold"
                    title="Total Sessions"
                  />
                )}
              </div>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Price (₹)</label>
              <input
                type="number"
                min={1}
                value={newPlan.price}
                onChange={(e) => setNewPlan({ ...newPlan, price: Number(e.target.value) })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold"
              />
            </div>
            <button
              type="submit"
              className="py-2.5 bg-[#1D68BD] hover:bg-[#155299] text-white font-bold rounded-xl"
            >
              Add Plan
            </button>
          </form>

          <div className="bg-white rounded-3xl border border-white shadow-sm divide-y divide-slate-100">
            {plans.map((pl) => (
              <div key={pl.id} className="p-4 flex items-center justify-between text-xs">
                <div>
                  <span className="font-extrabold text-slate-900">{pl.name}</span>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    ₹{pl.price} • {pl.validityDays} Days •{" "}
                    {pl.totalSessions ? `${pl.totalSessions} Sessions` : "Unlimited Daily Visits"} •{" "}
                    {pl.sessionDurationHours}h/visit
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await fetch("/api/admin/memberships", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "TOGGLE_PLAN", planId: pl.id }),
                    });
                    fetchData();
                  }}
                  className={`px-3 py-1.5 rounded-xl font-bold border ${
                    pl.isActive
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-slate-100 text-slate-500 border-slate-200"
                  }`}
                >
                  {pl.isActive ? "Active" : "Disabled"}
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-white shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className="bg-slate-50/70 border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-3.5">Pass ID</th>
                  <th className="px-5 py-3.5">Member</th>
                  <th className="px-5 py-3.5">Plan</th>
                  <th className="px-5 py-3.5">Validity</th>
                  <th className="px-5 py-3.5">Sessions Left</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPasses.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400">
                      No membership passes found.
                    </td>
                  </tr>
                ) : (
                  filteredPasses.map((p) => {
                    const isInPool = activeCheckIns.some((ci) => ci.memberPassId === p.id);
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5 font-mono font-bold text-[#1D68BD]">{p.id}</td>
                        <td className="px-5 py-3.5">
                          <div className="font-bold text-slate-900">{p.customerName}</div>
                          <div className="text-[11px] text-slate-500 font-mono">{p.customerPhone}</div>
                        </td>
                        <td className="px-5 py-3.5 font-semibold">{p.plan?.name}</td>
                        <td className="px-5 py-3.5 font-mono text-[11px]">
                          {p.startDate} → {p.expiryDate}
                        </td>
                        <td className="px-5 py-3.5 font-mono font-bold">
                          {p.totalSessions !== null && p.totalSessions !== undefined
                            ? `${p.remainingSessions} / ${p.totalSessions}`
                            : "Unlimited"}
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                              isInPool
                                ? "bg-sky-100 text-sky-800"
                                : p.status === "ACTIVE"
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : p.status === "SUSPENDED"
                                ? "bg-rose-50 text-rose-700 border border-rose-200"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {isInPool ? "IN POOL" : p.status}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setCardTarget(p)}
                              title="Show QR Pass"
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openPassThermalSlip(p)}
                              title="Print 80mm Slip"
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            {p.status === "ACTIVE" && !isInPool && (
                              <button
                                type="button"
                                onClick={() => handleCheckInMember(p.id)}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[11px] flex items-center gap-1"
                              >
                                <LogIn className="w-3 h-3" />
                                <span>Admit</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setRenewTarget(p);
                                setRenewPlanId(p.planId);
                                setRenewMethod("CASH");
                              }}
                              className="px-2.5 py-1 bg-[#1D68BD] hover:bg-[#155299] text-white rounded-lg font-bold text-[11px]"
                            >
                              Renew
                            </button>
                            {isOwner && (
                              <button
                                type="button"
                                onClick={() => handleToggleSuspend(p.id)}
                                title={p.status === "SUSPENDED" ? "Reactivate" : "Suspend Pass"}
                                className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Issue Pass Modal */}
      {showIssueModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-sky-50/50">
              <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900">
                <Ticket className="w-4 h-4 text-[#1D68BD]" />
                <span>Issue New Member Pass</span>
              </div>
              <button type="button" onClick={() => setShowIssueModal(false)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleIssuePass} className="p-6 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Select Plan</label>
                <select
                  required
                  value={issueForm.planId}
                  onChange={(e) => setIssueForm({ ...issueForm, planId: e.target.value })}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                >
                  {plans
                    .filter((p) => p.isActive)
                    .map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.name} — ₹{pl.price} ({pl.validityDays}d
                        {pl.totalSessions ? `, ${pl.totalSessions} visits` : ", Unlimited"})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={issueForm.customerName}
                  onChange={(e) => setIssueForm({ ...issueForm, customerName: e.target.value })}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Mobile Number</label>
                  <input
                    type="tel"
                    required
                    placeholder="10-digit mobile"
                    value={issueForm.customerPhone}
                    onChange={(e) => setIssueForm({ ...issueForm, customerPhone: e.target.value })}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Place (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Moonniyur"
                    value={issueForm.customerPlace}
                    onChange={(e) => setIssueForm({ ...issueForm, customerPlace: e.target.value })}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Payment Method</label>
                <select
                  value={issueForm.paymentMethod}
                  onChange={(e) =>
                    setIssueForm({ ...issueForm, paymentMethod: e.target.value === "UPI" ? "UPI" : "CASH" })
                  }
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                >
                  <option value="CASH">Cash Counter</option>
                  <option value="UPI">UPI</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 bg-[#1D68BD] hover:bg-[#155299] text-white font-bold rounded-2xl mt-2"
              >
                {submitting ? "Issuing Pass..." : "Collect Payment & Issue QR Pass"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Renew Modal */}
      {renewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="font-extrabold text-sm text-slate-900">
                Renew {renewTarget.id} ({renewTarget.customerName})
              </div>
              <button type="button" onClick={() => setRenewTarget(null)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleRenewPass} className="p-6 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Renewal Plan</label>
                <select
                  value={renewPlanId}
                  onChange={(e) => setRenewPlanId(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                >
                  {plans
                    .filter((p) => p.isActive)
                    .map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.name} — ₹{pl.price}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Payment Method</label>
                <select
                  value={renewMethod}
                  onChange={(e) => setRenewMethod(e.target.value === "UPI" ? "UPI" : "CASH")}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                >
                  <option value="CASH">Cash Counter</option>
                  <option value="UPI">UPI</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 bg-[#1D68BD] hover:bg-[#155299] text-white font-bold rounded-2xl"
              >
                {submitting ? "Renewing..." : "Confirm Renewal & Print Slip"}
              </button>
            </form>
          </div>
        </div>
      )}

      <MemberPassCardModal
        pass={cardTarget}
        onClose={() => setCardTarget(null)}
        onPrintThermal={(p) => openPassThermalSlip(p)}
      />

      <ThermalReceiptSlipModal slip={thermalSlip} onClose={() => setThermalSlip(null)} />
    </div>
  );
}
