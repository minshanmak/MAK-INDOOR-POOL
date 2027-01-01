"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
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
  MapPin,
  X,
  Printer,
  AlertTriangle,
  Users,
  Coins,
  Wallet,
  ShoppingBag,
} from "lucide-react";
import { formatPoolDateTime, formatSlotTime, getPoolDate } from "@/lib/timezone";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import MaskedPhone from "@/components/admin/MaskedPhone";

type ActiveTab = "timeline" | "peak-hours" | "places" | "day-of-week" | "mix";
type ReportSection = "Overview" | "Bookings" | "Walk-ins" | "POS Sales" | "Expenses" | "Refunds";
type TableFilter = "ALL" | "FAMILY" | "PUBLIC" | "PENDING_BALANCE" | "NO_SHOW" | "CANCELLED";
type PlaceSortKey = "revenue" | "bookingsCount" | "swimmersCount";
type PosCategoryFilter = "ALL" | "SALE" | "RENTAL" | "DEPOSIT";

const ADDON_CATEGORY_LABELS: Record<string, string> = {
  SALE: "Sale",
  RENTAL: "Rental",
  DEPOSIT: "Deposit",
};

const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
  ELECTRICITY: "Electricity",
  CHLORINE_CHEMICALS: "Chlorine & Chemicals",
  MAINTENANCE_REPAIRS: "Maintenance & Repairs",
  WATER_BILL: "Water Bill",
  CLEANING_SUPPLIES: "Cleaning Supplies",
  STAFF_SALARY: "Staff Salary",
  OTHER: "Other",
};

const STATUS_LABELS: Record<string, string> = {
  CONFIRMED: "Confirmed",
  COMPLETED: "Completed",
  NO_SHOW: "No-Show",
  CANCELLED: "Cancelled",
  ACTIVE: "In Pool",
  CHECKED_OUT: "Checked Out",
  PENDING: "Pending",
  APPROVED: "Approved",
  PROCESSED: "Processed",
  REJECTED: "Rejected",
  HELD: "Held",
  REFUNDED: "Refunded",
  FORFEITED: "Forfeited",
  NONE: "No Deposit",
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  GATEWAY: "Online Gateway",
  ONLINE: "Online Gateway",
  UPI: "Counter UPI",
  CASH: "Counter Cash",
  BANK_TRANSFER: "Bank Transfer",
};

function rupees(value: number | string | null | undefined) {
  const num = Number(value || 0);
  const absFormatted = Math.abs(num).toLocaleString("en-IN");
  return num < 0 ? `-₹${absFormatted}` : `₹${absFormatted}`;
}

