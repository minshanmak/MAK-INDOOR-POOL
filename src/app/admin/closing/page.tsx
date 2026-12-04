"use client";

import React, { useState, useEffect, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { getPoolDate } from "@/lib/timezone";
import {
  FileCheck2,
  AlertTriangle,
  CheckCircle2,
  Plus,
  Trash2,
  Search,
  Receipt,
  Zap,
  Droplets,
  Wrench,
  Wallet,
} from "lucide-react";

const CATEGORY_META: Record<
  string,
  { label: string; badgeClass: string }
> = {
  ELECTRICITY: {
    label: "Electricity",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  CHLORINE_CHEMICALS: {
    label: "Chlorine & Chemicals",
    badgeClass: "bg-cyan-50 text-cyan-800 border-cyan-200",
  },
  MAINTENANCE_REPAIRS: {
    label: "Maintenance & Repairs",
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
  },
  WATER_BILL: {
    label: "Water Bill",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
  },
  CLEANING_SUPPLIES: {
    label: "Cleaning Supplies",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  STAFF_SALARY: {
    label: "Staff Salary",
    badgeClass: "bg-purple-50 text-purple-800 border-purple-200",
  },
  OTHER: {
    label: "Other",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
};

function getDateDaysAgo(daysAgo: number): string {
  const base = getPoolDate();
  const dt = new Date(`${base}T12:00:00+05:30`);
  dt.setDate(dt.getDate() - daysAgo);
  return getPoolDate(dt);
}

function getMonthStartIST(): string {
  const [y, m] = getPoolDate().split("-");
  return `${y}-${m}-01`;
}

function ClosingAndExpensesContent() {
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<"CLOSING" | "EXPENSES">("CLOSING");

  // Shared user role & feedback
  const [userRole, setUserRole] = useState<string>("STAFF");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; msg: string } | null>(null);

  // Daily Closing state
  const [closingData, setClosingData] = useState<any>(null);
  const [closingLoading, setClosingLoading] = useState(true);
  const [targetDate, setTargetDate] = useState("");
  const [actualCash, setActualCash] = useState<number | string>("");
  const [actualUpi, setActualUpi] = useState<number | string>("");
  const [varianceReason, setVarianceReason] = useState("");
  const [closingNotes, setClosingNotes] = useState("");
  const [requireVarianceReason, setRequireVarianceReason] = useState(false);
  const [submittingClosing, setSubmittingClosing] = useState(false);

  // Expense Tracker state
  const [expensesData, setExpensesData] = useState<{
    expenses: any[];
    totalAmount: number;
    drawerOutflowTotal: number;
    byCategory: Record<string, number>;
  }>({
    expenses: [],
    totalAmount: 0,
    drawerOutflowTotal: 0,
    byCategory: {},
  });
  const [expensesLoading, setExpensesLoading] = useState(false);
  const [datePreset, setDatePreset] = useState<"today" | "7d" | "month" | "all">("month");
  const [expStartDate, setExpStartDate] = useState("");
  const [expEndDate, setExpEndDate] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Add Expense Modal state
  const [isAddExpenseOpen, setIsAddExpenseOpen] = useState(false);
  const [savingExpense, setSavingExpense] = useState(false);
  const [newExp, setNewExp] = useState({
    expenseDate: "",
    category: "CHLORINE_CHEMICALS",
    title: "",
    vendor: "",
    amount: "",
    paymentMethod: "CASH" as "CASH" | "UPI" | "BANK_TRANSFER",
    paidFromDrawer: true,
    receiptRef: "",
    notes: "",
  });

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (tab === "expenses") setActiveTab("EXPENSES");
  }, [searchParams]);

  useEffect(() => {
    const today = getPoolDate();
    setTargetDate(today);
    setExpStartDate(getMonthStartIST());
    setExpEndDate(today);
    setNewExp((prev) => ({ ...prev, expenseDate: today }));

    fetch("/api/auth/me")
      .then((res) => res.json())
      .then((d) => {
        if (d?.user?.role) setUserRole(d.user.role);
      })
      .catch(() => {});
  }, []);

  const fetchClosingData = useCallback(async (dateStr: string) => {
    if (!dateStr) return;
    setClosingLoading(true);
    try {
      const res = await fetch(`/api/admin/closing?date=${dateStr}`);
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Failed to load daily closing figures.");
      }
      setClosingData(json);
      setRequireVarianceReason(false);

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
    } catch (err: any) {
      console.error(err);
      setFeedback({ type: "error", msg: err?.message || "Failed to load closing figures." });
    } finally {
      setClosingLoading(false);
    }
  }, []);

  const fetchExpenses = useCallback(async () => {
    setExpensesLoading(true);
    try {
      const params = new URLSearchParams();
      if (expStartDate) params.set("startDate", expStartDate);
      if (expEndDate) params.set("endDate", expEndDate);
      if (categoryFilter !== "ALL") params.set("category", categoryFilter);
      if (searchQuery.trim()) params.set("search", searchQuery.trim());

      const res = await fetch(`/api/admin/expenses?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Failed to load expenses.");
      }
      setExpensesData({
        expenses: json.expenses || [],
        totalAmount: json.totalAmount || 0,
        drawerOutflowTotal: json.drawerOutflowTotal || 0,
        byCategory: json.byCategory || {},
      });
    } catch (err: any) {
      console.error(err);
      setFeedback({ type: "error", msg: err?.message || "Failed to load expenses." });
    } finally {
      setExpensesLoading(false);
    }
  }, [expStartDate, expEndDate, categoryFilter, searchQuery]);

  useEffect(() => {
    if (targetDate) fetchClosingData(targetDate);
  }, [targetDate, fetchClosingData]);

  useEffect(() => {
    if (expStartDate !== "" || expEndDate !== "" || datePreset === "all") {
      fetchExpenses();
    }
  }, [expStartDate, expEndDate, categoryFilter, datePreset, fetchExpenses]);

  const applyExpensePreset = (preset: "today" | "7d" | "month" | "all") => {
    setDatePreset(preset);
    const today = getPoolDate();
    if (preset === "today") {
      setExpStartDate(today);
      setExpEndDate(today);
    } else if (preset === "7d") {
      setExpStartDate(getDateDaysAgo(6));
      setExpEndDate(today);
    } else if (preset === "month") {
      setExpStartDate(getMonthStartIST());
      setExpEndDate(today);
    } else {
      setExpStartDate("");
      setExpEndDate("");
    }
  };

  const expectedCash = closingData?.expectedCollections?.cash || 0;
  const expectedUpi = closingData?.expectedCollections?.upi || 0;
  const expectedGateway = closingData?.expectedCollections?.gateway || 0;
  const cashExpensesToday = closingData?.expectedCollections?.cashExpenses || 0;
  const upiExpensesToday = closingData?.expectedCollections?.upiExpenses || 0;
  const totalDayExpenses = closingData?.expectedCollections?.totalDayExpenses || 0;

  const hasClosingSubmitted = Boolean(closingData?.closingRecord);
  const isClosingReviewed = closingData?.closingRecord?.status === "REVIEWED";
  const isOwnerOrAdmin = userRole === "POOL_OWNER" || userRole === "SUPER_ADMIN";

  const hasEnteredCash = actualCash !== "" && actualCash !== null && actualCash !== undefined;
  const hasEnteredUpi = actualUpi !== "" && actualUpi !== null && actualUpi !== undefined;
  const actCashNum = hasEnteredCash ? Number(actualCash) || 0 : 0;
  const actUpiNum = hasEnteredUpi ? Number(actualUpi) || 0 : 0;

  const cashVariance = hasEnteredCash ? Math.round((actCashNum - expectedCash) * 100) / 100 : 0;
  const upiVariance = hasEnteredUpi ? Math.round((actUpiNum - expectedUpi) * 100) / 100 : 0;
  const totalVariance = Math.round((cashVariance + upiVariance) * 100) / 100;

  const handleReviewLock = async () => {
    setSubmittingClosing(true);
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
      setSubmittingClosing(false);
    }
  };

  const handleSubmitClosing = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingClosing(true);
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
        if (String(resJson.error || "").toLowerCase().includes("discrepancy")) {
          setRequireVarianceReason(true);
        }
        throw new Error(resJson.error || "Failed to submit closing.");
      }
      setRequireVarianceReason(false);
      setFeedback({ type: "success", msg: "Daily closing reconciliation submitted and recorded." });
      fetchClosingData(targetDate);
    } catch (err: any) {
      setFeedback({ type: "error", msg: err.message || "Failed to submit closing." });
    } finally {
      setSubmittingClosing(false);
    }
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingExpense(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...newExp,
          amount: Number(newExp.amount),
          paidFromDrawer:
            newExp.paymentMethod === "BANK_TRANSFER" ? false : newExp.paidFromDrawer,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save expense.");

      setIsAddExpenseOpen(false);
      setNewExp((prev) => ({
        ...prev,
        title: "",
        vendor: "",
        amount: "",
        receiptRef: "",
        notes: "",
      }));
      setFeedback({
        type: "success",
        msg: `Expense '${json.expense.title}' (₹${json.expense.amount}) recorded.`,
      });
      fetchExpenses();
      if (targetDate) fetchClosingData(targetDate);
    } catch (err: any) {
      setFeedback({ type: "error", msg: err.message || "Could not record expense." });
    } finally {
      setSavingExpense(false);
    }
  };

  const handleDeleteExpense = async (expense: any) => {
    if (!confirm(`Delete expense '${expense.title}' (₹${expense.amount})?`)) return;
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/expenses?id=${encodeURIComponent(expense.id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to delete expense.");
      setFeedback({ type: "success", msg: `Deleted expense '${expense.title}'.` });
      fetchExpenses();
      if (targetDate) fetchClosingData(targetDate);
    } catch (err: any) {
      setFeedback({ type: "error", msg: err.message || "Failed to delete expense." });
    }
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto pb-12 text-slate-900">
      {/* Header & Workspace Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-bold text-slate-900 tracking-tight">
              Daily Closing &amp; Expenses
            </h1>
            <p className="text-xs text-slate-500">
              End-of-day register reconciliation and pool operating costs
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {activeTab === "CLOSING" && (
              <div className="flex items-center gap-1.5 text-xs">
                <label className="font-medium text-slate-500">Date:</label>
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setNewExp((p) => ({
                  ...p,
                  expenseDate: targetDate || getPoolDate(),
                }));
                setIsAddExpenseOpen(true);
              }}
              className="h-9 px-3.5 bg-[#0284C7] hover:bg-[#0369a1] text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Log Expense</span>
            </button>
          </div>
        </div>

        {/* Underline Tabs */}
        <div className="px-4 sm:px-5 border-t border-slate-100 bg-slate-50/50 flex items-center gap-5 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab("CLOSING")}
            className={`py-2.5 font-semibold border-b-2 transition inline-flex items-center gap-1.5 ${
              activeTab === "CLOSING"
                ? "border-[#0284C7] text-slate-900"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Daily Closing</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("EXPENSES")}
            className={`py-2.5 font-semibold border-b-2 transition inline-flex items-center gap-1.5 ${
              activeTab === "EXPENSES"
                ? "border-[#0284C7] text-slate-900"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Expense Tracker</span>
            <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700 font-mono text-[10px]">
              {expensesData.expenses.length}
            </span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between gap-2.5 border ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.msg}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold text-slate-500 hover:text-slate-800"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: DAILY CLOSING */}
      {activeTab === "CLOSING" && (
        closingLoading ? (
          <div className="p-8 text-center bg-white rounded-xl border border-slate-200 text-slate-400 text-xs">
            Calculating daily financial totals...
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Main Reconciliation Sheet */}
            <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 p-5 space-y-5">
              <div className="border-b border-slate-100 pb-3 flex justify-between items-center text-xs">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-[#0284C7]" />
                  Collection Reconciliation ({targetDate})
                </h2>
                {closingData?.closingRecord && (
                  <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold uppercase px-2 py-0.5 rounded">
                    {closingData.closingRecord.status} by{" "}
                    {closingData.closingRecord.closedByUser?.name || "Staff"}
                  </span>
                )}
              </div>

              {/* Expected Summary Matrix (Blind until submitted or Owner views) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                  <span className="text-slate-500 block text-[11px]">Expected Cash (Net)</span>
                  <strong className="text-base text-slate-900 font-mono block mt-0.5 tabular-nums">
                    {hasClosingSubmitted || isOwnerOrAdmin
                      ? `₹${expectedCash.toLocaleString("en-IN")}`
                      : "Hidden until submit"}
                  </strong>
                  {(hasClosingSubmitted || isOwnerOrAdmin) && cashExpensesToday > 0 && (
                    <span className="text-[10px] text-amber-700 block mt-0.5">
                      After −₹{cashExpensesToday} drawer expense
                    </span>
                  )}
                </div>

                <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                  <span className="text-slate-500 block text-[11px]">Expected UPI (Net)</span>
                  <strong className="text-base text-slate-900 font-mono block mt-0.5 tabular-nums">
                    {hasClosingSubmitted || isOwnerOrAdmin
                      ? `₹${expectedUpi.toLocaleString("en-IN")}`
                      : "Hidden until submit"}
                  </strong>
                  {(hasClosingSubmitted || isOwnerOrAdmin) && upiExpensesToday > 0 && (
                    <span className="text-[10px] text-amber-700 block mt-0.5">
                      After −₹{upiExpensesToday} drawer expense
                    </span>
                  )}
                </div>

                <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                  <span className="text-slate-500 block text-[11px]">Online Gateway</span>
                  <strong className="text-base text-[#0284C7] font-mono block mt-0.5 tabular-nums">
                    {hasClosingSubmitted || isOwnerOrAdmin
                      ? `₹${expectedGateway.toLocaleString("en-IN")}`
                      : "Hidden until submit"}
                  </strong>
                </div>
              </div>

              <form onSubmit={handleSubmitClosing} className="space-y-4 text-xs">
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
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono font-semibold"
                    />
                    {(hasClosingSubmitted || isOwnerOrAdmin) && (
                      <div className="mt-1 flex items-center gap-1 text-[11px]">
                        <span className="text-slate-500">Cash Variance:</span>
                        <strong className={cashVariance === 0 ? "text-emerald-700" : "text-rose-600"}>
                          ₹{cashVariance}
                        </strong>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Actual UPI Settled Total (₹) *
                    </label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={actualUpi}
                      onChange={(e) => setActualUpi(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono font-semibold"
                    />
                    {(hasClosingSubmitted || isOwnerOrAdmin) && (
                      <div className="mt-1 flex items-center gap-1 text-[11px]">
                        <span className="text-slate-500">UPI Variance:</span>
                        <strong className={upiVariance === 0 ? "text-emerald-700" : "text-rose-600"}>
                          ₹{upiVariance}
                        </strong>
                      </div>
                    )}
                  </div>
                </div>

                {(((hasClosingSubmitted || isOwnerOrAdmin) && totalVariance !== 0) ||
                  requireVarianceReason) && (
                  <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-lg space-y-1">
                    <label className="block font-bold text-amber-900 text-xs">
                      {hasClosingSubmitted || isOwnerOrAdmin
                        ? `Mandatory Discrepancy Explanation (Net Variance: ₹${totalVariance}) *`
                        : "Discrepancy Explanation Required *"}
                    </label>
                    <p className="text-[11px] text-amber-800">
                      Rule: When physical cash or UPI differs from system net expectations, an audit explanation is required.
                    </p>
                    <textarea
                      required
                      rows={2}
                      value={varianceReason}
                      onChange={(e) => setVarianceReason(e.target.value)}
                      placeholder="e.g. Returned ₹150 change from previous shift / delayed UPI settlement"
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
                    placeholder="Shift remarks, pool footfall, or petty cash notes..."
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={submittingClosing || (isClosingReviewed && !isOwnerOrAdmin)}
                    className="flex-1 bg-[#0284C7] hover:bg-[#0369a1] disabled:opacity-50 text-white font-semibold py-2.5 px-4 rounded-lg text-xs transition"
                  >
                    {submittingClosing
                      ? "Submitting..."
                      : isClosingReviewed && !isOwnerOrAdmin
                      ? "Reviewed & Locked by Owner"
                      : "Submit & Sign Off Daily Closing"}
                  </button>
                  {isOwnerOrAdmin && closingData?.closingRecord?.status === "SUBMITTED" && (
                    <button
                      type="button"
                      disabled={submittingClosing}
                      onClick={handleReviewLock}
                      className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs transition"
                    >
                      Owner Verify &amp; Lock
                    </button>
                  )}
                </div>
              </form>
            </div>

            {/* Operational Day Summary + Recent Closings */}
            <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-5 space-y-4 text-xs">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2">
                Day Summary ({targetDate})
              </h3>

              <div className="space-y-2 text-slate-600">
                <div className="flex justify-between">
                  <span>Bookings Count:</span>
                  <strong className="text-slate-900">{closingData?.bookingsCount || 0} Sessions</strong>
                </div>
                <div className="flex justify-between">
                  <span>Walk-in Groups:</span>
                  <strong className="text-slate-900">{closingData?.walkInsCount || 0} Groups</strong>
                </div>
                <div className="flex justify-between">
                  <span>Total Swimmers Today:</span>
                  <strong className="text-emerald-700">{closingData?.totalGuests || 0} Swimmers</strong>
                </div>
                <div className="flex justify-between">
                  <span>Logged Expenses ({targetDate}):</span>
                  <strong className="text-rose-600 font-mono">
                    {totalDayExpenses > 0 ? `−₹${totalDayExpenses.toLocaleString("en-IN")}` : "₹0"}
                  </strong>
                </div>
                <div className="pt-2 border-t border-slate-100 flex justify-between text-sm font-bold text-slate-900">
                  <span>Net Expected Total:</span>
                  <span className="text-[#0284C7] font-mono tabular-nums">
                    ₹{(expectedCash + expectedUpi + expectedGateway).toLocaleString("en-IN")}
                  </span>
                </div>
              </div>

              {(cashExpensesToday > 0 || upiExpensesToday > 0) && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                  <span className="font-semibold block">Drawer expenses deducted today:</span>
                  <span>
                    Cash −₹{cashExpensesToday} · UPI −₹{upiExpensesToday}
                  </span>
                </div>
              )}

              {/* Recent Closings */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <span className="font-bold text-slate-700 block text-[11px]">Recent Daily Closings</span>
                <div className="space-y-1 max-h-60 overflow-y-auto">
                  {closingData?.recentClosings?.map((rc: any) => (
                    <button
                      key={rc.id}
                      type="button"
                      onClick={() => setTargetDate(rc.date)}
                      className="w-full text-left p-2 rounded-lg bg-slate-50 hover:bg-slate-100 flex justify-between items-center text-[11px] transition"
                    >
                      <span className="font-semibold text-slate-800">{rc.date}</span>
                      <span className="text-emerald-700 font-mono font-bold tabular-nums">
                        ₹{rc.totalCollections?.toLocaleString("en-IN")}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )
      )}

      {/* TAB 2: EXPENSE TRACKER */}
      {activeTab === "EXPENSES" && (
        <div className="space-y-4">
          {/* Category Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-slate-500 font-medium flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-slate-400" />
                Total Expenses
              </span>
              <span className="text-xl font-bold text-slate-900 font-mono tabular-nums block mt-1">
                ₹{expensesData.totalAmount.toLocaleString("en-IN")}
              </span>
              <span className="text-[11px] text-slate-400">
                {expensesData.expenses.length} recorded entries
              </span>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-slate-500 font-medium flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-amber-500" />
                Electricity &amp; Water
              </span>
              <span className="text-xl font-bold text-slate-900 font-mono tabular-nums block mt-1">
                ₹
                {(
                  (expensesData.byCategory.ELECTRICITY || 0) +
                  (expensesData.byCategory.WATER_BILL || 0)
                ).toLocaleString("en-IN")}
              </span>
              <span className="text-[11px] text-slate-400">Utilities in selected range</span>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-slate-500 font-medium flex items-center gap-1.5">
                <Droplets className="w-3.5 h-3.5 text-cyan-600" />
                Chlorine &amp; Chemicals
              </span>
              <span className="text-xl font-bold text-slate-900 font-mono tabular-nums block mt-1">
                ₹{(expensesData.byCategory.CHLORINE_CHEMICALS || 0).toLocaleString("en-IN")}
              </span>
              <span className="text-[11px] text-slate-400">Sanitization &amp; treatment</span>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-slate-500 font-medium flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5 text-indigo-500" />
                Paid from Drawer
              </span>
              <span className="text-xl font-bold text-rose-700 font-mono tabular-nums block mt-1">
                ₹{expensesData.drawerOutflowTotal.toLocaleString("en-IN")}
              </span>
              <span className="text-[11px] text-slate-400">Deducted from counter till</span>
            </div>
          </div>

          {/* Filters & Ledger */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                {/* Date Presets */}
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs w-fit">
                  {(
                    [
                      { id: "today", label: "Today" },
                      { id: "7d", label: "7 Days" },
                      { id: "month", label: "This Month" },
                      { id: "all", label: "All Time" },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyExpensePreset(p.id)}
                      className={`px-2.5 py-1 rounded-md font-semibold transition ${
                        datePreset === p.id
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                {/* Search */}
                <div className="relative w-full lg:w-64 text-xs">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search title, vendor or bill ref..."
                    className="w-full h-9 pl-8 pr-3 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  />
                </div>
              </div>

              {/* Category Filter Chips */}
              <div className="flex items-center gap-1.5 flex-wrap text-xs">
                <button
                  type="button"
                  onClick={() => setCategoryFilter("ALL")}
                  className={`px-2.5 py-1 rounded-md font-semibold border transition ${
                    categoryFilter === "ALL"
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:text-slate-900"
                  }`}
                >
                  All Categories
                </button>
                {Object.entries(CATEGORY_META).map(([key, meta]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCategoryFilter(key)}
                    className={`px-2.5 py-1 rounded-md font-semibold border transition ${
                      categoryFilter === key
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:text-slate-900"
                    }`}
                  >
                    {meta.label}
                  </button>
                ))}
              </div>
            </div>

            {expensesLoading ? (
              <div className="p-8 text-center text-xs text-slate-400">Loading expenses...</div>
            ) : expensesData.expenses.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No expenses found for the selected filter. Click <strong>Log Expense</strong> to add one.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-700">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Category</th>
                      <th className="px-4 py-2.5">Expense &amp; Vendor</th>
                      <th className="px-4 py-2.5">Channel</th>
                      <th className="px-4 py-2.5">Recorded By</th>
                      <th className="px-4 py-2.5 text-right">Amount</th>
                      {isOwnerOrAdmin && <th className="px-4 py-2.5 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {expensesData.expenses.map((exp) => {
                      const meta = CATEGORY_META[exp.category] || CATEGORY_META.OTHER;
                      return (
                        <tr key={exp.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                            {exp.expenseDate}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-slate-900">{exp.title}</div>
                            {(exp.vendor || exp.receiptRef || exp.notes) && (
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {[exp.vendor, exp.receiptRef ? `Ref: ${exp.receiptRef}` : null, exp.notes]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className="font-medium text-slate-700">{exp.paymentMethod}</span>
                            {exp.paidFromDrawer && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold">
                                Drawer
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-slate-500">
                            {exp.recordedByUser?.name || "Staff"}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            ₹{exp.amount.toLocaleString("en-IN")}
                          </td>
                          {isOwnerOrAdmin && (
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteExpense(exp)}
                                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:bg-rose-50"
                                title="Delete expense"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add Expense Modal */}
      {isAddExpenseOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <form
            onSubmit={handleCreateExpense}
            className="w-full max-w-md bg-white rounded-xl shadow-2xl border border-slate-200 p-5 space-y-3.5 text-xs"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">Record Pool Expense</h3>
              <button
                type="button"
                onClick={() => setIsAddExpenseOpen(false)}
                className="text-xs font-semibold text-slate-400 hover:text-slate-700"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Date *</label>
                <input
                  type="date"
                  required
                  value={newExp.expenseDate}
                  onChange={(e) => setNewExp({ ...newExp, expenseDate: e.target.value })}
                  className="w-full h-9 px-2.5 border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Category *</label>
                <select
                  value={newExp.category}
                  onChange={(e) => setNewExp({ ...newExp, category: e.target.value })}
                  className="w-full h-9 px-2.5 border border-slate-200 rounded-lg font-semibold bg-white"
                >
                  {Object.entries(CATEGORY_META).map(([key, meta]) => (
                    <option key={key} value={key}>
                      {meta.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Expense Title *</label>
              <input
                type="text"
                required
                placeholder="e.g. KSEB Electricity Bill / Liquid Chlorine 50L"
                value={newExp.title}
                onChange={(e) => setNewExp({ ...newExp, title: e.target.value })}
                className="w-full h-9 px-3 border border-slate-200 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Amount (₹) *</label>
                <input
                  type="number"
                  min={1}
                  step="any"
                  required
                  placeholder="0"
                  value={newExp.amount}
                  onChange={(e) => setNewExp({ ...newExp, amount: e.target.value })}
                  className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Payment Method *</label>
                <select
                  value={newExp.paymentMethod}
                  onChange={(e) => {
                    const method = e.target.value as "CASH" | "UPI" | "BANK_TRANSFER";
                    setNewExp({
                      ...newExp,
                      paymentMethod: method,
                      paidFromDrawer: method === "BANK_TRANSFER" ? false : newExp.paidFromDrawer,
                    });
                  }}
                  className="w-full h-9 px-2.5 border border-slate-200 rounded-lg font-semibold bg-white"
                >
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK_TRANSFER">Bank / Online</option>
                </select>
              </div>
            </div>

            {newExp.paymentMethod !== "BANK_TRANSFER" && (
              <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-amber-50 border border-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newExp.paidFromDrawer}
                  onChange={(e) => setNewExp({ ...newExp, paidFromDrawer: e.target.checked })}
                  className="mt-0.5"
                />
                <div>
                  <span className="font-semibold text-amber-900 block">
                    Paid out of counter till / drawer
                  </span>
                  <span className="text-[11px] text-amber-800">
                    Deducts this amount from {newExp.expenseDate}&apos;s expected {newExp.paymentMethod} closing total.
                  </span>
                </div>
              </label>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Vendor (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. KSEB / Aqua Chem"
                  value={newExp.vendor}
                  onChange={(e) => setNewExp({ ...newExp, vendor: e.target.value })}
                  className="w-full h-9 px-3 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Bill / Ref #</label>
                <input
                  type="text"
                  placeholder="e.g. INV-409"
                  value={newExp.receiptRef}
                  onChange={(e) => setNewExp({ ...newExp, receiptRef: e.target.value })}
                  className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Notes (Optional)</label>
              <input
                type="text"
                placeholder="Additional remarks"
                value={newExp.notes}
                onChange={(e) => setNewExp({ ...newExp, notes: e.target.value })}
                className="w-full h-9 px-3 border border-slate-200 rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsAddExpenseOpen(false)}
                className="h-9 px-3.5 rounded-lg border border-slate-200 text-slate-700 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingExpense}
                className="h-9 px-4 rounded-lg bg-[#0284C7] hover:bg-[#0369a1] text-white font-semibold disabled:opacity-50"
              >
                {savingExpense ? "Saving..." : "Save Expense"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function AdminClosingPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-slate-500">
          Loading closing &amp; expenses...
        </div>
      }
    >
      <ClosingAndExpensesContent />
    </Suspense>
  );
}
