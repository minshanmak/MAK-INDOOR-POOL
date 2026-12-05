"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import RevenueChart from "@/components/admin/RevenueChart";
import "./overview.css";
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

const currency = (value = 0) => `₹${value.toLocaleString("en-IN")}`;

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
        <div className="w-7 h-7 border-2 border-[#245bcb] border-t-transparent rounded-full animate-spin" />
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

  const modeLabel =
    currentMode === "PRIVATE"
      ? "Private family session"
      : currentMode === "CLOSED"
      ? "Pool closed"
      : "Public session active";

  return (
    <div className="pool-overview admin-page space-y-5">
      {/* Maintenance Warning */}
      {maintenanceMode && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl flex items-center justify-between gap-3 text-xs font-medium">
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

      <header className="overview-heading">
        <div>
          <p className="overview-date">
            <Calendar size={15} />
            {new Date((data.todayStr || todayStr) + "T12:00:00+05:30").toLocaleDateString("en-GB", {
              weekday: "long",
              day: "numeric",
              month: "long",
              timeZone: "Asia/Kolkata",
            })}
          </p>
          <h1>Pool overview</h1>
        </div>
        <div className="overview-actions">
          <Link href="/admin/scan">
            <QrCode size={16} />
            Scan pass
          </Link>
          <Link href="/admin/operations?action=walkin" className="primary-action">
            <UserPlus size={16} />
            New walk-in
          </Link>
        </div>
      </header>

      <section className="overview-kpis" aria-label="Key metrics">
        {[
          {
            label: "Today's bookings",
            value: metrics?.todayBookingsCount ?? 0,
            detail: metrics?.bookingsTrendText || "Scheduled today",
            href: "/admin/bookings",
            icon: Calendar,
            color: "blue",
          },
          {
            label: "Today's collections",
            value: currency(metrics?.todayCollections?.total),
            detail: metrics?.collectionsTrendText || "Net drawer total",
            href: "/admin/payments",
            icon: Coins,
            color: "mint",
          },
          {
            label: "Monthly revenue",
            value: currency(metrics?.monthlyRevenue),
            detail: metrics?.monthlyTrendText || "Current month",
            href: "/admin/reports",
            icon: BarChart3,
            color: "violet",
          },
          {
            label: "Pending balances",
            value: currency(metrics?.totalOutstanding),
            detail: `${metrics?.outstandingBookingsCount ?? 0} bookings due`,
            href: "/admin/operations",
            icon: Wallet,
            color: "apricot",
          },
        ].map(({ label, value, detail, href, icon: Icon, color }) => (
          <Link key={label} href={href} className="overview-card metric-card">
            <div className="metric-heading">
              <span className={`metric-icon ${color}`}>
                <Icon size={17} />
              </span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </div>
            <p>{label}</p>
            <strong>{value}</strong>
            <small>{detail}</small>
          </Link>
        ))}
      </section>

      <div className="overview-analytics">
        <RevenueChart days={metrics?.revenueBars || []} />
        <section className="capacity-panel" aria-label="Current pool session">
          <div className="capacity-cover">
            <h2>Pool occupancy</h2>
            <span>{modeLabel}</span>
          </div>
          <div className="capacity-body">
            <div className="capacity-reading">
              <strong>
                {metrics?.liveOccupancy?.current ?? 0}
                <small> / {metrics?.liveOccupancy?.maxCapacity ?? 25}</small>
              </strong>
              <span>{metrics?.liveOccupancy?.percentage ?? 0}% full</span>
            </div>
            <div className="capacity-meter" aria-hidden="true">
              <div
                style={{
                  width: `${Math.max(0, Math.min(100, metrics?.liveOccupancy?.percentage ?? 0))}%`,
                }}
              />
            </div>
            <div className="capacity-hours">
              <Clock size={15} />
              {hoursSummary.fullHours}
            </div>
            <p>
              {hoursSummary.publicCutoff} · {modeChangeInfo}
            </p>
            <div className="capacity-links">
              <Link href="/admin/maintenance">
                Water log <ArrowUpRight size={13} />
              </Link>
              <Link href="/admin/payments">
                {metrics?.totalOutstanding > 0 ? "Collect payment" : "Payments"}{" "}
                <ArrowUpRight size={13} />
              </Link>
            </div>
          </div>
        </section>
      </div>

      {/* 3. Middle Row: Today's Schedule, Hourly Slots & Water Safety */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Today's Schedule */}
        <div className="xl:col-span-5 overview-card p-5 space-y-4">
          <div className="flex justify-between items-center gap-2">
            <div className="flex items-center gap-2 font-bold text-[#182638] text-base tracking-tight">
              <Clock className="w-4 h-4 text-[#245bcb]" />
              <span>Today&apos;s Schedule</span>
            </div>
            <Link href="/admin/bookings" className="text-xs font-semibold text-[#245bcb] hover:underline">
              View All
            </Link>
          </div>

          <div className="range-control grid grid-cols-3 w-full">
            <button
              type="button"
              aria-pressed={scheduleFilter === "ALL"}
              onClick={() => setScheduleFilter("ALL")}
              className="py-1.5"
            >
              All ({todayBookings.length})
            </button>
            <button
              type="button"
              aria-pressed={scheduleFilter === "PUBLIC"}
              onClick={() => setScheduleFilter("PUBLIC")}
              className="py-1.5"
            >
              Public ({publicBookings.length})
            </button>
            <button
              type="button"
              aria-pressed={scheduleFilter === "FAMILY"}
              onClick={() => setScheduleFilter("FAMILY")}
              className="py-1.5"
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
                  ? { label: "In Pool", cls: "bg-sky-50 text-[#245bcb]" }
                  : isWindowLive
                  ? { label: "Arrival Open", cls: "bg-amber-50 text-amber-800" }
                  : isUpcoming
                  ? { label: "Upcoming", cls: "bg-slate-100 text-slate-700" }
                  : { label: "No-Show / Past", cls: "bg-rose-50 text-rose-700" };

                return (
                  <Link
                    key={b.id || i}
                    href={`/admin/bookings?focus=${encodeURIComponent(b.id)}`}
                    className="liquid-subsurface flex items-center justify-between gap-2 p-2.5 rounded-xl transition"
                  >
                    <div className="min-w-0">
                      <div className="tabular-nums font-semibold text-slate-900 tabular-nums">
                        {formatSlotTime(b.startTime)} – {formatSlotTime(b.endTime)}
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {b.customerName} ({b.guestCount} {b.guestCount === 1 ? "guest" : "guests"})
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-semibold ${
                          b.type === "FAMILY"
                            ? "bg-indigo-50 text-indigo-700"
                            : "bg-sky-50 text-sky-700"
                        }`}
                      >
                        {b.type === "FAMILY" ? "Family" : "Public"}
                      </span>
                      <span className={`px-2 py-0.5 rounded text-xs font-semibold ${statusBadge.cls}`}>
                        {statusBadge.label}
                      </span>
                    </div>
                  </Link>
                );
              })
            ) : (
              <div className="liquid-subsurface p-8 text-center rounded-xl space-y-1">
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
        <div className="xl:col-span-4 overview-card p-5 space-y-3.5 flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-[#182638] text-base tracking-tight">
              <Calendar className="w-4 h-4 text-[#245bcb]" />
              <span>Today&apos;s Slot Availability</span>
            </div>
            <span className="text-xs font-semibold text-emerald-700 bg-emerald-50/80 border border-emerald-200/80 px-2 py-0.5 rounded-md tabular-nums">
              {openSlotCount} Open
            </span>
          </div>

          {allBookingPeriods.length === 0 ? (
            <div className="liquid-subsurface p-6 text-center rounded-xl text-xs text-slate-500">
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
                    className={`liquid-subsurface flex items-center justify-between gap-2 px-3 py-2 rounded-xl transition ${
                      isPast ? "opacity-60 text-slate-400" : "hover:border-[#245bcb]/40"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="tabular-nums font-semibold text-slate-800 tabular-nums">
                        {slot.label}
                      </div>
                      {isBooked ? (
                        <div className="text-xs text-slate-600 truncate">
                          {slot.customerName ||
                            (slot.bookingType === "FAMILY" ? "Family Session" : "Full Slot")}
                          {slot.guestCount ? ` (${slot.guestCount} guests)` : ""}
                        </div>
                      ) : slot.bookedGuests > 0 && !isPast ? (
                        <div className="text-xs text-sky-700 font-medium">
                          {slot.bookedGuests}/{slot.maxCapacity} booked, {slot.remainingSpots} left
                        </div>
                      ) : null}
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded text-xs font-semibold shrink-0 ${
                        isPast
                          ? "bg-slate-100 text-slate-400"
                          : isBooked
                          ? "bg-indigo-50 text-indigo-700"
                          : slot.bookedGuests > 0
                          ? "bg-sky-50 text-[#245bcb]"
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
        <div className="xl:col-span-3 overview-card p-5 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-2 font-bold text-[#182638] text-base tracking-tight mb-3.5">
              <Droplets className="w-4 h-4 text-[#245bcb]" />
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
                  <span className="text-xs font-semibold text-slate-600 tabular-nums shrink-0">
                    {row.value}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-white/60">
            <Link
              href="/admin/maintenance"
              className="liquid-subsurface w-full py-2 px-3 rounded-xl text-[#182638] text-xs font-semibold transition flex items-center justify-center gap-1.5"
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
        <div className="lg:col-span-5 overview-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-[#182638] text-base tracking-tight">
              <Calendar className="w-4 h-4 text-[#245bcb]" />
              <span>Today&apos;s Booking Mix</span>
            </div>
            <span className="liquid-subsurface text-xs font-semibold text-[#55657a] px-2.5 py-0.5 rounded-md">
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
                  className="text-[#245bcb]"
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
                <div className="text-2xl font-bold text-slate-900 tabular-nums">
                  {donutTotalCount}
                </div>
                <div className="text-xs text-[#55657a] font-semibold">
                  Total
                </div>
              </div>
            </div>

            <div className="space-y-3.5 text-xs">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 font-semibold text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#245bcb] shrink-0" />
                  <span>Public Swimming</span>
                </div>
                <div className="text-base font-bold text-slate-900 pl-4 tabular-nums">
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
                <div className="text-base font-bold text-slate-900 pl-4 tabular-nums">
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
        <div className="lg:col-span-7 overview-card p-5 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2 font-bold text-[#182638] text-base tracking-tight">
                <Activity className="w-4 h-4 text-[#245bcb]" />
                <span>Recent Counter Activity</span>
              </div>
              <Link
                href="/admin/bookings"
                className="text-xs font-semibold text-[#245bcb] hover:underline inline-flex items-center gap-1"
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
                    className="flex items-start justify-between gap-3 py-2 border-b border-white/60 last:border-b-0"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {act.type === "PAYMENT" ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : act.type === "BOOKING" ? (
                        <Calendar className="w-4 h-4 text-[#245bcb] shrink-0 mt-0.5" />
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
                        <span className="text-xs tabular-nums text-slate-400 tabular-nums">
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
                      <span className="tabular-nums font-bold text-slate-900 tabular-nums text-xs shrink-0">
                        {act.amount}
                      </span>
                    )}
                  </div>
                ))
              ) : (
                <div className="liquid-subsurface p-8 text-center rounded-xl space-y-1">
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
