"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  BarChart3,
  TrendingUp,
  Download,
  Calendar,
  Clock,
  PieChart,
  Search,
  FileSpreadsheet,
  RefreshCw,
  Sun,
  Sunset,
  Moon,
  MapPin,
  X,
  Flame,
} from "lucide-react";
import { formatSlotTime, getPoolDate } from "@/lib/timezone";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";

type ActiveTab = "timeline" | "peak-hours" | "places" | "day-of-week" | "mix";
type ReportSection = "Overview" | "Bookings" | "Walk-ins" | "Expenses" | "Refunds";
type TableFilter = "ALL" | "FAMILY" | "PUBLIC" | "PENDING_BALANCE" | "CANCELLED";
type PlaceSortKey = "revenue" | "bookingsCount" | "swimmersCount";

const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
  ELECTRICITY: "Electricity",
  CHLORINE_CHEMICALS: "Chlorine & Chemicals",
  MAINTENANCE_REPAIRS: "Maintenance & Repairs",
  WATER_BILL: "Water Bill",
  CLEANING_SUPPLIES: "Cleaning Supplies",
  STAFF_SALARY: "Staff Salary",
  OTHER: "Other",
};

export default function AdminReportsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [reportError, setReportError] = useState<string | null>(null);
  const [canExportCsv, setCanExportCsv] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedPlace, setSelectedPlace] = useState<string>("ALL");
  const [placeSort, setPlaceSort] = useState<PlaceSortKey>("revenue");
  const [activeDatePreset, setActiveDatePreset] = useState<string>("7d");
  const [activeAnalyticsTab, setActiveAnalyticsTab] = useState<ActiveTab>("timeline");
  const [reportSection, setReportSection] = useState<ReportSection>("Overview");
  const [tableFilter, setTableFilter] = useState<TableFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDay, setSelectedDay] = useState<any | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user) {
          setCanExportCsv(
            hasPermission(d.user.role, d.user.permissions || "[]", PERMISSIONS.REPORTS_EXPORT)
          );
        }
      })
      .catch(() => {});
  }, []);

  const applyPreset = (preset: string) => {
    setActiveDatePreset(preset);
    const todayIst = getPoolDate();
    const baseNoon = new Date(`${todayIst}T12:00:00+05:30`);
    const offsetIstDate = (daysAgo: number) =>
      getPoolDate(new Date(baseNoon.getTime() - daysAgo * 86400000));

    if (preset === "today") {
      setStartDate(todayIst);
      setEndDate(todayIst);
    } else if (preset === "yesterday") {
      const d = offsetIstDate(1);
      setStartDate(d);
      setEndDate(d);
    } else if (preset === "7d") {
      setStartDate(offsetIstDate(6));
      setEndDate(todayIst);
    } else if (preset === "30d") {
      setStartDate(offsetIstDate(29));
      setEndDate(todayIst);
    } else if (preset === "this-month") {
      const [y, m] = todayIst.split("-");
      setStartDate(`${y}-${m}-01`);
      setEndDate(todayIst);
    } else if (preset === "all") {
      setStartDate("");
      setEndDate("");
    }
  };

  useEffect(() => {
    applyPreset("7d");
  }, []);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setReportError(null);
    try {
      const params = new URLSearchParams();
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);
      if (selectedPlace && selectedPlace !== "ALL") params.set("place", selectedPlace);

      const res = await fetch(`/api/admin/reports?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Failed to load report analytics.");
      }
      setData(json);
      if (json?.dailyTrends?.length > 0) {
        setSelectedDay(json.dailyTrends[json.dailyTrends.length - 1]);
      } else {
        setSelectedDay(null);
      }
    } catch (err: any) {
      console.error("Failed to load reports:", err);
      setReportError(err?.message || "Failed to load report analytics.");
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, selectedPlace]);

  useEffect(() => {
    if (activeDatePreset === "custom" && (!startDate || !endDate)) return;
    fetchReport();
  }, [startDate, endDate, selectedPlace, activeDatePreset, fetchReport]);

  const handleDownloadCsv = (format: "csv" | "payments-csv") => {
    const params = new URLSearchParams({ format });
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    if (selectedPlace && selectedPlace !== "ALL") params.set("place", selectedPlace);
    window.open(`/api/admin/reports?${params.toString()}`, "_blank");
  };

  const {
    summary = {},
    operatingHours = { openHour: 9, publicEndHour: 16, closeHour: 23, maxCapacity: 25 },
    dailyTrends = [],
    maxDayRevenue = 1,
    hourlyDistribution = [],
    maxSlotSwimmers = 1,
    durationBuckets = [],
    dayOfWeekTrends = [],
    maxDayOfWeekRevenue = 1,
    sessionMix = {},
    paymentMethods = {},
    statusBreakdown = {},
    placeDistribution = [],
    placeSlotMatrix = [],
    availablePlaces = [],
    activePlaceFilter = null,
    bookings = [],
  } = data || {};

  const sortedPlaces = useMemo(() => {
    return [...placeDistribution].sort(
      (a: any, b: any) => (b[placeSort] || 0) - (a[placeSort] || 0)
    );
  }, [placeDistribution, placeSort]);

  const filteredBookings = useMemo(() => {
    return bookings.filter((b: any) => {
      if (tableFilter === "FAMILY" && b.type !== "FAMILY") return false;
      if (tableFilter === "PUBLIC" && b.type !== "PUBLIC") return false;
      if (
        tableFilter === "PENDING_BALANCE" &&
        (b.balanceAmount <= 0 || b.status !== "CONFIRMED")
      ) {
        return false;
      }
      if (tableFilter === "CANCELLED" && b.status !== "CANCELLED") return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchId = b.id?.toLowerCase().includes(q);
        const matchName = b.customerName?.toLowerCase().includes(q);
        const matchPhone = b.customerPhone?.includes(q);
        const matchPlace = b.customerPlace?.toLowerCase().includes(q);
        if (!matchId && !matchName && !matchPhone && !matchPlace) return false;
      }
      return true;
    });
  }, [bookings, tableFilter, searchQuery]);

  const tableTotals = useMemo(() => {
    return filteredBookings.reduce(
      (acc: any, b: any) => ({
        guests: acc.guests + (b.guestCount || 0),
        total: acc.total + (b.totalAmount || 0),
        paid: acc.paid + (b.totalPaid || 0),
        balance: acc.balance + (b.balanceAmount || 0),
      }),
      { guests: 0, total: 0, paid: 0, balance: 0 }
    );
  }, [filteredBookings]);

  const busiestHour = useMemo(() => {
    if (!hourlyDistribution.length) return null;
    return [...hourlyDistribution].sort((a, b) => b.swimmers - a.swimmers)[0];
  }, [hourlyDistribution]);

  const morningSlots = useMemo(
    () =>
      hourlyDistribution.filter((s: any) => {
        const h = parseInt(s.slot.split(":")[0], 10);
        return h < 12;
      }),
    [hourlyDistribution]
  );

  const afternoonSlots = useMemo(
    () =>
      hourlyDistribution.filter((s: any) => {
        const h = parseInt(s.slot.split(":")[0], 10);
        return h >= 12 && h < (operatingHours.publicEndHour || 16);
      }),
    [hourlyDistribution, operatingHours.publicEndHour]
  );

  const eveningSlots = useMemo(
    () =>
      hourlyDistribution.filter((s: any) => {
        const h = parseInt(s.slot.split(":")[0], 10);
        return h >= (operatingHours.publicEndHour || 16);
      }),
    [hourlyDistribution, operatingHours.publicEndHour]
  );

  const weekendRevenue = useMemo(
    () =>
      dayOfWeekTrends
        .filter((d: any) => d.isWeekend)
        .reduce((s: number, d: any) => s + d.revenue, 0) || 0,
    [dayOfWeekTrends]
  );

  const weekdayRevenue = useMemo(
    () =>
      dayOfWeekTrends
        .filter((d: any) => !d.isWeekend)
        .reduce((s: number, d: any) => s + d.revenue, 0) || 0,
    [dayOfWeekTrends]
  );

  const peakDay = useMemo(() => {
    if (!dailyTrends.length) return null;
    return [...dailyTrends].sort((a, b) => b.revenue - a.revenue)[0];
  }, [dailyTrends]);

  const formatSlotChip = (slot: any, isBusiest: boolean, accent: "cyan" | "teal") => {
    const fillRatio = Math.min(100, Math.round((slot.swimmers / maxSlotSwimmers) * 100));
    return (
      <div
        key={slot.slot}
        className={`p-3 rounded-lg border transition ${
          isBusiest
            ? "bg-rose-50/70 border-rose-300"
            : "bg-slate-50/60 border-slate-200 hover:bg-white"
        }`}
      >
        <div className="flex justify-between items-center mb-1">
          <span className="font-mono font-semibold text-xs text-slate-900">{slot.label}</span>
          <span className="text-[10px] font-mono font-semibold text-slate-500">
            {slot.utilizationPct}% util
          </span>
        </div>
        <div className="flex items-baseline justify-between">
          <div className="text-lg font-bold text-slate-900 font-mono tabular-nums">
            {slot.swimmers}{" "}
            <span className="text-[10px] font-sans font-normal text-slate-500">swimmers</span>
          </div>
          {isBusiest && (
            <span className="text-[10px] font-semibold text-rose-700 inline-flex items-center gap-0.5">
              <Flame className="w-3 h-3" /> Peak
            </span>
          )}
        </div>
        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden my-1.5">
          <div
            className={`h-full rounded-full ${
              isBusiest
                ? "bg-rose-500"
                : slot.swimmers > 0
                ? accent === "teal"
                  ? "bg-teal-600"
                  : "bg-[#0284C7]"
                : "bg-slate-300"
            }`}
            style={{ width: `${Math.max(4, fillRatio)}%` }}
          />
        </div>
        <div className="text-[10px] text-slate-500 flex justify-between items-center">
          <span>
            {slot.bookingsCount} online
            {slot.walkInCount > 0 ? ` · ${slot.walkInCount} walk` : ""}
            {slot.memberCount > 0 ? ` · ${slot.memberCount} mem` : ""}
          </span>
          <span className="font-mono font-semibold text-slate-800">
            ₹{slot.revenue?.toLocaleString("en-IN") || 0}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto pb-12 text-slate-900">
      {reportError && (
        <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{reportError}</span>
          <button
            type="button"
            onClick={fetchReport}
            className="px-3 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold hover:bg-rose-700"
          >
            Retry
          </button>
        </div>
      )}
      {/* Top Toolbar & Filters */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3.5 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-bold text-slate-900 tracking-tight">
              Reports &amp; Business Analytics
            </h1>
            <p className="text-xs text-slate-500">
              Revenue, P&amp;L expenses, multi-hour slot occupancy, and regional catchment
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {canExportCsv && (
              <>
                <button
                  type="button"
                  onClick={() => handleDownloadCsv("csv")}
                  className="h-9 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" />
                  <span>Bookings CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadCsv("payments-csv")}
                  className="h-9 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Payments CSV</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-3.5 bg-[#0284C7] hover:bg-[#0369a1] text-white rounded-lg text-xs font-semibold transition"
            >
              Print Report
            </button>
          </div>
        </div>

        {/* Date Presets, Town Filter & Ledger View Tabs */}
        <div className="px-4 py-3 sm:px-5 border-t border-slate-100 bg-slate-50/50 space-y-3">
          <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-3">
            {/* Presets */}
            <div className="flex items-center gap-1 bg-slate-200/60 p-1 rounded-lg text-xs overflow-x-auto w-full xl:w-auto">
              {[
                { id: "today", label: "Today" },
                { id: "yesterday", label: "Yesterday" },
                { id: "7d", label: "7 Days" },
                { id: "30d", label: "30 Days" },
                { id: "this-month", label: "This Month" },
                { id: "all", label: "All Time" },
              ].map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className={`px-2.5 py-1 rounded-md font-semibold whitespace-nowrap transition ${
                    activeDatePreset === preset.id
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Custom Dates + Place Filter + Refresh */}
            <div className="flex items-center gap-2 flex-wrap w-full xl:w-auto">
              <div className="flex items-center gap-1.5 bg-white px-2.5 h-9 rounded-lg border border-slate-200 text-xs">
                <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setActiveDatePreset("custom");
                    setStartDate(e.target.value);
                  }}
                  className="bg-transparent font-mono text-slate-800 focus:outline-none"
                />
                <span className="text-slate-400">–</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setActiveDatePreset("custom");
                    setEndDate(e.target.value);
                  }}
                  className="bg-transparent font-mono text-slate-800 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1.5 bg-white px-2.5 h-9 rounded-lg border border-slate-200 text-xs">
                <MapPin className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                <select
                  value={selectedPlace}
                  onChange={(e) => setSelectedPlace(e.target.value)}
                  className="bg-transparent font-semibold text-slate-800 focus:outline-none"
                >
                  <option value="ALL">All Towns</option>
                  {availablePlaces.map((pl: string) => (
                    <option key={pl} value={pl}>
                      {pl}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={fetchReport}
                disabled={loading}
                className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 transition"
                title="Refresh"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[#0284C7]" : ""}`} />
              </button>
            </div>
          </div>

          {/* Section Switcher & Active Place Pill */}
          <div className="flex items-center justify-between flex-wrap gap-2 pt-1 border-t border-slate-200/70">
            <div className="flex items-center gap-4 text-xs overflow-x-auto">
              {(["Overview", "Bookings", "Walk-ins", "Expenses", "Refunds"] as ReportSection[]).map(
                (sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setReportSection(sec)}
                    className={`py-1.5 font-semibold border-b-2 whitespace-nowrap transition ${
                      reportSection === sec
                        ? "border-[#0284C7] text-slate-900"
                        : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {sec}
                  </button>
                )
              )}
            </div>

            {activePlaceFilter && (
              <button
                type="button"
                onClick={() => setSelectedPlace("ALL")}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sky-50 border border-sky-200 text-[#0284C7] text-xs font-semibold"
              >
                <MapPin className="w-3 h-3" />
                <span>Town: {activePlaceFilter}</span>
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="p-12 text-center bg-white rounded-xl border border-slate-200 text-xs text-slate-500">
          Calculating pool analytics &amp; breakdown...
        </div>
      ) : (
        <>
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Net Revenue & Net Profit */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
              <span className="text-xs font-medium text-slate-500 block">
                {activePlaceFilter ? `${activePlaceFilter} Revenue` : "Net Revenue & Profit"}
              </span>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  ₹{(summary.netRevenue || 0).toLocaleString("en-IN")}
                </span>
                {!activePlaceFilter && (
                  <span
                    className={`text-xs font-mono font-semibold ${
                      (summary.netProfit ?? 0) >= 0 ? "text-emerald-700" : "text-rose-600"
                    }`}
                  >
                    Profit ₹{(summary.netProfit || 0).toLocaleString("en-IN")} ({summary.profitMarginPct || 0}%)
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-500 pt-1.5 border-t border-slate-100 flex justify-between">
                <span>Gross ₹{(summary.totalRevenue || 0).toLocaleString("en-IN")}</span>
                {!activePlaceFilter ? (
                  <span className="text-rose-700 font-mono">
                    Exp −₹{(summary.totalExpenses || 0).toLocaleString("en-IN")}
                  </span>
                ) : (
                  <span>Ref −₹{summary.refundsApprovedTotal || 0}</span>
                )}
              </div>
            </div>

            {/* Swimmers Breakdown */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
              <span className="text-xs font-medium text-slate-500 block">Total Swimmers</span>
              <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {summary.totalSwimmers || 0}
              </div>
              <div className="text-[11px] text-slate-500 pt-1.5 border-t border-slate-100 flex flex-wrap gap-x-2">
                <span>Fam {summary.familySwimmers || 0}</span>
                <span>· Pub {summary.publicSwimmers || 0}</span>
                <span>· Walk {summary.walkInSwimmers || 0}</span>
                {(summary.memberSwimmers || 0) > 0 && <span>· Mem {summary.memberSwimmers}</span>}
              </div>
            </div>

            {/* Sessions & Avg Spend */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
              <span className="text-xs font-medium text-slate-500 block">Booked Sessions</span>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  {(summary.familyBookingsCount || 0) + (summary.publicBookingsCount || 0)}
                </span>
                <span className="text-xs text-emerald-700 font-semibold font-mono">
                  {summary.collectionEfficiency || 100}% collected
                </span>
              </div>
              <div className="text-[11px] text-slate-500 pt-1.5 border-t border-slate-100 flex justify-between">
                <span>Avg ₹{summary.avgBookingValue || 0}/session</span>
                <span>₹{summary.avgSwimmerValue || 0}/swimmer</span>
              </div>
            </div>

            {/* Receivables & Regional Top */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
              <span className="text-xs font-medium text-slate-500 block">
                Receivables &amp; Catchment
              </span>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold text-amber-700 font-mono tabular-nums">
                  ₹{(summary.outstandingBalanceTotal || 0).toLocaleString("en-IN")}
                </span>
                <span className="text-xs text-slate-500 font-medium">
                  Cancel {statusBreakdown.cancellationRate || 0}%
                </span>
              </div>
              <div className="text-[11px] text-slate-500 pt-1.5 border-t border-slate-100 flex justify-between">
                <span>
                  Top town: <strong className="text-slate-800">{summary.topPlace?.place || "—"}</strong>
                </span>
                <span>{summary.uniquePlacesCount || 0} towns</span>
              </div>
            </div>
          </div>

          {/* Interactive Analytics Panel */}
          {reportSection === "Overview" && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 border-b border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-4 overflow-x-auto text-xs">
                  {[
                    { id: "timeline", label: "Revenue & P&L", icon: TrendingUp },
                    { id: "peak-hours", label: "Slots & Duration", icon: Clock },
                    { id: "places", label: "Places & Slot Matrix", icon: MapPin },
                    { id: "day-of-week", label: "Day of Week", icon: BarChart3 },
                    { id: "mix", label: "Channels & Expenses", icon: PieChart },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const isActive = activeAnalyticsTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveAnalyticsTab(tab.id as ActiveTab)}
                        className={`py-3 font-semibold border-b-2 whitespace-nowrap inline-flex items-center gap-1.5 transition ${
                          isActive
                            ? "border-[#0284C7] text-slate-900"
                            : "border-transparent text-slate-500 hover:text-slate-800"
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {busiestHour && busiestHour.swimmers > 0 && (
                  <span className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
                    <Flame className="w-3 h-3" />
                    Peak: {busiestHour.label} ({busiestHour.swimmers} swimmers)
                  </span>
                )}
              </div>

              {/* TAB 1: REVENUE & P&L TIMELINE */}
              {activeAnalyticsTab === "timeline" && (
                <div className="p-4 sm:p-5 space-y-5">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        Daily Revenue, Expenses &amp; Attendance
                      </h2>
                      <p className="text-xs text-slate-500">
                        Hover or click a day bar to inspect channel collections, expenses, and net profit
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-[#0284C7]" /> Gateway
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" /> UPI
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-indigo-600" /> Cash
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-rose-400" /> Expense
                      </span>
                    </div>
                  </div>

                  {dailyTrends.length === 0 ? (
                    <div className="py-12 text-center text-slate-400 text-xs">
                      No transactions or bookings recorded in this date range.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="pt-4 pb-2 overflow-x-auto">
                        <div className="min-w-[600px] flex items-end justify-between gap-2 h-52 border-b border-slate-200 pb-1">
                          {dailyTrends.map((d: any) => {
                            const revPct = Math.max(8, Math.round((d.revenue / maxDayRevenue) * 100));
                            const expPct =
                              d.expenses > 0
                                ? Math.max(6, Math.round((d.expenses / maxDayRevenue) * 100))
                                : 0;
                            const isSelected = selectedDay?.date === d.date;

                            return (
                              <div
                                key={d.date}
                                onClick={() => setSelectedDay(d)}
                                onMouseEnter={() => setSelectedDay(d)}
                                className="flex-1 flex flex-col items-center h-full justify-end cursor-pointer group"
                              >
                                <span className="text-[10px] font-mono text-slate-500 mb-1">
                                  {d.swimmersCount > 0 ? d.swimmersCount : "–"}
                                </span>
                                <div className="w-full flex items-end justify-center gap-1 h-full">
                                  <div
                                    style={{ height: `${revPct}%` }}
                                    className={`w-full max-w-[30px] rounded-t transition overflow-hidden flex flex-col justify-end ${
                                      isSelected ? "ring-2 ring-[#0284C7]" : "opacity-90 group-hover:opacity-100"
                                    }`}
                                  >
                                    {d.revenue > 0 ? (
                                      <>
                                        <div
                                          style={{ height: `${(d.onlineRevenue / d.revenue) * 100}%` }}
                                          className="bg-[#0284C7] w-full"
                                        />
                                        <div
                                          style={{ height: `${(d.upiRevenue / d.revenue) * 100}%` }}
                                          className="bg-emerald-600 w-full"
                                        />
                                        <div
                                          style={{ height: `${(d.cashRevenue / d.revenue) * 100}%` }}
                                          className="bg-indigo-600 w-full"
                                        />
                                      </>
                                    ) : (
                                      <div className="w-full h-full bg-slate-200" />
                                    )}
                                  </div>
                                  {expPct > 0 && (
                                    <div
                                      style={{ height: `${expPct}%` }}
                                      className="w-2.5 bg-rose-400 rounded-t"
                                      title={`Expenses: ₹${d.expenses}`}
                                    />
                                  )}
                                </div>
                                <div className="mt-1.5 text-center">
                                  <span className="block text-[10px] font-semibold text-slate-700">
                                    {d.dayName}
                                  </span>
                                  <span className="block text-[9px] text-slate-400 font-mono">
                                    {d.date.slice(8)}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {selectedDay && (
                        <div className="px-4 py-3 bg-slate-900 text-slate-100 rounded-lg flex flex-col md:flex-row justify-between items-start md:items-center gap-3 text-xs">
                          <div className="flex items-center gap-3">
                            <span className="font-semibold text-sky-300">
                              {selectedDay.label} ({selectedDay.dayName})
                            </span>
                            <span className="font-mono font-bold text-white">
                              Revenue ₹{selectedDay.revenue.toLocaleString("en-IN")}
                            </span>
                            {selectedDay.expenses > 0 && (
                              <span className="font-mono text-rose-300">
                                − Exp ₹{selectedDay.expenses.toLocaleString("en-IN")} = Net ₹
                                {selectedDay.netProfit.toLocaleString("en-IN")}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-3 text-[11px] text-slate-300 font-mono">
                            <span>GW ₹{selectedDay.onlineRevenue}</span>
                            <span>UPI ₹{selectedDay.upiRevenue}</span>
                            <span>Cash ₹{selectedDay.cashRevenue}</span>
                            <span>{selectedDay.swimmersCount} swimmers</span>
                            <span>{selectedDay.bookingsCount} bookings</span>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                          <span className="text-slate-500 block text-[11px]">Peak Day</span>
                          <strong className="text-slate-900">
                            {peakDay ? `${peakDay.label} (₹${peakDay.revenue.toLocaleString("en-IN")})` : "N/A"}
                          </strong>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                          <span className="text-slate-500 block text-[11px]">Avg Daily Revenue</span>
                          <strong className="text-slate-900 font-mono">
                            ₹
                            {dailyTrends.length > 0
                              ? Math.round((summary.totalRevenue || 0) / dailyTrends.length).toLocaleString("en-IN")
                              : 0}{" "}
                            / day
                          </strong>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                          <span className="text-slate-500 block text-[11px]">Avg Daily Swimmers</span>
                          <strong className="text-slate-900 font-mono">
                            {dailyTrends.length > 0
                              ? Math.round((summary.totalSwimmers || 0) / dailyTrends.length)
                              : 0}{" "}
                            / day
                          </strong>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: SLOTS & DURATION (MULTI-HOUR ACCURATE + WALK-INS + MEMBERS) */}
              {activeAnalyticsTab === "peak-hours" && (
                <div className="p-4 sm:p-5 space-y-5">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      Hourly Slot Occupancy &amp; Session Durations
                    </h2>
                    <p className="text-xs text-slate-500">
                      Counts every hour covered by multi-hour bookings, walk-ins, and member pass visits
                    </p>
                  </div>

                  {morningSlots.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                        <Sun className="w-3.5 h-3.5 text-amber-500" />
                        <span>
                          Morning Public (
                          {formatSlotTime(morningSlots[0].slot)} –{" "}
                          {formatSlotTime(
                            `${String(parseInt(morningSlots[morningSlots.length - 1].slot.split(":")[0], 10) + 1).padStart(2, "0")}:00`
                          )}
                          )
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {morningSlots.map((slot: any) =>
                          formatSlotChip(slot, busiestHour?.slot === slot.slot && slot.swimmers > 0, "cyan")
                        )}
                      </div>
                    </div>
                  )}

                  {afternoonSlots.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                        <Sunset className="w-3.5 h-3.5 text-orange-500" />
                        <span>
                          Afternoon Public (
                          {formatSlotTime(afternoonSlots[0].slot)} –{" "}
                          {formatSlotTime(`${String(operatingHours.publicEndHour).padStart(2, "0")}:00`)})
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                        {afternoonSlots.map((slot: any) =>
                          formatSlotChip(slot, busiestHour?.slot === slot.slot && slot.swimmers > 0, "cyan")
                        )}
                      </div>
                    </div>
                  )}

                  {eveningSlots.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                        <Moon className="w-3.5 h-3.5 text-indigo-600" />
                        <span>
                          Evening Private (
                          {formatSlotTime(`${String(operatingHours.publicEndHour).padStart(2, "0")}:00`)} –{" "}
                          {formatSlotTime(`${String(operatingHours.closeHour).padStart(2, "0")}:00`)})
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                        {eveningSlots.map((slot: any) =>
                          formatSlotChip(slot, busiestHour?.slot === slot.slot && slot.swimmers > 0, "teal")
                        )}
                      </div>
                    </div>
                  )}

                  {/* Duration Breakdown */}
                  {durationBuckets.length > 0 && (
                    <div className="pt-3 border-t border-slate-200 space-y-2.5">
                      <h3 className="text-xs font-bold text-slate-900">Session Duration Breakdown</h3>
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                        {durationBuckets.map((d: any) => (
                          <div key={d.hours} className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                            <span className="font-semibold text-slate-700 block">{d.durationLabel}</span>
                            <span className="text-lg font-bold font-mono text-slate-900 block mt-0.5">
                              ₹{d.revenue.toLocaleString("en-IN")}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {d.count} sessions ({d.bookingsCount} booked · {d.walkInCount} walk-in) ·{" "}
                              {d.swimmers} guests
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: PLACES & SLOT MATRIX */}
              {activeAnalyticsTab === "places" && (
                <div className="p-4 sm:p-5 space-y-5">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        Regional Origin, Repeat Visitors &amp; Preferred Slots
                      </h2>
                      <p className="text-xs text-slate-500">
                        Click any town row to filter the whole report to that catchment area
                      </p>
                    </div>

                    <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs">
                      {(
                        [
                          { id: "revenue", label: "By Revenue" },
                          { id: "bookingsCount", label: "By Bookings" },
                          { id: "swimmersCount", label: "By Swimmers" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPlaceSort(opt.id)}
                          className={`px-2.5 py-1 rounded-md font-semibold transition ${
                            placeSort === opt.id
                              ? "bg-white text-slate-900 shadow-sm"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Summary Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-slate-500 block">Primary Town</span>
                      <span className="text-lg font-bold text-slate-900 block mt-0.5">
                        {summary.topPlace?.place || "None"}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {summary.topPlace?.bookingsCount || 0} bookings · ₹
                        {(summary.topPlace?.revenue || 0).toLocaleString("en-IN")}
                      </span>
                    </div>

                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-slate-500 block">Towns Reached</span>
                      <span className="text-lg font-bold text-slate-900 font-mono block mt-0.5">
                        {summary.uniquePlacesCount || 0}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {summary.unspecifiedBookingsCount > 0
                          ? `+ ${summary.unspecifiedBookingsCount} unspecified`
                          : "All bookings tagged with town"}
                      </span>
                    </div>

                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-slate-500 block">Top Town Concentration</span>
                      <span className="text-lg font-bold text-[#0284C7] font-mono block mt-0.5">
                        {summary.topPlace?.percentage || 0}%
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Preferred shift: {summary.topPlace?.preferredShift || "—"} (
                        {summary.topPlace?.topSlot || "—"})
                      </span>
                    </div>
                  </div>

                  {sortedPlaces.length === 0 ? (
                    <div className="py-10 text-center text-slate-400 text-xs">
                      No customer location data recorded for this date range.
                    </div>
                  ) : (
                    <>
                      {/* Town × Shift Heatmap Matrix */}
                      {placeSlotMatrix.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-xs font-bold text-slate-900">
                            Town × Time-of-Day Matrix (Top 8 Towns)
                          </h3>
                          <div className="overflow-x-auto border border-slate-200 rounded-lg">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                                <tr>
                                  <th className="px-3.5 py-2.5">Town</th>
                                  <th className="px-3.5 py-2.5 text-center">Morning (9–12)</th>
                                  <th className="px-3.5 py-2.5 text-center">Afternoon (12–4)</th>
                                  <th className="px-3.5 py-2.5 text-center">Evening (4–11)</th>
                                  <th className="px-3.5 py-2.5">Peak Slot</th>
                                  <th className="px-3.5 py-2.5">Primary Shift</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {placeSlotMatrix.map((row: any) => (
                                  <tr key={row.place} className="hover:bg-slate-50/70">
                                    <td className="px-3.5 py-2 font-semibold text-slate-900">
                                      {row.place}
                                    </td>
                                    <td className="px-3.5 py-2 text-center font-mono">
                                      <span
                                        className={`inline-block min-w-[28px] px-1.5 py-0.5 rounded ${
                                          row.morningCount > 0
                                            ? "bg-sky-50 text-[#0284C7] font-semibold"
                                            : "text-slate-300"
                                        }`}
                                      >
                                        {row.morningCount}
                                      </span>
                                    </td>
                                    <td className="px-3.5 py-2 text-center font-mono">
                                      <span
                                        className={`inline-block min-w-[28px] px-1.5 py-0.5 rounded ${
                                          row.afternoonCount > 0
                                            ? "bg-amber-50 text-amber-800 font-semibold"
                                            : "text-slate-300"
                                        }`}
                                      >
                                        {row.afternoonCount}
                                      </span>
                                    </td>
                                    <td className="px-3.5 py-2 text-center font-mono">
                                      <span
                                        className={`inline-block min-w-[28px] px-1.5 py-0.5 rounded ${
                                          row.eveningCount > 0
                                            ? "bg-indigo-50 text-indigo-800 font-semibold"
                                            : "text-slate-300"
                                        }`}
                                      >
                                        {row.eveningCount}
                                      </span>
                                    </td>
                                    <td className="px-3.5 py-2 font-mono text-slate-700">{row.topSlot}</td>
                                    <td className="px-3.5 py-2 text-slate-600">{row.preferredShift}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {/* Detailed Town Performance Table */}
                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                            <tr>
                              <th className="px-3.5 py-2.5">Town</th>
                              <th className="px-3.5 py-2.5">Bookings (Fam / Pub)</th>
                              <th className="px-3.5 py-2.5">Swimmers (Avg Size)</th>
                              <th className="px-3.5 py-2.5">Unique / Repeat</th>
                              <th className="px-3.5 py-2.5">Collected</th>
                              <th className="px-3.5 py-2.5">Avg Spend</th>
                              <th className="px-3.5 py-2.5">Cancel %</th>
                              <th className="px-3.5 py-2.5 text-right">Share</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white">
                            {sortedPlaces.map((item: any) => (
                              <tr
                                key={item.place}
                                onClick={() =>
                                  setSelectedPlace((prev) =>
                                    prev === item.place ? "ALL" : item.place
                                  )
                                }
                                className="hover:bg-sky-50/40 cursor-pointer transition-colors"
                                title="Click to filter report by this town"
                              >
                                <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                                  {item.place}
                                </td>
                                <td className="px-3.5 py-2.5 font-mono">
                                  <strong>{item.bookingsCount}</strong>{" "}
                                  <span className="text-slate-400 text-[11px]">
                                    ({item.familyCount}/{item.publicCount})
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 font-mono">
                                  {item.swimmersCount}{" "}
                                  <span className="text-slate-400 text-[11px]">
                                    ({item.avgGroupSize}/grp)
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 font-mono">
                                  {item.uniqueCustomers} uniq
                                  {item.repeatCustomers > 0 && (
                                    <span className="text-emerald-700 font-semibold">
                                      {" "}
                                      · {item.repeatCustomers} rep
                                    </span>
                                  )}
                                </td>
                                <td className="px-3.5 py-2.5 font-mono font-bold text-emerald-700">
                                  ₹{item.revenue.toLocaleString("en-IN")}
                                </td>
                                <td className="px-3.5 py-2.5 font-mono text-slate-700">
                                  ₹{item.avgBookingValue.toLocaleString("en-IN")}
                                </td>
                                <td className="px-3.5 py-2.5 font-mono text-slate-600">
                                  {item.cancellationRate}%
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono font-semibold">
                                  {item.percentage}%
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB 4: DAY OF WEEK */}
              {activeAnalyticsTab === "day-of-week" && (
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">Weekday vs Weekend Volume</h2>
                      <p className="text-xs text-slate-500">
                        Staff scheduling and water filtration planning across days of the week
                      </p>
                    </div>
                    <div className="flex items-center gap-4 text-xs bg-slate-50 border border-slate-200 px-3.5 py-2 rounded-lg">
                      <span>
                        Weekend: <strong className="font-mono">₹{weekendRevenue.toLocaleString("en-IN")}</strong>
                      </span>
                      <span className="text-slate-300">|</span>
                      <span>
                        Weekdays: <strong className="font-mono">₹{weekdayRevenue.toLocaleString("en-IN")}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                    {dayOfWeekTrends.map((d: any) => {
                      const pct = Math.round((d.revenue / maxDayOfWeekRevenue) * 100);
                      return (
                        <div
                          key={d.dayName}
                          className={`p-3.5 rounded-lg border space-y-2 ${
                            d.isWeekend
                              ? "bg-sky-50/40 border-sky-200"
                              : "bg-slate-50/60 border-slate-200"
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-900">{d.shortName}</span>
                            {d.isWeekend && (
                              <span className="text-[10px] font-semibold text-[#0284C7]">Wknd</span>
                            )}
                          </div>
                          <div className="text-base font-bold font-mono text-slate-900">
                            ₹{d.revenue.toLocaleString("en-IN")}
                          </div>
                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                d.isWeekend ? "bg-[#0284C7]" : "bg-slate-600"
                              }`}
                              style={{ width: `${Math.max(5, pct)}%` }}
                            />
                          </div>
                          <div className="text-[11px] text-slate-500 flex justify-between font-mono">
                            <span>{d.bookingsCount} bkg</span>
                            <span>{d.swimmersCount} gst</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 5: CHANNELS, MIX & EXPENSES P&L */}
              {activeAnalyticsTab === "mix" && (
                <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-3 gap-4">
                  {/* Payment Channels */}
                  <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/40 space-y-3 text-xs">
                    <h3 className="font-bold text-slate-900">Payment Channels</h3>
                    {[
                      {
                        label: "Online Gateway",
                        val: paymentMethods.gateway?.amount || 0,
                        pct: paymentMethods.gateway?.percentage || 0,
                        color: "bg-[#0284C7]",
                      },
                      {
                        label: "Counter UPI",
                        val: paymentMethods.upi?.amount || 0,
                        pct: paymentMethods.upi?.percentage || 0,
                        color: "bg-emerald-600",
                      },
                      {
                        label: "Counter Cash",
                        val: paymentMethods.cash?.amount || 0,
                        pct: paymentMethods.cash?.percentage || 0,
                        color: "bg-indigo-600",
                      },
                    ].map((ch) => (
                      <div key={ch.label} className="space-y-1">
                        <div className="flex justify-between">
                          <span className="font-medium text-slate-700">{ch.label}</span>
                          <span className="font-mono font-bold text-slate-900">
                            ₹{ch.val.toLocaleString("en-IN")} ({ch.pct}%)
                          </span>
                        </div>
                        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                          <div className={`${ch.color} h-full rounded-full`} style={{ width: `${ch.pct}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Complete Income Sources */}
                  <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/40 space-y-2.5 text-xs">
                    <h3 className="font-bold text-slate-900">Income by Stream</h3>
                    <div className="flex justify-between py-1.5 border-b border-slate-200/70">
                      <span className="text-slate-600">Family Exclusive ({sessionMix.family?.count || 0})</span>
                      <strong className="font-mono">₹{(sessionMix.family?.revenue || 0).toLocaleString("en-IN")}</strong>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-slate-200/70">
                      <span className="text-slate-600">Online Public ({sessionMix.public?.count || 0})</span>
                      <strong className="font-mono">₹{(sessionMix.public?.revenue || 0).toLocaleString("en-IN")}</strong>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-slate-200/70">
                      <span className="text-slate-600">Walk-ins ({sessionMix.walkIn?.count || 0})</span>
                      <strong className="font-mono">₹{(sessionMix.walkIn?.revenue || 0).toLocaleString("en-IN")}</strong>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-slate-200/70">
                      <span className="text-slate-600">Member Passes ({sessionMix.membership?.passesSold || 0} sold)</span>
                      <strong className="font-mono">₹{(sessionMix.membership?.revenue || 0).toLocaleString("en-IN")}</strong>
                    </div>
                    <div className="flex justify-between py-1.5">
                      <span className="text-slate-600">Counter POS Add-ons &amp; Overstay</span>
                      <strong className="font-mono">₹{(sessionMix.addons?.revenue || 0).toLocaleString("en-IN")}</strong>
                    </div>
                  </div>

                  {/* Operating Expenses Breakdown */}
                  <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/40 space-y-2.5 text-xs">
                    <div className="flex justify-between items-center">
                      <h3 className="font-bold text-slate-900">Operating Expenses</h3>
                      <span className="font-mono font-bold text-rose-700">
                        −₹{(summary.totalExpenses || 0).toLocaleString("en-IN")}
                      </span>
                    </div>
                    {Object.keys(summary.expensesByCategory || {}).length === 0 ? (
                      <p className="text-slate-400 py-4">No expenses logged in this period.</p>
                    ) : (
                      Object.entries(summary.expensesByCategory || {}).map(([cat, amt]: [string, any]) => (
                        <div key={cat} className="flex justify-between py-1.5 border-b border-slate-200/70 last:border-b-0">
                          <span className="text-slate-600">{EXPENSE_CATEGORY_LABELS[cat] || cat}</span>
                          <strong className="font-mono text-slate-900">
                            ₹{Number(amt || 0).toLocaleString("en-IN")}
                          </strong>
                        </div>
                      ))
                    )}
                    <div className="pt-2 border-t border-slate-200 flex justify-between font-bold">
                      <span>Net Profit</span>
                      <span className={`font-mono ${(summary.netProfit ?? 0) >= 0 ? "text-emerald-700" : "text-rose-600"}`}>
                        ₹{(summary.netProfit || 0).toLocaleString("en-IN")}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* WALK-INS LEDGER SECTION */}
          {reportSection === "Walk-ins" && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Counter Walk-Ins ({(data?.walkIns || []).length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-700">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Customer</th>
                      <th className="px-4 py-2.5">Guests</th>
                      <th className="px-4 py-2.5">Duration</th>
                      <th className="px-4 py-2.5">Method</th>
                      <th className="px-4 py-2.5">Collected</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(data?.walkIns || []).length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-400">
                          No walk-ins in selected range.
                        </td>
                      </tr>
                    ) : (
                      (data?.walkIns || []).map((w: any) => (
                        <tr key={w.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-semibold text-slate-900">
                            {w.customerName || `Walk-In (${w.visitorCount} Guests)`}
                          </td>
                          <td className="px-4 py-2.5 font-mono">{w.visitorCount}</td>
                          <td className="px-4 py-2.5 font-mono">{w.durationHours}h</td>
                          <td className="px-4 py-2.5">{w.paymentMethod}</td>
                          <td className="px-4 py-2.5 font-mono font-bold text-emerald-700">
                            ₹{w.collectedAmount}
                          </td>
                          <td className="px-4 py-2.5">{w.status}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* EXPENSES LEDGER SECTION */}
          {reportSection === "Expenses" && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Operating Expenses ({(data?.expenses || []).length})
                </h3>
                <span className="font-mono font-bold text-xs text-rose-700">
                  Total: ₹{(summary.totalExpenses || 0).toLocaleString("en-IN")}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-700">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Category</th>
                      <th className="px-4 py-2.5">Title &amp; Vendor</th>
                      <th className="px-4 py-2.5">Channel</th>
                      <th className="px-4 py-2.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(data?.expenses || []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-400">
                          No expenses logged in selected range.
                        </td>
                      </tr>
                    ) : (
                      (data?.expenses || []).map((e: any) => (
                        <tr key={e.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-mono text-slate-600">{e.expenseDate}</td>
                          <td className="px-4 py-2.5 font-medium">
                            {EXPENSE_CATEGORY_LABELS[e.category] || e.category}
                          </td>
                          <td className="px-4 py-2.5">
                            <span className="font-semibold text-slate-900">{e.title}</span>
                            {e.vendor && <span className="text-slate-500"> · {e.vendor}</span>}
                          </td>
                          <td className="px-4 py-2.5">
                            {e.paymentMethod}
                            {e.paidFromDrawer ? " (Drawer)" : ""}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-rose-700">
                            ₹{e.amount.toLocaleString("en-IN")}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* REFUNDS LEDGER SECTION */}
          {reportSection === "Refunds" && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-100">
                <h3 className="text-sm font-bold text-slate-900">
                  Refunds Ledger ({(data?.refunds || []).length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-700">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Booking ID</th>
                      <th className="px-4 py-2.5">Requested</th>
                      <th className="px-4 py-2.5">Approved</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(data?.refunds || []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-400">
                          No refunds in selected date range.
                        </td>
                      </tr>
                    ) : (
                      (data?.refunds || []).map((r: any) => (
                        <tr key={r.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-mono font-semibold text-[#0284C7]">{r.bookingId}</td>
                          <td className="px-4 py-2.5 font-mono">₹{r.requestedAmount}</td>
                          <td className="px-4 py-2.5 font-mono font-bold text-emerald-700">
                            ₹{r.approvedAmount}
                          </td>
                          <td className="px-4 py-2.5">{r.status}</td>
                          <td className="px-4 py-2.5 text-slate-600">{r.reason}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* BOOKINGS AUDIT LEDGER */}
          {(reportSection === "Overview" || reportSection === "Bookings") && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-3 bg-slate-50/40">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: "ALL", label: `All (${bookings.length})` },
                    { id: "FAMILY", label: `Family (${summary.familyBookingsCount || 0})` },
                    { id: "PUBLIC", label: `Public (${summary.publicBookingsCount || 0})` },
                    { id: "PENDING_BALANCE", label: "Pending Balances" },
                    { id: "CANCELLED", label: `Cancelled (${statusBreakdown.cancelled || 0})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setTableFilter(tab.id as TableFilter)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                        tableFilter === tab.id
                          ? "bg-slate-900 text-white"
                          : "bg-white border border-slate-200 text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full md:w-72">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search ID, name, phone or town..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full h-9 pl-8 pr-3 bg-white border border-slate-200 rounded-lg text-xs"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-700">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Booking ID</th>
                      <th className="px-4 py-2.5">Date &amp; Slot</th>
                      <th className="px-4 py-2.5">Type</th>
                      <th className="px-4 py-2.5">Customer &amp; Town</th>
                      <th className="px-4 py-2.5">Guests</th>
                      <th className="px-4 py-2.5">Total</th>
                      <th className="px-4 py-2.5">Paid</th>
                      <th className="px-4 py-2.5">Balance</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredBookings.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-10 text-center text-slate-400">
                          No bookings match the current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredBookings.map((b: any) => (
                        <tr key={b.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-mono font-semibold text-[#0284C7]">{b.id}</td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className="font-semibold text-slate-900 block">{b.bookingDate}</span>
                            <span className="text-[11px] text-slate-500 font-mono">
                              {formatSlotTime(b.startTime)} – {formatSlotTime(b.endTime)}
                            </span>
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                b.type === "FAMILY"
                                  ? "bg-indigo-50 text-indigo-800"
                                  : "bg-sky-50 text-sky-800"
                              }`}
                            >
                              {b.type}
                            </span>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-slate-900">{b.customerName}</div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {b.customerPhone}
                              {b.customerPlace && (
                                <span className="ml-1.5 font-sans font-medium text-[#0284C7]">
                                  · {b.customerPlace}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 font-mono">{b.guestCount}</td>
                          <td className="px-4 py-2.5 font-mono font-semibold">₹{b.totalAmount}</td>
                          <td className="px-4 py-2.5 font-mono font-semibold text-emerald-700">
                            ₹{b.totalPaid}
                          </td>
                          <td className="px-4 py-2.5 font-mono">
                            {b.balanceAmount > 0 ? (
                              <span className="text-amber-700 font-semibold">₹{b.balanceAmount}</span>
                            ) : (
                              <span className="text-slate-400">₹0</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                b.status === "CONFIRMED"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : b.status === "COMPLETED"
                                  ? "bg-sky-50 text-sky-700"
                                  : b.status === "CANCELLED"
                                  ? "bg-rose-50 text-rose-700"
                                  : "bg-slate-100 text-slate-700"
                              }`}
                            >
                              {b.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {filteredBookings.length > 0 && (
                    <tfoot className="bg-slate-50 border-t border-slate-200 text-xs font-bold text-slate-900">
                      <tr>
                        <td colSpan={4} className="px-4 py-2.5 text-right text-[11px] text-slate-500">
                          Totals ({filteredBookings.length}):
                        </td>
                        <td className="px-4 py-2.5 font-mono">{tableTotals.guests}</td>
                        <td className="px-4 py-2.5 font-mono">
                          ₹{tableTotals.total.toLocaleString("en-IN")}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-emerald-700">
                          ₹{tableTotals.paid.toLocaleString("en-IN")}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-amber-700">
                          ₹{tableTotals.balance.toLocaleString("en-IN")}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
