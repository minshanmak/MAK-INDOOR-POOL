"use client";

import React, { useState, useEffect } from "react";
import {
  Droplets,
  CheckSquare,
  AlertTriangle,
  Plus,
  ShieldCheck,
  CheckCircle2,
  Clock,
  Check,
  X,
  FileCheck,
} from "lucide-react";
import { formatPoolTime, formatPoolDate, getPoolDate } from "@/lib/timezone";

export default function AdminMaintenancePage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Tabs: "CHECKLIST" | "WATER_TEST" | "ISSUES" | "HISTORY"
  const [activeTab, setActiveTab] = useState<"CHECKLIST" | "WATER_TEST" | "ISSUES" | "HISTORY">("CHECKLIST");

  // Water Reading Form State
  const [chlorinePpm, setChlorinePpm] = useState(2.0);
  const [phLevel, setPhLevel] = useState(7.4);
  const [waterClarity, setWaterClarity] = useState("CLEAR");
  const [readingRemarks, setReadingRemarks] = useState("");
  const [readingSubmitting, setReadingSubmitting] = useState(false);
  const [showWaterModal, setShowWaterModal] = useState(false);

  // Checklist Form State
  const [shift, setShift] = useState<"MORNING" | "EVENING">("MORNING");
  const [poolCleaned, setPoolCleaned] = useState(true);
  const [surroundingsCleaned, setSurroundingsCleaned] = useState(true);
  const [deckSanitized, setDeckSanitized] = useState(true);
  const [skimmerCleaned, setSkimmerCleaned] = useState(true);
  const [filtersChecked, setFiltersChecked] = useState(true);
  const [safetyGearChecked, setSafetyGearChecked] = useState(false);
  const [checklistNotes, setChecklistNotes] = useState("");
  const [checklistSubmitting, setChecklistSubmitting] = useState(false);

  // Issue Form State
  const [issueTitle, setIssueTitle] = useState("");
  const [issueDesc, setIssueDesc] = useState("");
  const [issueSeverity, setIssueSeverity] = useState("MEDIUM");
  const [issueSubmitting, setIssueSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: "error" | "success"; msg: string } | null>(null);

  const fetchData = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/maintenance");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load maintenance data.");
      setData(json);
    } catch (err: any) {
      console.error("Error fetching maintenance data", err);
      setBanner({ type: "error", msg: err?.message || "Failed to load maintenance data." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleWaterReadingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReadingSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "WATER_READING",
          chlorinePpm,
          phLevel,
          waterClarity,
          remarks: readingRemarks,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to save water reading.");
      setReadingRemarks("");
      setShowWaterModal(false);
      setBanner({ type: "success", msg: "Water chemistry reading recorded." });
      fetchData();
    } catch (err: any) {
      setBanner({ type: "error", msg: err?.message || "Failed to record reading." });
    } finally {
      setReadingSubmitting(false);
    }
  };

  const handleChecklistSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setChecklistSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "CHECKLIST",
          shift,
          poolCleaned,
          surroundingsCleaned,
          deckSanitized,
          skimmerCleaned,
          filtersChecked,
          safetyGearChecked,
          notes: checklistNotes,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to submit checklist.");
      setChecklistNotes("");
      setBanner({ type: "success", msg: `${shift} safety checklist saved.` });
      fetchData();
    } catch (err: any) {
      setBanner({ type: "error", msg: err?.message || "Failed to submit checklist." });
    } finally {
      setChecklistSubmitting(false);
    }
  };

  const handleIssueSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIssueSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "REPORT_ISSUE",
          title: issueTitle,
          description: issueDesc,
          severity: issueSeverity,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to report issue.");
      setIssueTitle("");
      setIssueDesc("");
      setBanner({ type: "success", msg: "Maintenance issue reported." });
      fetchData();
    } catch (err: any) {
      setBanner({ type: "error", msg: err?.message || "Failed to report issue." });
    } finally {
      setIssueSubmitting(false);
    }
  };

  const handleResolveIssue = async (issueId: string) => {
    setBanner(null);
    try {
      const res = await fetch("/api/admin/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "RESOLVE_ISSUE",
          issueId,
          resolutionNotes: "Resolved and tested by duty staff.",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to resolve issue.");
      setBanner({ type: "success", msg: "Issue marked resolved." });
      fetchData();
    } catch (err: any) {
      setBanner({ type: "error", msg: err?.message || "Failed to resolve issue." });
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-slate-400 text-xs">
        Loading maintenance & water safety records...
      </div>
    );
  }

  const { readings = [], checklists = [], issues = [] } = data || {};
  const todayStr = getPoolDate();
  const latestReading = readings[0] || null;
  const hasTodayReading = Boolean(latestReading && latestReading.date === todayStr);
  const lastLoggedText = latestReading
    ? `${formatPoolDate(latestReading.date)} ${latestReading.time}`
    : null;
  const latestChecklist = checklists[0] || null;
  const chlorineOk = hasTodayReading
    ? latestReading.chlorinePpm >= 1.5 && latestReading.chlorinePpm <= 3.0
    : false;
  const phOk = hasTodayReading
    ? latestReading.phLevel >= 7.2 && latestReading.phLevel <= 7.6
    : false;

  return (
    <div className="admin-page space-y-5">
      <header className="admin-page-head">
        <div>
          <p className="admin-eyebrow">Daily maintenance, water quality and safety checks</p>
          <h1 className="admin-title">Maintenance &amp; water safety</h1>
        </div>
        <div className="admin-tabs">
          <button
            type="button"
            data-active={activeTab === "CHECKLIST"}
            onClick={() => setActiveTab("CHECKLIST")}
            className="admin-tab"
          >
            Daily checklist
          </button>
          <button
            type="button"
            data-active={activeTab === "WATER_TEST"}
            onClick={() => setActiveTab("WATER_TEST")}
            className="admin-tab"
          >
            Water test
          </button>
          <button
            type="button"
            data-active={activeTab === "ISSUES"}
            onClick={() => setActiveTab("ISSUES")}
            className="admin-tab"
          >
            Issues &amp; repairs ({issues.filter((i: any) => i.status === "OPEN").length})
          </button>
          <button
            type="button"
            data-active={activeTab === "HISTORY"}
            onClick={() => setActiveTab("HISTORY")}
            className="admin-tab"
          >
            History
          </button>
        </div>
      </header>

      {banner && (
        <div
          className={`px-4 py-3 rounded-2xl text-xs font-semibold flex items-center justify-between gap-2 border ${
            banner.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-800"
              : "bg-emerald-50 border-emerald-200 text-emerald-800"
          }`}
        >
          <span>{banner.msg}</span>
          <button type="button" onClick={() => setBanner(null)} className="underline text-xs">
            Dismiss
          </button>
        </div>
      )}

      {/* Main Two-Card Layout (Shown on CHECKLIST & WATER_TEST tabs) */}
      {(activeTab === "CHECKLIST" || activeTab === "WATER_TEST") && (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Left Card: Daily Checklist */}
        <div className="admin-card p-6 space-y-4">
          <div className="flex justify-between items-center border-b border-slate-100 pb-3">
            <h2 className="font-bold text-[#182638] text-base">Daily checklist</h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShift(shift === "MORNING" ? "EVENING" : "MORNING")}
                className="text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 px-2.5 py-0.5 rounded-full capitalize transition"
                title="Switch shift"
              >
                {shift} Shift
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {/* Checklist Item 1: Pool Cleaning */}
            <div className="flex items-center justify-between p-2 rounded-2xl hover:bg-slate-50 transition">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setPoolCleaned(!poolCleaned)}
                  className={`w-6 h-6 rounded-full flex items-center justify-center transition ${
                    poolCleaned ? "bg-emerald-500 text-white" : "border-2 border-slate-300"
                  }`}
                >
                  {poolCleaned && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </button>
                <span className="text-xs font-bold text-slate-800">Pool Cleaning</span>
              </div>
              <span className="text-xs text-slate-500 font-medium">
                {latestChecklist?.poolCleaned ? `Saved (${latestChecklist.date})` : poolCleaned ? "Ready to save" : "Pending"}
              </span>
            </div>

            {/* Checklist Item 2: Chlorine Level */}
            <div className="flex items-center justify-between p-2 rounded-2xl hover:bg-slate-50 transition">
              <div className="flex items-center gap-3">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-white ${
                    !hasTodayReading ? "bg-amber-500" : chlorineOk ? "bg-emerald-500" : "bg-rose-500"
                  }`}
                >
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </div>
                <span className="text-xs font-bold text-slate-800">Chlorine Level</span>
              </div>
              <span className="text-xs text-slate-500 font-medium">
                {hasTodayReading
                  ? `${latestReading.chlorinePpm} ppm (${latestReading.time})`
                  : lastLoggedText
                  ? `Overdue — last logged ${lastLoggedText}`
                  : "Overdue — never logged"}
              </span>
            </div>

            {/* Checklist Item 3: pH Level */}
            <div className="flex items-center justify-between p-2 rounded-2xl hover:bg-slate-50 transition">
              <div className="flex items-center gap-3">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-white ${
                    !hasTodayReading ? "bg-amber-500" : phOk ? "bg-emerald-500" : "bg-rose-500"
                  }`}
                >
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </div>
                <span className="text-xs font-bold text-slate-800">pH Level</span>
              </div>
              <span className="text-xs text-slate-500 font-medium">
                {hasTodayReading
                  ? `${latestReading.phLevel} (${latestReading.time})`
                  : lastLoggedText
                  ? `Overdue — last logged ${lastLoggedText}`
                  : "Overdue — never logged"}
              </span>
            </div>

            {/* Checklist Item 4: Filter & Pump */}
            <div className="flex items-center justify-between p-2 rounded-2xl hover:bg-slate-50 transition">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setFiltersChecked(!filtersChecked)}
                  className={`w-6 h-6 rounded-full flex items-center justify-center transition ${
                    filtersChecked ? "bg-emerald-500 text-white" : "border-2 border-slate-300"
                  }`}
                >
                  {filtersChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </button>
                <span className="text-xs font-bold text-slate-800">Filter & Pump</span>
              </div>
              <span className="text-xs text-slate-500 font-medium">
                {filtersChecked ? "OK" : "Requires inspection"}
              </span>
            </div>

            {/* Checklist Item 5: Safety Equipment */}
            <div className="flex items-center justify-between p-2 rounded-2xl hover:bg-slate-50 transition">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSafetyGearChecked(!safetyGearChecked)}
                  className={`w-6 h-6 rounded-full flex items-center justify-center transition ${
                    safetyGearChecked ? "bg-emerald-500 text-white" : "border-2 border-slate-300"
                  }`}
                >
                  {safetyGearChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </button>
                <span className="text-xs font-bold text-slate-800">Safety Equipment</span>
              </div>
              <span
                className={`text-xs font-bold ${
                  safetyGearChecked ? "text-emerald-600" : "text-amber-600"
                }`}
              >
                {safetyGearChecked ? "Verified" : "Pending"}
              </span>
            </div>
          </div>

          <form onSubmit={handleChecklistSubmit} className="pt-3 border-t border-slate-100 space-y-3">
            <button
              type="submit"
              disabled={checklistSubmitting}
              className="w-full bg-slate-900 hover:bg-slate-800 active:scale-95 text-white font-bold py-2.5 rounded-2xl text-xs transition shadow-sm"
            >
              {checklistSubmitting ? "Submitting..." : "Save Shift Checklist"}
            </button>
          </form>
        </div>

        {/* Right Card: Water Readings */}
        <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-5 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <Droplets className="w-4 h-4 text-[#245bcb]" />
                  Water Readings
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  {hasTodayReading
                    ? `Logged today at ${latestReading.time}`
                    : lastLoggedText
                    ? `Overdue — last logged ${lastLoggedText}`
                    : "Overdue — no water log recorded"}
                </p>
              </div>
              <span className="text-xs tabular-nums text-slate-400">
                Ideal: Cl 1.5–3.0 | pH 7.2–7.6
              </span>
            </div>

            {/* Metric 1: Chlorine */}
            <div className="flex items-center justify-between p-3 bg-slate-50 rounded-2xl border border-slate-100">
              <div>
                <span className="text-xs font-bold text-slate-700 block">Chlorine</span>
                <span className="text-base font-bold text-slate-900">
                  {latestReading ? `${latestReading.chlorinePpm} ppm` : "Not Logged"}
                </span>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold border ${
                  !hasTodayReading
                    ? "bg-amber-50 text-amber-800 border-amber-200/80"
                    : chlorineOk
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                    : "bg-rose-50 text-rose-700 border-rose-200/80"
                }`}
              >
                {!hasTodayReading
                  ? lastLoggedText
                    ? `Overdue (${latestReading.date})`
                    : "Overdue"
                  : chlorineOk
                  ? "Normal"
                  : "Alert"}
              </span>
            </div>

            {/* Metric 2: pH Level */}
            <div className="flex items-center justify-between p-3 bg-slate-50 rounded-2xl border border-slate-100">
              <div>
                <span className="text-xs font-bold text-slate-700 block">pH Level</span>
                <span className="text-base font-bold text-slate-900">
                  {latestReading ? latestReading.phLevel : "Not Logged"}
                </span>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold border ${
                  !hasTodayReading
                    ? "bg-amber-50 text-amber-800 border-amber-200/80"
                    : phOk
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                    : "bg-rose-50 text-rose-700 border-rose-200/80"
                }`}
              >
                {!hasTodayReading
                  ? lastLoggedText
                    ? `Overdue (${latestReading.date})`
                    : "Overdue"
                  : phOk
                  ? "Normal"
                  : "Alert"}
              </span>
            </div>

            {/* Metric 3: Water Clarity */}
            <div className="flex items-center justify-between p-3 bg-slate-50 rounded-2xl border border-slate-100">
              <div>
                <span className="text-xs font-bold text-slate-700 block">Water Clarity</span>
                <span className="text-base font-bold text-slate-900 capitalize">
                  {latestReading?.waterClarity ? latestReading.waterClarity.toLowerCase().replace("_", " ") : "Not Logged"}
                </span>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold border ${
                  !hasTodayReading
                    ? "bg-amber-50 text-amber-800 border-amber-200/80"
                    : latestReading.waterClarity === "CLEAR"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                    : "bg-amber-50 text-amber-700 border-amber-200/80"
                }`}
              >
                {!hasTodayReading ? "Overdue" : latestReading.waterClarity === "CLEAR" ? "Normal" : "Check"}
              </span>
            </div>
          </div>

          {/* Blue Update Readings Button */}
          <button
            type="button"
            onClick={() => setShowWaterModal(true)}
            className="w-full bg-[#245bcb] hover:bg-[#184ba9] active:scale-[0.99] text-white font-bold py-3.5 rounded-2xl transition text-sm mt-4"
          >
            Update Readings
          </button>
        </div>
      </div>
      )}

      {/* History Tab View */}
      {activeTab === "HISTORY" && (
        <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-5">
          <div className="flex justify-between items-center border-b border-slate-100 pb-3">
            <h2 className="font-bold text-slate-900 text-sm">Water Quality &amp; Checklist History</h2>
            <span className="text-xs text-slate-400">
              {readings.length} readings &bull; {checklists.length} checklists
            </span>
          </div>

          <div className="space-y-2 text-xs">
            {readings.length > 0 ? (
              readings.map((r: any) => (
                <div
                  key={r.id}
                  className="p-3 rounded-2xl bg-slate-50 border border-slate-100 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-bold text-slate-900">
                      {formatPoolDate(r.date)} at {r.time}
                    </span>
                    <span className="text-slate-500 block text-xs">
                      Logged by {r.staffUser?.name || "Staff"} {r.remarks ? `— ${r.remarks}` : ""}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="tabular-nums font-bold text-slate-800">Cl: {r.chlorinePpm} ppm</span>
                    <span className="tabular-nums font-bold text-slate-800">pH: {r.phLevel}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-bold uppercase ${
                        r.status === "OPTIMAL"
                          ? "bg-emerald-100 text-emerald-800"
                          : r.status === "WARNING"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <div className="p-6 text-center text-slate-400">No historical water readings logged yet.</div>
            )}
          </div>
        </div>
      )}

      {/* Issues & Repairs Section (if ISSUES tab selected or below) */}
      {activeTab === "ISSUES" && (
        <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-4">
          <div className="flex justify-between items-center border-b border-slate-100 pb-3">
            <h2 className="font-bold text-slate-900 text-sm">Reported Pool Issues</h2>
            <span className="text-xs text-slate-400">Track and resolve maintenance repairs</span>
          </div>

          <form onSubmit={handleIssueSubmit} className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <input
              type="text"
              required
              value={issueTitle}
              onChange={(e) => setIssueTitle(e.target.value)}
              placeholder="e.g. Skimmer leak"
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
            />
            <input
              type="text"
              value={issueDesc}
              onChange={(e) => setIssueDesc(e.target.value)}
              placeholder="Describe the issue..."
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
            />
            <button
              type="submit"
              disabled={issueSubmitting}
              className="bg-[#245bcb] text-white font-bold py-2 rounded-xl"
            >
              {issueSubmitting ? "Reporting..." : "Log Issue"}
            </button>
          </form>

          <div className="divide-y divide-slate-100 pt-2">
            {issues.map((i: any) => (
              <div key={i.id} className="py-3 flex justify-between items-center text-xs">
                <div>
                  <span className="font-bold text-slate-900 block">{i.title}</span>
                  <span className="text-slate-500 text-xs">{i.description}</span>
                </div>
                {i.status === "OPEN" ? (
                  <button
                    onClick={() => handleResolveIssue(i.id)}
                    className="bg-emerald-600 text-white font-bold px-3 py-1 rounded-xl text-xs"
                  >
                    Mark Resolved
                  </button>
                ) : (
                  <span className="text-emerald-600 font-bold text-xs">Resolved</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Update Readings Modal */}
      {showWaterModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900 text-sm">Log Water Quality Test</h3>
              <button
                onClick={() => setShowWaterModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleWaterReadingSubmit} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Chlorine (ppm)</label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={chlorinePpm}
                    onChange={(e) => setChlorinePpm(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">pH Level</label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={phLevel}
                    onChange={(e) => setPhLevel(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Water Clarity</label>
                <select
                  value={waterClarity}
                  onChange={(e) => setWaterClarity(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                >
                  <option value="CLEAR">Crystal Clear</option>
                  <option value="SLIGHTLY_HAZY">Slightly Hazy</option>
                  <option value="HAZY">Hazy</option>
                  <option value="TURBID">Turbid</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Remarks</label>
                <input
                  type="text"
                  value={readingRemarks}
                  onChange={(e) => setReadingRemarks(e.target.value)}
                  placeholder="Chemical additions or notes"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowWaterModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={readingSubmitting}
                  className="px-5 py-2 rounded-xl bg-[#245bcb] text-white font-bold"
                >
                  {readingSubmitting ? "Saving..." : "Save Test"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
