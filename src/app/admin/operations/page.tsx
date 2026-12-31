"use client";

import React, { useState, useEffect, useCallback, Suspense } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Users,
  Clock,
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
  ShoppingBag,
  Search,
} from "lucide-react";
import { formatPoolDate, formatPoolTime, formatSlotTime } from "@/lib/timezone";
import { offlineStore } from "@/lib/offline-store";
import CounterTimeline from "@/components/admin/CounterTimeline";
import type { WalkInCheckoutTarget } from "@/components/admin/WalkInCheckoutModal";
import type { ThermalSlipData } from "@/components/admin/ThermalReceiptSlip";
import type { PosTargetSession } from "@/components/admin/CounterPosModal";

const WalkInSheetModal = dynamic(() => import("@/components/admin/WalkInSheetModal"), { ssr: false });
const SlotHoldModal = dynamic(() => import("@/components/admin/SlotHoldModal"), { ssr: false });
const WaterLogModal = dynamic(() => import("@/components/admin/WaterLogModal"), { ssr: false });
const EndOfDayModal = dynamic(() => import("@/components/admin/EndOfDayModal"), { ssr: false });
const StaffBookingModal = dynamic(() => import("@/components/admin/StaffBookingModal"), { ssr: false });
const WalkInCheckoutModal = dynamic(() => import("@/components/admin/WalkInCheckoutModal"), { ssr: false });
const ThermalReceiptSlipModal = dynamic(() => import("@/components/admin/ThermalReceiptSlip"), { ssr: false });
const CounterPosModal = dynamic(() => import("@/components/admin/CounterPosModal"), { ssr: false });
const HeldDepositsModal = dynamic(() => import("@/components/admin/HeldDepositsModal"), { ssr: false });

function AdminCounterDashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Dashboard Data State
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [notification, setNotification] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Modals Visibility & Workspace Tabs
  const [workspaceTab, setWorkspaceTab] = useState<"LIVE" | "TODAY_BOOKINGS" | "WALKINS_LEDGER">("LIVE");
  const [bookingFilter, setBookingFilter] = useState<"ALL" | "PENDING" | "CHECKED_IN" | "COMPLETED">("ALL");
  const [bookingSearch, setBookingSearch] = useState("");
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
  const [extendError, setExtendError] = useState<string | null>(null);
  const [collectBalanceTarget, setCollectBalanceTarget] = useState<{
    id: string;
    customerName: string;
    balanceDue: number;
    method: "CASH" | "UPI";
    fromCheckout?: boolean;
    session?: any;
  } | null>(null);
  const [balanceMode, setBalanceMode] = useState<"COLLECT" | "WAIVE">("COLLECT");
  const [waiveReason, setWaiveReason] = useState("");
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [isPosOpen, setIsPosOpen] = useState(false);
  const [posSession, setPosSession] = useState<PosTargetSession | null>(null);
  const [isHeldDepositsOpen, setIsHeldDepositsOpen] = useState(false);

  // Handle URL deep links (?action=walkin, ?tab=walkins)
  useEffect(() => {
    const action = searchParams.get("action");
    const tab = searchParams.get("tab");
    if (action === "walkin") {
      setIsWalkInOpen(true);
    }
    if (tab === "walkins") {
      setWorkspaceTab("WALKINS_LEDGER");
    } else if (tab === "bookings") {
      setWorkspaceTab("TODAY_BOOKINGS");
    }
  }, [searchParams]);

  // Offline / Connectivity State
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);

  const refreshPendingSyncCount = useCallback(() => {
    const queue = offlineStore.getPendingQueue();
    setPendingSyncCount(queue.filter((item) => item.status === "PENDING").length);
  }, []);

  // Monitor connectivity
  useEffect(() => {
    const updateOnlineStatus = () => {
      const online = typeof navigator !== "undefined" ? navigator.onLine : true;
      setIsOnline(online);
      refreshPendingSyncCount();
    };

    updateOnlineStatus();
    window.addEventListener("online", updateOnlineStatus);
    window.addEventListener("offline", updateOnlineStatus);

    return () => {
      window.removeEventListener("online", updateOnlineStatus);
      window.removeEventListener("offline", updateOnlineStatus);
    };
  }, [refreshPendingSyncCount]);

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
      setLoadError(null);

      if (walkinsRes.ok) {
        const wJson = await walkinsRes.json();
        setWalkInsList(wJson.walkIns || []);
      } else {
        setLoadError("Live metrics loaded, but walk-in ledger could not refresh.");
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
        setLoadError(null);
      } else {
        setLoadError(err?.message || "Unable to load counter operations right now.");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isOnline]);

  useEffect(() => {
    fetchDashboardMetrics();
    // Auto-refresh every 30 seconds for live counter updates when tab is visible
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchDashboardMetrics(true);
      }
    }, 30000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchDashboardMetrics(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchDashboardMetrics]);

  // Session Actions: Check Out
  const handleCheckoutSession = async (session: any) => {
    if (session.source === "WALKIN") {
      setCheckoutWalkIn({ ...session, source: "WALKIN" });
      return;
    }

    if (session.source === "ONLINE" && session.balanceAmount > 0) {
      setBalanceError(null);
      setCollectBalanceTarget({
        id: session.id,
        customerName: session.customerName,
        balanceDue: session.balanceAmount,
        method: "CASH",
        fromCheckout: true,
        session,
      });
      return;
    }

    const needsSettlementModal =
      (session.heldDepositAmount || 0) > 0 ||
      (session.overdueMinutes || 0) > 0 ||
      (session.projectedOverstayCharge || 0) > 0;

    if (needsSettlementModal) {
      setCheckoutWalkIn({
        id: session.id,
        source: session.source,
        customerName: session.customerName,
        customerPhone: session.customerPhone,
        visitorCount: session.guests || 1,
        durationHours: session.durationHours,
        collectedAmount: session.totalPaid || 0,
        paymentMethod: session.paymentMethod || "CASH",
        checkInTime: session.startTime,
        plannedEndTime: null,
        plannedEndTimeIso: session.plannedEndTimeIso || null,
        ratePerHour: session.ratePerHour || data?.metrics?.defaultPublicRate || 150,
        lockerNumber: session.lockerNumber,
        overdueMinutes: session.overdueMinutes || 0,
        projectedOverstayCharge: session.projectedOverstayCharge || 0,
        isOverdue: Boolean(session.isOverdue),
        isGracePeriod: Boolean(session.isGracePeriod),
        addonOrders: session.addonOrders || [],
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
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error || "Could not check out member session.");
      } else {
        const res = await fetch("/api/admin/bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "CHECK_OUT_BOOKING", bookingId: session.id }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error || "Could not check out booking.");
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

  const handleAdmitTodayBooking = async (b: any) => {
    setActionLoadingId(`admit-${b.id}`);
    try {
      const res = await fetch("/api/admin/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CHECK_IN_ONLINE",
          bookingId: b.id,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "Could not admit booking.");
      setNotification({
        type: "success",
        message: `${b.customerName} admitted to pool.`,
      });
      fetchDashboardMetrics(true);
    } catch (err: any) {
      setNotification({
        type: "error",
        message: err.message || "Failed to admit booking.",
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleUpdateTodayBookingStatus = async (
    bookingId: string,
    status: "COMPLETED" | "NO_SHOW"
  ) => {
    setActionLoadingId(`status-${bookingId}`);
    try {
      const res = await fetch("/api/admin/bookings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, status }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "Failed to update booking status.");
      setNotification({
        type: "success",
        message:
          status === "COMPLETED"
            ? "Booking session marked completed."
            : "Booking marked as No-Show.",
      });
      fetchDashboardMetrics(true);
    } catch (err: any) {
      setNotification({
        type: "error",
        message: err.message || "Failed to update booking status.",
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  // Session Actions: Extend
  const handleExtendSession = (session: any) => {
    if (!session.canExtend) return;
    if (session.source === "WALKIN") {
      setExtendError(null);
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

    setExtendError(null);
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
      setExtendError(null);
      setNotification({
        type: "success",
        message: `${session.customerName} extended by ${hours}h (₹${additionalCharge} via ${method}).`,
      });
      fetchDashboardMetrics(true);
    } catch (err: any) {
      setExtendError(err.message || "Failed to extend session.");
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
    const { id, customerName, balanceDue, method, fromCheckout, session } = collectBalanceTarget;
    setBalanceError(null);

    if (balanceMode === "WAIVE") {
      if (waiveReason.trim().length < 3) {
        setBalanceError("Please enter a brief reason (min 3 characters) to waive/write off this balance.");
        return;
      }
      setActionLoadingId(`booking-${id}`);
      try {
        const res = await fetch("/api/admin/bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "WAIVE_BALANCE",
            bookingId: id,
            amount: balanceDue,
            reason: waiveReason.trim(),
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to waive balance.");
        setCollectBalanceTarget(null);
        setBalanceMode("COLLECT");
        setWaiveReason("");
        setNotification({
          type: "success",
          message: `Waived ₹${balanceDue} balance for ${customerName}. Logged to audit trail.`,
        });
        fetchDashboardMetrics(true);
      } catch (err: any) {
        setBalanceError(err.message || "Failed to waive balance.");
      } finally {
        setActionLoadingId(null);
      }
      return;
    }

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

      const needsPostBalanceSettlement =
        fromCheckout &&
        session &&
        ((session.heldDepositAmount || 0) > 0 ||
          (session.overdueMinutes || 0) > 0 ||
          (session.projectedOverstayCharge || 0) > 0);

      if (needsPostBalanceSettlement) {
        setCollectBalanceTarget(null);
        setBalanceError(null);
        setNotification({
          type: "success",
          message: `Collected ₹${balanceDue} via ${method}. Complete overstay / deposit settlement to exit.`,
        });
        fetchDashboardMetrics(true);
        setCheckoutWalkIn({
          id: session.id,
          source: "ONLINE",
          customerName: session.customerName,
          customerPhone: session.customerPhone,
          visitorCount: session.guests || 1,
          durationHours: session.durationHours,
          collectedAmount: (session.totalPaid || 0) + balanceDue,
          paymentMethod: session.paymentMethod || method,
          checkInTime: session.startTime,
          plannedEndTime: null,
          plannedEndTimeIso: session.plannedEndTimeIso || null,
          ratePerHour: session.ratePerHour || data?.metrics?.defaultPublicRate || 150,
          lockerNumber: session.lockerNumber,
          overdueMinutes: session.overdueMinutes || 0,
          projectedOverstayCharge: session.projectedOverstayCharge || 0,
          isOverdue: Boolean(session.isOverdue),
          isGracePeriod: Boolean(session.isGracePeriod),
          addonOrders: session.addonOrders || [],
        });
        return;
      }

      if (fromCheckout) {
        const outRes = await fetch("/api/admin/bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "CHECK_OUT_BOOKING", bookingId: id }),
        });
        if (!outRes.ok) {
          const outJson = await outRes.json().catch(() => ({}));
          setCollectBalanceTarget(null);
          fetchDashboardMetrics(true);
          throw new Error(outJson.error || "Balance collected, but check-out failed.");
        }
      }

      setCollectBalanceTarget(null);
      setBalanceError(null);
      setNotification({
        type: "success",
        message: fromCheckout
          ? `Collected ₹${balanceDue} via ${method} and checked out ${customerName}.`
          : `Collected ₹${balanceDue} via ${method} from ${customerName}.`,
      });
      fetchDashboardMetrics(true);
    } catch (err: any) {
      setBalanceError(err.message || "Failed to collect balance.");
      setNotification({
        type: "error",
        message: err.message || "Failed to collect balance.",
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleOpenPosModal = (session: any | null) => {
    setPosSession(
      session
        ? {
            id: session.id,
            sessionId: session.sessionId,
            source: session.source,
            customerName: session.customerName,
            customerPhone: session.customerPhone,
            lockerNumber: session.lockerNumber,
          }
        : null
    );
    setIsPosOpen(true);
  };

  const buildWalkInSlip = (
    w: any,
    options?: {
      title?: string;
      overstayCollected?: number;
      depositRefunded?: number;
      dateOverride?: string;
      paymentMethodOverride?: string;
    }
  ): ThermalSlipData => {
    const addonSum = (w.addonOrders || []).reduce(
      (s: number, o: any) => s + (o.feeTotal || 0) + (o.depositTotal || 0),
      0
    );
    const overstay = options?.overstayCollected ?? w.overstaySettledAmount ?? 0;
    const baseSwim = Math.max(0, (w.collectedAmount || 0) - (w.overstaySettledAmount || 0));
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
      refundedDeposit: options?.depositRefunded ?? (w.refundedDepositAmount || undefined),
      paymentMethod: options?.paymentMethodOverride || w.paymentMethod || "CASH",
    };
  };

  const buildBookingThermalSlip = (b: any): ThermalSlipData => ({
    title: b.type === "FAMILY" ? "FAMILY BOOKING SLIP" : "PUBLIC BOOKING SLIP",
    referenceId: b.id,
    customerName: b.customerName,
    customerPhone: b.customerPhone || null,
    sessionType: b.type === "FAMILY" ? "EXCLUSIVE FAMILY" : "PUBLIC",
    dateStr: b.bookingDate || todayStr,
    timeWindow: `${formatSlotTime(b.startTime)} - ${formatSlotTime(b.endTime)}`,
    guests: b.guestCount,
    lockerNumber: b.lockerNumber || null,
    lineItems: [
      {
        label: `${b.type} (${b.durationHours || 1}h, ${b.guestCount}p)`,
        amount: b.totalAmount || 0,
      },
    ],
    totalAmount: b.totalAmount || 0,
    paidAmount: b.totalPaid || 0,
    balanceAmount: b.balanceAmount || 0,
    paymentMethod: b.payments?.[0]?.method || (b.isStaffCreated ? "CASH" : "GATEWAY"),
  });

  if (loading) {
    return (
      <div className="min-h-[420px] flex flex-col items-center justify-center gap-3 bg-white rounded-xl p-8 border border-slate-200">
        <div className="w-7 h-7 border-2 border-[#245bcb] border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-medium text-slate-500">Loading counter operations...</p>
      </div>
    );
  }

  const {
    currentMode = "PUBLIC",
    modeChangeInfo = "Operating normally",
    currentTimeStr = "12:00",
    todayStr = "",
    maintenanceMode = false,
    maintenanceMessage = null,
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
    <div className="space-y-4 max-w-7xl mx-auto pb-12 font-sans text-slate-900">
      {/* API Load Error Notice */}
      {loadError && (
        <div className="px-3.5 py-2.5 bg-rose-50 border border-rose-300 text-rose-900 rounded-xl flex items-center justify-between gap-3 text-xs font-medium">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => fetchDashboardMetrics()}
            className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Maintenance Mode Notice */}
      {maintenanceMode && (
        <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-300 text-amber-950 rounded-xl flex items-center justify-between gap-3 text-xs font-semibold">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Maintenance Lock Active: {maintenanceMessage || "Pool admissions and walk-ins are paused."}
            </span>
          </div>
          <Link
            href="/admin/settings"
            className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold shrink-0"
          >
            Manage
          </Link>
        </div>
      )}

      {/* Offline / Pending Sync Notice */}
      {(!isOnline || pendingSyncCount > 0) && (
        <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-300 text-amber-900 rounded-xl flex items-center justify-between gap-3 text-xs font-medium">
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {!isOnline
                ? "Offline mode — walk-ins and admissions are queued locally."
                : `Connection restored — ${pendingSyncCount} offline record${pendingSyncCount > 1 ? "s" : ""} ready to sync.`}
            </span>
          </div>
          <Link
            href="/admin/offline"
            className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold transition shrink-0"
          >
            Open Sync Queue ({pendingSyncCount})
          </Link>
        </div>
      )}

      {/* Top Operations Header matching Unified Admin Design */}
      <header className="admin-page-head">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="admin-eyebrow tabular-nums">{todayStr} · {currentTimeStr} IST</span>
            <span
              className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                currentMode === "PUBLIC"
                  ? "bg-emerald-50 text-emerald-700"
                  : currentMode === "PRIVATE"
                  ? "bg-indigo-50 text-indigo-700"
                  : "bg-slate-100 text-[#55657a]"
              }`}
            >
              {currentMode === "PUBLIC"
                ? "Public session"
                : currentMode === "PRIVATE"
                ? "Private family session"
                : "Pool closed"}
            </span>
          </div>
          <h1 className="admin-title">Live operations</h1>
          <p className="text-xs text-[#55657a] mt-0.5">{modeChangeInfo}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Link href="/admin/scan" className="admin-btn-secondary">
            <QrCode className="w-4 h-4 text-[#55657a]" />
            <span>Scan QR</span>
          </Link>
          <button
            type="button"
            onClick={() => setIsStaffBookingOpen(true)}
            className="admin-btn-secondary"
          >
            <Calendar className="w-4 h-4 text-[#55657a]" />
            <span>New booking</span>
          </button>
          <button
            type="button"
            onClick={() => setIsWalkInOpen(true)}
            disabled={currentMode !== "PUBLIC" || maintenanceMode}
            className="admin-btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <UserCheck className="w-4 h-4" />
            <span>Admit walk-in</span>
          </button>
        </div>
      </header>

      {/* Secondary Counter Tools + Workspace Switcher */}
      <div className="admin-card p-3 sm:px-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="admin-tabs">
            <button
              type="button"
              data-active={workspaceTab === "LIVE"}
              onClick={() => setWorkspaceTab("LIVE")}
              className="admin-tab inline-flex items-center gap-1.5"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Live pool control ({activeSessions.length})</span>
            </button>
            <button
              type="button"
              data-active={workspaceTab === "TODAY_BOOKINGS"}
              onClick={() => setWorkspaceTab("TODAY_BOOKINGS")}
              className="admin-tab inline-flex items-center gap-1.5"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Today&apos;s bookings ({todayBookings.length})</span>
            </button>
            <button
              type="button"
              data-active={workspaceTab === "WALKINS_LEDGER"}
              onClick={() => setWorkspaceTab("WALKINS_LEDGER")}
              className="admin-tab inline-flex items-center gap-1.5"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Walk-ins ledger ({walkInsList.length})</span>
            </button>
          </div>

          <div className="flex items-center flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => handleOpenPosModal(null)}
              className="h-9 px-3 bg-white hover:border-[#8ca7c6] text-[#182638] border border-[#dfe6ed] rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-[#245bcb]" />
              <span>Counter POS</span>
            </button>
            <button
              type="button"
              onClick={() => setIsHeldDepositsOpen(true)}
              className="h-9 px-3 bg-white hover:border-[#8ca7c6] text-[#182638] border border-[#dfe6ed] rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <Hourglass className="w-3.5 h-3.5 text-amber-600" />
              <span>Deposits</span>
            </button>
            <button
              type="button"
              onClick={() => setIsHoldOpen(true)}
              className="h-9 px-3 bg-white hover:border-[#8ca7c6] text-[#182638] border border-[#dfe6ed] rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <PhoneCall className="w-3.5 h-3.5 text-[#55657a]" />
              <span>Hold slot</span>
            </button>
            <button
              type="button"
              onClick={() => setIsClosingOpen(true)}
              className="h-9 px-3 bg-white hover:border-[#8ca7c6] text-[#182638] border border-[#dfe6ed] rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <Coins className="w-3.5 h-3.5 text-[#55657a]" />
              <span>Cash balance</span>
            </button>
            <button
              type="button"
              onClick={() => setIsWaterLogOpen(true)}
              className="h-9 px-3 bg-white hover:border-[#8ca7c6] text-[#182638] border border-[#dfe6ed] rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <Droplets className="w-3.5 h-3.5 text-[#55657a]" />
              <span>Log water</span>
            </button>
            <button
              type="button"
              onClick={() => fetchDashboardMetrics()}
              disabled={refreshing}
              className="h-9 w-9 inline-flex items-center justify-center rounded-[10px] border border-[#dfe6ed] text-[#55657a] hover:text-[#182638] hover:border-[#8ca7c6] transition"
              title={isOnline ? "Synced — Refresh data" : "Offline — Retry"}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-[#245bcb]" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Inline Toast Feedback */}
      {notification && (
        <div
          className={`px-3.5 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between gap-3 border ${
            notification.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-rose-50 border-rose-200 text-rose-900"
          }`}
        >
          <div className="flex items-center gap-2">
            {notification.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{notification.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="text-xs font-semibold text-slate-500 hover:text-slate-800"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Active Operational Alerts (Only shown when triggered) */}
      {(overdueSessions.length > 0 || turnoverWarning?.active || waterLogDue || outOfRangeAlert) && (
        <div className="space-y-1.5">
          {overdueSessions.length > 0 && (
            <div className="px-3.5 py-2 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between text-xs text-rose-900">
              <div className="flex items-center gap-2 font-medium">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  {overdueSessions.length} session{overdueSessions.length > 1 ? "s" : ""} past 5m grace period.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setWorkspaceTab("LIVE");
                  setTimeout(() => {
                    document
                      .getElementById("active-sessions")
                      ?.scrollIntoView({ behavior: "smooth" });
                  }, 50);
                }}
                className="font-semibold text-rose-700 hover:underline"
              >
                Review overdue
              </button>
            </div>
          )}

          {turnoverWarning?.active && (
            <div className="px-3.5 py-2 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between text-xs text-amber-900">
              <div className="flex items-center gap-2 font-medium">
                <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{turnoverWarning.message}</span>
              </div>
              <span className="font-semibold text-amber-800 shrink-0">Clear pool</span>
            </div>
          )}

          {waterLogDue && (
            <div className="px-3.5 py-2 bg-sky-50 border border-sky-200 rounded-xl flex items-center justify-between text-xs text-sky-900">
              <div className="flex items-center gap-2 font-medium">
                <Droplets className="w-4 h-4 text-[#245bcb] shrink-0" />
                <span>Water chlorine &amp; pH reading is due now.</span>
              </div>
              <button
                type="button"
                onClick={() => setIsWaterLogOpen(true)}
                className="px-2.5 py-1 bg-[#245bcb] hover:bg-[#184ba9] text-white rounded-lg text-xs font-semibold"
              >
                Log water
              </button>
            </div>
          )}

          {outOfRangeAlert && (
            <div className="px-3.5 py-2 bg-rose-50 border border-rose-300 rounded-xl flex items-center justify-between text-xs text-rose-900">
              <div className="flex items-center gap-2 font-medium">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{outOfRangeAlert.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsWaterLogOpen(true)}
                className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold"
              >
                Re-test
              </button>
            </div>
          )}
        </div>
      )}

      {/* Unified Live Occupancy + Drawer Collections Strip */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        {/* Left: Pool Occupancy / Active Private Session */}
        <div className="lg:col-span-7 p-4 sm:p-5">
          {currentMode !== "PRIVATE" ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-xs font-semibold text-slate-500">Occupancy</span>
                  <span className="text-2xl font-bold text-slate-900 tabular-nums">
                    {publicGauge.currentSwimmers}
                    <span className="text-sm font-medium text-slate-400"> / {publicGauge.maxCapacity}</span>
                  </span>
                  <span className="text-xs text-slate-500">
                    ({publicGauge.spotsRemaining} free)
                  </span>
                </div>

                <div className="text-xs text-slate-600 font-medium tabular-nums">
                  {publicGauge.onlineBookingsCount} online · {publicGauge.walkInsCount} walk-in · {publicGauge.memberSwimmersCount ?? 0} member
                </div>
              </div>

              {/* Clean Segmented Meter */}
              <div
                className="grid gap-1 h-4 w-full"
                style={{ gridTemplateColumns: `repeat(${publicGauge.maxCapacity}, minmax(0, 1fr))` }}
              >
                {publicGauge.cells.map((cell: any) => {
                  let cellClass = "bg-slate-100 border border-slate-200/70";
                  if (cell.isOccupied) {
                    if (cell.colorTier === "red") cellClass = "bg-rose-500";
                    else if (cell.colorTier === "amber") cellClass = "bg-amber-500";
                    else cellClass = "bg-[#245bcb]";
                  }

                  return (
                    <div
                      key={cell.index}
                      className={`h-full rounded-sm transition-colors ${cellClass}`}
                      title={`Spot ${cell.index} of ${publicGauge.maxCapacity}: ${cell.isOccupied ? "Occupied" : "Available"}`}
                    />
                  );
                })}
              </div>

              {(() => {
                const normalEnd = Math.max(1, Math.floor(publicGauge.maxCapacity * 0.76));
                const busyStart = normalEnd + 1;
                const hardCapStart = Math.max(busyStart, Math.floor(publicGauge.maxCapacity * 0.92) + 1);
                const busyEnd = Math.max(busyStart, hardCapStart - 1);
                return (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-sm bg-[#245bcb]" />
                      1–{normalEnd} normal
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-sm bg-amber-500" />
                      {busyStart}–{busyEnd} busy
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-sm bg-rose-500" />
                      {hardCapStart}–{publicGauge.maxCapacity} cap
                    </span>
                  </div>
                );
              })()}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-xs font-semibold text-indigo-600 block">
                    Exclusive Private Session
                  </span>
                  <h2 className="text-base font-bold text-slate-900">
                    {privateModeStatus ? privateModeStatus.customerName : "No Active Private Booking"}
                  </h2>
                  {privateModeStatus && (
                    <p className="text-xs text-slate-500 tabular-nums">
                      {privateModeStatus.startTime} – {privateModeStatus.endTime} IST · {privateModeStatus.bookingId}
                    </p>
                  )}
                </div>

                {privateModeStatus?.balanceDue > 0 && (
                  <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-lg text-xs">
                    <span className="tabular-nums font-bold text-rose-700">Due ₹{privateModeStatus.balanceDue}</span>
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
                      className="px-2 py-0.5 bg-rose-600 hover:bg-rose-700 text-white rounded text-xs font-semibold"
                    >
                      Collect
                    </button>
                  </div>
                )}
              </div>

              {privateModeStatus ? (
                <>
                  {privateModeStatus.bufferConflict && (
                    <div className="px-3 py-2 bg-rose-600 text-white rounded-lg text-xs font-medium flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{privateModeStatus.bufferConflictMessage}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-xs">
                    <div>
                      <span className="text-slate-400 block">Swimmers</span>
                      <span className="tabular-nums font-bold text-slate-900">
                        {privateModeStatus.guestCount} / {publicGauge.maxCapacity}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Included</span>
                      <span className="tabular-nums font-bold text-slate-900">
                        {privateModeStatus.includedCount ?? 12} base
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Extra @ ₹{privateModeStatus.extraGuestRate ?? 100}/hr</span>
                      <span className="tabular-nums font-bold text-slate-900">{privateModeStatus.extraGuests}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Extra Billing</span>
                      <span className="tabular-nums font-bold text-slate-900">₹{privateModeStatus.extraBillingAmount}</span>
                    </div>
                  </div>

                  {privateModeStatus.nextBooking && (
                    <div className="text-xs text-slate-600 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Next: <strong className="text-slate-900">{privateModeStatus.nextBooking.customerName}</strong> ({privateModeStatus.nextBooking.guestCount} guests) at {privateModeStatus.nextBooking.startTime}
                      </span>
                      <span className="text-xs text-indigo-700 font-medium">15m turnover buffer</span>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-500">Private evening hours active — no booking currently checked in.</p>
              )}
            </div>
          )}
        </div>

        {/* Right: Today's Net Drawer Collections */}
        <div className="lg:col-span-5 p-4 sm:p-5 flex flex-col justify-center">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <span className="text-slate-500 font-medium block">Cash Net</span>
              <span className="text-base font-bold text-slate-900 tabular-nums mt-0.5 block">
                ₹{(metrics.todayCollections?.netCash ?? publicGauge.todayCash).toLocaleString("en-IN")}
              </span>
              {(publicGauge.cashOutflows ?? 0) > 0 && (
                <span className="text-xs text-amber-700 block">
                  −₹{publicGauge.cashOutflows} out
                </span>
              )}
            </div>

            <div>
              <span className="text-slate-500 font-medium block">UPI Net</span>
              <span className="text-base font-bold text-slate-900 tabular-nums mt-0.5 block">
                ₹{(metrics.todayCollections?.netUpi ?? publicGauge.todayUpi).toLocaleString("en-IN")}
              </span>
              {(publicGauge.upiOutflows ?? 0) > 0 && (
                <span className="text-xs text-amber-700 block">
                  −₹{publicGauge.upiOutflows} out
                </span>
              )}
            </div>

            <div>
              <span className="text-slate-500 font-medium block">Today Net</span>
              <span className="text-base font-bold text-[#245bcb] tabular-nums mt-0.5 block">
                ₹{publicGauge.todayTotal.toLocaleString("en-IN")}
              </span>
              {(metrics.todayCollections?.gateway ?? 0) > 0 && (
                <span className="text-xs text-slate-400 block">
                  incl. ₹{(metrics.todayCollections?.gateway ?? 0).toLocaleString("en-IN")} online
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* WALK-INS LEDGER TAB */}
      {workspaceTab === "WALKINS_LEDGER" && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <h2 className="font-bold text-sm text-slate-900">Walk-in Visitors &amp; Overstay Ledger</h2>
              <p className="text-xs text-slate-500">Today&apos;s counter admissions, locker deposits &amp; 80mm slip re-prints</p>
            </div>
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
              {(["ALL", "ACTIVE", "CHECKED_OUT"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setWalkInFilter(f)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                    walkInFilter === f
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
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
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Swimmers / Locker</th>
                      <th className="px-4 py-2.5">Entry</th>
                      <th className="px-4 py-2.5">Duration</th>
                      <th className="px-4 py-2.5">Timer</th>
                      <th className="px-4 py-2.5">Collected</th>
                      <th className="px-4 py-2.5">Method</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredWalkIns.map((w) => (
                      <tr key={w.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                              w.status === "ACTIVE" ? "text-emerald-700" : "text-slate-500"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                w.status === "ACTIVE" ? "bg-emerald-500" : "bg-slate-400"
                              }`}
                            />
                            {w.status === "ACTIVE" ? "In pool" : "Checked out"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">
                            {w.visitorCount} {w.visitorCount === 1 ? "Swimmer" : "Swimmers"}
                            {w.customerName ? ` · ${w.customerName}` : ""}
                          </div>
                          {(w.customerPhone || w.lockerNumber || w.heldDepositAmount > 0) && (
                            <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                              {w.customerPhone && <span className="tabular-nums">{w.customerPhone}</span>}
                              {w.lockerNumber && <span className="tabular-nums text-slate-700">#{w.lockerNumber}</span>}
                              {w.heldDepositAmount > 0 && (
                                <span className="text-indigo-700 font-medium">Dep ₹{w.heldDepositAmount}</span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 tabular-nums text-slate-600 whitespace-nowrap">
                          {formatPoolTime(new Date(w.checkInTime), true)}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">{w.durationHours || 1} hr</td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {w.status === "ACTIVE" ? (
                            w.isOverdue ? (
                              <div>
                                <span className="inline-flex px-2 py-0.5 rounded text-xs font-semibold bg-rose-600 text-white">
                                  Overdue +{w.overdueMinutes}m
                                </span>
                                {w.projectedOverstayCharge > 0 && (
                                  <div className="text-xs font-semibold text-rose-700 tabular-nums mt-0.5">
                                    Due +₹{w.projectedOverstayCharge}
                                  </div>
                                )}
                              </div>
                            ) : w.isGracePeriod ? (
                              <span className="inline-flex px-2 py-0.5 rounded text-xs font-semibold bg-amber-100 text-amber-800">
                                Grace ({w.overdueMinutes}m/5m)
                              </span>
                            ) : (
                              <span className="text-slate-600 tabular-nums font-medium">
                                {w.remainingMinutes}m left
                              </span>
                            )
                          ) : (
                            <span className="text-slate-400">
                              {w.overstaySettledAmount > 0 ? `+₹${w.overstaySettledAmount} overstay` : "Done"}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-slate-900 tabular-nums">
                          ₹{w.collectedAmount}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 font-medium">{w.paymentMethod}</td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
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
                                onClick={() =>
                                  setCheckoutWalkIn({
                                    ...w,
                                    ratePerHour: w.ratePerHour || metrics.defaultPublicRate || 150,
                                  })
                                }
                                className={`px-2.5 py-1 rounded-lg text-white font-semibold text-xs ${
                                  w.isOverdue
                                    ? "bg-rose-600 hover:bg-rose-700"
                                    : "bg-slate-900 hover:bg-slate-800"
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
          {/* Active Sessions */}
          <div id="active-sessions" className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Active Sessions ({activeSessions.length})
              </h2>
              <span className="text-xs text-slate-500">Sorted by urgency</span>
            </div>

            {activeSessions.length === 0 ? (
              <div className="p-8 text-center bg-white rounded-xl border border-slate-200 text-slate-500 space-y-1">
                <p className="text-xs font-semibold text-slate-700">No swimmers currently in the pool.</p>
                <p className="text-xs text-slate-400">Admit arrivals via Scan QR or + Walk-in above.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {activeSessions.map((session: any) => {
                  const isOverdue = session.urgency === "OVERDUE";
                  const isExpiring = session.urgency === "EXPIRING_SOON";
                  const leftAccent = isOverdue
                    ? "border-l-rose-500"
                    : session.isGracePeriod || isExpiring
                    ? "border-l-amber-500"
                    : "border-l-emerald-500";

                  return (
                    <div
                      key={session.sessionId}
                      className={`bg-white rounded-xl p-4 border border-slate-200 border-l-4 ${leftAccent} flex flex-col justify-between gap-3`}
                    >
                      <div className="space-y-2.5">
                        {/* Top row: Identity & Status */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="font-bold text-sm text-slate-900 truncate">
                              {session.customerName}
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {session.source === "WALKIN"
                                ? "Walk-in"
                                : session.source === "MEMBER"
                                ? "Member"
                                : session.sessionType === "FAMILY"
                                ? "Online Private"
                                : "Online Public"}{" "}
                              · {session.guests} {session.guests === 1 ? "guest" : "guests"} ·{" "}
                              <span className="tabular-nums">{session.startTime}–{session.plannedEndTime}</span>
                            </p>
                          </div>

                          <span
                            className={`px-2 py-0.5 rounded-md text-xs font-semibold shrink-0 ${
                              isOverdue
                                ? "bg-rose-100 text-rose-800"
                                : session.isGracePeriod
                                ? "bg-amber-100 text-amber-800"
                                : isExpiring
                                ? "bg-amber-100 text-amber-800"
                                : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {isOverdue
                              ? `+${session.overdueMinutes}m over`
                              : session.isGracePeriod
                              ? `Grace ${session.overdueMinutes}/5m`
                              : `${session.remainingMinutes}m left`}
                          </span>
                        </div>

                        {/* Optional Metadata (Overtime charge, Locker, Deposit, Balance Due) */}
                        {(isOverdue && session.projectedOverstayCharge > 0) ||
                        session.lockerNumber ||
                        session.heldDepositAmount > 0 ||
                        session.balanceAmount > 0 ? (
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            {isOverdue && session.projectedOverstayCharge > 0 && (
                              <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 tabular-nums font-semibold">
                                Overstay +₹{session.projectedOverstayCharge}
                              </span>
                            )}
                            {session.lockerNumber && (
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 tabular-nums">
                                Locker #{session.lockerNumber}
                              </span>
                            )}
                            {session.heldDepositAmount > 0 && (
                              <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium">
                                Dep ₹{session.heldDepositAmount}
                              </span>
                            )}
                            {session.balanceAmount > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setBalanceError(null);
                                  setCollectBalanceTarget({
                                    id: session.id,
                                    customerName: session.customerName,
                                    balanceDue: session.balanceAmount,
                                    method: "CASH",
                                    session,
                                  });
                                }}
                                className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white font-semibold"
                              >
                                Collect ₹{session.balanceAmount}
                              </button>
                            )}
                          </div>
                        ) : null}
                      </div>

                      {/* Card Actions */}
                      <div className="pt-2.5 border-t border-slate-100 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCheckoutSession(session)}
                          disabled={actionLoadingId === session.sessionId}
                          className={`flex-1 h-9 px-2.5 text-white rounded-lg text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 ${
                            isOverdue ? "bg-rose-600 hover:bg-rose-700" : "bg-slate-900 hover:bg-slate-800"
                          }`}
                        >
                          {actionLoadingId === session.sessionId ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>{isOverdue && session.source === "WALKIN" ? "Settle & Out" : "Check out"}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenPosModal(session)}
                          disabled={actionLoadingId === session.sessionId}
                          className="h-9 px-2.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition inline-flex items-center justify-center gap-1"
                          title="Sell shampoo, tube, mundu, goggles or locker deposit"
                        >
                          <ShoppingBag className="w-3.5 h-3.5 text-slate-500" />
                          <span>POS</span>
                        </button>

                        {session.canExtend && (
                          <button
                            type="button"
                            onClick={() => handleExtendSession(session)}
                            disabled={actionLoadingId === session.sessionId}
                            className="h-9 px-2.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition inline-flex items-center justify-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5 text-[#245bcb]" />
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

          {/* Dual-Lane Horizontal Timeline (single clean frame) */}
          <CounterTimeline
            bookings={todayBookings}
            currentTimeStr={currentTimeStr}
            bufferMinutes={timelineData.bufferMinutes || 15}
            openHour={metrics.operatingHours?.openHour}
            publicEndHour={metrics.operatingHours?.publicEndHour}
            closeHour={metrics.operatingHours?.closeHour}
          />
        </>
      )}

      {/* TODAY'S BOOKINGS LIST (Shown in both LIVE and TODAY_BOOKINGS tabs) */}
      {(workspaceTab === "LIVE" || workspaceTab === "TODAY_BOOKINGS") && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-sm text-slate-900">
                Today&apos;s Bookings ({todayBookings.length})
              </h2>
              <p className="text-xs text-slate-500">
                Current-day reservations, arrival admission, balance collection &amp; 80mm slips
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={bookingSearch}
                  onChange={(e) => setBookingSearch(e.target.value)}
                  placeholder="Filter name, ID, phone..."
                  className="h-8 pl-8 pr-3 w-48 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-[#245bcb]"
                />
              </div>

              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
                {(["ALL", "PENDING", "CHECKED_IN", "COMPLETED"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setBookingFilter(f)}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                      bookingFilter === f
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {f === "ALL"
                      ? "All"
                      : f === "PENDING"
                      ? "Waiting"
                      : f === "CHECKED_IN"
                      ? "In Pool"
                      : "Done"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            {(() => {
              const q = bookingSearch.trim().toLowerCase();
              const filteredBookings = todayBookings.filter((b: any) => {
                const isCompleted =
                  b.checkInStatus === "CHECKED_OUT" || b.status === "COMPLETED";
                const isCheckedIn = b.checkInStatus === "CHECKED_IN";
                if (bookingFilter === "PENDING" && (isCompleted || isCheckedIn)) return false;
                if (bookingFilter === "CHECKED_IN" && !isCheckedIn) return false;
                if (bookingFilter === "COMPLETED" && !isCompleted) return false;
                if (q) {
                  const hay = `${b.id} ${b.customerName || ""} ${b.customerPhone || ""}`.toLowerCase();
                  if (!hay.includes(q)) return false;
                }
                return true;
              });

              if (filteredBookings.length === 0) {
                return (
                  <div className="p-8 text-center text-slate-400 text-xs">
                    {todayBookings.length === 0
                      ? "No bookings scheduled for today yet."
                      : "No bookings match the selected filter."}
                  </div>
                );
              }

              return (
                <table className="w-full text-left text-xs text-slate-700">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Slot</th>
                      <th className="px-4 py-2.5">Guest / ID</th>
                      <th className="px-4 py-2.5">Session</th>
                      <th className="px-4 py-2.5">Payment</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredBookings.map((b: any) => {
                      const isCompleted =
                        b.checkInStatus === "CHECKED_OUT" || b.status === "COMPLETED";
                      const isCheckedIn = b.checkInStatus === "CHECKED_IN";
                      const isSlotEnded = currentTimeStr >= b.endTime;
                      const safeEndTime =
                        b.endTime === "24:00" ? "23:59:59" : `${b.endTime}:00`;
                      const matchingActiveSession = activeSessions.find(
                        (s: any) => s.source === "ONLINE" && s.id === b.id
                      );

                      return (
                        <tr key={b.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <div className="font-bold text-slate-900 tabular-nums">
                              {formatSlotTime(b.startTime)} – {formatSlotTime(b.endTime)}
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {b.durationHours || 1} hr
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-slate-900">
                              {b.customerName}
                            </div>
                            <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5 tabular-nums">
                              <span className="font-semibold text-[#245bcb]">{b.id}</span>
                              {b.customerPhone && <span>{b.customerPhone}</span>}
                              {b.lockerNumber && (
                                <span className="text-slate-700 font-medium">
                                  #{b.lockerNumber}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                b.type === "FAMILY"
                                  ? "bg-purple-100 text-purple-800"
                                  : "bg-sky-100 text-sky-800"
                              }`}
                            >
                              {b.type === "FAMILY" ? "Private Family" : "Public"}
                            </span>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {b.guestCount} {b.guestCount === 1 ? "guest" : "guests"}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">
                            <div className="font-semibold text-slate-900">
                              ₹{b.totalAmount}
                            </div>
                            {b.balanceAmount > 0 ? (
                              <div className="text-[11px] font-semibold text-rose-700">
                                Due ₹{b.balanceAmount}
                              </div>
                            ) : (
                              <div className="text-[11px] font-semibold text-emerald-700">
                                Paid
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            {isCompleted ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3" />
                                Completed
                              </span>
                            ) : isCheckedIn ? (
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" />
                                In pool
                              </span>
                            ) : isSlotEnded ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                Slot ended
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                Waiting
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setThermalSlip(buildBookingThermalSlip(b))}
                                title="Print 80mm Slip"
                                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>

                              {isCompleted ? (
                                <Link
                                  href={`/admin/bookings?focus=${b.id}`}
                                  className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-semibold"
                                >
                                  Details
                                </Link>
                              ) : isCheckedIn ? (
                                <button
                                  type="button"
                                  disabled={actionLoadingId === `booking-${b.id}`}
                                  onClick={() => {
                                    if (matchingActiveSession) {
                                      handleCheckoutSession(matchingActiveSession);
                                    } else {
                                      const heldDep = (b.addonOrders || [])
                                        .filter((o: any) => o.depositStatus === "HELD")
                                        .reduce((s: number, o: any) => s + (o.depositTotal || 0), 0);
                                      handleCheckoutSession({
                                        id: b.id,
                                        sessionId: `booking-${b.id}`,
                                        source: "ONLINE",
                                        customerName: b.customerName,
                                        customerPhone: b.customerPhone,
                                        guests: b.guestCount || 1,
                                        durationHours: b.durationHours || 1,
                                        totalPaid: b.totalPaid || 0,
                                        balanceAmount: b.balanceAmount || 0,
                                        paymentMethod:
                                          b.payments?.[0]?.method ||
                                          (b.isStaffCreated ? "CASH" : "GATEWAY"),
                                        startTime: b.startTime,
                                        plannedEndTime: b.endTime,
                                        plannedEndTimeIso: `${todayStr}T${safeEndTime}+05:30`,
                                        ratePerHour: metrics.defaultPublicRate || 150,
                                        lockerNumber: b.lockerNumber || null,
                                        heldDepositAmount: heldDep,
                                        overdueMinutes: 0,
                                        projectedOverstayCharge: 0,
                                        isOverdue: false,
                                        isGracePeriod: false,
                                        addonOrders: b.addonOrders || [],
                                      });
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
                                >
                                  Check Out
                                </button>
                              ) : b.balanceAmount > 0 ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setBalanceError(null);
                                      setCollectBalanceTarget({
                                        id: b.id,
                                        customerName: b.customerName,
                                        balanceDue: b.balanceAmount,
                                        method: "CASH",
                                      });
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold"
                                  >
                                    Collect ₹{b.balanceAmount}
                                  </button>
                                  {isSlotEnded && (
                                    <button
                                      type="button"
                                      disabled={actionLoadingId === `status-${b.id}`}
                                      onClick={() =>
                                        handleUpdateTodayBookingStatus(b.id, "NO_SHOW")
                                      }
                                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-700 border border-slate-200 text-xs font-semibold disabled:opacity-50"
                                    >
                                      No-Show
                                    </button>
                                  )}
                                </>
                              ) : isSlotEnded ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={actionLoadingId === `status-${b.id}`}
                                    onClick={() =>
                                      handleUpdateTodayBookingStatus(b.id, "COMPLETED")
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                                  >
                                    Complete
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actionLoadingId === `status-${b.id}`}
                                    onClick={() =>
                                      handleUpdateTodayBookingStatus(b.id, "NO_SHOW")
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-700 border border-slate-200 text-xs font-semibold disabled:opacity-50"
                                  >
                                    No-Show
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={actionLoadingId === `admit-${b.id}`}
                                  onClick={() => handleAdmitTodayBooking(b)}
                                  className="px-2.5 py-1 rounded-lg bg-[#245bcb] hover:bg-[#184ba9] text-white text-xs font-semibold disabled:opacity-50"
                                >
                                  Admit Guest
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              );
            })()}
          </div>
        </div>
      )}

      {workspaceTab === "LIVE" && (
        <>

          {/* Pending Balances — Split Upcoming vs Overdue / No-Show */}
          {pendingBalancesList.length > 0 && (() => {
            const upcomingItems = pendingBalancesList.filter((b: any) => b.bucket !== "OVERDUE_NO_SHOW");
            const overdueItems = pendingBalancesList.filter((b: any) => b.bucket === "OVERDUE_NO_SHOW");
            const upcomingSum = upcomingItems.reduce((s: number, b: any) => s + b.balanceDue, 0);
            const overdueSum = overdueItems.reduce((s: number, b: any) => s + b.balanceDue, 0);
            const renderRow = (item: any) => (
              <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-semibold text-slate-900">{item.customerName}</span>
                    {item.bucket === "OVERDUE_NO_SHOW" ? (
                      <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                        {item.status === "NO_SHOW" ? "No-Show" : "Overdue"}
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-sky-50 text-[#245bcb] border border-sky-200 text-[10px] font-bold">
                        Upcoming
                      </span>
                    )}
                  </div>
                  <span className="text-slate-500 text-xs block mt-0.5">
                    {item.bookingDate ? `${item.bookingDate} · ` : ""}{item.slotTime} · {item.guestCount} guests · {item.id}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <span className="tabular-nums font-bold text-rose-700 block">₹{item.balanceDue}</span>
                    <span className="text-xs text-slate-400">Paid ₹{item.advancePaid}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setBalanceError(null);
                      setBalanceMode("COLLECT");
                      setWaiveReason("");
                      setCollectBalanceTarget({
                        id: item.id,
                        customerName: item.customerName,
                        balanceDue: item.balanceDue,
                        method: "CASH",
                      });
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                  >
                    Resolve
                  </button>
                </div>
              </div>
            );

            return (
              <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Pending Balances</h3>
                    <p className="text-xs text-slate-500">
                      Upcoming receivables separated from past overdue / no-show balances
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap text-xs tabular-nums">
                    <span className="px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-[#245bcb] font-bold">
                      Upcoming: ₹{upcomingSum.toLocaleString("en-IN")}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-bold">
                      Overdue / No-Show: ₹{overdueSum.toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>

                {upcomingItems.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Upcoming ({upcomingItems.length})
                    </p>
                    <div className="divide-y divide-slate-100 text-xs">{upcomingItems.map(renderRow)}</div>
                  </div>
                )}

                {overdueItems.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-slate-100">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600">
                      Overdue / No-Show ({overdueItems.length})
                    </p>
                    <div className="divide-y divide-slate-100 text-xs">{overdueItems.map(renderRow)}</div>
                  </div>
                )}
              </div>
            );
          })()}
        </>
      )}

      {/* MODALS */}
      {isWalkInOpen && (
        <WalkInSheetModal
          isOpen={isWalkInOpen}
          onClose={() => setIsWalkInOpen(false)}
          currentOccupancy={publicGauge.currentSwimmers}
          maxCapacity={publicGauge.maxCapacity}
          ratePerHour={metrics.defaultPublicRate}
          openHour={openHourNum}
          publicEndHour={publicEndHourNum}
          isPrivateSessionActive={currentMode === "PRIVATE"}
          isPoolClosed={currentMode === "CLOSED"}
          maintenanceMode={maintenanceMode}
          maintenanceMessage={maintenanceMessage}
          nextPublicSessionText={nextPublicSessionText}
          onSuccess={() => {
            refreshPendingSyncCount();
            setNotification({ type: "success", message: "Walk-in admitted successfully." });
            fetchDashboardMetrics(true);
          }}
        />
      )}

      {isStaffBookingOpen && (
        <StaffBookingModal
          isOpen={isStaffBookingOpen}
          onClose={() => setIsStaffBookingOpen(false)}
          onSuccess={() => {
            setNotification({ type: "success", message: "Booking created successfully." });
            fetchDashboardMetrics(true);
          }}
        />
      )}

      {isHoldOpen && (
        <SlotHoldModal
          isOpen={isHoldOpen}
          onClose={() => setIsHoldOpen(false)}
          holdTtlMinutes={holdTtlMinutes}
          maxCapacity={publicGauge.maxCapacity}
          onSuccess={(holdData: any) => {
            const duration = holdData?.holdTtlMinutes || holdTtlMinutes;
            setNotification({ type: "success", message: `Slot soft hold reserved for ${duration} minutes.` });
            fetchDashboardMetrics(true);
          }}
          onReleased={() => {
            setNotification({ type: "success", message: "Soft hold released." });
            fetchDashboardMetrics(true);
          }}
        />
      )}

      {isWaterLogOpen && (
        <WaterLogModal
          isOpen={isWaterLogOpen}
          onClose={() => setIsWaterLogOpen(false)}
          onSuccess={() => {
            setIsWaterLogOpen(false);
            setNotification({ type: "success", message: "Water reading recorded successfully." });
            fetchDashboardMetrics(true);
          }}
        />
      )}

      {isClosingOpen && (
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
      )}

      {checkoutWalkIn && (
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
          const src = checkoutWalkIn?.source || "WALKIN";
          if (src === "WALKIN") {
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
                  paymentMethodOverride:
                    details.overstayCollected > 0 ? details.overstayPaymentMethod : undefined,
                }
              )
            );
          } else {
            const totalSettled = details.overstayCollected;
            setThermalSlip({
              title: src === "MEMBER" ? "MEMBER EXIT SLIP" : "BOOKING EXIT SLIP",
              receiptNumber: w.receiptNumber || undefined,
              referenceId: w.id || checkoutWalkIn?.id || "",
              customerName: checkoutWalkIn?.customerName || w.customerName || "Guest",
              customerPhone: checkoutWalkIn?.customerPhone || w.customerPhone || null,
              sessionType: src === "MEMBER" ? "MEMBERSHIP" : "ONLINE BOOKING",
              dateStr: todayStr,
              guests: checkoutWalkIn?.visitorCount || 1,
              lockerNumber: checkoutWalkIn?.lockerNumber || null,
              lineItems: [
                ...(totalSettled > 0 ? [{ label: "Overstay Settled", amount: totalSettled }] : []),
                ...(details.depositRefunded > 0
                  ? [{ label: "Deposit Returned", amount: details.depositRefunded }]
                  : []),
              ],
              totalAmount: totalSettled,
              paidAmount: totalSettled,
              refundedDeposit: details.depositRefunded || undefined,
              paymentMethod: details.overstayPaymentMethod || checkoutWalkIn?.paymentMethod || "CASH",
            });
          }
        }}
      />
      )}

      {/* Walk-in Extend Modal (supports +1h / +2h and Cash / UPI) */}
      {extendTarget && (() => {
        const baseIso = extendTarget.session.plannedEndTimeIso;
        const parsedPlanned = String(extendTarget.session.plannedEndTime || "").match(/^(\d{1,2}):(\d{2})/);
        const baseMs = baseIso
          ? new Date(baseIso).getTime()
          : parsedPlanned
          ? new Date(`${todayStr}T${String(parsedPlanned[1]).padStart(2, "0")}:${parsedPlanned[2]}:00+05:30`).getTime()
          : Date.now() + 60 * 60 * 1000;
        const isHrAllowed = (hrs: number) => {
          const target = new Date(baseMs + hrs * 60 * 60 * 1000);
          const endDate = formatPoolDate(target);
          const [eh, em] = formatPoolTime(target, false).split(":").map(Number);
          return endDate === todayStr && eh * 60 + em <= publicEndHourNum * 60;
        };
        const currentEndLabel = formatPoolTime(new Date(baseMs), true);
        const extendedEndLabel = formatPoolTime(
          new Date(baseMs + extendTarget.hours * 60 * 60 * 1000),
          true
        );
        const exceedsPublicCutoff = !isHrAllowed(extendTarget.hours);

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
            <div className="w-full max-w-sm bg-white rounded-xl shadow-2xl border border-slate-200 p-5 space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Extend Walk-in Session</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {extendTarget.session.customerName} ({extendTarget.session.guests} guests) &bull; Exit: {currentEndLabel} &rarr; {extendedEndLabel}
                </p>
              </div>

              {extendError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                  {extendError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Extra Time</label>
                <div className="grid grid-cols-2 gap-2">
                  {[1, 2].map((hrs) => {
                    const allowed = isHrAllowed(hrs);
                    return (
                      <button
                        key={hrs}
                        type="button"
                        disabled={!allowed}
                        onClick={() => {
                          setExtendError(null);
                          setExtendTarget((p) => (p ? { ...p, hours: hrs } : null));
                        }}
                        className={`min-h-[40px] rounded-xl border text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed ${
                          extendTarget.hours === hrs
                            ? "bg-slate-900 text-white border-slate-900"
                            : "bg-slate-50 text-slate-700 border-slate-200"
                        }`}
                      >
                        +{hrs} Hour{hrs > 1 ? "s" : ""}
                      </button>
                    );
                  })}
                </div>
                {exceedsPublicCutoff && (
                  <p className="text-xs text-amber-700 font-medium mt-1.5">
                    Extension would cross the {formatSlotTime(`${String(publicEndHourNum).padStart(2, "0")}:00`)} public session cutoff.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Payment Method</label>
                <div className="grid grid-cols-2 gap-2">
                  {(["CASH", "UPI"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setExtendTarget((p) => (p ? { ...p, method: m } : null))}
                      className={`min-h-[40px] rounded-xl border text-xs font-bold ${
                        extendTarget.method === m
                          ? "bg-[#245bcb] text-white border-[#245bcb]"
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
                <span className="tabular-nums font-bold text-base text-[#245bcb]">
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
                  onClick={() => {
                    setExtendTarget(null);
                    setExtendError(null);
                  }}
                  className="min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmWalkInExtend}
                  disabled={actionLoadingId === extendTarget.session.sessionId || exceedsPublicCutoff}
                  className="min-h-[42px] rounded-xl bg-[#245bcb] hover:bg-[#184ba9] disabled:opacity-60 text-white text-xs font-bold"
                >
                  {actionLoadingId === extendTarget.session.sessionId
                    ? "Extending..."
                    : "Confirm & Collect"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Counter Balance Collection Modal */}
      {collectBalanceTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="w-full max-w-sm bg-white rounded-xl shadow-2xl border border-slate-200 p-5 space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {collectBalanceTarget.fromCheckout ? "Settle Balance & Check Out" : "Collect Counter Balance"}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {collectBalanceTarget.customerName} • Ref: {collectBalanceTarget.id}
              </p>
            </div>

            {balanceError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                {balanceError}
              </div>
            )}

            <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-between text-xs">
              <span className="font-bold text-rose-800">Balance Due</span>
              <span className="tabular-nums font-bold text-base text-rose-700">
                ₹{collectBalanceTarget.balanceDue}
              </span>
            </div>

            {!collectBalanceTarget.fromCheckout && (
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setBalanceMode("COLLECT");
                    setBalanceError(null);
                  }}
                  className={`py-1.5 rounded-lg font-bold transition ${
                    balanceMode === "COLLECT" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
                  }`}
                >
                  Collect Payment
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBalanceMode("WAIVE");
                    setBalanceError(null);
                  }}
                  className={`py-1.5 rounded-lg font-bold transition ${
                    balanceMode === "WAIVE" ? "bg-white text-rose-700 shadow-sm" : "text-slate-600"
                  }`}
                >
                  Waive / Write-off
                </button>
              </div>
            )}

            {balanceMode === "WAIVE" && !collectBalanceTarget.fromCheckout ? (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Write-off / Waive Reason *
                </label>
                <textarea
                  rows={2}
                  value={waiveReason}
                  onChange={(e) => setWaiveReason(e.target.value)}
                  placeholder="e.g. Guest did not show up / approved courtesy waive"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium resize-none"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Payment Method</label>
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
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setCollectBalanceTarget(null);
                  setBalanceMode("COLLECT");
                  setWaiveReason("");
                  setBalanceError(null);
                }}
                className="min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCollectBookingBalance}
                disabled={actionLoadingId === `booking-${collectBalanceTarget.id}`}
                className={`min-h-[42px] rounded-xl disabled:opacity-60 text-white text-xs font-bold ${
                  balanceMode === "WAIVE" && !collectBalanceTarget.fromCheckout
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-emerald-600 hover:bg-emerald-700"
                }`}
              >
                {actionLoadingId === `booking-${collectBalanceTarget.id}`
                  ? "Processing..."
                  : balanceMode === "WAIVE" && !collectBalanceTarget.fromCheckout
                  ? `Waive ₹${collectBalanceTarget.balanceDue}`
                  : collectBalanceTarget.fromCheckout
                  ? "Collect & Out"
                  : "Mark Paid"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Counter POS & Held Deposits Modals */}
      {isPosOpen && (
        <CounterPosModal
          isOpen={isPosOpen}
          session={posSession}
          onClose={() => setIsPosOpen(false)}
          onSuccess={(msg, slip) => {
            setIsPosOpen(false);
            setNotification({ type: "success", message: msg });
            if (slip) setThermalSlip(slip);
            fetchDashboardMetrics(true);
          }}
          onError={(msg) => setNotification({ type: "error", message: msg })}
          onDepositUpdated={() => fetchDashboardMetrics(true)}
        />
      )}

      {isHeldDepositsOpen && (
        <HeldDepositsModal
          isOpen={isHeldDepositsOpen}
          onClose={() => setIsHeldDepositsOpen(false)}
          onSettled={(msg) => {
            setNotification({ type: "success", message: msg });
            fetchDashboardMetrics(true);
          }}
          onError={(msg) => setNotification({ type: "error", message: msg })}
        />
      )}

      {thermalSlip && (
        <ThermalReceiptSlipModal slip={thermalSlip} onClose={() => setThermalSlip(null)} />
      )}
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