function formatShortDate(isoDate: string) {
  if (!isoDate) return "";
  return new Date(`${isoDate}T12:00:00+05:30`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
}

function formatDisplayDate(isoDate?: string | null) {
  if (!isoDate) return "—";
  const parsed = new Date(`${isoDate}T12:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

function titleCase(value?: string | null) {
  if (!value) return "";
  return value
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

function formatMethodLabel(method?: string | null) {
  const key = String(method || "").toUpperCase();
  return PAYMENT_METHOD_LABELS[key] || method || "Unspecified";
}

function formatStatusLabel(status?: string | null) {
  const key = String(status || "").toUpperCase();
  return STATUS_LABELS[key] || status || "Unknown";
}

function statusPillClasses(status: string) {
  if (status === "CONFIRMED" || status === "ACTIVE" || status === "APPROVED") {
    return "bg-emerald-50 text-emerald-700";
  }
  if (status === "COMPLETED" || status === "CHECKED_OUT" || status === "PROCESSED" || status === "REFUNDED") {
    return "bg-sky-50 text-[#245bcb]";
  }
  if (status === "NO_SHOW") {
    return "bg-orange-50 text-orange-700";
  }
  if (status === "CANCELLED" || status === "REJECTED" || status === "FORFEITED") {
    return "bg-rose-50 text-rose-700";
  }
  if (status === "PENDING" || status === "HELD") {
    return "bg-amber-50 text-amber-800";
  }
  return "bg-slate-100 text-slate-700";
}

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
  const [bookingsPage, setBookingsPage] = useState(1);
  const [posCategoryFilter, setPosCategoryFilter] = useState<PosCategoryFilter>("ALL");
  const [posSearchQuery, setPosSearchQuery] = useState("");
  const [selectedDay, setSelectedDay] = useState<any | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user) {
          const permsJson = Array.isArray(d.user.permissions)
            ? JSON.stringify(d.user.permissions)
            : d.user.permissions || "[]";
          setCanExportCsv(
            hasPermission(d.user.role, permsJson, PERMISSIONS.REPORTS_EXPORT)
          );
        }
      })
      .catch(() => { });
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

  const handleDownloadCsv = (format: "csv" | "payments-csv" | "addons-csv") => {
    const params = new URLSearchParams({ format });
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    if (selectedPlace && selectedPlace !== "ALL") params.set("place", selectedPlace);
    window.open(`/api/admin/reports?${params.toString()}`, "_blank");
  };

  const handlePrintReport = () => {
    if (typeof document === "undefined") return;
    document.body.classList.add("printing-report");
    const cleanup = () => {
      document.body.classList.remove("printing-report");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
    setTimeout(cleanup, 1000);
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
    posSummary = {},
    posProductBreakdown = [],
    paymentMethods = {},
    statusBreakdown = {},
    placeDistribution = [],
    placeSlotMatrix = [],
    availablePlaces = [],
    activePlaceFilter = null,
    bookings = [],
    walkIns = [],
    expenses = [],
    refunds = [],
    addonOrders = [],
  } = data || {};

  const sortedPlaces = useMemo(() => {
    return [...placeDistribution].sort(
      (a: any, b: any) => (b[placeSort] || 0) - (a[placeSort] || 0)
    );
  }, [placeDistribution, placeSort]);

  const pendingBalanceBookingsCount = useMemo(() => {
    return bookings.filter(
      (b: any) => b.balanceAmount > 0 && b.status !== "CANCELLED"
    ).length;
  }, [bookings]);

  const filteredBookings = useMemo(() => {
    return bookings.filter((b: any) => {
      if (
        tableFilter === "FAMILY" &&
        (b.type !== "FAMILY" || b.status === "CANCELLED" || b.status === "NO_SHOW")
      ) {
        return false;
      }
      if (
        tableFilter === "PUBLIC" &&
        (b.type !== "PUBLIC" || b.status === "CANCELLED" || b.status === "NO_SHOW")
      ) {
        return false;
      }
      if (
        tableFilter === "PENDING_BALANCE" &&
        (b.balanceAmount <= 0 || b.status === "CANCELLED")
      ) {
        return false;
      }
      if (tableFilter === "NO_SHOW" && b.status !== "NO_SHOW") return false;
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

  const BOOKINGS_PAGE_SIZE = 25;
  const totalBookingsPages = Math.max(1, Math.ceil(filteredBookings.length / BOOKINGS_PAGE_SIZE));
  const paginatedBookings = useMemo(() => {
    const startIdx = (bookingsPage - 1) * BOOKINGS_PAGE_SIZE;
    return filteredBookings.slice(startIdx, startIdx + BOOKINGS_PAGE_SIZE);
  }, [filteredBookings, bookingsPage]);

  useEffect(() => {
    setBookingsPage(1);
  }, [tableFilter, searchQuery, startDate, endDate, selectedPlace]);

  const filteredAddonOrders = useMemo(() => {
    return addonOrders.filter((a: any) => {
      if (posCategoryFilter !== "ALL" && String(a.category || "").toUpperCase() !== posCategoryFilter) {
        return false;
      }
      if (posSearchQuery.trim()) {
        const q = posSearchQuery.toLowerCase();
        const matchName = a.itemName?.toLowerCase().includes(q);
        const matchLocker = a.lockerNumber?.toLowerCase().includes(q);
        const matchRef =
          a.bookingId?.toLowerCase().includes(q) ||
          a.walkIn?.customerName?.toLowerCase().includes(q) ||
          a.booking?.customerName?.toLowerCase().includes(q) ||
          a.memberCheckIn?.memberPassId?.toLowerCase().includes(q);
        if (!matchName && !matchLocker && !matchRef) return false;
      }
      return true;
    });
  }, [addonOrders, posCategoryFilter, posSearchQuery]);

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

  const chartScale = useMemo(() => {
    const peakVal = Math.max(
      1,
      maxDayRevenue,
      ...dailyTrends.map((d: any) => Math.max(d.revenue || 0, d.expenses || 0))
    );
    const unit = 10 ** Math.floor(Math.log10(peakVal || 1));
    return Math.ceil(peakVal / unit) * unit || 1;
  }, [dailyTrends, maxDayRevenue]);

  const shiftHeaders = useMemo(() => {
    const toH = (h: number) => formatSlotTime(`${String(h).padStart(2, "0")}:00`);
    const openH = operatingHours.openHour ?? 9;
    const pubEndH = operatingHours.publicEndHour ?? 16;
    const closeH = operatingHours.closeHour ?? 23;
    return {
      morning: `Morning (${toH(openH)} – 12:00 PM)`,
      afternoon: `Afternoon (12:00 PM – ${toH(pubEndH)})`,
      evening: `Evening (${toH(pubEndH)} – ${toH(closeH)})`,
    };
  }, [operatingHours]);

  const dateRangeLabel = useMemo(() => {
    if (startDate && endDate) {
      if (startDate === endDate) return formatShortDate(startDate);
      return `${formatShortDate(startDate)} – ${formatShortDate(endDate)}`;
    }
    if (startDate) return `From ${formatShortDate(startDate)}`;
    if (endDate) return `Until ${formatShortDate(endDate)}`;
    return "All recorded dates";
  }, [startDate, endDate]);

  const formatSlotChip = (slot: any, isBusiest: boolean, accent: "blue" | "teal") => {
    const fillRatio =
      slot.swimmers > 0
        ? Math.min(100, Math.max(6, Math.round((slot.swimmers / maxSlotSwimmers) * 100)))
        : 0;
    const sources = [
      `${slot.bookingsCount} booked`,
      slot.walkInCount > 0 ? `${slot.walkInCount} walk-in` : null,
      slot.memberCount > 0 ? `${slot.memberCount} member` : null,
    ]
      .filter(Boolean)
      .join(", ");

    return (
      <div
        key={slot.slot}
        className={`p-3.5 rounded-xl border transition ${isBusiest
            ? "bg-sky-50/70 border-[#245bcb]/40"
            : "bg-white border-[#dfe6ed] hover:border-slate-300"
          }`}
      >
        <div className="flex justify-between items-center gap-2 mb-1">
          <span className="font-semibold text-xs text-[#182638] tabular-nums">
            {slot.label}
          </span>
          <span className="text-xs font-medium text-[#55657a] tabular-nums">
            {slot.utilizationPct}% full
          </span>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-base font-bold tracking-tight text-[#182638] tabular-nums">
            {slot.swimmers}{" "}
            <span className="text-xs font-medium text-[#55657a]">swimmers</span>
          </div>
          {isBusiest && (
            <span className="text-xs font-semibold text-[#245bcb]">Peak slot</span>
          )}
        </div>
        <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden my-2.5">
          <div
            className={`h-full rounded-full ${isBusiest
                ? "bg-[#245bcb]"
                : slot.swimmers > 0
                  ? accent === "teal"
                    ? "bg-teal-600"
                    : "bg-[#3b6ad8]"
                  : "bg-transparent"
              }`}
            style={{ width: `${fillRatio}%` }}
          />
        </div>
        <div className="text-xs text-[#55657a] flex justify-between items-center gap-2">
          <span className="truncate">{sources}</span>
          <span className="font-semibold text-[#182638] tabular-nums shrink-0">
            {rupees(slot.revenue)}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div
      id="printable-report"
      className="admin-page space-y-5 text-[#182638]"
    >
      {reportError && (
        <div className="px-4 py-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{reportError}</span>
          </div>
          <button
            type="button"
            onClick={fetchReport}
            className="px-3.5 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
          >
            Retry
          </button>
        </div>
      )}

      {/* Page Heading matching Dashboard */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-[#55657a]">
            <Calendar className="w-4 h-4" />
            <span>{dateRangeLabel}</span>
            {activePlaceFilter ? <span>in {activePlaceFilter}</span> : null}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#182638] leading-tight">
            Reports &amp; analytics
          </h1>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {canExportCsv && (
            <>
              <button
                type="button"
                onClick={() => handleDownloadCsv("csv")}
                className="admin-btn-secondary"
              >
                <Download className="w-4 h-4 text-[#55657a]" />
                <span>Bookings CSV</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadCsv("payments-csv")}
                className="admin-btn-secondary"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                <span>Payments CSV</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadCsv("addons-csv")}
                className="admin-btn-secondary"
              >
                <ShoppingBag className="w-4 h-4 text-[#245bcb]" />
                <span>POS Sales CSV</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handlePrintReport}
            className="admin-btn-primary"
          >
            <Printer className="w-4 h-4" />
            <span>Print report</span>
          </button>
        </div>
      </header>

      {/* Filter & Section Controls */}
      <div className="admin-card overflow-hidden">
        <div className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="admin-tabs w-full lg:w-auto">
            {[
              { id: "today", label: "Today" },
              { id: "yesterday", label: "Yesterday" },
              { id: "7d", label: "7 days" },
              { id: "30d", label: "30 days" },
              { id: "this-month", label: "This month" },
              { id: "all", label: "All time" },
            ].map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                data-active={activeDatePreset === preset.id ? "true" : "false"}
                className="admin-tab"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 bg-slate-50 px-3 py-1.5 sm:py-0 sm:h-9 rounded-[10px] border border-[#dfe6ed] text-xs w-full sm:w-auto">
              <Calendar className="w-3.5 h-3.5 text-[#55657a] shrink-0" />
              <input
                type="date"
                aria-label="Start date"
                value={startDate}
                onChange={(e) => {
                  setActiveDatePreset("custom");
                  setStartDate(e.target.value);
                }}
                className="bg-transparent font-medium tabular-nums text-[#182638] focus:outline-none min-w-[110px] flex-1 sm:flex-none sm:w-[120px]"
              />
              <span className="text-[#55657a]">to</span>
              <input
                type="date"
                aria-label="End date"
                value={endDate}
                onChange={(e) => {
                  setActiveDatePreset("custom");
                  setEndDate(e.target.value);
                }}
                className="bg-transparent font-medium tabular-nums text-[#182638] focus:outline-none min-w-[110px] flex-1 sm:flex-none sm:w-[120px]"
              />
            </div>

            <div className="flex items-center gap-1.5 bg-slate-50 px-3 h-9 rounded-[10px] border border-[#dfe6ed] text-xs">
              <MapPin className="w-3.5 h-3.5 text-[#245bcb] shrink-0" />
              <select
                aria-label="Filter by town"
                value={selectedPlace}
                onChange={(e) => setSelectedPlace(e.target.value)}
                className="bg-transparent font-semibold text-[#182638] focus:outline-none"
              >
                <option value="ALL">All towns</option>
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
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-[10px] border border-[#dfe6ed] bg-white text-[#55657a] hover:text-[#182638] hover:border-[#8ca7c6] text-xs font-semibold transition"
              title="Refresh analytics"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[#245bcb]" : ""}`}
              />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            {activePlaceFilter && (
              <button
                type="button"
                onClick={() => setSelectedPlace("ALL")}
                className="inline-flex items-center gap-1.5 px-2.5 h-9 rounded-[10px] bg-sky-50 border border-sky-200 text-[#245bcb] text-xs font-semibold"
              >
                <span>{activePlaceFilter}</span>
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Section Switcher Bar */}
        <div className="px-4 sm:px-5 py-2.5 border-t border-white/70 bg-white/45 flex items-center gap-1.5 overflow-x-auto text-xs">
          {(
            [
              { id: "Overview", label: "Overview" },
              { id: "Bookings", label: `Bookings (${bookings.length})` },
              { id: "Walk-ins", label: `Walk-ins (${summary.walkInsCount ?? walkIns.length})` },
              { id: "POS Sales", label: `POS Sales (${summary.addonOrdersCount ?? addonOrders.length})` },
              { id: "Expenses", label: `Expenses (${summary.expensesCount ?? expenses.length})` },
              { id: "Refunds", label: `Refunds (${refunds.length})` },
            ] as { id: ReportSection; label: string }[]
          ).map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => setReportSection(sec.id)}
              className={`px-3 py-1.5 rounded-lg font-semibold whitespace-nowrap tabular-nums transition ${reportSection === sec.id
                  ? "bg-[#245bcb] text-white"
                  : "text-[#55657a] hover:text-[#182638] hover:bg-white border border-transparent hover:border-[#dfe6ed]"
                }`}
            >
              {sec.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="admin-card p-12 text-center flex flex-col items-center justify-center gap-3 text-xs font-semibold text-[#55657a]">
          <div className="w-7 h-7 border-2 border-[#245bcb] border-t-transparent rounded-full animate-spin" />
          <span>Loading report summary...</span>
        </div>
      ) : (
        <>
          {/* KPI Summary Strip matching Dashboard Liquid Glass cards */}
          <section
            aria-label="Report summary metrics"
            className="grid grid-cols-2 lg:grid-cols-4 gap-3.5"
          >
            {/* Card 1: Net Revenue */}
            <div className="admin-kpi">
              <div className="flex items-center justify-between gap-2">
                <span className="admin-kpi-icon mint">
                  <Coins size={17} />
                </span>
                {!activePlaceFilter && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-xs font-semibold tabular-nums ${(summary.netProfit ?? 0) >= 0
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-rose-50 text-rose-700"
                      }`}
                  >
                    {summary.profitMarginPct || 0}% margin
                  </span>
                )}
              </div>
              <p className="mt-3.5 text-sm font-semibold text-[#55657a]">
                {activePlaceFilter ? `${activePlaceFilter} net revenue` : "Net revenue"}
              </p>
              <strong className="mt-0.5 text-2xl font-bold tracking-tight leading-tight text-[#182638] tabular-nums">
                {rupees(activePlaceFilter ? summary.netRevenue : summary.netProfit)}
              </strong>
              <small className="mt-auto pt-3 text-xs text-[#55657a] tabular-nums">
                {!activePlaceFilter
                  ? `Gross ${rupees(summary.totalRevenue)} − Refunds ${rupees(summary.refundsApprovedTotal)}${(summary.depositsRefundedTotal || 0) > 0 ? ` − Deposits ${rupees(summary.depositsRefundedTotal)}` : ""} − Expenses ${rupees(summary.totalExpenses)}`
                  : `Gross ${rupees(summary.totalRevenue)} − Refunds ${rupees(summary.refundsApprovedTotal)}${(summary.depositsRefundedTotal || 0) > 0 ? ` − Deposits ${rupees(summary.depositsRefundedTotal)}` : ""}`}
              </small>
            </div>

            {/* Card 2: Total Swimmers */}
            <div className="admin-kpi">
              <div className="flex items-center justify-between gap-2">
                <span className="admin-kpi-icon blue">
                  <Users size={17} />
                </span>
              </div>
              <p className="mt-3.5 text-sm font-semibold text-[#55657a]">
                Total swimmers
              </p>
              <strong className="mt-0.5 text-2xl font-bold tracking-tight leading-tight text-[#182638] tabular-nums">
                {(summary.totalSwimmers || 0).toLocaleString("en-IN")}
              </strong>
              <small className="mt-auto pt-3 text-xs text-[#55657a] tabular-nums">
                Family {summary.familySwimmers || 0}, public {summary.publicSwimmers || 0}, walk-in{" "}
                {summary.walkInSwimmers || 0}
                {(summary.memberSwimmers || 0) > 0
                  ? `, member ${summary.memberSwimmers}`
                  : ""}
              </small>
            </div>

            {/* Card 3: Booked Sessions */}
            <div className="admin-kpi">
              <div className="flex items-center justify-between gap-2">
                <span className="admin-kpi-icon violet">
                  <BarChart3 size={17} />
                </span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-xs font-semibold tabular-nums">
                  {summary.collectionEfficiency || 100}% collected
                </span>
              </div>
              <p className="mt-3.5 text-sm font-semibold text-[#55657a]">
                Booked sessions
              </p>
              <strong className="mt-0.5 text-2xl font-bold tracking-tight leading-tight text-[#182638] tabular-nums">
                {(
                  (summary.familyBookingsCount || 0) + (summary.publicBookingsCount || 0)
                ).toLocaleString("en-IN")}
              </strong>
              <small className="mt-auto pt-3 text-xs text-[#55657a] tabular-nums">
                Avg {rupees(summary.avgBookingValue)} per booking, {rupees(summary.avgSwimmerValue)} per guest
              </small>
            </div>

            {/* Card 4: Pending Balances */}
            <div className="admin-kpi">
              <div className="flex items-center justify-between gap-2">
                <span className="admin-kpi-icon apricot">
                  <Wallet size={17} />
                </span>
                <span className="text-xs font-semibold text-[#55657a] tabular-nums">
                  {statusBreakdown.cancellationRate || 0}% cancelled
                </span>
              </div>
              <p className="mt-3.5 text-sm font-semibold text-[#55657a]">
                Pending balances
              </p>
              <strong
                className={`mt-0.5 text-2xl font-bold tracking-tight leading-tight tabular-nums ${(summary.outstandingBalanceTotal || 0) > 0
                    ? "text-amber-700"
                    : "text-[#182638]"
                  }`}
              >
                {rupees(summary.outstandingBalanceTotal)}
              </strong>
              <small className="mt-auto pt-3 text-xs text-[#55657a] tabular-nums truncate">
                Top town: {summary.topPlace?.place || "None"} ({summary.uniquePlacesCount || 0} towns)
              </small>
            </div>
          </section>

          {/* Interactive Analytics Panel */}
          {reportSection === "Overview" && (
            <div className="admin-card overflow-hidden">
              <div className="px-4 sm:px-5 border-b border-white/70 bg-white/45 flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-5 overflow-x-auto text-sm">
                  {[
                    { id: "timeline", label: "Revenue & P&L", icon: TrendingUp },
                    { id: "peak-hours", label: "Slots & duration", icon: Clock },
                    { id: "places", label: "Towns & shifts", icon: MapPin },
                    { id: "day-of-week", label: "Day of week", icon: BarChart3 },
                    { id: "mix", label: "Channels & expenses", icon: PieChart },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const isActive = activeAnalyticsTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveAnalyticsTab(tab.id as ActiveTab)}
                        className={`py-3.5 font-semibold border-b-2 whitespace-nowrap inline-flex items-center gap-1.5 transition ${isActive
                            ? "border-[#245bcb] text-[#182638]"
                            : "border-transparent text-[#55657a] hover:text-[#182638]"
                          }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {busiestHour && busiestHour.swimmers > 0 && (
                  <span className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-[#245bcb] text-xs font-semibold tabular-nums">
                    <Clock className="w-3.5 h-3.5" />
                    <span>
                      Peak slot: {busiestHour.label} ({busiestHour.swimmers} swimmers)
                    </span>
                  </span>
                )}
              </div>

              {/* TAB 1: REVENUE & P&L TIMELINE */}
              {activeAnalyticsTab === "timeline" && (
                <div className="p-5 sm:p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                    <div>
                      <h2 className="text-base font-bold tracking-tight text-[#182638]">
                        Daily revenue &amp; expenses
                      </h2>
                      <p className="text-xs text-[#55657a]">
                        Select or hover any day bar to inspect gateway, UPI, cash collections, and net profit.
                      </p>
                    </div>
                  </div>

                  {dailyTrends.length === 0 ? (
                    <div className="py-12 text-center bg-[#f7f9fc] rounded-xl text-[#55657a] text-sm">
                      No revenue or transactions recorded in this date range.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="overflow-x-auto pb-1">
                        <div
                          style={{ minWidth: `${Math.max(560, dailyTrends.length * 46)}px` }}
                          className="space-y-2"
                        >
                          <div className="flex gap-2.5 h-52">
                            <div
                              aria-hidden="true"
                              className="w-14 shrink-0 flex flex-col justify-between text-xs font-medium text-[#55657a] tabular-nums pr-1 py-0.5 text-right"
                            >
                              {[chartScale, Math.round(chartScale / 2), 0].map((v) => (
                                <span key={v}>{rupees(v)}</span>
                              ))}
                            </div>
                            <div
                              className="flex-1 grid gap-1.5 items-stretch border-y border-dashed border-[#dce3ec]"
                              style={{
                                gridTemplateColumns: `repeat(${dailyTrends.length}, minmax(0, 1fr))`,
                                background:
                                  "linear-gradient(transparent calc(50% - 0.5px), #e6ebf0 50%, transparent calc(50% + 0.5px))",
                              }}
                            >
                              {dailyTrends.map((d: any) => {
                                const isSelected = selectedDay?.date === d.date;
                                const rev = d.revenue || 0;
                                const exp = d.expenses || 0;
                                const onlinePct = (d.onlineRevenue / chartScale) * 100;
                                const upiPct = (d.upiRevenue / chartScale) * 100;
                                const cashPct = (d.cashRevenue / chartScale) * 100;
                                const expPct = exp > 0 ? Math.max(2, (exp / chartScale) * 100) : 0;

                                return (
                                  <button
                                    key={d.date}
                                    type="button"
                                    aria-pressed={isSelected}
                                    aria-label={`${d.label}, revenue ${rupees(rev)}, expenses ${rupees(exp)}`}
                                    onMouseEnter={() => setSelectedDay(d)}
                                    onFocus={() => setSelectedDay(d)}
                                    onClick={() => setSelectedDay(d)}
                                    className={`flex items-end justify-center gap-1 px-[10%] transition-colors focus:outline-none ${isSelected ? "bg-[#ebf1fb]" : "hover:bg-[#f4f7fc]"
                                      }`}
                                  >
                                    {rev > 0 ? (
                                      <div className="w-full max-w-[28px] h-full flex flex-col justify-end overflow-hidden">
                                        {cashPct > 0 && (
                                          <span
                                            className="block w-full bg-indigo-500 rounded-t-[4px]"
                                            style={{ height: `${cashPct}%` }}
                                          />
                                        )}
                                        {upiPct > 0 && (
                                          <span
                                            className={`block w-full bg-[#60cdb1] ${cashPct === 0 ? "rounded-t-[4px]" : ""
                                              }`}
                                            style={{ height: `${upiPct}%` }}
                                          />
                                        )}
                                        {onlinePct > 0 && (
                                          <span
                                            className={`block w-full bg-[#3b6ad8] ${cashPct === 0 && upiPct === 0 ? "rounded-t-[4px]" : ""
                                              }`}
                                            style={{ height: `${onlinePct}%` }}
                                          />
                                        )}
                                      </div>
                                    ) : (
                                      <span className="block w-full max-w-[28px] h-[2px] bg-slate-200" />
                                    )}
                                    {expPct > 0 && (
                                      <span
                                        className="block w-2 bg-rose-500 rounded-t-[3px]"
                                        style={{ height: `${expPct}%` }}
                                      />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Date axis aligned under bars */}
                          <div className="flex gap-2.5">
                            <div className="w-14 shrink-0" aria-hidden="true" />
                            <div
                              className="flex-1 grid gap-1.5 text-center text-xs font-medium text-[#55657a] tabular-nums"
                              style={{
                                gridTemplateColumns: `repeat(${dailyTrends.length}, minmax(0, 1fr))`,
                              }}
                            >
                              {dailyTrends.map((d: any) => (
                                <span
                                  key={d.date}
                                  className={`truncate ${selectedDay?.date === d.date
                                      ? "font-bold text-[#245bcb]"
                                      : ""
                                    }`}
                                >
                                  {d.dayName} {d.date.slice(8)}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Clean Legend & Selected Day Summary matching RevenueChart */}
                      <div className="pt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#55657a] border-t border-slate-100 tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <i className="w-2.5 h-2.5 rounded-[3px] bg-[#3b6ad8]" />
                          Gateway
                          {selectedDay ? ` ${rupees(selectedDay.onlineRevenue)}` : ""}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <i className="w-2.5 h-2.5 rounded-[3px] bg-[#60cdb1]" />
                          UPI
                          {selectedDay ? ` ${rupees(selectedDay.upiRevenue)}` : ""}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <i className="w-2.5 h-2.5 rounded-[3px] bg-indigo-500" />
                          Cash
                          {selectedDay ? ` ${rupees(selectedDay.cashRevenue)}` : ""}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <i className="w-2.5 h-2.5 rounded-[3px] bg-rose-500" />
                          Expenses
                          {selectedDay ? ` ${rupees(selectedDay.expenses)}` : ""}
                        </span>
                        {selectedDay && (
                          <span className="ml-auto font-semibold text-[#182638]">
                            {selectedDay.label} ({selectedDay.dayName}):{" "}
                            {rupees(selectedDay.revenue)} collected, {selectedDay.swimmersCount}{" "}
                            swimmers, net {rupees(selectedDay.netProfit)}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
                        <div className="p-3.5 rounded-xl bg-[#f7f9fc] border border-[#dfe6ed]">
                          <span className="text-[#55657a] block">Peak revenue day</span>
                          <strong className="text-[#182638] text-sm font-bold block mt-0.5 tabular-nums">
                            {peakDay
                              ? `${peakDay.label} (${rupees(peakDay.revenue)})`
                              : "No data"}
                          </strong>
                        </div>
                        <div className="p-3.5 rounded-xl bg-[#f7f9fc] border border-[#dfe6ed]">
                          <span className="text-[#55657a] block">Average daily revenue</span>
                          <strong className="text-[#182638] text-sm font-bold block mt-0.5 tabular-nums">
                            {dailyTrends.length > 0
                              ? `${rupees(Math.round((summary.totalRevenue || 0) / dailyTrends.length))} per day`
                              : "₹0 per day"}
                          </strong>
                        </div>
                        <div className="p-3.5 rounded-xl bg-[#f7f9fc] border border-[#dfe6ed]">
                          <span className="text-[#55657a] block">Average daily swimmers</span>
                          <strong className="text-[#182638] text-sm font-bold block mt-0.5 tabular-nums">
                            {dailyTrends.length > 0
                              ? `${Math.round((summary.totalSwimmers || 0) / dailyTrends.length)} per day`
                              : "0 per day"}
                          </strong>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: SLOTS & DURATION */}
              {activeAnalyticsTab === "peak-hours" && (
                <div className="p-5 sm:p-6 space-y-5">
                  <div>
                    <h2 className="text-base font-bold tracking-tight text-[#182638]">
                      Hourly slot occupancy &amp; durations
                    </h2>
                    <p className="text-xs text-[#55657a]">
                      Counts every hour covered by multi-hour bookings, walk-ins, and member pass visits.
                    </p>
                  </div>

                  {morningSlots.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="text-sm font-semibold text-[#182638] tabular-nums">
                        Morning public ({formatSlotTime(morningSlots[0].slot)} –{" "}
                        {formatSlotTime(
                          `${String(parseInt(morningSlots[morningSlots.length - 1].slot.split(":")[0], 10) + 1).padStart(2, "0")}:00`
                        )}
                        )
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {morningSlots.map((slot: any) =>
                          formatSlotChip(
                            slot,
                            busiestHour?.slot === slot.slot && slot.swimmers > 0,
                            "blue"
                          )
                        )}
                      </div>
                    </div>
                  )}

                  {afternoonSlots.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="text-sm font-semibold text-[#182638] tabular-nums">
                        Afternoon public ({formatSlotTime(afternoonSlots[0].slot)} –{" "}
                        {formatSlotTime(`${String(operatingHours.publicEndHour).padStart(2, "0")}:00`)}
                        )
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                        {afternoonSlots.map((slot: any) =>
                          formatSlotChip(
                            slot,
                            busiestHour?.slot === slot.slot && slot.swimmers > 0,
                            "blue"
                          )
                        )}
                      </div>
                    </div>
                  )}

                  {eveningSlots.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="text-sm font-semibold text-[#182638] tabular-nums">
                        Evening private (
                        {formatSlotTime(`${String(operatingHours.publicEndHour).padStart(2, "0")}:00`)} –{" "}
                        {formatSlotTime(`${String(operatingHours.closeHour).padStart(2, "0")}:00`)})
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                        {eveningSlots.map((slot: any) =>
                          formatSlotChip(
                            slot,
                            busiestHour?.slot === slot.slot && slot.swimmers > 0,
                            "teal"
                          )
                        )}
                      </div>
                    </div>
                  )}

                  {durationBuckets.length > 0 && (
                    <div className="pt-4 border-t border-slate-200 space-y-2.5">
                      <h3 className="text-sm font-bold text-[#182638]">Session duration breakdown</h3>
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                        {durationBuckets.map((d: any) => (
                          <div
                            key={d.hours}
                            className="p-3.5 rounded-xl bg-[#f7f9fc] border border-[#dfe6ed]"
                          >
                            <span className="font-semibold text-[#182638] block">
                              {d.durationLabel}
                            </span>
                            <span className="text-base font-bold text-[#182638] block mt-0.5 tabular-nums">
                              {rupees(d.revenue)}
                            </span>
                            <span className="text-xs text-[#55657a] tabular-nums">
                              {d.count} sessions ({d.bookingsCount} booked, {d.walkInCount} walk-in),{" "}
                              {d.swimmers} guests
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: TOWNS & SHIFT MATRIX */}
              {activeAnalyticsTab === "places" && (
                <div className="p-5 sm:p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                    <div>
                      <h2 className="text-base font-bold tracking-tight text-[#182638]">
                        Town catchment &amp; preferred shifts
                      </h2>
                      <p className="text-xs text-[#55657a]">
                        Click any town row to filter the entire report by that town.
                      </p>
                    </div>

                    <div className="flex items-center gap-1 bg-[#eff2f6] p-1 rounded-[10px] text-xs">
                      {(
                        [
                          { id: "revenue", label: "By revenue" },
                          { id: "bookingsCount", label: "By bookings" },
                          { id: "swimmersCount", label: "By swimmers" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPlaceSort(opt.id)}
                          className={`px-2.5 py-1 rounded-[7px] font-semibold transition ${placeSort === opt.id
                              ? "bg-white text-[#245bcb] shadow-sm"
                              : "text-[#55657a] hover:text-[#182638]"
                            }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Summary Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-[#f7f9fc] border border-[#dfe6ed]">
                      <span className="text-[#55657a] block">Primary town</span>
                      <span className="text-base font-bold text-[#182638] block mt-0.5">
                        {summary.topPlace?.place || "None"}
                      </span>
                      <span className="text-xs text-[#55657a] tabular-nums">
                        {summary.topPlace?.bookingsCount || 0} bookings (
                        {rupees(summary.topPlace?.revenue)})
                      </span>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#f7f9fc] border border-[#dfe6ed]">
                      <span className="text-[#55657a] block">Towns reached</span>
                      <span className="text-base font-bold text-[#182638] block mt-0.5 tabular-nums">
                        {summary.uniquePlacesCount || 0}
                      </span>
                      <span className="text-xs text-[#55657a] tabular-nums">
                        {summary.unspecifiedBookingsCount > 0
                          ? `${summary.unspecifiedBookingsCount} unspecified`
                          : "All bookings tagged with town"}
                      </span>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#f7f9fc] border border-[#dfe6ed]">
                      <span className="text-[#55657a] block">Top town share</span>
                      <span className="text-base font-bold text-[#245bcb] block mt-0.5 tabular-nums">
                        {summary.topPlace?.percentage || 0}%
                      </span>
                      <span className="text-xs text-[#55657a]">
                        Preferred shift: {summary.topPlace?.preferredShift || "None"}
                        {summary.topPlace?.topSlot ? ` at ${summary.topPlace.topSlot}` : ""}
                      </span>
                    </div>
                  </div>

                  {sortedPlaces.length === 0 ? (
                    <div className="py-10 text-center text-[#55657a] text-xs">
                      No customer location data recorded for this date range.
                    </div>
                  ) : (
                    <>
                      {placeSlotMatrix.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-sm font-bold text-[#182638]">
                            Town &amp; shift matrix (top 8 towns)
                          </h3>
                          <div className="overflow-x-auto border border-[#dfe6ed] rounded-xl">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
                                <tr>
                                  <th className="px-3.5 py-2.5">Town</th>
                                  <th className="px-3.5 py-2.5 text-center">{shiftHeaders.morning}</th>
                                  <th className="px-3.5 py-2.5 text-center">{shiftHeaders.afternoon}</th>
                                  <th className="px-3.5 py-2.5 text-center">{shiftHeaders.evening}</th>
                                  <th className="px-3.5 py-2.5">Peak slot</th>
                                  <th className="px-3.5 py-2.5">Primary shift</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {placeSlotMatrix.map((row: any) => (
                                  <tr key={row.place} className="hover:bg-slate-50/70">
                                    <td className="px-3.5 py-2.5 font-semibold text-[#182638]">
                                      {row.place}
                                    </td>
                                    <td className="px-3.5 py-2.5 text-center tabular-nums">
                                      <span
                                        className={`inline-block min-w-[28px] px-1.5 py-0.5 rounded ${row.morningCount > 0
                                            ? "bg-sky-50 text-[#245bcb] font-semibold"
                                            : "text-slate-300"
                                          }`}
                                      >
                                        {row.morningCount}
                                      </span>
                                    </td>
                                    <td className="px-3.5 py-2.5 text-center tabular-nums">
                                      <span
                                        className={`inline-block min-w-[28px] px-1.5 py-0.5 rounded ${row.afternoonCount > 0
                                            ? "bg-amber-50 text-amber-800 font-semibold"
                                            : "text-slate-300"
                                          }`}
                                      >
                                        {row.afternoonCount}
                                      </span>
                                    </td>
                                    <td className="px-3.5 py-2.5 text-center tabular-nums">
                                      <span
                                        className={`inline-block min-w-[28px] px-1.5 py-0.5 rounded ${row.eveningCount > 0
                                            ? "bg-indigo-50 text-indigo-800 font-semibold"
                                            : "text-slate-300"
                                          }`}
                                      >
                                        {row.eveningCount}
                                      </span>
                                    </td>
                                    <td className="px-3.5 py-2.5 tabular-nums text-[#182638]">
                                      {row.topSlot}
                                    </td>
                                    <td className="px-3.5 py-2.5 text-[#55657a]">
                                      {row.preferredShift}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      <div className="overflow-x-auto border border-[#dfe6ed] rounded-xl">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
                            <tr>
                              <th className="px-3.5 py-2.5">Town</th>
                              <th className="px-3.5 py-2.5">Bookings</th>
                              <th className="px-3.5 py-2.5">Swimmers</th>
                              <th className="px-3.5 py-2.5">Customers</th>
                              <th className="px-3.5 py-2.5">Collected</th>
                              <th className="px-3.5 py-2.5">Avg booking</th>
                              <th className="px-3.5 py-2.5">Cancel rate</th>
                              <th className="px-3.5 py-2.5 text-right">Share</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {sortedPlaces.map((item: any) => {
                              const isSelectedTown = selectedPlace === item.place;
                              return (
                                <tr
                                  key={item.place}
                                  onClick={() =>
                                    setSelectedPlace((prev) =>
                                      prev === item.place ? "ALL" : item.place
                                    )
                                  }
                                  className={`cursor-pointer transition-colors ${isSelectedTown
                                      ? "bg-sky-50 border-l-2 border-[#245bcb]"
                                      : "hover:bg-slate-50/70"
                                    }`}
                                  title="Click to filter report by this town"
                                >
                                  <td className="px-3.5 py-2.5 font-semibold text-[#182638]">
                                    {item.place}
                                  </td>
                                  <td className="px-3.5 py-2.5 tabular-nums">
                                    <strong>{item.bookingsCount}</strong>{" "}
                                    <span className="text-[#55657a]">
                                      ({item.familyCount} family, {item.publicCount} public)
                                    </span>
                                  </td>
                                  <td className="px-3.5 py-2.5 tabular-nums">
                                    {item.swimmersCount}{" "}
                                    <span className="text-[#55657a]">
                                      (avg {item.avgGroupSize})
                                    </span>
                                  </td>
                                  <td className="px-3.5 py-2.5 tabular-nums">
                                    {item.uniqueCustomers} unique
                                    {item.repeatCustomers > 0 && (
                                      <span className="text-emerald-700 font-semibold ml-1.5">
                                        ({item.repeatCustomers} repeat)
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3.5 py-2.5 font-bold text-emerald-700 tabular-nums">
                                    {rupees(item.revenue)}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-[#182638] tabular-nums">
                                    {rupees(item.avgBookingValue)}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-[#55657a] tabular-nums">
                                    {item.cancellationRate}%
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums">
                                    {item.percentage}%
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

              {/* TAB 4: DAY OF WEEK */}
              {activeAnalyticsTab === "day-of-week" && (
                <div className="p-5 sm:p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                    <div>
                      <h2 className="text-base font-bold tracking-tight text-[#182638]">
                        Weekday vs weekend volume
                      </h2>
                      <p className="text-xs text-[#55657a]">
                        Staff scheduling and filtration planning across days of the week.
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-xs bg-[#f7f9fc] border border-[#dfe6ed] px-3.5 py-2 rounded-xl tabular-nums">
                      <span>
                        Weekend:{" "}
                        <strong className="text-[#182638]">{rupees(weekendRevenue)}</strong>
                      </span>
                      <span className="text-slate-300">·</span>
                      <span>
                        Weekdays:{" "}
                        <strong className="text-[#182638]">{rupees(weekdayRevenue)}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                    {dayOfWeekTrends.map((d: any) => {
                      const pct =
                        d.revenue > 0
                          ? Math.max(6, Math.round((d.revenue / maxDayOfWeekRevenue) * 100))
                          : 0;
                      return (
                        <div
                          key={d.dayName}
                          className={`p-3.5 rounded-xl border space-y-2 ${d.isWeekend
                              ? "bg-sky-50/40 border-sky-200"
                              : "bg-[#f7f9fc] border-[#dfe6ed]"
                            }`}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-[#182638]">{d.shortName}</span>
                            {d.isWeekend && (
                              <span className="font-semibold text-[#245bcb]">Weekend</span>
                            )}
                          </div>
                          <div className="text-base font-bold text-[#182638] tabular-nums">
                            {rupees(d.revenue)}
                          </div>
                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${d.isWeekend ? "bg-[#245bcb]" : "bg-slate-600"
                                }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <div className="text-xs text-[#55657a] flex justify-between tabular-nums">
                            <span>{d.bookingsCount} bookings</span>
                            <span>{d.swimmersCount} guests</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 5: CHANNELS, MIX & EXPENSES P&L */}
              {activeAnalyticsTab === "mix" && (
                <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <div className="p-4 rounded-xl border border-[#dfe6ed] bg-[#f7f9fc] space-y-3 text-xs">
                    <h3 className="text-sm font-bold text-[#182638]">Payment channels</h3>
                    {[
                      {
                        label: "Online Gateway",
                        val: paymentMethods.gateway?.amount || 0,
                        pct: paymentMethods.gateway?.percentage || 0,
                        color: "bg-[#3b6ad8]",
                      },
                      {
                        label: "Counter UPI",
                        val: paymentMethods.upi?.amount || 0,
                        pct: paymentMethods.upi?.percentage || 0,
                        color: "bg-[#60cdb1]",
                      },
                      {
                        label: "Counter Cash",
                        val: paymentMethods.cash?.amount || 0,
                        pct: paymentMethods.cash?.percentage || 0,
                        color: "bg-indigo-500",
                      },
                    ].map((ch) => (
                      <div key={ch.label} className="space-y-1.5">
                        <div className="flex justify-between">
                          <span className="font-medium text-[#182638]">{ch.label}</span>
                          <span className="font-bold text-[#182638] tabular-nums">
                            {rupees(ch.val)} ({ch.pct}%)
                          </span>
                        </div>
                        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                          <div
                            className={`${ch.color} h-full rounded-full`}
                            style={{ width: `${ch.pct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="p-4 rounded-xl border border-[#dfe6ed] bg-[#f7f9fc] space-y-2.5 text-xs">
                    <h3 className="text-sm font-bold text-[#182638]">Income by stream</h3>
                    <div className="flex justify-between py-1.5 border-b border-slate-200/70">
                      <span className="text-[#55657a]">
                        Family exclusive ({sessionMix.family?.count || 0})
                      </span>
                      <strong className="tabular-nums text-[#182638]">
                        {rupees(sessionMix.family?.revenue)}
                      </strong>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-slate-200/70">
                      <span className="text-[#55657a]">
                        Online public ({sessionMix.public?.count || 0})
                      </span>
                      <strong className="tabular-nums text-[#182638]">
                        {rupees(sessionMix.public?.revenue)}
                      </strong>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-slate-200/70">
                      <span className="text-[#55657a]">
                        Walk-ins ({sessionMix.walkIn?.count || 0})
                      </span>
                      <strong className="tabular-nums text-[#182638]">
                        {rupees(sessionMix.walkIn?.revenue)}
                      </strong>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-slate-200/70">
                      <span className="text-[#55657a]">
                        Member passes ({sessionMix.membership?.passesSold || 0} sold)
                      </span>
                      <strong className="tabular-nums text-[#182638]">
                        {rupees(sessionMix.membership?.revenue)}
                      </strong>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-slate-200/70">
                      <span className="text-[#55657a]">
                        POS products &amp; rentals ({sessionMix.addons?.ordersCount || 0})
                      </span>
                      <strong className="tabular-nums text-[#182638]">
                        {rupees(sessionMix.addons?.addonFeeRevenue)}
                      </strong>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-slate-200/70 last:border-b-0">
                      <span className="text-[#55657a]">Overstay charges</span>
                      <strong className="tabular-nums text-[#182638]">
                        {rupees(sessionMix.addons?.overstayRevenue)}
                      </strong>
                    </div>
                    {(summary.depositsRefundedTotal || 0) > 0 && (
                      <div className="flex justify-between py-1.5 text-amber-700">
                        <span>Returned locker deposits</span>
                        <strong className="tabular-nums">
                          {rupees(-(summary.depositsRefundedTotal || 0))}
                        </strong>
                      </div>
                    )}
                  </div>

                  <div className="p-4 rounded-xl border border-[#dfe6ed] bg-[#f7f9fc] space-y-2.5 text-xs">
                    <div className="flex justify-between items-center">
                      <h3 className="text-sm font-bold text-[#182638]">Operating expenses</h3>
                      <span className="font-bold text-rose-700 tabular-nums">
                        {rupees(-(summary.totalExpenses || 0))}
                      </span>
                    </div>
                    {Object.keys(summary.expensesByCategory || {}).length === 0 ? (
                      <p className="text-[#55657a] py-4">No expenses logged in this period.</p>
                    ) : (
                      Object.entries(summary.expensesByCategory || {}).map(
                        ([cat, amt]: [string, any]) => (
                          <div
                            key={cat}
                            className="flex justify-between py-1.5 border-b border-slate-200/70 last:border-b-0"
                          >
                            <span className="text-[#55657a]">
                              {EXPENSE_CATEGORY_LABELS[cat] || cat}
                            </span>
                            <strong className="text-[#182638] tabular-nums">
                              {rupees(amt)}
                            </strong>
                          </div>
                        )
                      )
                    )}
                    <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-sm">
                      <span>Net profit</span>
                      <span
                        className={`tabular-nums ${(summary.netProfit ?? 0) >= 0 ? "text-emerald-700" : "text-rose-600"
                          }`}
                      >
                        {rupees(summary.netProfit)}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* POS SALES & COUNTER ADD-ONS SECTION */}
          {reportSection === "POS Sales" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="admin-card p-4">
                  <span className="text-[#55657a] font-semibold block">POS fee revenue</span>
                  <strong className="text-xl font-bold text-[#182638] block mt-1 tabular-nums">
                    {rupees(posSummary.feeRevenue)}
                  </strong>
                  <span className="text-[#55657a] block mt-1 tabular-nums">
                    Sales {rupees(posSummary.saleRevenue)} · Rentals {rupees(posSummary.rentalRevenue)}
                  </span>
                </div>
                <div className="admin-card p-4">
                  <span className="text-[#55657a] font-semibold block">Units sold / rented</span>
                  <strong className="text-xl font-bold text-[#182638] block mt-1 tabular-nums">
                    {(posSummary.totalUnitsSold || 0).toLocaleString("en-IN")}
                  </strong>
                  <span className="text-[#55657a] block mt-1 tabular-nums">
                    Across {posSummary.ordersCount || 0} order line(s)
                  </span>
                </div>
                <div className="admin-card p-4">
                  <span className="text-[#55657a] font-semibold block">Deposits collected</span>
                  <strong className="text-xl font-bold text-[#245bcb] block mt-1 tabular-nums">
                    {rupees(posSummary.depositsCollected)}
                  </strong>
                  <span className="text-[#55657a] block mt-1 tabular-nums">
                    Currently held: {rupees(posSummary.depositsHeld)}
                  </span>
                </div>
                <div className="admin-card p-4">
                  <span className="text-[#55657a] font-semibold block">Deposits returned</span>
                  <strong className="text-xl font-bold text-amber-700 block mt-1 tabular-nums">
                    {rupees(posSummary.depositsRefunded)}
                  </strong>
                  <span className="text-[#55657a] block mt-1 tabular-nums">
                    Forfeited: {rupees(posSummary.depositsForfeited)}
                  </span>
                </div>
              </div>

              {/* Item-wise Breakdown */}
              <div className="admin-card overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#182638]">
                      Product &amp; rental breakdown ({posProductBreakdown.length})
                    </h3>
                    <p className="text-xs text-[#55657a]">
                      Total units sold, fees collected, and deposit settlement per item.
                    </p>
                  </div>
                </div>

                {posProductBreakdown.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#55657a]">
                    No POS product or rental sales recorded in selected range.
                  </div>
                ) : (
                  <>
                    <div className="md:hidden divide-y divide-slate-100">
                      {posProductBreakdown.map((item: any) => (
                        <div key={`${item.itemName}-${item.category}`} className="p-4 space-y-2 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-bold text-[#182638] text-sm">{item.itemName}</div>
                              <span className="inline-block mt-1 px-2 py-0.5 rounded-md bg-slate-100 text-[#55657a] font-semibold">
                                {ADDON_CATEGORY_LABELS[item.category] || item.category}
                              </span>
                            </div>
                            <div className="text-right tabular-nums">
                              <div className="font-bold text-emerald-700 text-sm">
                                {rupees(item.feeRevenue)}
                              </div>
                              <div className="text-[#55657a]">{item.quantitySold} units</div>
                            </div>
                          </div>
                          <div className="flex flex-wrap justify-between gap-2 text-[#55657a] tabular-nums">
                            <span>Orders: {item.ordersCount}</span>
                            <span>
                              Deposits: {rupees(item.depositCollected)} (Held {rupees(item.depositHeld)} · Ret {rupees(item.depositRefunded)})
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left text-xs text-[#182638]">
                        <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
                          <tr>
                            <th className="px-4 py-2.5">Item name</th>
                            <th className="px-4 py-2.5">Category</th>
                            <th className="px-4 py-2.5">Orders</th>
                            <th className="px-4 py-2.5">Units sold</th>
                            <th className="px-4 py-2.5">Unit fee</th>
                            <th className="px-4 py-2.5">Fee revenue</th>
                            <th className="px-4 py-2.5">Deposits (Held / Returned)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {posProductBreakdown.map((item: any) => (
                            <tr key={`${item.itemName}-${item.category}`} className="hover:bg-slate-50/70">
                              <td className="px-4 py-2.5 font-semibold text-[#182638]">
                                {item.itemName}
                              </td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={`px-2 py-0.5 rounded-md font-semibold ${
                                    item.category === "SALE"
                                      ? "bg-emerald-50 text-emerald-700"
                                      : item.category === "DEPOSIT"
                                        ? "bg-amber-50 text-amber-800"
                                        : "bg-sky-50 text-[#245bcb]"
                                  }`}
                                >
                                  {ADDON_CATEGORY_LABELS[item.category] || item.category}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 tabular-nums">{item.ordersCount}</td>
                              <td className="px-4 py-2.5 font-bold tabular-nums">{item.quantitySold}</td>
                              <td className="px-4 py-2.5 tabular-nums text-[#55657a]">
                                {rupees(item.unitPrice)}
                              </td>
                              <td className="px-4 py-2.5 font-bold text-emerald-700 tabular-nums">
                                {rupees(item.feeRevenue)}
                              </td>
                              <td className="px-4 py-2.5 tabular-nums text-[#55657a]">
                                {item.depositCollected > 0
                                  ? `${rupees(item.depositCollected)} (${rupees(item.depositHeld)} held / ${rupees(item.depositRefunded)} ret)`
                                  : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>

              {/* POS Order History */}
              <div className="admin-card overflow-hidden">
                <div className="px-4 sm:px-5 py-3 border-b border-white/70 flex flex-col md:flex-row justify-between items-start md:items-center gap-3 bg-white/45">
                  <div className="admin-tabs">
                    {(
                      [
                        { id: "ALL", label: `All (${addonOrders.length})` },
                        { id: "SALE", label: "Sales" },
                        { id: "RENTAL", label: "Rentals" },
                        { id: "DEPOSIT", label: "Deposits" },
                      ] as { id: PosCategoryFilter; label: string }[]
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPosCategoryFilter(tab.id)}
                        data-active={posCategoryFilter === tab.id ? "true" : "false"}
                        className="admin-tab"
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full md:w-64">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search item, locker, or customer..."
                      value={posSearchQuery}
                      onChange={(e) => setPosSearchQuery(e.target.value)}
                      className="w-full h-9 pl-9 pr-3 bg-white border border-[#dfe6ed] rounded-[10px] text-xs"
                    />
                  </div>
                </div>

                {filteredAddonOrders.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#55657a]">
                    No POS orders match the current filter.
                  </div>
                ) : (
                  <>
                    <div className="md:hidden divide-y divide-slate-100">
                      {filteredAddonOrders.map((a: any) => (
                        <div key={a.id} className="p-4 space-y-2 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-bold text-[#182638]">
                                {a.itemName} × {a.quantity}
                              </div>
                              <div className="text-[#55657a] tabular-nums">
                                {formatPoolDateTime(a.createdAt)}
                              </div>
                            </div>
                            <div className="text-right tabular-nums">
                              <div className="font-bold text-emerald-700">{rupees(a.feeTotal)}</div>
                              {a.depositTotal > 0 && (
                                <div className="text-[#55657a]">Dep {rupees(a.depositTotal)}</div>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[#55657a]">
                            <span>
                              {formatMethodLabel(a.paymentMethod)}
                              {a.lockerNumber ? ` · Locker ${a.lockerNumber}` : ""}
                            </span>
                            <span className={`px-2 py-0.5 rounded-md font-semibold ${statusPillClasses(a.depositStatus)}`}>
                              {formatStatusLabel(a.depositStatus)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left text-xs text-[#182638]">
                        <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
                          <tr>
                            <th className="px-4 py-2.5">Date &amp; time</th>
                            <th className="px-4 py-2.5">Item</th>
                            <th className="px-4 py-2.5">Category</th>
                            <th className="px-4 py-2.5">Session / Customer</th>
                            <th className="px-4 py-2.5">Qty</th>
                            <th className="px-4 py-2.5">Fee</th>
                            <th className="px-4 py-2.5">Deposit</th>
                            <th className="px-4 py-2.5">Channel</th>
                            <th className="px-4 py-2.5">Deposit status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredAddonOrders.map((a: any) => (
                            <tr key={a.id} className="hover:bg-slate-50/70">
                              <td className="px-4 py-2.5 whitespace-nowrap text-[#55657a] tabular-nums">
                                {formatPoolDateTime(a.createdAt)}
                              </td>
                              <td className="px-4 py-2.5 font-semibold text-[#182638]">
                                {a.itemName}
                                {a.lockerNumber && (
                                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-[#55657a] font-medium">
                                    Locker {a.lockerNumber}
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-2.5">
                                {ADDON_CATEGORY_LABELS[a.category] || a.category}
                              </td>
                              <td className="px-4 py-2.5 text-[#55657a]">
                                {a.bookingId ? (
                                  <Link
                                    href={`/admin/bookings?focus=${encodeURIComponent(a.bookingId)}`}
                                    className="text-[#245bcb] font-semibold hover:underline"
                                  >
                                    {a.bookingId}
                                  </Link>
                                ) : a.walkIn ? (
                                  <span>{a.walkIn.customerName || "Walk-in"}</span>
                                ) : a.memberCheckIn?.memberPassId ? (
                                  <span>Pass {a.memberCheckIn.memberPassId}</span>
                                ) : (
                                  <span>Counter POS</span>
                                )}
                              </td>
                              <td className="px-4 py-2.5 tabular-nums font-semibold">{a.quantity}</td>
                              <td className="px-4 py-2.5 font-bold text-emerald-700 tabular-nums">
                                {rupees(a.feeTotal)}
                              </td>
                              <td className="px-4 py-2.5 tabular-nums">
                                {a.depositTotal > 0 ? rupees(a.depositTotal) : "—"}
                              </td>
                              <td className="px-4 py-2.5">{formatMethodLabel(a.paymentMethod)}</td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={`px-2 py-0.5 rounded-md text-xs font-semibold ${statusPillClasses(a.depositStatus)}`}
                                >
                                  {formatStatusLabel(a.depositStatus)}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* WALK-INS LEDGER SECTION */}
          {reportSection === "Walk-ins" && (
            <div className="admin-card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#182638]">
                  Counter walk-ins ({summary.walkInsCount ?? walkIns.length})
                  {(summary.walkInsCount ?? 0) > walkIns.length && (
                    <span className="ml-2 text-xs font-normal text-[#55657a]">
                      Showing latest {walkIns.length}
                    </span>
                  )}
                </h3>
                <span className="font-bold text-xs text-emerald-700 tabular-nums">
                  Collected:{" "}
                  {rupees(
                    sessionMix.walkIn?.revenue ??
                      walkIns.reduce(
                        (s: number, w: any) => s + Number(w.collectedAmount || 0),
                        0
                      )
                  )}
                </span>
              </div>
              <div className="md:hidden divide-y divide-slate-100">
                {walkIns.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#55657a]">
                    No walk-ins in selected range.
                  </div>
                ) : (
                  walkIns.map((w: any) => (
                    <div key={w.id} className="p-4 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-[#182638]">
                            {w.customerName ? titleCase(w.customerName) : `Walk-in (${w.visitorCount} guests)`}
                          </div>
                          <div className="text-[#55657a] tabular-nums mt-0.5">
                            {w.visitorCount} guests · {w.durationHours} {w.durationHours === 1 ? "hr" : "hrs"} · {formatMethodLabel(w.paymentMethod)}
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="font-bold text-emerald-700">{rupees(w.collectedAmount)}</div>
                          <span className={`inline-block mt-1 px-2 py-0.5 rounded-md font-semibold ${statusPillClasses(w.status)}`}>
                            {formatStatusLabel(w.status)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs text-[#182638]">
                  <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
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
                    {walkIns.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-[#55657a]">
                          No walk-ins in selected range.
                        </td>
                      </tr>
                    ) : (
                      walkIns.map((w: any) => (
                        <tr key={w.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-semibold text-[#182638]">
                            {w.customerName ? titleCase(w.customerName) : `Walk-in (${w.visitorCount} guests)`}
                          </td>
                          <td className="px-4 py-2.5 tabular-nums">{w.visitorCount}</td>
                          <td className="px-4 py-2.5 tabular-nums">
                            {w.durationHours} {w.durationHours === 1 ? "hr" : "hrs"}
                          </td>
                          <td className="px-4 py-2.5 font-medium">
                            {formatMethodLabel(w.paymentMethod)}
                          </td>
                          <td className="px-4 py-2.5 font-bold text-emerald-700 tabular-nums">
                            {rupees(w.collectedAmount)}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`px-2 py-0.5 rounded-md text-xs font-semibold ${statusPillClasses(w.status)}`}
                            >
                              {formatStatusLabel(w.status)}
                            </span>
                          </td>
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
            <div className="admin-card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#182638]">
                  Operating expenses ({summary.expensesCount ?? expenses.length})
                  {(summary.expensesCount ?? 0) > expenses.length && (
                    <span className="ml-2 text-xs font-normal text-[#55657a]">
                      Showing latest {expenses.length}
                    </span>
                  )}
                </h3>
                <span className="font-bold text-xs text-rose-700 tabular-nums">
                  Total: {rupees(summary.totalExpenses)}
                </span>
              </div>
              <div className="md:hidden divide-y divide-slate-100">
                {expenses.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#55657a]">
                    No expenses logged in selected range.
                  </div>
                ) : (
                  expenses.map((e: any) => (
                    <div key={e.id} className="p-4 space-y-1.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-[#182638]">{e.title}</div>
                          <div className="text-[#55657a]">
                            {formatDisplayDate(e.expenseDate)} · {EXPENSE_CATEGORY_LABELS[e.category] || e.category}
                          </div>
                        </div>
                        <div className="font-bold text-rose-700 tabular-nums">{rupees(e.amount)}</div>
                      </div>
                      <div className="flex items-center justify-between text-[#55657a]">
                        <span>{formatMethodLabel(e.paymentMethod)}{e.paidFromDrawer ? " · Drawer" : ""}</span>
                        {e.vendor && <span>{e.vendor}</span>}
                      </div>
                    </div>
                  ))
                )}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs text-[#182638]">
                  <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Category</th>
                      <th className="px-4 py-2.5">Title &amp; vendor</th>
                      <th className="px-4 py-2.5">Channel</th>
                      <th className="px-4 py-2.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {expenses.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-[#55657a]">
                          No expenses logged in selected range.
                        </td>
                      </tr>
                    ) : (
                      expenses.map((e: any) => (
                        <tr key={e.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 text-[#55657a] tabular-nums">
                            {formatDisplayDate(e.expenseDate)}
                          </td>
                          <td className="px-4 py-2.5 font-medium">
                            {EXPENSE_CATEGORY_LABELS[e.category] || e.category}
                          </td>
                          <td className="px-4 py-2.5">
                            <span className="font-semibold text-[#182638]">{e.title}</span>
                            {e.vendor && (
                              <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 text-[#55657a] text-xs">
                                {e.vendor}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            <span>{formatMethodLabel(e.paymentMethod)}</span>
                            {e.paidFromDrawer && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 text-xs font-semibold">
                                Drawer
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold text-rose-700 tabular-nums">
                            {rupees(e.amount)}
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
            <div className="admin-card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#182638]">
                  Refunds ledger ({refunds.length})
                </h3>
                <span className="font-bold text-xs text-[#182638] tabular-nums">
                  Processed: {rupees(summary.refundsApprovedTotal)}
                </span>
              </div>
              <div className="md:hidden divide-y divide-slate-100">
                {refunds.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#55657a]">
                    No refunds in selected date range.
                  </div>
                ) : (
                  refunds.map((r: any) => (
                    <div key={r.id} className="p-4 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/admin/bookings?focus=${encodeURIComponent(r.bookingId)}`}
                          className="font-bold text-[#245bcb] hover:underline tabular-nums"
                        >
                          {r.bookingId}
                        </Link>
                        <span className={`px-2 py-0.5 rounded-md font-semibold ${statusPillClasses(r.status)}`}>
                          {formatStatusLabel(r.status)}
                        </span>
                      </div>
                      <div className="flex justify-between tabular-nums">
                        <span className="text-[#55657a]">Req {rupees(r.requestedAmount)}</span>
                        <span className="font-bold text-emerald-700">Appr {rupees(r.approvedAmount)}</span>
                      </div>
                      <div className="text-[#55657a]">{r.reason}</div>
                    </div>
                  ))
                )}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs text-[#182638]">
                  <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
                    <tr>
                      <th className="px-4 py-2.5">Booking ID</th>
                      <th className="px-4 py-2.5">Requested</th>
                      <th className="px-4 py-2.5">Approved</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {refunds.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-[#55657a]">
                          No refunds in selected date range.
                        </td>
                      </tr>
                    ) : (
                      refunds.map((r: any) => (
                        <tr key={r.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 tabular-nums text-xs font-semibold text-[#245bcb]">
                            <Link
                              href={`/admin/bookings?focus=${encodeURIComponent(r.bookingId)}`}
                              className="hover:underline"
                            >
                              {r.bookingId}
                            </Link>
                          </td>
                          <td className="px-4 py-2.5 tabular-nums">
                            {rupees(r.requestedAmount)}
                          </td>
                          <td className="px-4 py-2.5 font-bold text-emerald-700 tabular-nums">
                            {rupees(r.approvedAmount)}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`px-2 py-0.5 rounded-md text-xs font-semibold ${statusPillClasses(r.status)}`}
                            >
                              {formatStatusLabel(r.status)}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-[#55657a]">{r.reason}</td>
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
            <div className="admin-card overflow-hidden">
              <div className="px-4 sm:px-5 py-3 border-b border-white/70 flex flex-col md:flex-row justify-between items-start md:items-center gap-3 bg-white/45">
                <div className="admin-tabs">
                  {[
                    { id: "ALL", label: `All (${bookings.length})` },
                    { id: "FAMILY", label: `Family (${summary.familyBookingsCount || 0})` },
                    { id: "PUBLIC", label: `Public (${summary.publicBookingsCount || 0})` },
                    { id: "PENDING_BALANCE", label: `Pending balances (${pendingBalanceBookingsCount})` },
                    { id: "NO_SHOW", label: `No-Show (${statusBreakdown.noShow || 0})` },
                    { id: "CANCELLED", label: `Cancelled (${statusBreakdown.cancelled || 0})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setTableFilter(tab.id as TableFilter)}
                      data-active={tableFilter === tab.id ? "true" : "false"}
                      className="admin-tab tabular-nums"
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full md:w-72">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search by ID, name, phone, or town..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full h-9 pl-9 pr-3 bg-white border border-[#dfe6ed] rounded-[10px] text-xs"
                  />
                </div>
              </div>

              <div className="md:hidden divide-y divide-slate-100">
                {paginatedBookings.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#55657a]">
                    No bookings match the current filter.
                  </div>
                ) : (
                  paginatedBookings.map((b: any) => (
                    <div key={b.id} className="p-4 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <Link
                            href={`/admin/bookings?focus=${encodeURIComponent(b.id)}`}
                            className="font-bold text-[#245bcb] hover:underline tabular-nums"
                          >
                            {b.id}
                          </Link>
                          <div className="font-semibold text-[#182638] mt-0.5">
                            {titleCase(b.customerName)} · {b.guestCount} guests
                          </div>
                          <div className="text-[#55657a] tabular-nums flex items-center gap-1.5 flex-wrap mt-0.5">
                            <MaskedPhone
                              phone={b.customerPhone}
                              entityType="BOOKING"
                              entityId={b.id}
                            />
                            {b.customerPlace && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-50 text-[#245bcb] font-medium">
                                {titleCase(b.customerPlace)}
                              </span>
                            )}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md font-semibold shrink-0 ${statusPillClasses(b.status)}`}
                        >
                          {formatStatusLabel(b.status)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[#55657a] tabular-nums">
                        <span>
                          {formatDisplayDate(b.bookingDate)} · {formatSlotTime(b.startTime)}
                        </span>
                        <span className="font-semibold text-[#182638]">
                          {rupees(b.totalPaid)} / {rupees(b.totalAmount)}
                          {b.balanceAmount > 0 && (
                            <span className="text-amber-700 ml-1.5">(Bal {rupees(b.balanceAmount)})</span>
                          )}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs text-[#182638]">
                  <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
                    <tr>
                      <th className="px-4 py-2.5">Booking ID</th>
                      <th className="px-4 py-2.5">Date &amp; slot</th>
                      <th className="px-4 py-2.5">Type</th>
                      <th className="px-4 py-2.5">Customer &amp; town</th>
                      <th className="px-4 py-2.5">Guests</th>
                      <th className="px-4 py-2.5">Total</th>
                      <th className="px-4 py-2.5">Paid</th>
                      <th className="px-4 py-2.5">Balance</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedBookings.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-10 text-center text-[#55657a]">
                          No bookings match the current filter.
                        </td>
                      </tr>
                    ) : (
                      paginatedBookings.map((b: any) => (
                        <tr key={b.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 tabular-nums text-xs font-semibold text-[#245bcb]">
                            <Link
                              href={`/admin/bookings?focus=${encodeURIComponent(b.id)}`}
                              className="hover:underline"
                            >
                              {b.id}
                            </Link>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">
                            <span className="font-semibold text-[#182638] block">
                              {formatDisplayDate(b.bookingDate)}
                            </span>
                            <span className="text-xs text-[#55657a]">
                              {formatSlotTime(b.startTime)} – {formatSlotTime(b.endTime)}
                            </span>
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`px-2 py-0.5 rounded-md text-xs font-semibold ${b.type === "FAMILY"
                                  ? "bg-indigo-50 text-indigo-700"
                                  : "bg-sky-50 text-sky-700"
                                }`}
                            >
                              {b.type === "FAMILY" ? "Family" : "Public"}
                            </span>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-[#182638]">
                              {titleCase(b.customerName)}
                            </div>
                            <div className="text-xs text-[#55657a] tabular-nums flex items-center gap-1.5 flex-wrap mt-0.5">
                              <MaskedPhone
                                phone={b.customerPhone}
                                entityType="BOOKING"
                                entityId={b.id}
                              />
                              {b.customerPlace && (
                                <span className="px-1.5 py-0.5 rounded bg-sky-50 text-[#245bcb] font-medium">
                                  {titleCase(b.customerPlace)}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 tabular-nums">{b.guestCount}</td>
                          <td className="px-4 py-2.5 font-semibold tabular-nums">
                            {rupees(b.totalAmount)}
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-emerald-700 tabular-nums">
                            {rupees(b.totalPaid)}
                          </td>
                          <td className="px-4 py-2.5 tabular-nums">
                            {b.balanceAmount > 0 ? (
                              <span className="text-amber-700 font-semibold">
                                {rupees(b.balanceAmount)}
                              </span>
                            ) : (
                              <span className="text-slate-400">₹0</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`px-2 py-0.5 rounded-md text-xs font-semibold ${statusPillClasses(b.status)}`}
                            >
                              {formatStatusLabel(b.status)}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {filteredBookings.length > 0 && (
                    <tfoot className="bg-[#f7f9fc] border-t border-[#dfe6ed] text-xs font-bold text-[#182638] tabular-nums">
                      <tr>
                        <td colSpan={4} className="px-4 py-2.5 text-right text-[#55657a]">
                          Totals ({filteredBookings.length}):
                        </td>
                        <td className="px-4 py-2.5">{tableTotals.guests}</td>
                        <td className="px-4 py-2.5">{rupees(tableTotals.total)}</td>
                        <td className="px-4 py-2.5 text-emerald-700">
                          {rupees(tableTotals.paid)}
                        </td>
                        <td className="px-4 py-2.5 text-amber-700">
                          {rupees(tableTotals.balance)}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>

              {totalBookingsPages > 1 && (
                <div className="px-4 sm:px-5 py-3 border-t border-slate-100 bg-white/45 flex items-center justify-between text-xs text-[#55657a] tabular-nums">
                  <span>
                    Page {bookingsPage} of {totalBookingsPages} ({filteredBookings.length} bookings)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={bookingsPage <= 1}
                      onClick={() => setBookingsPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 rounded-lg border border-[#dfe6ed] bg-white font-semibold text-[#182638] disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={bookingsPage >= totalBookingsPages}
                      onClick={() => setBookingsPage((p) => Math.min(totalBookingsPages, p + 1))}
                      className="px-3 py-1.5 rounded-lg border border-[#dfe6ed] bg-white font-semibold text-[#182638] disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
