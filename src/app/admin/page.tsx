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
  Users2,
  Zap,
  QrCode,
  UserPlus,
  ExternalLink,
} from "lucide-react";

export default function AdminOverviewPage() {
  const todayStr = useMemo(() => getPoolDate(), []);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [scheduleFilter, setScheduleFilter] = useState<"ALL" | "PUBLIC" | "FAMILY">("ALL");

  useEffect(() => {
    const fetchMetrics = async () => {
      try {
        const res = await fetch("/api/admin/metrics");
        const json = await res.json();
        setData(json);
      } catch (err) {
        console.error("Error fetching metrics", err);
      } finally {
        setLoading(false);
      }
    };
    fetchMetrics();
  }, []);

  if (loading) {
    return (
      <div className="p-16 text-center text-slate-400 bg-white/90 rounded-3xl border border-white flex flex-col items-center justify-center gap-3 shadow-[0_4px_20px_rgba(20,60,110,0.04)]">
        <div className="w-8 h-8 border-3 border-[#1D68BD] border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-semibold text-slate-600">Loading operations dashboard...</span>
      </div>
    );
  }

  const { metrics, todayBookings = [], currentTimeStr = "12:00" } = data || {};

  const publicBookings = todayBookings.filter((b: any) => b.type === "PUBLIC");
  const familyBookings = todayBookings.filter((b: any) => b.type === "FAMILY");

  const filteredSchedule =
    scheduleFilter === "PUBLIC"
      ? publicBookings
      : scheduleFilter === "FAMILY"
      ? familyBookings
      : todayBookings;

  // Donut chart logic (Pure dynamic, no fake demo data)
  const hasBookings = (metrics?.bookingsByType?.totalCount ?? 0) > 0;
  const donutPublicPct = hasBookings ? metrics.bookingsByType.publicPercentage : 0;
  const donutFamilyPct = hasBookings ? metrics.bookingsByType.familyPercentage : 0;
  const donutTotalCount = metrics?.bookingsByType?.totalCount ?? 0;
  const donutPublicCount = metrics?.bookingsByType?.publicCount ?? 0;
  const donutFamilyCount = metrics?.bookingsByType?.familyCount ?? 0;

  // All Booking Periods (Full Day 09:00 AM – 11:00 PM)
  const allBookingPeriods: any[] =
    data?.slotStatuses ||
    metrics?.slotStatuses || [
      { start: "09:00", end: "10:00", label: "09:00 AM – 10:00 AM", status: "Available" },
      { start: "10:00", end: "11:00", label: "10:00 AM – 11:00 AM", status: "Available" },
      { start: "11:00", end: "12:00", label: "11:00 AM – 12:00 PM", status: "Available" },
      { start: "12:00", end: "13:00", label: "12:00 PM – 01:00 PM", status: "Available" },
      { start: "13:00", end: "14:00", label: "01:00 PM – 02:00 PM", status: "Available" },
      { start: "14:00", end: "15:00", label: "02:00 PM – 03:00 PM", status: "Available" },
      { start: "15:00", end: "16:00", label: "03:00 PM – 04:00 PM", status: "Available" },
      { start: "16:00", end: "17:00", label: "04:00 PM – 05:00 PM", status: "Available" },
      { start: "17:00", end: "18:00", label: "05:00 PM – 06:00 PM", status: "Available" },
      { start: "18:00", end: "19:00", label: "06:00 PM – 07:00 PM", status: "Available" },
      { start: "19:00", end: "20:00", label: "07:00 PM – 08:00 PM", status: "Available" },
      { start: "20:00", end: "21:00", label: "08:00 PM – 09:00 PM", status: "Available" },
      { start: "21:00", end: "22:00", label: "09:00 PM – 10:00 PM", status: "Available" },
      { start: "22:00", end: "23:00", label: "10:00 PM – 11:00 PM", status: "Available" },
    ];

  // Activities logic
  const recentActivities = metrics?.recentActivities || [];

  return (
    <div className="space-y-4 text-slate-800">
      {/* 1. QUICK ACTIONS CARD (Replaces Welcome Card) */}
      <div className="relative rounded-3xl overflow-hidden shadow-[0_4px_25px_rgba(20,60,110,0.08)] border border-white/60">
        {/* Background Pool Photograph */}
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage: `url('https://images.unsplash.com/photo-1576013551627-0cc20b96c2a7?auto=format&fit=crop&w=2000&q=85')`,
          }}
        />
        {/* Aquatic Gradient Overlay */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#0C3B68]/95 via-[#135992]/90 to-[#1A6BA8]/80" />

        <div className="relative z-10 p-4 sm:p-5 text-white space-y-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-cyan-200 stroke-[2]" />
              <span className="text-xs sm:text-sm font-black text-white uppercase tracking-wider">
                Quick Actions
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-[11px] font-semibold text-cyan-100">
                <Clock className="w-3.5 h-3.5 text-cyan-200" />
                <span>9:00 AM – 11:00 PM • Public until 4:00 PM</span>
              </div>
              <span className="text-[11px] text-cyan-200 font-bold px-2.5 py-0.5 rounded-full bg-white/10 border border-white/20">
                Front Desk
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
            {/* 1. Walk-in */}
            <Link
              href="/admin/operations?action=walkin"
              className="flex items-center gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/25 backdrop-blur-md transition active:scale-[0.98] text-left group shadow-sm"
            >
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-emerald-400/25 text-emerald-300 flex items-center justify-center shrink-0 group-hover:scale-105 transition">
                <UserPlus className="w-4 h-4 sm:w-4.5 sm:h-4.5 stroke-[1.75]" />
              </div>
              <div className="min-w-0">
                <span className="text-xs sm:text-sm font-bold text-white block leading-tight truncate">
                  Walk-in
                </span>
                <span className="text-[10px] sm:text-[11px] text-cyan-200 block leading-tight truncate mt-0.5">
                  New entry
                </span>
              </div>
            </Link>

            {/* 2. Scan Pass */}
            <Link
              href="/admin/scan"
              className="flex items-center gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/25 backdrop-blur-md transition active:scale-[0.98] text-left group shadow-sm"
            >
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-sky-400/25 text-sky-200 flex items-center justify-center shrink-0 group-hover:scale-105 transition">
                <QrCode className="w-4 h-4 sm:w-4.5 sm:h-4.5 stroke-[1.75]" />
              </div>
              <div className="min-w-0">
                <span className="text-xs sm:text-sm font-bold text-white block leading-tight truncate">
                  Scan Pass
                </span>
                <span className="text-[10px] sm:text-[11px] text-cyan-200 block leading-tight truncate mt-0.5">
                  QR scanner
                </span>
              </div>
            </Link>

            {/* 3. Water Test */}
            <Link
              href="/admin/maintenance"
              className="flex items-center gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/25 backdrop-blur-md transition active:scale-[0.98] text-left group shadow-sm"
            >
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-teal-400/25 text-teal-200 flex items-center justify-center shrink-0 group-hover:scale-105 transition">
                <Droplets className="w-4 h-4 sm:w-4.5 sm:h-4.5 stroke-[1.75]" />
              </div>
              <div className="min-w-0">
                <span className="text-xs sm:text-sm font-bold text-white block leading-tight truncate">
                  Water Test
                </span>
                <span className="text-[10px] sm:text-[11px] text-cyan-200 block leading-tight truncate mt-0.5">
                  pH &amp; chlorine
                </span>
              </div>
            </Link>

            {/* 4. Settle Balances */}
            <Link
              href="/admin/payments"
              className="flex items-center gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/25 backdrop-blur-md transition active:scale-[0.98] text-left group shadow-sm"
            >
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-rose-400/25 text-rose-200 flex items-center justify-center shrink-0 group-hover:scale-105 transition">
                <Wallet className="w-4 h-4 sm:w-4.5 sm:h-4.5 stroke-[1.75]" />
              </div>
              <div className="min-w-0">
                <span className="text-xs sm:text-sm font-bold text-white block leading-tight truncate">
                  Collect Due
                </span>
                <span className="text-[10px] sm:text-[11px] text-cyan-200 block leading-tight truncate mt-0.5">
                  {metrics?.totalOutstanding > 0 ? `₹${metrics.totalOutstanding.toLocaleString("en-IN")}` : "0 due"}
                </span>
              </div>
            </Link>
          </div>
        </div>
      </div>

      {/* 2. TOP 5 KPI METRICS CARDS (Dynamic Data + Pastel Tinting) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* Metric 1: Today's Bookings (Soft Blue Tint) */}
        <div className="bg-[#F0F6FE] rounded-3xl p-4 border border-[#DBEAFE]/80 shadow-[0_4px_20px_rgba(30,70,120,0.04)] space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#DBEAFE] text-[#1D68BD] flex items-center justify-center shrink-0 shadow-sm">
              <Calendar className="w-4 h-4" />
            </div>
            <span className="text-xs font-semibold text-slate-600">Today's Bookings</span>
          </div>
          <div className="text-2xl font-black text-slate-900 tabular-nums">
            {metrics?.todayBookingsCount ?? 0}
          </div>
          <div className="text-[11px] text-emerald-600 font-bold flex items-center gap-0.5">
            <span>{metrics?.bookingsTrendText || "0 bookings today"}</span>
          </div>
        </div>

        {/* Metric 2: Today's Collections (Soft Amber/Cream Tint) */}
        <div className="bg-[#FEF9EE] rounded-3xl p-4 border border-[#FEEBC8]/80 shadow-[0_4px_20px_rgba(30,70,120,0.04)] space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#FEF3C7] text-[#D97706] flex items-center justify-center shrink-0 shadow-sm">
              <Coins className="w-4 h-4" />
            </div>
            <span className="text-xs font-semibold text-slate-600">Today's Collections</span>
          </div>
          <div className="text-2xl font-black text-slate-900 tabular-nums">
            ₹{((metrics?.todayCollections?.total ?? 0)).toLocaleString("en-IN")}
          </div>
          <div className="text-[11px] text-emerald-600 font-bold flex items-center gap-0.5">
            <span>{metrics?.collectionsTrendText || "0 collections today"}</span>
          </div>
        </div>

        {/* Metric 3: Monthly Revenue (Soft Purple Tint) */}
        <div className="bg-[#FAF5FF] rounded-3xl p-4 border border-[#F3E8FF]/80 shadow-[0_4px_20px_rgba(30,70,120,0.04)] space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#F3E8FF] text-[#9333EA] flex items-center justify-center shrink-0 shadow-sm">
              <BarChart3 className="w-4 h-4" />
            </div>
            <span className="text-xs font-semibold text-slate-600">Monthly Revenue</span>
          </div>
          <div className="text-2xl font-black text-slate-900 tabular-nums">
            ₹{((metrics?.monthlyRevenue ?? 0)).toLocaleString("en-IN")}
          </div>
          <div className="text-[11px] text-emerald-600 font-bold flex items-center gap-0.5">
            <span>{metrics?.monthlyTrendText || "Current month revenue"}</span>
          </div>
        </div>

        {/* Metric 4: Outstanding Balances (Soft Red/Rose Tint) */}
        <div className="bg-[#FEF2F2] rounded-3xl p-4 border border-[#FEE2E2]/80 shadow-[0_4px_20px_rgba(30,70,120,0.04)] space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#FEE2E2] text-[#DC2626] flex items-center justify-center shrink-0 shadow-sm">
              <Wallet className="w-4 h-4" />
            </div>
            <span className="text-xs font-semibold text-slate-600">Outstanding Balances</span>
          </div>
          <div className="text-2xl font-black text-[#DC2626] tabular-nums">
            ₹{((metrics?.totalOutstanding ?? 0)).toLocaleString("en-IN")}
          </div>
          <div className="text-[11px] text-slate-500 font-medium">
            {metrics?.outstandingBookingsCount ?? 0} bookings
          </div>
        </div>

        {/* Metric 5: Public Occupancy (Soft Emerald/Mint Tint) */}
        <div className="bg-[#F0FDF8] rounded-3xl p-4 border border-[#DCFCE7]/80 shadow-[0_4px_20px_rgba(30,70,120,0.04)] space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#DCFCE7] text-[#059669] flex items-center justify-center shrink-0 shadow-sm">
              <Users className="w-4 h-4" />
            </div>
            <span className="text-xs font-semibold text-slate-600">Public Occupancy</span>
          </div>
          <div className="text-2xl font-black text-slate-900 tabular-nums">
            {metrics?.liveOccupancy?.current ?? 0} <span className="text-sm font-normal text-slate-400">/ {metrics?.liveOccupancy?.maxCapacity ?? 25}</span>
          </div>
          <div className="flex items-center gap-2 pt-0.5">
            <div className="flex-1 bg-slate-200/80 rounded-full h-2 overflow-hidden">
              <div
                className="bg-[#10B981] h-full rounded-full transition-all duration-500"
                style={{ width: `${metrics?.liveOccupancy?.percentage ?? 0}%` }}
              />
            </div>
            <span className="text-[11px] font-bold text-slate-700 tabular-nums">
              {metrics?.liveOccupancy?.percentage ?? 0}%
            </span>
          </div>
        </div>
      </div>

      {/* 3. MIDDLE ROW: SCHEDULE, FAMILY SLOTS, MAINTENANCE (Exact match to Mockup Image 1) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Card 1: Today's Schedule (lg:col-span-5) */}
        <div className="lg:col-span-5 bg-white rounded-3xl p-5 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.05)] space-y-4">
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
              <Clock className="w-4 h-4 text-[#1D68BD]" />
              <span>Today's Schedule</span>
            </div>
            <Link href="/admin/bookings" className="text-xs font-bold text-[#1D68BD] hover:underline">
              View Calendar
            </Link>
          </div>

          {/* Filter Pills with Working Filters */}
          <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-2xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => setScheduleFilter("ALL")}
              className={`px-3 py-1 rounded-xl transition-all ${
                scheduleFilter === "ALL" ? "bg-[#1D68BD] text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              All ({todayBookings.length})
            </button>
            <button
              type="button"
              onClick={() => setScheduleFilter("PUBLIC")}
              className={`px-3 py-1 rounded-xl transition-all ${
                scheduleFilter === "PUBLIC" ? "bg-[#1D68BD] text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Public ({publicBookings.length})
            </button>
            <button
              type="button"
              onClick={() => setScheduleFilter("FAMILY")}
              className={`px-3 py-1 rounded-xl transition-all ${
                scheduleFilter === "FAMILY" ? "bg-[#1D68BD] text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Family ({familyBookings.length})
            </button>
          </div>

          {/* Schedule Timeline Rows (Dynamic) */}
          <div className="space-y-2 text-xs">
            {filteredSchedule.length > 0 ? (
              filteredSchedule.slice(0, 5).map((b: any, i: number) => {
                const isOngoing =
                  b.status === "CONFIRMED" &&
                  currentTimeStr >= b.startTime &&
                  currentTimeStr < b.endTime;
                const isUpcoming =
                  b.status === "CONFIRMED" && currentTimeStr < b.startTime;
                return (
                  <div key={b.id || i} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50/80 hover:bg-slate-100/60 transition">
                    <div className="font-semibold text-slate-900 tabular-nums">
                      {formatSlotTime(b.startTime)} – {formatSlotTime(b.endTime)}
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-500 font-medium">
                      <Users className="w-3.5 h-3.5 text-slate-400" />
                      <span>{b.guestCount}</span>
                    </div>
                    <div>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        b.type === "FAMILY" ? "bg-[#F3E8FF] text-[#7E22CE]" : "bg-[#E0F2FE] text-[#0369A1]"
                      }`}>
                        {b.type === "FAMILY" ? "Family (Exclusive)" : "Public"}
                      </span>
                    </div>
                    <div>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        isOngoing
                          ? "bg-[#DCFCE7] text-[#15803D]"
                          : isUpcoming
                          ? "bg-[#FEF3C7] text-[#B45309]"
                          : "bg-slate-200 text-slate-600"
                      }`}>
                        {isOngoing ? "Ongoing" : isUpcoming ? "Upcoming" : "Completed"}
                      </span>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-100 space-y-1">
                <Clock className="w-6 h-6 text-slate-300 mx-auto mb-1" />
                <p className="text-xs font-bold text-slate-600">No scheduled bookings for today</p>
                <p className="text-[11px] text-slate-400">
                  New reservations will appear here automatically.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Card 2: All Available Booking Periods (Full Day 09:00 AM – 11:00 PM: Public & Family - lg:col-span-4) */}
        <div className="lg:col-span-4 bg-white rounded-3xl p-5 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.05)] space-y-3.5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
              <Calendar className="w-4 h-4 text-[#1D68BD]" />
              <span>Available Booking Periods</span>
            </div>
            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-100">
              {allBookingPeriods.filter((s: any) => s.status === "Available").length} Open
            </span>
          </div>

          <div className="space-y-2 text-xs pt-0.5 max-h-[350px] overflow-y-auto pr-1">
            {allBookingPeriods.map((slot: any, i: number) => {
              const isAvailable = slot.status === "Available";
              const isBooked = slot.status === "Booked" || slot.status === "Full";
              const isPast = slot.status === "Past";

              const searchQuery = slot.bookingId || slot.customerName || slot.start;
              const bookingUrl = `/admin/bookings?search=${encodeURIComponent(searchQuery)}&date=${encodeURIComponent(slot.date || todayStr)}`;

              if (isBooked) {
                return (
                  <Link
                    key={`${slot.start}-${i}`}
                    href={bookingUrl}
                    title={`Click to view booking: ${slot.customerName || "Customer"} (${slot.label})`}
                    className="group flex items-center justify-between p-2.5 rounded-xl bg-purple-50/60 hover:bg-purple-100/80 border border-purple-200/70 transition active:scale-[0.99] font-semibold text-slate-800"
                  >
                    <div className="flex flex-col min-w-0 pr-2">
                      <div className="flex items-center gap-1.5">
                        <span className="tabular-nums font-bold text-slate-900">{slot.label}</span>
                        <ExternalLink className="w-3 h-3 text-[#7E22CE] opacity-60 group-hover:opacity-100 transition-opacity shrink-0" />
                      </div>
                      <div className="flex items-center gap-1 text-[11px] text-purple-950 mt-0.5 truncate">
                        <span className="font-extrabold truncate">
                          {slot.customerName || (slot.bookingType === "FAMILY" ? "Family Session" : "Public Reservation")}
                        </span>
                        {slot.guestCount && (
                          <span className="text-purple-700 font-medium shrink-0">
                            ({slot.guestCount} {slot.guestCount === 1 ? "guest" : "guests"})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold bg-[#F3E8FF] text-[#7E22CE] border border-purple-200 shadow-sm group-hover:bg-[#E9D5FF] transition">
                        Booked
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-purple-400 group-hover:text-purple-700 group-hover:translate-x-0.5 transition" />
                    </div>
                  </Link>
                );
              }

              return (
                <Link
                  key={`${slot.start}-${i}`}
                  href={slot.bookedGuests > 0 ? bookingUrl : "/admin/bookings"}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50/80 hover:bg-slate-100/60 transition font-semibold text-slate-800"
                >
                  <div className="flex flex-col min-w-0 pr-2">
                    <span className="tabular-nums">{slot.label}</span>
                    {slot.bookedGuests > 0 && !isPast && (
                      <span className="text-[10px] text-sky-700 font-medium">
                        {slot.bookedGuests}/{slot.maxCapacity} booked • {slot.remainingSpots} spots left
                      </span>
                    )}
                  </div>

                  <span
                    className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                      isPast
                        ? "bg-slate-100 text-slate-400"
                        : slot.bookedGuests > 0
                        ? "bg-sky-50 text-[#1D68BD] border border-sky-200"
                        : "bg-[#DCFCE7] text-[#15803D]"
                    }`}
                  >
                    {isPast ? "Past" : slot.bookedGuests > 0 ? `${slot.remainingSpots} Open` : "Available"}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>

        {/* Card 3: Maintenance & Water Check (Real Status Logic - lg:col-span-3) */}
        <div className="lg:col-span-3 bg-white rounded-3xl p-5 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.05)] flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-2 font-bold text-slate-900 text-sm mb-3">
              <Droplets className="w-4 h-4 text-[#1D68BD]" />
              <span>Maintenance &amp; Water Check</span>
            </div>

            <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        metrics?.maintenanceStatus?.dailyCleaning?.completed ? "text-emerald-500" : "text-amber-500"
                      }`}
                    />
                    <span className="text-slate-700 font-medium">Daily Cleaning</span>
                  </div>
                  <span className="text-[11px] text-slate-500 font-semibold">
                    {metrics?.maintenanceStatus?.dailyCleaning?.text || "Not logged today"}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        metrics?.maintenanceStatus?.chlorine?.ok ? "text-emerald-500" : "text-amber-500"
                      }`}
                    />
                    <span className="text-slate-700 font-medium">Chlorine Level</span>
                  </div>
                  <span className="text-[11px] text-slate-500 font-semibold">
                    {metrics?.maintenanceStatus?.chlorine?.text || "Pending"}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        metrics?.maintenanceStatus?.ph?.ok ? "text-emerald-500" : "text-amber-500"
                      }`}
                    />
                    <span className="text-slate-700 font-medium">pH Level</span>
                  </div>
                  <span className="text-[11px] text-slate-500 font-semibold">
                    {metrics?.maintenanceStatus?.ph?.text || "Pending"}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        metrics?.maintenanceStatus?.filterPump?.ok ? "text-emerald-500" : "text-amber-500"
                      }`}
                    />
                    <span className="text-slate-700 font-medium">Filter &amp; Pump</span>
                  </div>
                  <span className="text-[11px] text-slate-500 font-semibold">
                    {metrics?.maintenanceStatus?.filterPump?.status || "Pending"}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        metrics?.maintenanceStatus?.safetyEquipment?.ok ? "text-emerald-500" : "text-amber-500"
                      }`}
                    />
                    <span className="text-slate-700 font-medium">Safety Equipment</span>
                  </div>
                  <span className="text-[11px] text-slate-500 font-semibold">
                    {metrics?.maintenanceStatus?.safetyEquipment?.status || "Pending"}
                  </span>
                </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 text-right">
            <Link
              href="/admin/maintenance"
              className="text-xs font-bold text-[#1D68BD] hover:underline inline-flex items-center gap-1"
            >
              <span>View Details</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* 4. BOTTOM ROW: BOOKINGS BREAKDOWN & RECENT ACTIVITY */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Card 1: Today's Bookings by Type (Concentric Donut Chart - Dynamic Logic) */}
        <div className="lg:col-span-5 bg-white rounded-3xl p-5 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.05)] space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
              <Calendar className="w-4 h-4 text-[#1D68BD]" />
              <span>Today's Bookings by Type</span>
            </div>
            <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">
              Live Breakdown
            </span>
          </div>

          <div className="flex items-center justify-around gap-4 py-4">
            {/* Concentric Donut graphic */}
            <div className="relative w-36 h-36 flex items-center justify-center shrink-0">
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
                {/* Background circle */}
                <path
                  className="text-slate-100"
                  strokeWidth="4"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
                {/* Public swimming dynamic stroke */}
                <path
                  className="text-[#38BDF8]"
                  strokeDasharray={`${donutPublicPct}, 100`}
                  strokeWidth="4"
                  strokeLinecap="round"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
                {/* Family booking dynamic stroke */}
                <path
                  className="text-[#C084FC]"
                  strokeDasharray={`${donutFamilyPct}, 100`}
                  strokeDashoffset={`-${donutPublicPct}`}
                  strokeWidth="4"
                  strokeLinecap="round"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
              </svg>

              {/* Center text */}
              <div className="absolute text-center">
                <div className="text-2xl font-black text-slate-900 tabular-nums">
                  {donutTotalCount}
                </div>
                <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                  Bookings
                </div>
              </div>
            </div>

            {/* Legend with exact count and percentages */}
            <div className="space-y-3.5 text-xs">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-bold text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#38BDF8] shrink-0" />
                  <span>Public Swimming</span>
                </div>
                <div className="text-base font-black text-slate-900 pl-4 tabular-nums">
                  {donutPublicCount} <span className="text-xs font-semibold text-slate-500">({Math.round(donutPublicPct)}%)</span>
                </div>
              </div>

              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-bold text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#C084FC] shrink-0" />
                  <span>Family Booking</span>
                </div>
                <div className="text-base font-black text-slate-900 pl-4 tabular-nums">
                  {donutFamilyCount} <span className="text-xs font-semibold text-slate-500">({Math.round(donutFamilyPct)}%)</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: Recent Activity Feed (lg:col-span-7) */}
        <div className="lg:col-span-7 bg-white rounded-3xl p-5 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.05)] flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <Activity className="w-4 h-4 text-[#1D68BD]" />
                <span>Recent Activity</span>
              </div>
              <Link
                href="/admin/bookings"
                className="text-xs font-bold text-[#1D68BD] hover:underline inline-flex items-center gap-1"
              >
                <span>View all activity</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="space-y-2.5 text-xs">
              {recentActivities.length > 0 ? (
                recentActivities.map((act: any, idx: number) => (
                  <div key={act.id || idx} className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      {act.type === "PAYMENT" ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      ) : act.type === "BOOKING" ? (
                        <Calendar className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
                      ) : act.type === "WALKIN" ? (
                        <Users className="w-4 h-4 text-teal-500 shrink-0 mt-0.5" />
                      ) : act.type === "CANCELLATION" ? (
                        <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                      ) : (
                        <Clock className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <span className="font-semibold text-slate-800 block">{act.title}</span>
                        <span className="text-[10px] text-slate-400 tabular-nums">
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
                      <span className="font-bold text-slate-900 tabular-nums text-xs">{act.amount}</span>
                    )}
                  </div>
                ))
              ) : (
                <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-100 space-y-1">
                  <Activity className="w-6 h-6 text-slate-300 mx-auto mb-1" />
                  <p className="text-xs font-bold text-slate-600">No recent activity</p>
                  <p className="text-[11px] text-slate-400">
                    Live bookings and counter entries will appear here in real time.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
