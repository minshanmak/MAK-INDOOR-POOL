"use client";

import React, { useState, useEffect, useCallback, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Users,
  Clock,
  Sparkles,
  QrCode,
  UserCheck,
  Coins,
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Droplets,
  WifiOff,
  PhoneCall,
  Activity,
  Plus,
  Calendar,
  Hourglass,
  Printer,
} from "lucide-react";
import { formatPoolDate, formatPoolTime, formatSlotTime } from "@/lib/timezone";
import { offlineStore } from "@/lib/offline-store";
import CounterTimeline from "@/components/admin/CounterTimeline";
import WalkInSheetModal from "@/components/admin/WalkInSheetModal";
import SlotHoldModal from "@/components/admin/SlotHoldModal";
import WaterLogModal from "@/components/admin/WaterLogModal";
import EndOfDayModal from "@/components/admin/EndOfDayModal";
import StaffBookingModal from "@/components/admin/StaffBookingModal";
import WalkInCheckoutModal, { WalkInCheckoutTarget } from "@/components/admin/WalkInCheckoutModal";
import ThermalReceiptSlipModal, { ThermalSlipData } from "@/components/admin/ThermalReceiptSlip";

function AdminCounterDashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Dashboard Data State
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [notification, setNotification] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Modals Visibility & Workspace Tabs
  const [workspaceTab, setWorkspaceTab] = useState<"LIVE" | "WALKINS_LEDGER">("LIVE");
  const [walkInFilter, setWalkInFilter] = useState<"ALL" | "ACTIVE" | "CHECKED_OUT">("ALL");
  const [walkInsList, setWalkInsList] = useState<any[]>([]);
  const [isWalkInOpen, setIsWalkInOpen] = useState(false);
  const [isStaffBookingOpen, setIsStaffBookingOpen] = useState(false);
  const [isHoldOpen, setIsHoldOpen] = useState(false);
  const [isWaterLogOpen, setIsWaterLogOpen] = useState(false);
  const [isClosingOpen, setIsClosingOpen] = useState(false);
  const [checkoutWalkIn, setCheckoutWalkIn] = useState<WalkInCheckoutTarget | null>(null);
  const [thermalSlip, setThermalSlip] = useState<ThermalSlipData | null>(null);
  const [extendTarget, setExtendTarget] = useState<{
    session: any;
    hours: number;
    method: "CASH" | "UPI";
  } | null>(null);
  const [collectBalanceTarget, setCollectBalanceTarget] = useState<{
    id: string;
    customerName: string;
    balanceDue: number;
    method: "CASH" | "UPI";
    fromCheckout?: boolean;
  } | null>(null);

  // Handle URL deep links (?action=walkin, ?tab=walkins)
  useEffect(() => {
    const action = searchParams.get("action");
    const tab = searchParams.get("tab");
    if (action === "walkin") {
      setIsWalkInOpen(true);
    }
    if (tab === "walkins") {
      setWorkspaceTab("WALKINS_LEDGER");
    }
  }, [searchParams]);

  // Offline / Connectivity State
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);

  // Monitor connectivity
  useEffect(() => {
    const updateOnlineStatus = () => {
      const online = typeof navigator !== "undefined" ? navigator.onLine : true;
      setIsOnline(online);
      const queue = offlineStore.getPendingQueue();
      setPendingSyncCount(queue.filter((item) => item.status === "PENDING").length);
    };

    updateOnlineStatus();
    window.addEventListener("online", updateOnlineStatus);
    window.addEventListener("offline", updateOnlineStatus);

    return () => {
      window.removeEventListener("online", updateOnlineStatus);
      window.removeEventListener("offline", updateOnlineStatus);
    };
  }, []);

  // Fetch Dashboard Metrics + Today's Walk-ins Ledger
  const fetchDashboardMetrics = useCallback(async (isSilent = false) => {
    if (!isSilent) setRefreshing(true);
    try {
      const [metricsRes, walkinsRes] = await Promise.all([
        fetch("/api/admin/metrics"),
        fetch("/api/admin/walkins?status=all"),
      ]);
      if (!metricsRes.ok) throw new Error("Failed to load counter metrics.");
      const json = await metricsRes.json();
      setData(json);

      if (walkinsRes.ok) {
        const wJson = await walkinsRes.json();
        setWalkInsList(wJson.walkIns || []);
      }

      // Cache bookings locally for offline lookup
      if (json.todayBookings && Array.isArray(json.todayBookings)) {
        offlineStore.cacheTodayBookings(json.todayBookings);
      }
    } catch (err: any) {
      console.warn("Metrics load error:", err);
      // Fallback: If offline, retrieve cached data
      if (!isOnline) {
        const cachedBookings = offlineStore.getCachedTodayBookings();
        setData((prev: any) => ({
          ...prev,
          todayBookings: cachedBookings,
        }));
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isOnline]);

  useEffect(() => {
    fetchDashboardMetrics();
    // Auto-refresh every 30 seconds for live counter updates
    const interval = setInterval(() => {
      fetchDashboardMetrics(true);
    }, 30000);
    return () => clearInterval(interval);
  }, [fetchDashboardMetrics]);

  // Session Actions: Check Out
  const handleCheckoutSession = async (session: any) => {
    if (session.source === "WALKIN") {
      setCheckoutWalkIn(session);
      return;
    }

    if (session.source === "ONLINE" && session.balanceAmount > 0) {
      setCollectBalanceTarget({
        id: session.id,
        customerName: session.customerName,
        balanceDue: session.balanceAmount,
        method: "CASH",
        fromCheckout: true,
      });
      return;
    }

    if (!confirm(`Confirm check-out for ${session.customerName} (${session.guests} guests)?`)) {
      return;
    }

    setActionLoadingId(session.sessionId);
    try {
      if (session.source === "MEMBER") {
        const res = await fetch("/api/admin/memberships", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "CHECK_OUT_MEMBER", checkInId: session.id }),
        });
        if (!res.ok) throw new Error("Could not check out member session.");
      } else {
        const res = await fetch("/api/admin/bookings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bookingId: session.id, status: "COMPLETED" }),
        });
        if (!res.ok) throw new Error("Could not update booking status.");
      }

      setNotification({
        type: "success",
        message: `${session.customerName} checked out successfully.`,
      });
      fetchDashboardMetrics(true);
    } catch (err: any) {
      setNotification({
        type: "error",
        message: err.message || "Failed to check out session.",
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  // Session Actions: Extend
  const handleExtendSession = (session: any) => {
    if (!session.canExtend) return;
    if (session.source === "WALKIN") {
      setExtendTarget({ session, hours: 1, method: "CASH" });
      return;
    }
    router.push(`/admin/bookings?focus=${session.id}`);
  };

  const handleConfirmWalkInExtend = async () => {
    if (!extendTarget) return;
    const { session, hours, method } = extendTarget;
    const rate = session.ratePerHour || data?.metrics?.defaultPublicRate || 150;
    const additionalCharge = Math.round(session.guests * rate * hours * 100) / 100;

    setActionLoadingId(session.sessionId);
    try {
      const res = await fetch("/api/admin/walkins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "EXTEND",
          walkInId: session.id,
          durationHours: (session.durationHours || 1) + hours,
          collectedAmount: additionalCharge,
          paymentMethod: method,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not extend walk-in.");

      setExtendTarget(null);
      setNotification({
        type: "success",
        message: `${session.customerName} extended by ${hours}h (₹${additionalCharge} via ${method}).`,
      });
      fetchDashboardMetrics(true);
    } catch (err: any) {
      setNotification({
        type: "error",
        message: err.message || "Failed to extend session.",
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleCollectBookingBalance = async () => {
    if (!collectBalanceTarget) return;
    const { id, customerName, balanceDue, method, fromCheckout } = collectBalanceTarget;
    setActionLoadingId(`booking-${id}`);
    try {
      const res = await fetch("/api/admin/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "COLLECT_BALANCE",
          bookingId: id,
          paymentAmount: balanceDue,
          paymentMethod: method,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to collect balance.");

      if (fromCheckout) {
        const outRes = await fetch("/api/admin/bookings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bookingId: id, status: "COMPLETED" }),
        });
        if (!outRes.ok) throw new Error("Balance collected, but check-out failed.");
      }

      setCollectBalanceTarget(null);
      setNotification({
        type: "success",
        message: fromCheckout
          ? `Collected ₹${balanceDue} via ${method} and checked out ${customerName}.`
          : `Collected ₹${balanceDue} via ${method} from ${customerName}.`,
      });
      fetchDashboardMetrics(true);
    } catch (err: any) {
      setNotification({
        type: "error",
        message: err.message || "Failed to collect balance.",
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const buildWalkInSlip = (
    w: any,
    options?: { title?: string; overstayCollected?: number; depositRefunded?: number; dateOverride?: string }
  ): ThermalSlipData => {
    const addonSum = (w.addonOrders || []).reduce(
      (s: number, o: any) => s + (o.feeTotal || 0) + (o.depositTotal || 0),
      0
    );
    const overstay = options?.overstayCollected ?? w.overstaySettledAmount ?? 0;
    const baseSwim =
      w.calculatedCharge ?? Math.max(0, (w.collectedAmount || 0) - (w.overstaySettledAmount || 0));
    const totalPaid = (w.collectedAmount || 0) + addonSum;
    return {
      title: options?.title || (w.status === "CHECKED_OUT" ? "WALK-IN EXIT SLIP" : "WALK-IN ENTRY SLIP"),
      receiptNumber: w.receiptNumber || undefined,
      referenceId: w.id,
      customerName: w.customerName || `Walk-in (${w.visitorCount} Guests)`,
      customerPhone: w.customerPhone || null,
      sessionType: "PUBLIC WALK-IN",
      dateStr: options?.dateOverride || (w.checkInTime ? formatPoolDate(new Date(w.checkInTime)) : todayStr),
      timeWindow: w.checkInTime
        ? `${formatPoolTime(new Date(w.checkInTime), true)} (${w.durationHours || 1}h)`
        : undefined,
      guests: w.visitorCount,
      lockerNumber: w.lockerNumber || null,
      lineItems: [
        { label: `Pool Entry (${w.visitorCount}x)`, amount: baseSwim },
        ...(w.addonOrders || []).map((o: any) => ({
          label: `${o.itemName} x${o.quantity}${o.depositTotal > 0 ? " (Incl. Dep)" : ""}`,
          amount: (o.feeTotal || 0) + (o.depositTotal || 0),
        })),
        ...(overstay > 0 ? [{ label: "Overstay Settled", amount: overstay }] : []),
      ],
      totalAmount: totalPaid,
      paidAmount: totalPaid,
      refundedDeposit: options?.depositRefunded || undefined,
      paymentMethod: w.paymentMethod || "CASH",
    };
  };

  if (loading) {
    return (
      <div className="min-h-[500px] flex flex-col items-center justify-center gap-3 bg-white rounded-3xl p-8 border border-white shadow-sm">
        <div className="w-9 h-9 border-3 border-[#0284C7] border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-bold text-slate-600">Loading counter operations...</p>
      </div>
    );
  }

  const {
    currentMode = "PUBLIC",
    modeChangeInfo = "Operating normally",
    currentTimeStr = "12:00",
    todayStr = "",
    turnoverWarning,
    waterLogDue,
    outOfRangeAlert,
    metrics = {},
    activeSessions = [],
    pendingBalancesList = [],
    timelineData = {},
    todayBookings = [],
  } = data || {};

  const publicGauge = metrics.publicGauge || {
    currentSwimmers: 0,
    maxCapacity: 25,
    spotsRemaining: 25,
    cells: Array.from({ length: 25 }, (_, i) => ({ index: i + 1, isOccupied: false, colorTier: "sky" })),
    onlineBookingsCount: 0,
    walkInsCount: 0,
    memberSwimmersCount: 0,
    todayCash: 0,
    todayUpi: 0,
    todayTotal: 0,
    cashOutflows: 0,
    upiOutflows: 0,
  };

  const holdTtlMinutes = data?.holdTtlMinutes ?? metrics?.holdTtlMinutes ?? 15;

  const privateModeStatus = metrics.privateModeStatus;
  const overdueSessions = activeSessions.filter((s: any) => s.urgency === "OVERDUE");

  const openHourNum = metrics.operatingHours?.openHour ?? 9;
  const publicEndHourNum = metrics.operatingHours?.publicEndHour ?? 16;
  const openHourLabel = `${openHourNum % 12 === 0 ? 12 : openHourNum % 12}:00 ${openHourNum >= 12 ? "PM" : "AM"}`;
  const [curHourNum] = String(currentTimeStr || "12:00").split(":").map(Number);
  const nextPublicSessionText =
    curHourNum < openHourNum
      ? `Today at ${openHourLabel}`
      : privateModeStatus && curHourNum < publicEndHourNum && privateModeStatus.endTime < `${String(publicEndHourNum).padStart(2, "0")}:00`
      ? `Today after ${formatSlotTime(privateModeStatus.endTime)}`
      : `Tomorrow at ${openHourLabel}`;

  return (
    <div className="space-y-4 max-w-7xl mx-auto pb-12 font-sans">
      {/* 1. Offline Alert Strip (Persistent Amber Bar when offline or pending sync) */}
      {(!isOnline || pendingSyncCount > 0) && (
        <div className="p-3.5 bg-amber-500 text-white rounded-2xl flex items-center justify-between gap-3 text-xs font-bold shadow-sm">
          <div className="flex items-center gap-2.5">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              {!isOnline
                ? "Offline. Admissions and walk-ins are saved on this device."
                : `Connection restored — ${pendingSyncCount} offline record${pendingSyncCount > 1 ? "s" : ""} waiting to sync.`}
            </span>
          </div>
          <Link
            href="/admin/offline"
            className="px-3 py-1 bg-amber-700/80 hover:bg-amber-800 rounded-xl text-[11px] font-mono transition shrink-0"
          >
            {pendingSyncCount} pending sync →
          </Link>
        </div>
      )}

      {/* 2. Operations Status Bar */}
      <div className="bg-white rounded-3xl p-4 sm:p-5 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.04)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        {/* Left: Mode Badge & Change Notice */}
        <div className="flex items-center gap-3.5">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black text-xs shrink-0 ${
              currentMode === "PUBLIC"
                ? "bg-sky-50 text-[#0284C7] border border-sky-100"
                : currentMode === "PRIVATE"
                ? "bg-indigo-50 text-indigo-700 border border-indigo-100"
                : "bg-slate-100 text-slate-700 border border-slate-200"
            }`}
          >
            {currentMode === "PUBLIC" ? (
              <Users className="w-6 h-6 stroke-[1.75]" />
            ) : currentMode === "PRIVATE" ? (
              <Sparkles className="w-6 h-6 stroke-[1.75]" />
            ) : (
              <Clock className="w-6 h-6 stroke-[1.75]" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-black text-slate-900 tracking-tight">
                {currentMode === "PUBLIC"
                  ? "Public Swimming"
                  : currentMode === "PRIVATE"
                  ? "Private Family Session"
                  : "Pool Closed"}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${
                  currentMode === "PUBLIC"
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : currentMode === "PRIVATE"
                    ? "bg-indigo-50 text-indigo-700 border border-indigo-200"
                    : "bg-slate-100 text-slate-600 border border-slate-200"
                }`}
              >
                {currentMode}
              </span>
            </div>
            <p className="text-xs text-slate-500 font-medium mt-0.5 flex items-center gap-1.5">
              <span>{modeChangeInfo}</span>
              <span className="text-slate-300">•</span>
              <span className="font-mono text-slate-600">{currentTimeStr} IST</span>
            </p>
          </div>
        </div>

        {/* Right: Sync Status & Refresh */}
        <div className="flex items-center gap-2 self-start md:self-auto">
          {pendingSyncCount > 0 ? (
            <Link
              href="/admin/offline"
              className="px-3 py-1.5 rounded-2xl text-xs font-bold border bg-amber-50 hover:bg-amber-100 text-amber-700 border-amber-200 flex items-center gap-2 transition"
            >
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              <span>{pendingSyncCount} pending sync</span>
            </Link>
          ) : (
            <div
              className={`px-3 py-1.5 rounded-2xl text-xs font-bold border flex items-center gap-2 ${
                isOnline
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-700 border-amber-200"
              }`}
            >
              {isOnline ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span>Synced</span>
                </>
              ) : (
                <>
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>Offline</span>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => fetchDashboardMetrics()}
            disabled={refreshing}
            className="p-2.5 bg-slate-50 hover:bg-slate-100 active:scale-95 text-slate-600 rounded-2xl border border-slate-200 transition"
            title="Refresh dashboard data"
          >
            <RefreshCw className={`w-4 h-4 stroke-[1.75] ${refreshing ? "animate-spin text-[#0284C7]" : ""}`} />
          </button>
        </div>
      </div>

      {/* 3. Notification Toast */}
      {notification && (
        <div
          className={`p-4 rounded-2xl text-xs font-bold flex items-center justify-between gap-3 border ${
            notification.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
        >
          <div className="flex items-center gap-2">
            {notification.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 stroke-[1.75]" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 stroke-[1.75]" />
            )}
            <span>{notification.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="text-xs font-black underline ml-auto cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 4. Alert Strip (Overstays, 3:45 PM Clearing Warning, Water Safety Alert) */}
      <div className="space-y-2">
        {/* Overdue Alert */}
        {overdueSessions.length > 0 && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-center justify-between text-xs text-rose-900 font-bold">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 stroke-[1.75]" />
              <span>
                {overdueSessions.length} session{overdueSessions.length > 1 ? "s" : ""} overdue! Grace period exceeded.
                Review overtime billings below.
              </span>
            </div>
            <a href="#active-sessions" className="underline text-rose-700 text-xs font-black">
              View overdue
            </a>
          </div>
        )}

        {/* 3:45 PM Turnover Alert */}
        {turnoverWarning?.active && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-center justify-between text-xs text-amber-900 font-bold">
            <div className="flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-amber-600 shrink-0 stroke-[1.75]" />
              <span>{turnoverWarning.message}</span>
            </div>
            <span className="px-2.5 py-1 bg-amber-200/80 rounded-xl text-[11px] font-black uppercase text-amber-900">
              Clear pool
            </span>
          </div>
        )}

        {/* Water Log Due Alert */}
        {waterLogDue && (
          <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-2xl flex items-center justify-between text-xs text-sky-900 font-bold">
            <div className="flex items-center gap-2.5">
              <Droplets className="w-4 h-4 text-[#0284C7] shrink-0 stroke-[1.75]" />
              <span>Water safety reading is due now (chlorine &amp; pH verification).</span>
            </div>
            <button
              type="button"
              onClick={() => setIsWaterLogOpen(true)}
              className="px-3 py-1.5 bg-[#0284C7] hover:bg-[#0369a1] text-white rounded-xl text-xs font-bold transition shadow-sm"
            >
              Log water
            </button>
          </div>
        )}

        {/* Water Out of Range Alert */}
        {outOfRangeAlert && (
          <div className="p-3.5 bg-red-50 border border-red-300 rounded-2xl flex items-center justify-between text-xs text-red-900 font-bold">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 stroke-[1.75]" />
              <span>{outOfRangeAlert.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setIsWaterLogOpen(true)}
              className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition shadow-sm"
            >
              Re-test now
            </button>
          </div>
        )}
      </div>

      {/* 5. Quick Actions Row (>= 44px Touch Targets for Standing Tablet Staff) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        {/* Quick Action 1: Walk-in */}
        <button
          type="button"
          onClick={() => setIsWalkInOpen(true)}
          disabled={currentMode === "PRIVATE"}
          className={`min-h-[50px] p-3.5 rounded-2xl font-black text-xs flex items-center justify-center gap-2 transition shadow-sm active:scale-98 ${
            currentMode === "PRIVATE"
              ? "bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed"
              : "bg-[#0284C7] hover:bg-[#0369a1] text-white border border-[#0284C7]"
          }`}
        >
          <UserCheck className="w-4 h-4 stroke-[1.75]" />
          <span>Walk-in</span>
        </button>

        {/* Quick Action 2: Add Booking */}
        <button
          type="button"
          onClick={() => setIsStaffBookingOpen(true)}
          className="min-h-[50px] p-3.5 bg-white hover:bg-slate-50 active:scale-98 text-slate-900 border border-slate-200/90 rounded-2xl font-black text-xs flex items-center justify-center gap-2 transition shadow-sm"
        >
          <Calendar className="w-4 h-4 text-[#1D68BD] stroke-[1.75]" />
          <span>Add Booking</span>
        </button>

        {/* Quick Action 3: Scan QR */}
        <Link
          href="/admin/scan"
          className="min-h-[50px] p-3.5 bg-white hover:bg-slate-50 active:scale-98 text-slate-900 border border-slate-200/90 rounded-2xl font-black text-xs flex items-center justify-center gap-2 transition shadow-sm"
        >
          <QrCode className="w-4 h-4 text-[#0284C7] stroke-[1.75]" />
          <span>Scan QR</span>
        </Link>

        {/* Quick Action 4: Hold Slot */}
        <button
          type="button"
          onClick={() => setIsHoldOpen(true)}
          className="min-h-[50px] p-3.5 bg-white hover:bg-slate-50 active:scale-98 text-slate-900 border border-slate-200/90 rounded-2xl font-black text-xs flex items-center justify-center gap-2 transition shadow-sm"
        >
          <PhoneCall className="w-4 h-4 text-purple-600 stroke-[1.75]" />
          <span>Hold slot</span>
        </button>

        {/* Quick Action 5: Cash Balance */}
        <button
          type="button"
          onClick={() => setIsClosingOpen(true)}
          className="min-h-[50px] p-3.5 bg-white hover:bg-slate-50 active:scale-98 text-slate-900 border border-slate-200/90 rounded-2xl font-black text-xs flex items-center justify-center gap-2 transition shadow-sm"
        >
          <Coins className="w-4 h-4 text-emerald-600 stroke-[1.75]" />
          <span>Cash balance</span>
        </button>

        {/* Quick Action 6: Log Water */}
        <button
          type="button"
          onClick={() => setIsWaterLogOpen(true)}
          className="min-h-[50px] p-3.5 bg-white hover:bg-slate-50 active:scale-98 text-slate-900 border border-slate-200/90 rounded-2xl font-black text-xs flex items-center justify-center gap-2 transition shadow-sm"
        >
          <Droplets className="w-4 h-4 text-[#0284C7] stroke-[1.75]" />
          <span>Log water</span>
        </button>
      </div>

      {/* Workspace Sub-Tabs: Live Pool Control vs Full Walk-ins Ledger */}
      <div className="bg-white rounded-2xl p-1.5 border border-white shadow-sm inline-flex items-center gap-1.5 text-xs">
        <button
          type="button"
          onClick={() => setWorkspaceTab("LIVE")}
          className={`px-4 py-2 rounded-xl font-extrabold transition flex items-center gap-2 ${
            workspaceTab === "LIVE"
              ? "bg-slate-900 text-white shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
          <span>Live Pool Control</span>
        </button>
        <button
          type="button"
          onClick={() => setWorkspaceTab("WALKINS_LEDGER")}
          className={`px-4 py-2 rounded-xl font-extrabold transition flex items-center gap-2 ${
            workspaceTab === "WALKINS_LEDGER"
              ? "bg-[#1D68BD] text-white shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <UserCheck className="w-3.5 h-3.5" />
          <span>Walk-ins Ledger ({walkInsList.length})</span>
        </button>
      </div>

      {/* 6. MODE-SPECIFIC OPERATIONAL PANELS (Shown on both or Live Control) */}

      {/* A. PUBLIC MODE: 25-Cell Segmented Bar & Counter Summary */}
      {currentMode !== "PRIVATE" && (
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.04)] space-y-5">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-slate-400">
                  Public Occupancy Meter
                </span>
                <span className="text-[10px] bg-sky-50 text-[#0284C7] font-bold px-2 py-0.5 rounded-full">
                  Cap: {publicGauge.maxCapacity} Max
                </span>
              </div>
              <div className="flex items-baseline gap-2 mt-1">
                <h3 className="text-3xl font-black text-slate-900 font-mono tracking-tight">
                  {publicGauge.currentSwimmers}
                  <span className="text-lg font-bold text-slate-400"> / {publicGauge.maxCapacity}</span>
                </h3>
                <span className="text-xs font-bold text-slate-500">
                  ({publicGauge.spotsRemaining} spot{publicGauge.spotsRemaining === 1 ? "" : "s"} remaining)
                </span>
              </div>
            </div>

            {/* Quick Chips (sum equals currentSwimmers) */}
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <span className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 font-semibold flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-slate-400 stroke-[1.75]" />
                <span>{publicGauge.onlineBookingsCount} online</span>
              </span>
              <span className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 font-semibold flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-slate-400 stroke-[1.75]" />
                <span>{publicGauge.walkInsCount} walk-in</span>
              </span>
              <span className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 font-semibold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-slate-400 stroke-[1.75]" />
                <span>{publicGauge.memberSwimmersCount ?? 0} member</span>
              </span>
            </div>
          </div>

          {/* Segmented Bar */}
          <div className="space-y-2">
            <div
              className="grid gap-1 sm:gap-1.5 h-10 w-full rounded-2xl p-1.5 bg-slate-100 border border-slate-200/60 overflow-hidden"
              style={{ gridTemplateColumns: `repeat(${publicGauge.maxCapacity}, minmax(0, 1fr))` }}
            >
              {publicGauge.cells.map((cell: any) => {
                let cellClass = "bg-slate-200/80"; // Empty cell default
                if (cell.isOccupied) {
                  if (cell.colorTier === "red") cellClass = "bg-red-500 shadow-sm shadow-red-500/40";
                  else if (cell.colorTier === "amber") cellClass = "bg-amber-500 shadow-sm shadow-amber-500/40";
                  else cellClass = "bg-[#0284C7] shadow-sm shadow-sky-600/40";
                }

                return (
                  <div
                    key={cell.index}
                    className={`h-full rounded-md transition-all duration-300 relative group ${cellClass}`}
                    title={`Spot ${cell.index} of ${publicGauge.maxCapacity}: ${cell.isOccupied ? "Occupied" : "Available"}`}
                  >
                    <span className="sr-only">Spot {cell.index}</span>
                  </div>
                );
              })}
            </div>

            {/* Color Legend */}
            {(() => {
              const normalEnd = Math.max(1, Math.floor(publicGauge.maxCapacity * 0.76));
              const busyStart = normalEnd + 1;
              const hardCapStart = Math.max(busyStart, Math.floor(publicGauge.maxCapacity * 0.92) + 1);
              const busyEnd = Math.max(busyStart, hardCapStart - 1);
              return (
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400 px-1 pt-1">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#0284C7]" />
                    <span>Normal (1–{normalEnd})</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
                    <span>Busy ({busyStart}–{busyEnd})</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-red-500" />
                    <span>Hard Cap ({hardCapStart}–{publicGauge.maxCapacity})</span>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* B. PRIVATE MODE: Active Exclusive Booking & Headcount Billing */}
      {currentMode === "PRIVATE" && (
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-indigo-100 shadow-[0_4px_20px_rgba(20,60,110,0.04)] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <span className="text-xs font-black uppercase tracking-wider text-indigo-700 block">
                Exclusive Private Session
              </span>
              <h3 className="text-2xl font-black text-slate-900 tracking-tight mt-0.5">
                {privateModeStatus ? privateModeStatus.customerName : "No Active Private Booking"}
              </h3>
              {privateModeStatus && (
                <p className="text-xs text-slate-500 font-medium">
                  {privateModeStatus.startTime} – {privateModeStatus.endTime} IST ({privateModeStatus.bookingId})
                </p>
              )}
            </div>

            {privateModeStatus?.balanceDue > 0 && (
              <div className="px-4 py-2 bg-rose-50 border border-rose-200 rounded-2xl text-rose-800 text-xs font-bold flex items-center gap-3">
                <div className="text-right">
                  <span className="text-[10px] uppercase block text-rose-600">Balance due</span>
                  <span className="text-lg font-black font-mono">₹{privateModeStatus.balanceDue}</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setCollectBalanceTarget({
                      id: privateModeStatus.bookingId,
                      customerName: privateModeStatus.customerName,
                      balanceDue: privateModeStatus.balanceDue,
                      method: "CASH",
                    })
                  }
                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition shadow-sm"
                >
                  Collect
                </button>
              </div>
            )}
          </div>

          {privateModeStatus ? (
            <div className="space-y-4">
              {/* Buffer Overrun Conflict Banner */}
              {privateModeStatus.bufferConflict && (
                <div className="p-4 bg-red-500 text-white rounded-2xl text-xs font-bold flex items-start gap-3 shadow-sm">
                  <AlertTriangle className="w-5 h-5 shrink-0 stroke-[1.75]" />
                  <div>
                    <h4 className="font-black text-sm">Turnover Buffer Conflict</h4>
                    <p className="text-red-100 mt-0.5">{privateModeStatus.bufferConflictMessage}</p>
                  </div>
                </div>
              )}

              {/* Headcount breakdown */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Total swimmers</span>
                  <span className="text-xl font-black text-slate-900 font-mono mt-0.5 block">
                    {privateModeStatus.guestCount}
                    <span className="text-xs text-slate-400 font-normal"> / {publicGauge.maxCapacity} cap</span>
                  </span>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Included guests</span>
                  <span className="text-xl font-black text-emerald-700 font-mono mt-0.5 block">
                    {privateModeStatus.includedCount ?? 12}{" "}
                    <span className="text-xs text-slate-400 font-normal">in base price</span>
                  </span>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Extra guests</span>
                  <span className="text-xl font-black text-amber-600 font-mono mt-0.5 block">
                    {privateModeStatus.extraGuests}{" "}
                    <span className="text-xs text-slate-400 font-normal">
                      @ ₹{privateModeStatus.extraGuestRate ?? 100}/hr
                    </span>
                  </span>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Extra billing</span>
                  <span className="text-xl font-black text-slate-900 font-mono mt-0.5 block">
                    ₹{privateModeStatus.extraBillingAmount}
                  </span>
                </div>
              </div>

              {/* Next Booking & Turnover Task */}
              {privateModeStatus.nextBooking && (
                <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                      <Sparkles className="w-5 h-5 stroke-[1.75]" />
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-indigo-600 block">
                        Next private session
                      </span>
                      <span className="font-extrabold text-slate-900 block mt-0.5">
                        {privateModeStatus.nextBooking.customerName} ({privateModeStatus.nextBooking.guestCount} guests)
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Starts at {privateModeStatus.nextBooking.startTime} IST
                      </span>
                    </div>
                  </div>

                  <div className="px-3 py-1.5 bg-white rounded-xl border border-indigo-200 text-indigo-900 font-bold text-xs">
                    15-min &ldquo;Filter and clean&rdquo; turnover scheduled
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-8 text-center text-slate-400 bg-slate-50 rounded-2xl">
              <p className="text-xs font-semibold">The pool is currently in private evening hours.</p>
            </div>
          )}
        </div>
      )}

      {/* Today's Net Collections Strip (Visible across Public, Private & Closed modes) */}
      <div className="bg-white rounded-3xl p-4 sm:p-5 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.04)] grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70">
          <span className="text-[10px] text-slate-400 font-bold uppercase block">Cash drawer (Net)</span>
          <span className="text-base font-black text-slate-900 font-mono mt-0.5 block">
            ₹{(metrics.todayCollections?.netCash ?? publicGauge.todayCash).toLocaleString("en-IN")}
          </span>
          {(publicGauge.cashOutflows ?? 0) > 0 && (
            <span className="text-[10px] text-amber-700 font-medium block mt-0.5">
              Gross ₹{(publicGauge.grossCash ?? 0).toLocaleString("en-IN")} − ₹{publicGauge.cashOutflows} out
            </span>
          )}
        </div>
        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70">
          <span className="text-[10px] text-slate-400 font-bold uppercase block">UPI net collections</span>
          <span className="text-base font-black text-purple-700 font-mono mt-0.5 block">
            ₹{(metrics.todayCollections?.netUpi ?? publicGauge.todayUpi).toLocaleString("en-IN")}
          </span>
          {(publicGauge.upiOutflows ?? 0) > 0 && (
            <span className="text-[10px] text-amber-700 font-medium block mt-0.5">
              Gross ₹{(publicGauge.grossUpi ?? 0).toLocaleString("en-IN")} − ₹{publicGauge.upiOutflows} out
            </span>
          )}
        </div>
        <div className="col-span-2 sm:col-span-1 p-3 rounded-2xl bg-sky-50/60 border border-sky-100">
          <span className="text-[10px] text-sky-700 font-bold uppercase block">Today net revenue</span>
          <span className="text-base font-black text-[#0284C7] font-mono mt-0.5 block">
            ₹{publicGauge.todayTotal.toLocaleString("en-IN")}
          </span>
        </div>
      </div>

      {/* WALK-INS LEDGER TAB: Full Daily Counter History, Overdue Check & 80mm Re-print */}
      {workspaceTab === "WALKINS_LEDGER" && (
        <div className="bg-white rounded-3xl border border-white shadow-[0_4px_20px_rgba(20,60,110,0.05)] overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <h2 className="font-extrabold text-sm text-slate-900">Walk-in Visitors &amp; Overstay Ledger</h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                All counter admissions, physical exits, held locker deposits, and 80mm slip re-prints
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {(["ALL", "ACTIVE", "CHECKED_OUT"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setWalkInFilter(f)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    walkInFilter === f
                      ? "bg-[#1D68BD] text-white"
                      : "bg-slate-100 text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {f === "ALL" ? "All" : f === "ACTIVE" ? "In Pool" : "Checked Out"}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            {(() => {
              const filteredWalkIns = walkInsList.filter((w) =>
                walkInFilter === "ALL" ? true : w.status === walkInFilter
              );
              if (filteredWalkIns.length === 0) {
                return (
                  <div className="p-8 text-center text-slate-400 text-xs">
                    No walk-in visitors match the selected filter.
                  </div>
                );
              }
              return (
                <table className="w-full text-left text-xs text-slate-700">
                  <thead className="bg-slate-50/70 border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    <tr>
                      <th className="px-5 py-3.5">Status</th>
                      <th className="px-5 py-3.5">Swimmers / Locker</th>
                      <th className="px-5 py-3.5">Entry</th>
                      <th className="px-5 py-3.5">Duration</th>
                      <th className="px-5 py-3.5">Timer / Overdue</th>
                      <th className="px-5 py-3.5">Collected</th>
                      <th className="px-5 py-3.5">Method</th>
                      <th className="px-5 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredWalkIns.map((w) => (
                      <tr key={w.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
                              w.status === "ACTIVE"
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : "bg-slate-100 text-slate-600 border border-slate-200"
                            }`}
                          >
                            {w.status === "ACTIVE" ? "In Pool" : "Checked Out"}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="font-bold text-slate-900">
                            {w.visitorCount} {w.visitorCount === 1 ? "Swimmer" : "Swimmers"}
                          </div>
                          {w.customerName && (
                            <div className="text-[11px] text-slate-500">
                              {w.customerName} {w.customerPhone ? `(${w.customerPhone})` : ""}
                            </div>
                          )}
                          {(w.lockerNumber || w.heldDepositAmount > 0) && (
                            <div className="flex gap-1 mt-1">
                              {w.lockerNumber && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-mono font-bold">
                                  #{w.lockerNumber}
                                </span>
                              )}
                              {w.heldDepositAmount > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                                  Dep ₹{w.heldDepositAmount}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-3.5 font-mono text-slate-600">
                          {formatPoolTime(new Date(w.checkInTime), true)}
                        </td>
                        <td className="px-5 py-3.5">{w.durationHours || 1} hr</td>
                        <td className="px-5 py-3.5">
                          {w.status === "ACTIVE" ? (
                            w.isOverdue ? (
                              <div>
                                <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white animate-pulse">
                                  Overdue +{w.overdueMinutes}m
                                </span>
                                {w.projectedOverstayCharge > 0 && (
                                  <div className="text-[10px] font-bold text-rose-700 font-mono mt-0.5">
                                    Due +₹{w.projectedOverstayCharge}
                                  </div>
                                )}
                              </div>
                            ) : w.isGracePeriod ? (
                              <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                                Grace ({w.overdueMinutes}m/5m)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700">
                                <Hourglass className="w-3 h-3" />
                                {w.remainingMinutes}m left
                              </span>
                            )
                          ) : (
                            <span className="text-slate-400 text-[11px]">
                              {w.overstaySettledAmount > 0 ? `+₹${w.overstaySettledAmount} overstay` : "Completed"}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 font-extrabold text-slate-900 tabular-nums">
                          ₹{w.collectedAmount}
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                            {w.paymentMethod}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setThermalSlip(buildWalkInSlip(w))}
                              title="Print 80mm Slip"
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            {w.status === "ACTIVE" && (
                              <button
                                type="button"
                                onClick={() => setCheckoutWalkIn(w)}
                                className={`px-3 py-1 rounded-xl text-white font-bold text-[11px] ${
                                  w.isOverdue
                                    ? "bg-rose-600 hover:bg-rose-700"
                                    : "bg-[#1D68BD] hover:bg-[#155299]"
                                }`}
                              >
                                {w.isOverdue ? "Settle & Out" : "Check Out"}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              );
            })()}
          </div>
        </div>
      )}

      {/* LIVE POOL CONTROL TAB */}
      {workspaceTab === "LIVE" && (
      <>
      {/* 7. ACTIVE SESSIONS LIST (Sorted by Urgency: OVERDUE, EXPIRING_SOON, ACTIVE) */}
      <div id="active-sessions" className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">Active Sessions</h3>
            <p className="text-xs text-slate-500">Swimmers currently in pool, sorted by urgency</p>
          </div>
          <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-bold font-mono">
            {activeSessions.length} active
          </span>
        </div>

        {activeSessions.length === 0 ? (
          <div className="p-10 text-center bg-white rounded-3xl border border-slate-100 text-slate-400 space-y-2">
            <Users className="w-8 h-8 mx-auto text-slate-300 stroke-[1.75]" />
            <p className="text-xs font-bold text-slate-600">No swimmers currently checked into pool.</p>
            <p className="text-[11px] text-slate-400">Admit arrivals via Scan QR or record a Walk-in above.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {activeSessions.map((session: any) => {
              const isOverdue = session.urgency === "OVERDUE";
              const isExpiring = session.urgency === "EXPIRING_SOON";

              return (
                <div
                  key={session.sessionId}
                  className={`rounded-3xl p-5 border transition-all shadow-sm flex flex-col justify-between gap-4 ${
                    isOverdue
                      ? "bg-rose-50/70 border-rose-300 shadow-rose-200/50"
                      : isExpiring
                      ? "bg-amber-50/70 border-amber-300 shadow-amber-200/50"
                      : "bg-white border-slate-200/90 hover:border-slate-300"
                  }`}
                >
                  {/* Card Header */}
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                              session.sessionType === "FAMILY"
                                ? "bg-purple-100 text-purple-800"
                                : "bg-sky-100 text-sky-800"
                            }`}
                          >
                            {session.sessionType === "FAMILY" ? "Private" : "Public"}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-600 uppercase">
                            {session.source}
                          </span>
                        </div>
                        <h4 className="font-extrabold text-sm text-slate-900 mt-1 truncate">
                          {session.customerName}
                        </h4>
                        <p className="text-[11px] text-slate-500 font-mono">{session.id}</p>
                      </div>

                      {/* Urgency Badge */}
                      <span
                        className={`px-2.5 py-1 rounded-xl text-[10px] font-black uppercase shrink-0 ${
                          isOverdue
                            ? "bg-rose-600 text-white animate-pulse"
                            : session.isGracePeriod
                            ? "bg-amber-500 text-white"
                            : isExpiring
                            ? "bg-amber-500 text-white"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {isOverdue
                          ? "Overdue"
                          : session.isGracePeriod
                          ? "Grace"
                          : isExpiring
                          ? "Ending soon"
                          : "Active"}
                      </span>
                    </div>

                    {/* Guest Count & Timing */}
                    <div className="mt-3.5 pt-3 border-t border-slate-200/70 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">Swimmers</span>
                        <span className="font-black text-slate-900 mt-0.5 block">{session.guests} guests</span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">Slot</span>
                        <span className="font-bold text-slate-700 font-mono mt-0.5 block">
                          {session.startTime} – {session.plannedEndTime}
                        </span>
                      </div>
                    </div>

                    {/* Overtime & Countdown banner */}
                    {isOverdue ? (
                      <div className="mt-3 p-2.5 rounded-xl bg-rose-100/90 text-rose-900 text-[11px] font-bold space-y-1">
                        <div className="flex justify-between items-center">
                          <span>Overtime:</span>
                          <span className="font-mono text-rose-950 font-black">{session.overdueMinutes} mins</span>
                        </div>
                        {session.projectedOverstayCharge > 0 && (
                          <div className="flex justify-between items-center text-rose-700 border-t border-rose-200/80 pt-1">
                            <span>Projected extra charge:</span>
                            <span className="font-black font-mono">₹{session.projectedOverstayCharge}</span>
                          </div>
                        )}
                      </div>
                    ) : session.isGracePeriod ? (
                      <div className="mt-3 flex items-center justify-between text-xs font-bold text-amber-800 bg-amber-100/80 px-3 py-2 rounded-xl">
                        <span>Grace period (5m max):</span>
                        <span className="font-mono font-black">{session.overdueMinutes}m / 5m</span>
                      </div>
                    ) : (
                      <div className="mt-3 flex items-center justify-between text-xs font-semibold text-slate-500 bg-slate-50 px-3 py-2 rounded-xl">
                        <span>Time remaining:</span>
                        <span className={`font-mono font-black ${isExpiring ? "text-amber-700" : "text-slate-900"}`}>
                          {session.remainingMinutes} mins
                        </span>
                      </div>
                    )}

                    {/* Locker & Held Deposit indicators if applicable */}
                    {(session.lockerNumber || session.heldDepositAmount > 0) && (
                      <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-bold">
                        {session.lockerNumber && (
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">
                            Locker #{session.lockerNumber}
                          </span>
                        )}
                        {session.heldDepositAmount > 0 && (
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                            Deposit ₹{session.heldDepositAmount} Held
                          </span>
                        )}
                      </div>
                    )}

                    {/* Balance due indicator + quick collect if applicable */}
                    {session.balanceAmount > 0 && (
                      <div className="mt-2 text-[11px] font-bold text-rose-700 bg-rose-50/80 border border-rose-200/70 rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <span>Due: <span className="font-mono font-black">₹{session.balanceAmount}</span></span>
                        <button
                          type="button"
                          onClick={() =>
                            setCollectBalanceTarget({
                              id: session.id,
                              customerName: session.customerName,
                              balanceDue: session.balanceAmount,
                              method: "CASH",
                            })
                          }
                          className="px-2 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold"
                        >
                          Collect
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Card Actions (>= 44px Touch Targets) */}
                  <div
                    className={`pt-2 border-t border-slate-200/60 grid gap-2 ${
                      session.canExtend ? "grid-cols-2" : "grid-cols-1"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleCheckoutSession(session)}
                      disabled={actionLoadingId === session.sessionId}
                      className="min-h-[44px] py-2 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm"
                    >
                      {actionLoadingId === session.sessionId ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 stroke-[1.75]" />
                      )}
                      <span>Check out</span>
                    </button>

                    {session.canExtend && (
                      <button
                        type="button"
                        onClick={() => handleExtendSession(session)}
                        disabled={actionLoadingId === session.sessionId}
                        className="min-h-[44px] py-2 px-3 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5"
                      >
                        <Plus className="w-3.5 h-3.5 text-[#0284C7] stroke-[1.75]" />
                        <span>{session.source === "WALKIN" ? "Extend" : "Manage"}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 8. DUAL-LANE HORIZONTAL TIMELINE */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.04)] space-y-4">
        <div>
          <h3 className="text-base font-extrabold text-slate-900">Today's Schedule &amp; Lanes</h3>
          <p className="text-xs text-slate-500">Public lane heat strip, private lane blocks, and 15-minute cleaning buffers</p>
        </div>

        <CounterTimeline
          bookings={todayBookings}
          currentTimeStr={currentTimeStr}
          bufferMinutes={timelineData.bufferMinutes || 15}
          openHour={metrics.operatingHours?.openHour}
          publicEndHour={metrics.operatingHours?.publicEndHour}
          closeHour={metrics.operatingHours?.closeHour}
        />
      </div>

      {/* 9. PENDING BALANCES LIST (Bookings with unpaid balance) */}
      {pendingBalancesList.length > 0 && (
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.04)] space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Pending Balances</h3>
              <p className="text-xs text-slate-500">Bookings requiring counter settlement</p>
            </div>
            <span className="px-3 py-1 bg-rose-50 text-rose-700 text-xs font-bold rounded-xl border border-rose-200">
              ₹{pendingBalancesList.reduce((sum: number, b: any) => sum + b.balanceDue, 0)} total
            </span>
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            {pendingBalancesList.map((item: any) => (
              <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <span className="font-bold text-slate-900 block">{item.customerName}</span>
                  <span className="text-slate-500 text-[11px]">
                    {item.slotTime} • {item.guestCount} guests • Ref: {item.id}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <span className="font-mono font-black text-rose-600 text-sm block">₹{item.balanceDue}</span>
                    <span className="text-[10px] text-slate-400">Advance ₹{item.advancePaid} paid</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setCollectBalanceTarget({
                        id: item.id,
                        customerName: item.customerName,
                        balanceDue: item.balanceDue,
                        method: "CASH",
                      })
                    }
                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold transition shadow-sm"
                  >
                    Collect
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      </>
      )}

      {/* MODALS */}
      <WalkInSheetModal
        isOpen={isWalkInOpen}
        onClose={() => setIsWalkInOpen(false)}
        currentOccupancy={publicGauge.currentSwimmers}
        maxCapacity={publicGauge.maxCapacity}
        ratePerHour={metrics.defaultPublicRate || 150}
        isPrivateSessionActive={currentMode === "PRIVATE"}
        nextPublicSessionText={nextPublicSessionText}
        onSuccess={() => {
          setNotification({ type: "success", message: "Walk-in admitted successfully." });
          fetchDashboardMetrics(true);
        }}
      />

      <StaffBookingModal
        isOpen={isStaffBookingOpen}
        onClose={() => setIsStaffBookingOpen(false)}
        onSuccess={() => {
          setIsStaffBookingOpen(false);
          setNotification({ type: "success", message: "Booking created successfully." });
          fetchDashboardMetrics(true);
        }}
      />

      <SlotHoldModal
        isOpen={isHoldOpen}
        onClose={() => setIsHoldOpen(false)}
        holdTtlMinutes={holdTtlMinutes}
        maxCapacity={publicGauge.maxCapacity}
        onSuccess={(holdData: any) => {
          setIsHoldOpen(false);
          const duration = holdData?.holdTtlMinutes || holdTtlMinutes;
          setNotification({ type: "success", message: `Slot soft hold reserved for ${duration} minutes.` });
          fetchDashboardMetrics(true);
        }}
      />

      <WaterLogModal
        isOpen={isWaterLogOpen}
        onClose={() => setIsWaterLogOpen(false)}
        onSuccess={() => {
          setIsWaterLogOpen(false);
          setNotification({ type: "success", message: "Water reading recorded successfully." });
          fetchDashboardMetrics(true);
        }}
      />

      <EndOfDayModal
        isOpen={isClosingOpen}
        onClose={() => setIsClosingOpen(false)}
        expectedData={{
          expectedCash: metrics.todayCollections?.netCash ?? publicGauge.todayCash,
          expectedUpi: metrics.todayCollections?.netUpi ?? publicGauge.todayUpi,
          onlineAdvances: metrics.todayCollections?.gateway || 0,
          cashOutflows: metrics.todayCollections?.cashRefunds ?? publicGauge.cashOutflows ?? 0,
          upiOutflows: metrics.todayCollections?.upiRefunds ?? publicGauge.upiOutflows ?? 0,
          pendingBalances: pendingBalancesList.map((b: any) => ({
            bookingId: b.id,
            customerName: b.customerName,
            customerPhone: b.customerPhone,
            unpaidBalance: b.balanceDue,
          })),
        }}
        onSuccess={() => {
          setIsClosingOpen(false);
          setNotification({ type: "success", message: "Day register closed and balanced." });
          fetchDashboardMetrics(true);
        }}
      />

      <WalkInCheckoutModal
        walkIn={checkoutWalkIn}
        onClose={() => setCheckoutWalkIn(null)}
        onCompleted={({ walkIn, overstayCollected, depositRefunded }) => {
          setCheckoutWalkIn(null);
          setNotification({
            type: "success",
            message: `${walkIn.customerName || "Walk-in"} checked out.${
              overstayCollected > 0 ? ` Overstay ₹${overstayCollected} settled.` : ""
            }${depositRefunded > 0 ? ` Refunded ₹${depositRefunded} deposit.` : ""}`,
          });
          fetchDashboardMetrics(true);
        }}
        onOpenThermalSlip={(w, details) => {
          setThermalSlip(
            buildWalkInSlip(
              {
                ...checkoutWalkIn,
                ...w,
                addonOrders: w.addonOrders ?? checkoutWalkIn?.addonOrders ?? [],
              },
              {
                title: "WALK-IN EXIT SLIP",
                overstayCollected: details.overstayCollected,
                depositRefunded: details.depositRefunded,
                dateOverride: todayStr,
              }
            )
          );
        }}
      />

      {/* Walk-in Extend Modal (supports +1h / +2h and Cash / UPI) */}
      {extendTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl border border-white p-5 space-y-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Extend Walk-in Session</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {extendTarget.session.customerName} ({extendTarget.session.guests} guests)
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Extra Time</label>
              <div className="grid grid-cols-2 gap-2">
                {[1, 2].map((hrs) => (
                  <button
                    key={hrs}
                    type="button"
                    onClick={() => setExtendTarget((p) => (p ? { ...p, hours: hrs } : null))}
                    className={`min-h-[40px] rounded-xl border text-xs font-bold ${
                      extendTarget.hours === hrs
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-slate-50 text-slate-700 border-slate-200"
                    }`}
                  >
                    +{hrs} Hour{hrs > 1 ? "s" : ""}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Payment Method</label>
              <div className="grid grid-cols-2 gap-2">
                {(["CASH", "UPI"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setExtendTarget((p) => (p ? { ...p, method: m } : null))}
                    className={`min-h-[40px] rounded-xl border text-xs font-bold ${
                      extendTarget.method === m
                        ? "bg-[#0284C7] text-white border-[#0284C7]"
                        : "bg-slate-50 text-slate-700 border-slate-200"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-sky-50 border border-sky-100 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-600">Additional Charge</span>
              <span className="font-mono font-black text-base text-[#0284C7]">
                ₹
                {Math.round(
                  extendTarget.session.guests *
                    (extendTarget.session.ratePerHour || metrics.defaultPublicRate || 150) *
                    extendTarget.hours
                )}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setExtendTarget(null)}
                className="min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmWalkInExtend}
                disabled={actionLoadingId === extendTarget.session.sessionId}
                className="min-h-[42px] rounded-xl bg-[#0284C7] hover:bg-[#0369a1] text-white text-xs font-bold"
              >
                Confirm &amp; Collect
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Counter Balance Collection Modal */}
      {collectBalanceTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl border border-white p-5 space-y-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                {collectBalanceTarget.fromCheckout ? "Settle Balance & Check Out" : "Collect Counter Balance"}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {collectBalanceTarget.customerName} • Ref: {collectBalanceTarget.id}
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-between text-xs">
              <span className="font-bold text-rose-800">Balance Due</span>
              <span className="font-mono font-black text-lg text-rose-700">
                ₹{collectBalanceTarget.balanceDue}
              </span>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Payment Method</label>
              <div className="grid grid-cols-2 gap-2">
                {(["CASH", "UPI"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setCollectBalanceTarget((p) => (p ? { ...p, method: m } : null))}
                    className={`min-h-[40px] rounded-xl border text-xs font-bold ${
                      collectBalanceTarget.method === m
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-slate-50 text-slate-700 border-slate-200"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCollectBalanceTarget(null)}
                className="min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCollectBookingBalance}
                disabled={actionLoadingId === `booking-${collectBalanceTarget.id}`}
                className="min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                {collectBalanceTarget.fromCheckout ? "Collect & Out" : "Mark Paid"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ThermalReceiptSlipModal slip={thermalSlip} onClose={() => setThermalSlip(null)} />
    </div>
  );
}

export default function AdminCounterDashboard() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[400px] flex items-center justify-center text-xs font-bold text-slate-500">
          Loading counter operations...
        </div>
      }
    >
      <AdminCounterDashboardContent />
    </Suspense>
  );
}
