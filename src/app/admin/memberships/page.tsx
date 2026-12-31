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
  Edit3,
  Clock,
  Ban,
} from "lucide-react";
import MemberPassCardModal from "@/components/admin/MemberPassCardModal";
import ThermalReceiptSlipModal, { ThermalSlipData } from "@/components/admin/ThermalReceiptSlip";
import { formatPoolTime, getPoolDate } from "@/lib/timezone";
import { normalizeIndianPhone10, sanitizeIndianPhoneInput } from "@/lib/phone";
import {
  MEMBERSHIP_PLAN_PRESETS,
  MembershipPlanFormInput,
  MembershipPlanType,
  validateMemberPassIssuePayload,
  validateMembershipPlanPayload,
} from "@/lib/membership-plans";

export default function AdminMembershipsPage() {
  const [plans, setPlans] = useState<any[]>([]);
  const [passes, setPasses] = useState<any[]>([]);
  const [activeCheckIns, setActiveCheckIns] = useState<any[]>([]);
  const [stats, setStats] = useState({ activeCount: 0, expiringSoonCount: 0, inPoolNow: 0, totalPasses: 0 });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"ALL" | "ACTIVE" | "EXPIRING" | "IN_POOL" | "PLANS">("ALL");
  const [search, setSearch] = useState("");
  const [userRole, setUserRole] = useState("STAFF");
  const [fetchError, setFetchError] = useState<string | null>(null);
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

  // Create / Edit Plan Form (Owner only)
  const EMPTY_PLAN_FORM: MembershipPlanFormInput = {
    name: "",
    planType: "SESSION_PACK",
    validityDays: 30,
    totalSessions: 10,
    sessionDurationHours: 1,
    price: 1200,
  };
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planForm, setPlanForm] = useState<MembershipPlanFormInput>(EMPTY_PLAN_FORM);

  const isOwner = userRole === "POOL_OWNER" || userRole === "SUPER_ADMIN";

  useEffect(() => {
    if (typeof window !== "undefined") {
      const qTab = new URLSearchParams(window.location.search).get("tab")?.toUpperCase();
      if (
        qTab === "ALL" ||
        qTab === "ACTIVE" ||
        qTab === "EXPIRING" ||
        qTab === "IN_POOL" ||
        qTab === "PLANS"
      ) {
        setTab(qTab);
      }
    }
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const [res, meRes] = await Promise.all([
        fetch("/api/admin/memberships?allPlans=true"),
        fetch("/api/auth/me"),
      ]);
      if (meRes.ok) {
        const me = await meRes.json();
        if (me?.user?.role) setUserRole(me.user.role);
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || "Failed to load memberships & passes.");
      }
      setPlans(json.plans || []);
      setPasses(json.passes || []);
      setActiveCheckIns(json.activeCheckIns || []);
      if (json.stats) setStats(json.stats);
      if (!issueForm.planId && json.plans?.length > 0) {
        const firstActive = json.plans.find((p: any) => p.isActive);
        if (firstActive) setIssueForm((f) => ({ ...f, planId: firstActive.id }));
      }
    } catch (err: any) {
      console.error("Failed loading memberships", err);
      setFetchError(err?.message || "Failed to load memberships & passes.");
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

  const issueValidation = validateMemberPassIssuePayload(issueForm);
  const selectedIssuePlan = plans.find((p) => p.id === issueForm.planId && p.isActive) || null;
  const issuePhone10 = normalizeIndianPhone10(issueForm.customerPhone);
  const existingActiveForPhone = issuePhone10
    ? passes.find((p) => p.status === "ACTIVE" && normalizeIndianPhone10(p.customerPhone) === issuePhone10)
    : null;

  const handleIssuePass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (issueValidation.error || !issueValidation.data) {
      setToast({ type: "error", msg: issueValidation.error || "Please check member pass fields." });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ISSUE_PASS", ...issueValidation.data }),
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
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Check-out failed");
      setToast({ type: "success", msg: "Member checked out of pool." });
      fetchData();
    } catch (err: any) {
      setToast({ type: "error", msg: err.message });
    }
  };

  const planValidation = validateMembershipPlanPayload(planForm);

  const openCreatePlanModal = (preset?: Partial<MembershipPlanFormInput>) => {
    setEditingPlanId(null);
    setPlanForm({
      ...EMPTY_PLAN_FORM,
      ...preset,
    });
    setShowPlanModal(true);
  };

  const openEditPlanModal = (pl: any) => {
    setEditingPlanId(pl.id);
    setPlanForm({
      name: pl.name || "",
      planType: pl.planType === "SESSION_PACK" ? "SESSION_PACK" : "UNLIMITED_MONTHLY",
      validityDays: Number(pl.validityDays ?? 30),
      totalSessions: pl.planType === "SESSION_PACK" ? Number(pl.totalSessions ?? 10) : null,
      sessionDurationHours: Number(pl.sessionDurationHours ?? 1),
      price: Number(pl.price ?? 1200),
    });
    setShowPlanModal(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (planValidation.error || !planValidation.data) {
      setToast({ type: "error", msg: planValidation.error || "Please check plan fields." });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: editingPlanId ? "UPDATE_PLAN" : "CREATE_PLAN",
          ...(editingPlanId ? { planId: editingPlanId } : {}),
          ...planValidation.data,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save plan");
      setShowPlanModal(false);
      setEditingPlanId(null);
      setPlanForm(EMPTY_PLAN_FORM);
      if (json.plan?.id && json.plan?.isActive) {
        setIssueForm((f) => ({ ...f, planId: json.plan.id }));
      }
      setToast({
        type: "success",
        msg: editingPlanId
          ? `Updated plan '${json.plan.name}'.`
          : `Created plan '${json.plan.name}'.`,
      });
      await fetchData();
    } catch (err: any) {
      setToast({ type: "error", msg: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePlan = async (pl: any) => {
    try {
      const res = await fetch("/api/admin/memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "TOGGLE_PLAN", planId: pl.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update plan status");
      setToast({
        type: "success",
        msg: `${json.plan.name} is now ${json.plan.isActive ? "Active" : "Disabled"}.`,
      });
      await fetchData();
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
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not update pass status");
      setToast({
        type: "success",
        msg: `Pass ${json.pass.id} is now ${json.pass.status}.`,
      });
      fetchData();
    } catch (err: any) {
      setToast({ type: "error", msg: err.message });
    }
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
    <div className="admin-page space-y-5">
      <header className="admin-page-head">
        <div>
          <p className="admin-eyebrow">Monthly plans, session passes, and member admissions</p>
          <h1 className="admin-title">Members &amp; passes</h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isOwner && (
            <button
              type="button"
              onClick={() => openCreatePlanModal()}
              className="admin-btn-secondary"
            >
              <Plus className="w-4 h-4 text-[#245bcb]" />
              <span>Add plan</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowIssueModal(true)}
            className="admin-btn-primary"
          >
            <Plus className="w-4 h-4" />
            <span>Issue pass</span>
          </button>
        </div>
      </header>

      {fetchError && (
        <div className="p-3.5 rounded-2xl border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{fetchError}</span>
          <button
            type="button"
            onClick={fetchData}
            className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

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
          <button type="button" onClick={() => setToast(null)} className="underline text-xs">
            Dismiss
          </button>
        </div>
      )}

      {/* Top KPI Ribbon */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="admin-kpi">
          <div className="flex items-center justify-between gap-2">
            <span className="admin-kpi-icon blue">
              <Ticket className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Active passes</p>
          <strong className="mt-0.5 text-2xl font-bold tracking-tight text-[#182638] tabular-nums">
            {stats.activeCount}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a]">Currently valid</small>
        </div>

        <div className="admin-kpi">
          <div className="flex items-center justify-between gap-2">
            <span className="admin-kpi-icon apricot">
              <AlertTriangle className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Expiring soon / low</p>
          <strong className="mt-0.5 text-2xl font-bold tracking-tight text-amber-700 tabular-nums">
            {stats.expiringSoonCount}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a]">Needs renewal soon</small>
        </div>

        <div className="admin-kpi">
          <div className="flex items-center justify-between gap-2">
            <span className="admin-kpi-icon mint">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Members in pool now</p>
          <strong className="mt-0.5 text-2xl font-bold tracking-tight text-emerald-700 tabular-nums">
            {stats.inPoolNow}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a]">Checked in right now</small>
        </div>
      </div>

      {/* Sub-navigation + Search */}
      <div className="admin-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="admin-tabs">
          {[
            { id: "ALL", label: `All passes (${passes.length})` },
            { id: "ACTIVE", label: `Active (${stats.activeCount})` },
            { id: "EXPIRING", label: `Expiring (${stats.expiringSoonCount})` },
            { id: "IN_POOL", label: `In pool (${activeCheckIns.length})` },
            { id: "PLANS", label: `Plans (${plans.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              data-active={tab === t.id}
              onClick={() => setTab(t.id as any)}
              className="admin-tab"
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#55657a]" />
            <input
              type="text"
              placeholder="Search by Pass ID, name, or phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-9 pl-9 pr-3 bg-slate-50 border border-[#dfe6ed] rounded-[10px] text-xs"
            />
          </div>
          <button
            type="button"
            onClick={fetchData}
            className="h-9 px-3 bg-white border border-[#dfe6ed] hover:border-[#8ca7c6] rounded-[10px] text-[#55657a]"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin text-[#245bcb]" : ""}`} />
          </button>
        </div>
      </div>

      {/* Tab Content */}
      {tab === "IN_POOL" ? (
        <div className="admin-card overflow-hidden">
          <div className="p-4 border-b border-slate-100 font-bold text-sm text-slate-900">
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
                    <div className="text-xs text-slate-500">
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
      ) : tab === "PLANS" ? (
        <div className="space-y-4">
          <div className="admin-card p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Membership Plans</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure unlimited day passes or multi-session punch packs valid during public hours.{" "}
                  <span className="font-semibold text-slate-700">
                    {plans.filter((p) => p.isActive).length} active
                  </span>{" "}
                  of {plans.length} total plans.
                </p>
              </div>
              {isOwner ? (
                <button
                  type="button"
                  onClick={() => openCreatePlanModal()}
                  className="px-4 py-2.5 bg-[#245bcb] hover:bg-[#184ba9] text-white text-xs font-bold rounded-2xl flex items-center gap-1.5 shadow-sm self-start sm:self-auto"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add New Plan</span>
                </button>
              ) : (
                <span className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
                  View-only: Pool Owner role required to add or edit plans
                </span>
              )}
            </div>

            {isOwner && (
              <div className="pt-3 border-t border-slate-100">
                <span className="text-xs font-bold text-slate-400 block mb-2">
                  Quick Templates
                </span>
                <div className="flex flex-wrap gap-2">
                  {MEMBERSHIP_PLAN_PRESETS.map((preset) => {
                    const exists = plans.some(
                      (p) => p.name.trim().toLowerCase() === preset.name.toLowerCase()
                    );
                    return (
                      <button
                        key={preset.name}
                        type="button"
                        disabled={exists}
                        onClick={() => openCreatePlanModal(preset)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 ${
                          exists
                            ? "bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed"
                            : "bg-sky-50/70 hover:bg-sky-100 text-[#245bcb] border-sky-200"
                        }`}
                      >
                        <Plus className="w-3 h-3" />
                        <span>{preset.name}</span>
                        <span className="text-xs opacity-75">
                          ({exists ? "Added" : `₹${preset.price}`})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="admin-card divide-y divide-slate-100">
            {plans.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No membership plans found. Click &ldquo;Add New Plan&rdquo; to create your first plan.
              </div>
            ) : (
              plans.map((pl) => {
                const issuedCount = pl._count?.passes ?? 0;
                return (
                  <div
                    key={pl.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 text-sm">{pl.name}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                            pl.planType === "SESSION_PACK"
                              ? "bg-violet-50 text-violet-700 border border-violet-200"
                              : "bg-sky-50 text-sky-700 border border-sky-200"
                          }`}
                        >
                          {pl.planType === "SESSION_PACK" ? "SESSION PACK" : "UNLIMITED"}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                            pl.isActive
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-slate-100 text-slate-500 border border-slate-200"
                          }`}
                        >
                          {pl.isActive ? "Active" : "Disabled"}
                        </span>
                        <span className="text-xs font-semibold text-slate-400">
                          {issuedCount} {issuedCount === 1 ? "pass" : "passes"} issued
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                        <span className="tabular-nums font-bold text-slate-800">₹{pl.price}</span>
                        <span>•</span>
                        <span>{pl.validityDays} Days validity</span>
                        <span>•</span>
                        <span>
                          {pl.totalSessions
                            ? `${pl.totalSessions} Visits (₹${Math.round(pl.price / pl.totalSessions)}/visit)`
                            : "Unlimited Daily Visits"}
                        </span>
                        <span>•</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-400" />
                          {pl.sessionDurationHours}h / visit
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-auto">
                      {pl.isActive && (
                        <button
                          type="button"
                          onClick={() => {
                            setIssueForm((f) => ({ ...f, planId: pl.id }));
                            setShowIssueModal(true);
                          }}
                          className="px-3 py-1.5 rounded-xl font-bold bg-sky-50 hover:bg-sky-100 text-[#245bcb] border border-sky-200"
                        >
                          Issue Pass
                        </button>
                      )}
                      {isOwner && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditPlanModal(pl)}
                            className="px-3 py-1.5 rounded-xl font-bold border border-slate-200 text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTogglePlan(pl)}
                            className={`px-3 py-1.5 rounded-xl font-bold border ${
                              pl.isActive
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                                : "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200"
                            }`}
                          >
                            {pl.isActive ? "Active" : "Enable"}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="admin-card overflow-hidden">
          {filteredPasses.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-xs font-semibold text-slate-500">
                {passes.length === 0
                  ? "No membership passes issued yet."
                  : "No membership passes match the active filter or search."}
              </p>
              <div className="flex items-center justify-center gap-2">
                {search || tab !== "ALL" ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setTab("ALL");
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold"
                  >
                    Show All Passes
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setShowIssueModal(true)}
                  className="px-4 py-2 rounded-xl bg-[#245bcb] hover:bg-[#184ba9] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Issue New Pass</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="md:hidden divide-y divide-slate-100">
                {filteredPasses.map((p) => {
                  const isInPool = activeCheckIns.some((ci) => ci.memberPassId === p.id);
                  const cleanPhone = String(p.customerPhone || "").replace(/\D/g, "").slice(-10);
                  const reminderMsg = `Hello ${p.customerName}, your M.A.K Indoor Pool membership pass (${p.id}) expires on ${p.expiryDate}${
                    p.remainingSessions !== null && p.remainingSessions !== undefined
                      ? ` (${p.remainingSessions} sessions left)`
                      : ""
                  }. Visit the front desk to renew!`;
                  return (
                    <div key={`mob-${p.id}`} className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900 text-sm">{p.customerName}</div>
                          <div className="text-slate-500 tabular-nums">{p.id} · {p.customerPhone}</div>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-bold shrink-0 ${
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
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 tabular-nums">
                        <span className="font-semibold text-slate-800">{p.plan?.name}</span>
                        <span>Valid: {p.startDate} to {p.expiryDate}</span>
                        <span>
                          {p.totalSessions !== null && p.totalSessions !== undefined
                            ? `${p.remainingSessions}/${p.totalSessions} left`
                            : "Unlimited"}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {p.status === "ACTIVE" && !isInPool && (
                          <button
                            type="button"
                            onClick={() => handleCheckInMember(p.id)}
                            className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg font-bold text-xs"
                          >
                            Admit
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={p.status === "SUSPENDED"}
                          onClick={() => {
                            const firstActive = plans.find((pl) => pl.isActive);
                            const origIsActive = plans.some((pl) => pl.id === p.planId && pl.isActive);
                            setRenewTarget(p);
                            setRenewPlanId(origIsActive ? p.planId : firstActive?.id || "");
                            setRenewMethod("CASH");
                          }}
                          className="px-3 py-1.5 bg-[#245bcb] text-white rounded-lg font-bold text-xs disabled:opacity-40"
                        >
                          Renew
                        </button>
                        {cleanPhone.length === 10 && p.status === "ACTIVE" && (
                          <a
                            href={`https://wa.me/91${cleanPhone}?text=${encodeURIComponent(reminderMsg)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 bg-amber-50 text-amber-800 border border-amber-200 rounded-lg font-bold text-xs"
                          >
                            Remind
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setCardTarget(p)}
                          className="px-3 py-1.5 bg-slate-100 text-slate-700 rounded-lg font-bold text-xs"
                        >
                          QR Card
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-700">
                  <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] text-xs font-semibold text-[#55657a]">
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
                    {filteredPasses.map((p) => {
                      const isInPool = activeCheckIns.some((ci) => ci.memberPassId === p.id);
                      const cleanPhone = String(p.customerPhone || "").replace(/\D/g, "").slice(-10);
                      const reminderMsg = `Hello ${p.customerName}, your M.A.K Indoor Pool membership pass (${p.id}) expires on ${p.expiryDate}${
                        p.remainingSessions !== null && p.remainingSessions !== undefined
                          ? ` (${p.remainingSessions} sessions left)`
                          : ""
                      }. Visit the front desk to renew!`;
                      return (
                        <tr key={p.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3.5 tabular-nums font-bold text-[#245bcb]">{p.id}</td>
                          <td className="px-5 py-3.5">
                            <div className="font-bold text-slate-900">{p.customerName}</div>
                            <div className="text-xs text-slate-500 tabular-nums">{p.customerPhone}</div>
                          </td>
                          <td className="px-5 py-3.5 font-semibold">{p.plan?.name}</td>
                          <td className="px-5 py-3.5 tabular-nums text-xs text-slate-600">
                            {p.startDate} to {p.expiryDate}
                          </td>
                          <td className="px-5 py-3.5 tabular-nums font-bold">
                            {p.totalSessions !== null && p.totalSessions !== undefined
                              ? `${p.remainingSessions} / ${p.totalSessions}`
                              : "Unlimited"}
                          </td>
                          <td className="px-5 py-3.5">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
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
                              {cleanPhone.length === 10 && p.status === "ACTIVE" && (
                                <a
                                  href={`https://wa.me/91${cleanPhone}?text=${encodeURIComponent(reminderMsg)}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Send Expiry Reminder on WhatsApp"
                                  className="px-2 py-1 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-xs"
                                >
                                  Remind
                                </a>
                              )}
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
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs flex items-center gap-1"
                                >
                                  <LogIn className="w-3 h-3" />
                                  <span>Admit</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={p.status === "SUSPENDED"}
                                onClick={() => {
                                  const firstActive = plans.find((pl) => pl.isActive);
                                  const origIsActive = plans.some(
                                    (pl) => pl.id === p.planId && pl.isActive
                                  );
                                  setRenewTarget(p);
                                  setRenewPlanId(origIsActive ? p.planId : firstActive?.id || "");
                                  setRenewMethod("CASH");
                                }}
                                title={
                                  p.status === "SUSPENDED"
                                    ? "Reactivate suspended pass before renewing"
                                    : "Renew pass"
                                }
                                className="px-2.5 py-1 bg-[#245bcb] hover:bg-[#184ba9] disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg font-bold text-xs"
                              >
                                Renew
                              </button>
                              {isOwner && (p.status === "ACTIVE" || p.status === "SUSPENDED") && (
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
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Issue Pass Modal */}
      {showIssueModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-sky-50/50">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                <Ticket className="w-4 h-4 text-[#245bcb]" />
                <span>Issue New Member Pass</span>
              </div>
              <button type="button" onClick={() => setShowIssueModal(false)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleIssuePass} className="p-6 space-y-3 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-slate-700">Select Plan</label>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => openCreatePlanModal()}
                      className="text-xs font-bold text-[#245bcb] hover:underline inline-flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add New Plan</span>
                    </button>
                  )}
                </div>
                {plans.filter((p) => p.isActive).length === 0 ? (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center justify-between gap-2">
                    <span>No active membership plans available.</span>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => openCreatePlanModal()}
                        className="px-2.5 py-1 rounded-lg bg-[#245bcb] text-white font-bold shrink-0"
                      >
                        + Add Plan
                      </button>
                    )}
                  </div>
                ) : (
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
                )}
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
                    inputMode="numeric"
                    maxLength={12}
                    placeholder="Enter 10-digit mobile number"
                    value={issueForm.customerPhone}
                    onChange={(e) => setIssueForm({ ...issueForm, customerPhone: sanitizeIndianPhoneInput(e.target.value) })}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl tabular-nums font-bold"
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
              {existingActiveForPhone && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                  Active pass <span className="tabular-nums">{existingActiveForPhone.id}</span> already
                  exists for {issuePhone10} ({existingActiveForPhone.plan?.name}). Use{" "}
                  <strong>Renew</strong> to extend it, or continue to issue an additional pass.
                </div>
              )}
              {selectedIssuePlan && (
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 text-xs flex items-center justify-between">
                  <span>
                    {selectedIssuePlan.validityDays}d validity •{" "}
                    {selectedIssuePlan.totalSessions
                      ? `${selectedIssuePlan.totalSessions} visits`
                      : "Unlimited"}
                  </span>
                  <span className="tabular-nums font-bold text-slate-900">
                    Due ₹{selectedIssuePlan.price}
                  </span>
                </div>
              )}
              {(issueForm.customerName || issueForm.customerPhone) && issueValidation.error && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {issueValidation.error}
                </div>
              )}
              <button
                type="submit"
                disabled={submitting || !selectedIssuePlan || Boolean(issueValidation.error)}
                className="w-full py-3 bg-[#245bcb] hover:bg-[#184ba9] disabled:opacity-50 text-white font-bold rounded-2xl mt-2"
              >
                {submitting
                  ? "Issuing Pass..."
                  : selectedIssuePlan
                  ? `Collect ₹${selectedIssuePlan.price} & Issue QR Pass`
                  : "Collect Payment & Issue QR Pass"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Renew Modal */}
      {renewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="font-bold text-sm text-slate-900">
                Renew {renewTarget.id} ({renewTarget.customerName})
              </div>
              <button type="button" onClick={() => setRenewTarget(null)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleRenewPass} className="p-6 space-y-3 text-xs">
              {renewTarget.status === "SUSPENDED" && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  This pass is suspended. An owner must reactivate it before renewal.
                </div>
              )}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Renewal Plan</label>
                <select
                  required
                  value={renewPlanId}
                  onChange={(e) => setRenewPlanId(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                >
                  {plans
                    .filter((p) => p.isActive)
                    .map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.name} — ₹{pl.price} ({pl.validityDays}d
                        {pl.totalSessions ? `, +${pl.totalSessions} visits` : ", Unlimited"})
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
                disabled={submitting || !renewPlanId || renewTarget.status === "SUSPENDED"}
                className="w-full py-3 bg-[#245bcb] hover:bg-[#184ba9] disabled:opacity-50 text-white font-bold rounded-2xl"
              >
                {submitting ? "Renewing..." : "Confirm Renewal & Print Slip"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Create / Edit Plan Modal */}
      {showPlanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-sky-50/50">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                <Ticket className="w-4 h-4 text-[#245bcb]" />
                <span>{editingPlanId ? "Edit Membership Plan" : "Add New Membership Plan"}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowPlanModal(false);
                  setEditingPlanId(null);
                }}
              >
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleSavePlan} className="p-6 space-y-4 text-xs">
              {!editingPlanId && (
                <div>
                  <span className="block text-xs font-bold text-slate-400 mb-1.5">
                    Quick Fill Template
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {MEMBERSHIP_PLAN_PRESETS.map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => setPlanForm({ ...preset })}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-sky-50 text-slate-700 hover:text-[#245bcb] border border-slate-200 font-semibold text-xs"
                      >
                        {preset.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Plan Name</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  placeholder="e.g. Kids Summer 15-Pack"
                  value={planForm.name}
                  onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Plan Type</label>
                  <select
                    value={planForm.planType}
                    onChange={(e) => {
                      const nextType: MembershipPlanType =
                        e.target.value === "SESSION_PACK" ? "SESSION_PACK" : "UNLIMITED_MONTHLY";
                      setPlanForm({
                        ...planForm,
                        planType: nextType,
                        totalSessions:
                          nextType === "SESSION_PACK" ? planForm.totalSessions || 10 : null,
                      });
                    }}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                  >
                    <option value="UNLIMITED_MONTHLY">Unlimited Days</option>
                    <option value="SESSION_PACK">Session Punch Pack</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Plan Price (₹)</label>
                  <input
                    type="number"
                    min={1}
                    max={500000}
                    required
                    value={planForm.price || ""}
                    onChange={(e) => setPlanForm({ ...planForm, price: Number(e.target.value) })}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl tabular-nums font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Validity (Days)</label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    required
                    value={planForm.validityDays || ""}
                    onChange={(e) =>
                      setPlanForm({ ...planForm, validityDays: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl tabular-nums font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {planForm.planType === "SESSION_PACK" ? "Total Visits" : "Visit Allowance"}
                  </label>
                  {planForm.planType === "SESSION_PACK" ? (
                    <input
                      type="number"
                      min={1}
                      max={500}
                      required
                      value={planForm.totalSessions || ""}
                      onChange={(e) =>
                        setPlanForm({ ...planForm, totalSessions: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl tabular-nums font-bold"
                    />
                  ) : (
                    <div className="px-3 py-2.5 bg-slate-100 border border-slate-200 rounded-xl font-bold text-slate-500">
                      Unlimited
                    </div>
                  )}
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Hours / Visit</label>
                  <input
                    type="number"
                    min={0.5}
                    max={12}
                    step={0.5}
                    required
                    value={planForm.sessionDurationHours || ""}
                    onChange={(e) =>
                      setPlanForm({ ...planForm, sessionDurationHours: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl tabular-nums font-bold"
                  />
                </div>
              </div>

              <div
                className={`p-3 rounded-2xl border text-xs ${
                  planValidation.error
                    ? "bg-rose-50 border-rose-200 text-rose-700 font-semibold"
                    : "bg-slate-50 border-slate-200 text-slate-600"
                }`}
              >
                {planValidation.error ? (
                  <span>{planValidation.error}</span>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Valid during <strong>Public Swimming Hours</strong> •{" "}
                      <strong>{planForm.sessionDurationHours}h</strong> per check-in
                    </span>
                    <span className="tabular-nums font-bold text-slate-900">
                      {planForm.planType === "SESSION_PACK" && (planForm.totalSessions || 0) > 0
                        ? `~₹${Math.round(planForm.price / (planForm.totalSessions || 1))}/visit`
                        : `~₹${Math.round(planForm.price / Math.max(1, planForm.validityDays))}/day`}
                    </span>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || Boolean(planValidation.error)}
                className="w-full py-3 bg-[#245bcb] hover:bg-[#184ba9] disabled:opacity-50 text-white font-bold rounded-2xl"
              >
                {submitting
                  ? "Saving Plan..."
                  : editingPlanId
                  ? "Save Plan Changes"
                  : "Create Membership Plan"}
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
