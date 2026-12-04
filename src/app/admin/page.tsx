"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { formatSlotTime, getPoolDate } from "@/lib/timezone";
import {
  Users,
  Calendar,
  Clock,
  Droplets,
  Coins,
  Wallet,
  BarChart3,
  CheckCircle2,
  Activity,
  ChevronRight,
  ShieldAlert,
  QrCode,
  UserPlus,
  AlertTriangle,
  ArrowUpRight,
} from "lucide-react";

function formatHourRangeLabel(openHour = 9, publicEndHour = 16, closeHour = 23) {
  const toSlot = (h: number) => formatSlotTime(`${String(h).padStart(2, "0")}:00`);
  return {
    fullHours: `${toSlot(openHour)} – ${toSlot(closeHour)}`,
    publicCutoff: `Public until ${toSlot(publicEndHour)}`,
  };
}

export default function AdminOverviewPage() {
  const todayStr = useMemo(() => getPoolDate(), []);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scheduleFilter, setScheduleFilter] = useState<"ALL" | "PUBLIC" | "FAMILY">("ALL");

  const fetchMetrics = async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/admin/metrics");
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Could not load dashboard metrics.");
      setData(json);
    } catch (err: any) {
      console.error("Error fetching metrics", err);
      setLoadError(err?.message || "Could not load dashboard metrics.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMetrics();
  }, []);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto p-12 text-center text-slate-500 bg-white rounded-xl border border-slate-200 flex flex-col items-center justify-center gap-3">
        <div className="w-7 h-7 border-2 border-[#1D68BD] border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-semibold text-slate-600">Loading operations summary...</span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-7xl mx-auto p-5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{loadError}</span>
        </div>
        <button
          type="button"
          onClick={fetchMetrics}
          className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold transition"
        >
          Retry
        </button>
      </div>
    );
  }

  const {
    currentMode = "PUBLIC",
    modeChangeInfo = "Operating normally",
    maintenanceMode = false,
    maintenanceMessage = null,
    metrics,
    todayBookings = [],
    currentTimeStr = "12:00",
  } = data || {};

  const operatingHours = metrics?.operatingHours || {
    openHour: 9,
    publicEndHour: 16,
    closeHour: 23,
  };
  const hoursSummary = formatHourRangeLabel(
    operatingHours.openHour,
    operatingHours.publicEndHour,
    operatingHours.closeHour
  );

  const publicBookings = todayBookings.filter((b: any) => b.type === "PUBLIC");
  const familyBookings = todayBookings.filter((b: any) => b.type === "FAMILY");

  const filteredSchedule =
    scheduleFilter === "PUBLIC"
      ? publicBookings
      : scheduleFilter === "FAMILY"
      ? familyBookings
      : todayBookings;

  const hasBookings = (metrics?.bookingsByType?.totalCount ?? 0) > 0;
  const donutPublicPct = hasBookings ? metrics.bookingsByType.publicPercentage : 0;
  const donutFamilyPct = hasBookings ? metrics.bookingsByType.familyPercentage : 0;
  const donutTotalCount = metrics?.bookingsByType?.totalCount ?? 0;
  const donutPublicCount = metrics?.bookingsByType?.publicCount ?? 0;
  const donutFamilyCount = metrics?.bookingsByType?.familyCount ?? 0;

  const allBookingPeriods: any[] = data?.slotStatuses || metrics?.slotStatuses || [];
  const openSlotCount = allBookingPeriods.filter((s: any) => s.status === "Available").length;
  const recentActivities = metrics?.recentActivities || [];

  const modeBadge =
    currentMode === "PRIVATE"
      ? { label: "Private Family Session", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" }
      : currentMode === "CLOSED"
      ? { label: "Pool Closed", cls: "bg-slate-100 text-slate-600 border-slate-200" }
      : { label: "Public Session Active", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };

  return (
    <div className="max-w-7xl mx-auto space-y-5 text-slate-800">
      {/* Maintenance Warning */}
      {maintenanceMode && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl flex items-center justify-between gap-3 text-xs font-medium">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Maintenance Lock Active:</strong>{" "}
              {maintenanceMessage || "New online bookings and walk-in admissions are paused."}
            </span>
          </div>
          <Link
            href="/admin/settings"
            className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold shrink-0 transition"
          >
            Manage Lock
          </Link>
        </div>
      )}

      {/* 1. Operations Command Strip */}
      <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold ${modeBadge.cls}`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  currentMode === "PRIVATE"
                    ? "bg-indigo-600"
                    : currentMode === "CLOSED"
                    ? "bg-slate-400"
                    : "bg-emerald-600"
                }`}
              />
              {modeBadge.label}
            </span>
            <span className="text-xs font-mono font-semibold text-slate-600">
              {hoursSummary.fullHours}
            </span>
            <span className="text-xs text-slate-400 hidden sm:inline">|</span>
            <span className="text-xs font-medium text-slate-500">{hoursSummary.publicCutoff}</span>
          </div>
          <p className="text-xs text-slate-500">{modeChangeInfo}</p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
          <Link
            href="/admin/operations?action=walkin"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1D68BD] hover:bg-[#155299] text-white text-xs font-semibold transition"
          >
            <UserPlus className="w-4 h-4" />
            <span>New Walk-in</span>
          </Link>
          <Link
            href="/admin/scan"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold transition"
          >
            <QrCode className="w-4 h-4 text-[#1D68BD]" />
            <span>Scan Pass</span>
          </Link>
          <Link
            href="/admin/maintenance"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold transition"
          >
            <Droplets className="w-4 h-4 text-teal-600" />
            <span>Water Log</span>
          </Link>
          <Link
            href="/admin/payments"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold transition"
          >
            <Wallet className="w-4 h-4 text-slate-500" />
            <span>
              {metrics?.totalOutstanding > 0
                ? `Collect ₹${metrics.totalOutstanding.toLocaleString("en-IN")}`
                : "Payments"}
            </span>
          </Link>
        </div>
      </section>

      {/* 2. KPI Summary Row */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <Link
          href="/admin/bookings"
          className="bg-white rounded-xl p-4 border border-slate-200 hover:border-slate-300 transition space-y-2 group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Today&apos;s Bookings</span>
            <Calendar className="w-4 h-4 text-[#1D68BD]" />
          </div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {metrics?.todayBookingsCount ?? 0}
          </div>
          <div className="text-xs text-slate-500 font-medium flex items-center justify-between">
            <span className="truncate">{metrics?.bookingsTrendText || "Scheduled today"}</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#1D68BD] shrink-0" />
          </div>
        </Link>

        <Link
          href="/admin/payments"
          className="bg-white rounded-xl p-4 border border-slate-200 hover:border-slate-300 transition space-y-2 group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Today&apos;s Collections</span>
            <Coins className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            ₹{(metrics?.todayCollections?.total ?? 0).toLocaleString("en-IN")}
          </div>
          <div className="text-xs text-slate-500 font-medium flex items-center justify-between">
            <span className="truncate">{metrics?.collectionsTrendText || "Net drawer total"}</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#1D68BD] shrink-0" />
          </div>
        </Link>

        <Link
          href="/admin/reports"
          className="bg-white rounded-xl p-4 border border-slate-200 hover:border-slate-300 transition space-y-2 group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Monthly Revenue</span>
            <BarChart3 className="w-4 h-4 text-slate-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            ₹{(metrics?.monthlyRevenue ?? 0).toLocaleString("en-IN")}
          </div>
          <div className="text-xs text-slate-500 font-medium flex items-center justify-between">
            <span className="truncate">{metrics?.monthlyTrendText || "Current month"}</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#1D68BD] shrink-0" />
          </div>
        </Link>

        <Link
          href="/admin/operations"
          className="bg-white rounded-xl p-4 border border-slate-200 hover:border-slate-300 transition space-y-2 group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Pending Balances</span>
            <Wallet
              className={`w-4 h-4 ${
                (metrics?.totalOutstanding ?? 0) > 0 ? "text-rose-600" : "text-slate-400"
              }`}
            />
          </div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums ${
              (metrics?.totalOutstanding ?? 0) > 0 ? "text-rose-600" : "text-slate-900"
            }`}
          >
            ₹{(metrics?.totalOutstanding ?? 0).toLocaleString("en-IN")}
          </div>
          <div className="text-xs text-slate-500 font-medium flex items-center justify-between">
            <span>{metrics?.outstandingBookingsCount ?? 0} bookings due</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#1D68BD] shrink-0" />
          </div>
        </Link>

        <Link
          href="/admin/operations"
          className="bg-white rounded-xl p-4 border border-slate-200 hover:border-slate-300 transition space-y-2 group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Live Pool Occupancy</span>
            <Users className="w-4 h-4 text-[#1D68BD]" />
          </div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {metrics?.liveOccupancy?.current ?? 0}
            <span className="text-sm font-medium text-slate-400">
              {" "}
              / {metrics?.liveOccupancy?.maxCapacity ?? 25}
            </span>
          </div>
          <div className="flex items-center gap-2 pt-0.5">
            <div className="flex-1 bg-slate-100 rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-[#1D68BD] h-full rounded-full transition-all duration-300"
                style={{ width: `${Math.min(100, metrics?.liveOccupancy?.percentage ?? 0)}%` }}
              />
            </div>
            <span className="text-xs font-mono font-semibold text-slate-600 tabular-nums">
              {metrics?.liveOccupancy?.percentage ?? 0}%
            </span>
          </div>
        </Link>
      </section>

      {/* 3. Middle Row: Today's Schedule, Hourly Slots & Water Safety */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Today's Schedule */}
        <div className="lg:col-span-5 bg-white rounded-xl p-5 border border-slate-200 space-y-4">
          <div className="flex justify-between items-center gap-2">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
              <Clock className="w-4 h-4 text-[#1D68BD]" />
              <span>Today&apos;s Schedule</span>
            </div>
            <Link href="/admin/bookings" className="text-xs font-semibold text-[#1D68BD] hover:underline">
              View All
            </Link>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg text-xs font-semibold">
            <button
              type="button"
              onClick={() => setScheduleFilter("ALL")}
              className={`py-1.5 rounded-md transition-colors ${
                scheduleFilter === "ALL"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              All ({todayBookings.length})
            </button>
            <button
              type="button"
              onClick={() => setScheduleFilter("PUBLIC")}
              className={`py-1.5 rounded-md transition-colors ${
                scheduleFilter === "PUBLIC"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Public ({publicBookings.length})
            </button>
            <button
              type="button"
              onClick={() => setScheduleFilter("FAMILY")}
              className={`py-1.5 rounded-md transition-colors ${
                scheduleFilter === "FAMILY"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Family ({familyBookings.length})
            </button>
          </div>

          <div className="space-y-2 text-xs">
            {filteredSchedule.length > 0 ? (
              filteredSchedule.slice(0, 6).map((b: any, i: number) => {
                const isCheckedOut = b.status === "COMPLETED" || b.checkInStatus === "CHECKED_OUT";
                const isCheckedIn = b.checkInStatus === "CHECKED_IN";
                const isCancelled = b.status === "CANCELLED";
                const isWindowLive =
                  b.status === "CONFIRMED" &&
                  currentTimeStr >= b.startTime &&
                  currentTimeStr < b.endTime;
                const isUpcoming = b.status === "CONFIRMED" && currentTimeStr < b.startTime;

                const statusBadge = isCancelled
                  ? { label: "Cancelled", cls: "bg-slate-100 text-slate-500" }
                  : isCheckedOut
                  ? { label: "Checked Out", cls: "bg-emerald-50 text-emerald-700" }
                  : isCheckedIn
                  ? { label: "In Pool", cls: "bg-sky-50 text-[#1D68BD]" }
                  : isWindowLive
                  ? { label: "Arrival Open", cls: "bg-amber-50 text-amber-800" }
                  : isUpcoming
                  ? { label: "Upcoming", cls: "bg-slate-100 text-slate-700" }
                  : { label: "No-Show / Past", cls: "bg-rose-50 text-rose-700" };

                return (
                  <Link
                    key={b.id || i}
                    href={`/admin/bookings?focus=${encodeURIComponent(b.id)}`}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200/70 transition"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatSlotTime(b.startTime)} – {formatSlotTime(b.endTime)}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {b.customerName} ({b.guestCount} {b.guestCount === 1 ? "guest" : "guests"})
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          b.type === "FAMILY"
                            ? "bg-indigo-50 text-indigo-700"
                            : "bg-sky-50 text-sky-700"
                        }`}
                      >
                        {b.type === "FAMILY" ? "Family" : "Public"}
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${statusBadge.cls}`}>
                        {statusBadge.label}
                      </span>
                    </div>
                  </Link>
                );
              })
            ) : (
              <div className="p-8 text-center bg-slate-50 rounded-lg border border-slate-200/70 space-y-1">
                <Clock className="w-5 h-5 text-slate-300 mx-auto mb-1" />
                <p className="text-xs font-semibold text-slate-600">No bookings in this view</p>
                <p className="text-xs text-slate-400">
                  Confirmed reservations for today will appear here.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Hourly Slot Availability */}
        <div className="lg:col-span-4 bg-white rounded-xl p-5 border border-slate-200 space-y-3.5 flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
              <Calendar className="w-4 h-4 text-[#1D68BD]" />
              <span>Today&apos;s Slot Availability</span>
            </div>
            <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md tabular-nums">
              {openSlotCount} Open
            </span>
          </div>

          {allBookingPeriods.length === 0 ? (
            <div className="p-6 text-center bg-slate-50 rounded-lg border border-slate-200/70 text-xs text-slate-500">
              No hourly slots available for today.
            </div>
          ) : (
            <div className="space-y-1.5 text-xs max-h-[340px] overflow-y-auto pr-1">
              {allBookingPeriods.map((slot: any, i: number) => {
                const isBooked = slot.status === "Booked" || slot.status === "Full";
                const isPast = slot.status === "Past";
                const searchQuery = slot.bookingId || slot.customerName || slot.start;
                const bookingUrl = `/admin/bookings?search=${encodeURIComponent(
                  searchQuery
                )}&date=${encodeURIComponent(slot.date || todayStr)}`;

                return (
                  <Link
                    key={`${slot.start}-${i}`}
                    href={isBooked || slot.bookedGuests > 0 ? bookingUrl : "/admin/operations"}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border transition ${
                      isBooked
                        ? "bg-slate-50 border-slate-200 hover:bg-slate-100"
                        : isPast
                        ? "bg-slate-50/50 border-slate-100 text-slate-400"
                        : "bg-white border-slate-200/80 hover:border-[#1D68BD]/40 hover:bg-sky-50/30"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-slate-800 tabular-nums">
                        {slot.label}
                      </div>
                      {isBooked ? (
                        <div className="text-[11px] text-slate-600 truncate">
                          {slot.customerName ||
                            (slot.bookingType === "FAMILY" ? "Family Session" : "Full Slot")}
                          {slot.guestCount ? ` (${slot.guestCount} guests)` : ""}
                        </div>
                      ) : slot.bookedGuests > 0 && !isPast ? (
                        <div className="text-[11px] text-sky-700 font-medium">
                          {slot.bookedGuests}/{slot.maxCapacity} booked, {slot.remainingSpots} left
                        </div>
                      ) : null}
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold shrink-0 ${
                        isPast
                          ? "bg-slate-100 text-slate-400"
                          : isBooked
                          ? "bg-indigo-50 text-indigo-700"
                          : slot.bookedGuests > 0
                          ? "bg-sky-50 text-[#1D68BD]"
                          : "bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {isPast
                        ? "Past"
                        : isBooked
                        ? "Booked"
                        : slot.bookedGuests > 0
                        ? `${slot.remainingSpots} Open`
                        : "Available"}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        {/* Maintenance & Water Safety Check */}
        <div className="lg:col-span-3 bg-white rounded-xl p-5 border border-slate-200 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-2 font-bold text-slate-900 text-sm mb-3.5">
              <Droplets className="w-4 h-4 text-[#1D68BD]" />
              <span>Water &amp; Safety Check</span>
            </div>

            <div className="space-y-3 text-xs">
              {[
                {
                  label: "Daily Cleaning",
                  ok: Boolean(metrics?.maintenanceStatus?.dailyCleaning?.completed),
                  value: metrics?.maintenanceStatus?.dailyCleaning?.text || "Not logged today",
                },
                {
                  label: "Chlorine Level",
                  ok: Boolean(metrics?.maintenanceStatus?.chlorine?.ok),
                  value: metrics?.maintenanceStatus?.chlorine?.text || "Pending",
                },
                {
                  label: "pH Level",
                  ok: Boolean(metrics?.maintenanceStatus?.ph?.ok),
                  value: metrics?.maintenanceStatus?.ph?.text || "Pending",
                },
                {
                  label: "Filter & Pump",
                  ok: Boolean(metrics?.maintenanceStatus?.filterPump?.ok),
                  value: metrics?.maintenanceStatus?.filterPump?.status || "Pending",
                },
                {
                  label: "Safety Equipment",
                  ok: Boolean(metrics?.maintenanceStatus?.safetyEquipment?.ok),
                  value: metrics?.maintenanceStatus?.safetyEquipment?.status || "Pending",
                },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        row.ok ? "text-emerald-600" : "text-amber-500"
                      }`}
                    />
                    <span className="text-slate-700 font-medium truncate">{row.label}</span>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-600 font-mono shrink-0">
                    {row.value}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100">
            <Link
              href="/admin/maintenance"
              className="w-full py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition flex items-center justify-center gap-1.5"
            >
              <span>Log Water Check</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* 4. Bottom Row: Booking Mix & Recent Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Booking Mix Donut */}
        <div className="lg:col-span-5 bg-white rounded-xl p-5 border border-slate-200 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
              <Calendar className="w-4 h-4 text-[#1D68BD]" />
              <span>Today&apos;s Booking Mix</span>
            </div>
            <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-md">
              Confirmed Today
            </span>
          </div>

          <div className="flex items-center justify-around gap-4 py-3">
            <div className="relative w-36 h-36 flex items-center justify-center shrink-0">
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
                <path
                  className="text-slate-100"
                  strokeWidth="4"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
                <path
                  className="text-[#1D68BD]"
                  strokeDasharray={`${donutPublicPct}, 100`}
                  strokeWidth="4"
                  strokeLinecap="round"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
                <path
                  className="text-[#0F766E]"
                  strokeDasharray={`${donutFamilyPct}, 100`}
                  strokeDashoffset={`-${donutPublicPct}`}
                  strokeWidth="4"
                  strokeLinecap="round"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
              </svg>

              <div className="absolute text-center">
                <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  {donutTotalCount}
                </div>
                <div className="text-[11px] text-slate-500 font-semibold uppercase tracking-wider">
                  Total
                </div>
              </div>
            </div>

            <div className="space-y-3.5 text-xs">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 font-semibold text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#1D68BD] shrink-0" />
                  <span>Public Swimming</span>
                </div>
                <div className="text-base font-bold text-slate-900 pl-4 font-mono tabular-nums">
                  {donutPublicCount}{" "}
                  <span className="text-xs font-medium text-slate-500">
                    ({Math.round(donutPublicPct)}%)
                  </span>
                </div>
              </div>

              <div className="space-y-0.5">
                <div className="flex items-center gap-2 font-semibold text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#0F766E] shrink-0" />
                  <span>Family Exclusive</span>
                </div>
                <div className="text-base font-bold text-slate-900 pl-4 font-mono tabular-nums">
                  {donutFamilyCount}{" "}
                  <span className="text-xs font-medium text-slate-500">
                    ({Math.round(donutFamilyPct)}%)
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Recent Activity */}
        <div className="lg:col-span-7 bg-white rounded-xl p-5 border border-slate-200 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <Activity className="w-4 h-4 text-[#1D68BD]" />
                <span>Recent Counter Activity</span>
              </div>
              <Link
                href="/admin/bookings"
                className="text-xs font-semibold text-[#1D68BD] hover:underline inline-flex items-center gap-1"
              >
                <span>Open Bookings</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="space-y-2.5 text-xs">
              {recentActivities.length > 0 ? (
                recentActivities.map((act: any, idx: number) => (
                  <div
                    key={act.id || idx}
                    className="flex items-start justify-between gap-3 py-2 border-b border-slate-100 last:border-b-0"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {act.type === "PAYMENT" ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : act.type === "BOOKING" ? (
                        <Calendar className="w-4 h-4 text-[#1D68BD] shrink-0 mt-0.5" />
                      ) : act.type === "WALKIN" ? (
                        <Users className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                      ) : act.type === "CANCELLATION" ? (
                        <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      ) : (
                        <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-800 block truncate">
                          {act.title}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                          {act.createdAt
                            ? new Date(act.createdAt).toLocaleTimeString("en-IN", {
                                hour: "2-digit",
                                minute: "2-digit",
                                hour12: true,
                                timeZone: "Asia/Kolkata",
                              })
                            : "Today"}
                        </span>
                      </div>
                    </div>
                    {act.amount && (
                      <span className="font-mono font-bold text-slate-900 tabular-nums text-xs shrink-0">
                        {act.amount}
                      </span>
                    )}
                  </div>
                ))
              ) : (
                <div className="p-8 text-center bg-slate-50 rounded-lg border border-slate-200/70 space-y-1">
                  <Activity className="w-5 h-5 text-slate-300 mx-auto mb-1" />
                  <p className="text-xs font-semibold text-slate-600">No recent activity</p>
                  <p className="text-xs text-slate-400">
                    New bookings, payments, and walk-ins will appear here.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
