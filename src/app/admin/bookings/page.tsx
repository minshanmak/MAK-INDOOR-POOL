"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { getPoolDate, getPoolTime, formatSlotTime } from "@/lib/timezone";
import { offlineStore } from "@/lib/offline-store";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import MaskedPhone from "@/components/admin/MaskedPhone";
import type { WalkInCheckoutTarget } from "@/components/admin/WalkInCheckoutModal";
import type { ThermalSlipData } from "@/components/admin/ThermalReceiptSlip";

const StaffBookingModal = dynamic(() => import("@/components/admin/StaffBookingModal"), { ssr: false });
const EditBookingModal = dynamic(() => import("@/components/admin/EditBookingModal"), { ssr: false });
const CancelBookingModal = dynamic(() => import("@/components/admin/CancelBookingModal"), { ssr: false });
const WalkInCheckoutModal = dynamic(() => import("@/components/admin/WalkInCheckoutModal"), { ssr: false });
const ThermalReceiptSlipModal = dynamic(() => import("@/components/admin/ThermalReceiptSlip"), { ssr: false });
import {
  Calendar,
  Search,
  Filter,
  Plus,
  IndianRupee,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  X,
  XCircle,
  Printer,
  ChevronRight,
  Clock,
  Users,
  MapPin,
  Camera,
  Edit3,
  MessageCircle,
  Send,
  Copy,
  Check,
  Waves,
  ShieldCheck,
} from "lucide-react";

function AdminBookingsContent() {
  const searchParams = useSearchParams();
  const todayStr = useMemo(() => getPoolDate(), []);
  const [currentTimeStr, setCurrentTimeStr] = useState(() => getPoolTime());
  const [updatingBookingId, setUpdatingBookingId] = useState<string | null>(null);

  const queryParamFocus = searchParams.get("focus") || "";
  const queryParamSearch = searchParams.get("search") || searchParams.get("q") || queryParamFocus || "";
  const queryParamDate = searchParams.get("date");
  const queryParamType = searchParams.get("type");

  const [bookings, setBookings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const [search, setSearch] = useState(queryParamSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(queryParamSearch);
  const [filterType, setFilterType] = useState<"ALL" | "PUBLIC" | "FAMILY">(
    queryParamType === "PUBLIC" || queryParamType === "FAMILY" ? queryParamType : "ALL"
  );
  const [filterStatus, setFilterStatus] = useState("ALL");
  const [selectedDate, setSelectedDate] = useState(
    queryParamDate !== null ? queryParamDate : queryParamFocus ? "" : todayStr
  );
  const [filterPendingBalanceOnly, setFilterPendingBalanceOnly] = useState(false);

  // Sync with URL search params changes
  useEffect(() => {
    const focus = searchParams.get("focus");
    const q = searchParams.get("search") || searchParams.get("q") || focus;
    const d = searchParams.get("date");
    const t = searchParams.get("type");
    if (q !== null && q !== undefined) {
      setSearch(q);
      setDebouncedSearch(q);
      // Clear today date filter when deep-linking directly by booking ID focus
      if (focus && d === null) {
        setSelectedDate("");
      }
    }
    if (d !== null) setSelectedDate(d);
    if (t === "PUBLIC" || t === "FAMILY" || t === "ALL") setFilterType(t as any);
  }, [searchParams]);

  // Create Staff Booking Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const handledNewActionRef = useRef(false);

  // Collect Counter Balance Modal State
  const [collectingBooking, setCollectingBooking] = useState<any | null>(null);
  const [collectAmount, setCollectAmount] = useState<number>(0);
  const [collectMethod, setCollectMethod] = useState<"CASH" | "UPI">("CASH");
  const [balanceActionMode, setBalanceActionMode] = useState<"COLLECT" | "WAIVE">("COLLECT");
  const [waiveReason, setWaiveReason] = useState("");
  const [collecting, setCollecting] = useState(false);
  const [collectError, setCollectError] = useState<string | null>(null);

  // Edit Booking Modal & Toast State
  const [editingBooking, setEditingBooking] = useState<any | null>(null);
  const [cancellingBooking, setCancellingBooking] = useState<any | null>(null);
  const [checkoutBookingTarget, setCheckoutBookingTarget] = useState<WalkInCheckoutTarget | null>(null);
  const [thermalSlip, setThermalSlip] = useState<ThermalSlipData | null>(null);
  const [userRole, setUserRole] = useState<string>("STAFF");
  const [userPermissions, setUserPermissions] = useState<string[]>([]);
  const [poolBrand, setPoolBrand] = useState({
    poolName: "M.A.K Indoor Pool",
    contactPhone: "+91 99477 14716",
    defaultPublicRate: 150,
  });
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Fetch current user role, permissions & pool branding
  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => res.json())
      .then((data) => {
        if (data?.user?.role) setUserRole(data.user.role);
        if (Array.isArray(data?.user?.permissions)) setUserPermissions(data.user.permissions);
      })
      .catch(() => {});
    fetch("/api/pool-config")
      .then((res) => (res.ok ? res.json() : null))
      .then((cfg) => {
        if (cfg) {
          setPoolBrand({
            poolName: cfg.poolName || "M.A.K Indoor Pool",
            contactPhone: cfg.contactPhone || "+91 99477 14716",
            defaultPublicRate: cfg.defaultPublicRate ?? 150,
          });
        }
      })
      .catch(() => {});
  }, []);

  const permissionsJson = useMemo(
    () => (userPermissions.length > 0 ? JSON.stringify(userPermissions) : null),
    [userPermissions]
  );

  const canCreateBooking = hasPermission(userRole, permissionsJson, PERMISSIONS.BOOKINGS_CREATE);

  useEffect(() => {
    if (searchParams.get("action") === "new" && canCreateBooking && !handledNewActionRef.current) {
      handledNewActionRef.current = true;
      setShowCreateModal(true);
    }
  }, [searchParams, canCreateBooking]);
  const canEditBooking = hasPermission(userRole, permissionsJson, PERMISSIONS.BOOKINGS_EDIT);
  const canCheckInBooking =
    hasPermission(userRole, permissionsJson, PERMISSIONS.WALKIN_MANAGE) ||
    hasPermission(userRole, permissionsJson, PERMISSIONS.BOOKINGS_EDIT);
  const canCollectPayment = hasPermission(userRole, permissionsJson, PERMISSIONS.PAYMENTS_CREATE);
  const canApproveCancel = hasPermission(userRole, permissionsJson, PERMISSIONS.BOOKINGS_CANCEL_APPROVE);

  const handleCopyId = (id: string) => {
    navigator.clipboard?.writeText?.(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleWhatsAppPass = (b: any) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const passUrl = `${origin}/booking-status?ref=${b.id}&phone=${b.customerPhone}`;
    const text =
      `*${poolBrand.poolName.toUpperCase()} - DIGITAL PASS*\n` +
      `Pass ID: *${b.id}*\n` +
      `Date: *${b.bookingDate}* (${formatSlotTime(b.startTime)} – ${formatSlotTime(b.endTime)})\n` +
      `Swimmers: *${b.guestCount} Guests*\n` +
      `Paid: ₹${b.totalPaid} | Balance: ₹${b.balanceAmount}\n\n` +
      `Show QR Pass at counter: \n${passUrl}\n\n` +
      `Help / Enquiry: ${poolBrand.contactPhone}`;
    const cleanPhone = b.customerPhone.replace(/\D/g, "").slice(-10);
    window.open(`https://wa.me/91${cleanPhone}?text=${encodeURIComponent(text)}`, "_blank");
  };

  const handleSendSms = async (b: any) => {
    try {
      const res = await fetch("/api/bookings/send-confirmation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: b.id, channel: "SMS" }),
      });
      const data = await res.json();
      if (res.ok) {
        setToastMsg(`SMS confirmation dispatched to ${b.customerPhone}`);
      } else {
        setToastMsg(`SMS: ${data.error || "Failed"}`);
      }
    } catch {
      setToastMsg("Failed to dispatch SMS.");
    } finally {
      setTimeout(() => setToastMsg(null), 3500);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchBookings = useCallback(async (overrideSearch?: string) => {
    const reqId = ++requestSeqRef.current;
    const activeSearch = overrideSearch !== undefined ? overrideSearch : debouncedSearch;
    setLoading(true);
    try {
      let url = `/api/admin/bookings?type=${filterType}&status=${filterStatus}`;
      if (activeSearch) url += `&search=${encodeURIComponent(activeSearch)}`;
      if (selectedDate) url += `&date=${selectedDate}`;
      const res = await fetch(url);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to load bookings ledger.");
      }
      if (reqId === requestSeqRef.current) {
        const fetched = data.bookings || [];
        setBookings(fetched);
        setCurrentTimeStr(getPoolTime());
        setLoadError(null);
        if (!activeSearch && filterStatus === "ALL" && filterType === "ALL" && (!selectedDate || selectedDate === todayStr)) {
          const todays = fetched.filter((b: any) => b.bookingDate === todayStr);
          if (todays.length > 0) {
            offlineStore.cacheTodayBookings(todays);
          }
        }
      }
    } catch (err: any) {
      console.error("Error fetching bookings", err);
      if (reqId === requestSeqRef.current) {
        setLoadError(err.message || "Unable to load bookings right now.");
      }
    } finally {
      if (reqId === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [filterType, filterStatus, selectedDate, debouncedSearch]);

  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        setCurrentTimeStr(getPoolTime());
      }
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setDebouncedSearch(search);
    fetchBookings(search);
  };

  const handleCollectBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectingBooking) return;
    setCollecting(true);
    setCollectError(null);
    try {
      if (balanceActionMode === "WAIVE") {
        if (waiveReason.trim().length < 3) {
          throw new Error("Please enter a brief reason (min 3 characters) to waive/write off this balance.");
        }
        const res = await fetch("/api/admin/bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "WAIVE_BALANCE",
            bookingId: collectingBooking.id,
            amount: collectAmount,
            reason: waiveReason.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to waive balance.");
        }
        setToastMsg(`Waived ₹${collectAmount} balance for ${collectingBooking.customerName}.`);
        setTimeout(() => setToastMsg(null), 3500);
      } else {
        const res = await fetch("/api/admin/bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "COLLECT_BALANCE",
            bookingId: collectingBooking.id,
            paymentAmount: collectAmount,
            paymentMethod: collectMethod,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to collect balance.");
        }
      }
      setCollectingBooking(null);
      setBalanceActionMode("COLLECT");
      setWaiveReason("");
      fetchBookings();
    } catch (err: any) {
      setCollectError(err.message || "Failed to resolve balance.");
    } finally {
      setCollecting(false);
    }
  };

  const handleAdmitBooking = async (bookingId: string) => {
    try {
      const res = await fetch("/api/admin/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CHECK_IN_ONLINE",
          bookingId,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setToastMsg("Guest admitted and checked in successfully!");
        setTimeout(() => setToastMsg(null), 3000);
        fetchBookings();
      } else {
        alert(data.error || "Failed to admit booking.");
      }
    } catch (err: any) {
      console.error("Failed to admit booking", err);
      alert(err.message || "Failed to admit booking.");
    }
  };

  const handleUpdateBookingStatus = async (
    bookingId: string,
    status: "COMPLETED" | "NO_SHOW"
  ) => {
    setUpdatingBookingId(bookingId);
    try {
      const res = await fetch("/api/admin/bookings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, status }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setToastMsg(
          status === "COMPLETED"
            ? "Forgotten session marked completed."
            : "Booking marked as No-Show."
        );
        setTimeout(() => setToastMsg(null), 3000);
        fetchBookings();
      } else {
        alert(data.error || "Failed to update booking status.");
      }
    } catch (err: any) {
      console.error("Failed to update booking status", err);
      alert(err.message || "Failed to update booking status.");
    } finally {
      setUpdatingBookingId(null);
    }
  };

  const handleCheckoutBooking = async (b: any) => {
    const heldOrders = (b.addonOrders || []).filter((o: any) => o.depositStatus === "HELD");
    const safeEndTime = b.endTime === "24:00" ? "23:59:59" : `${b.endTime}:00`;
    const plannedEndIso = `${b.bookingDate}T${safeEndTime}+05:30`;
    const plannedEndMs = new Date(plannedEndIso).getTime();
    const overdueMinutes =
      Number.isFinite(plannedEndMs) && Date.now() > plannedEndMs
        ? Math.floor((Date.now() - plannedEndMs) / 60000)
        : 0;
    const needsSettlementModal = heldOrders.length > 0 || overdueMinutes > 5;

    if (needsSettlementModal) {
      setCheckoutBookingTarget({
        id: b.id,
        source: "ONLINE",
        customerName: b.customerName,
        customerPhone: b.customerPhone,
        visitorCount: b.guestCount || 1,
        durationHours: b.durationHours || 1,
        collectedAmount: b.totalPaid || 0,
        paymentMethod: b.payments?.[0]?.method || (b.isStaffCreated ? "CASH" : "GATEWAY"),
        checkInTime: `${b.bookingDate}T${b.startTime}:00+05:30`,
        plannedEndTime: null,
        plannedEndTimeIso: plannedEndIso,
        ratePerHour: poolBrand.defaultPublicRate || 150,
        lockerNumber: b.lockerNumber || null,
        overdueMinutes,
        projectedOverstayCharge: 0,
        isOverdue: overdueMinutes > 5,
        isGracePeriod: overdueMinutes > 0 && overdueMinutes <= 5,
        addonOrders: b.addonOrders || [],
      });
      return;
    }

    try {
      const res = await fetch("/api/admin/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CHECK_OUT_BOOKING",
          bookingId: b.id,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setToastMsg("Session checked out & marked completed.");
        setTimeout(() => setToastMsg(null), 3000);
        fetchBookings();
      } else {
        alert(data.error || "Failed to check out booking.");
      }
    } catch (err: any) {
      alert(err.message || "Failed to check out booking.");
    }
  };

  // Filter list by pending balance if toggle is on
  const displayedBookings = useMemo(() => {
    if (!filterPendingBalanceOnly) return bookings;
    return bookings.filter(
      (b) => b.balanceAmount > 0 && b.status !== "CANCELLED" && b.status !== "NO_SHOW"
    );
  }, [bookings, filterPendingBalanceOnly]);

  // Fast Analysis Summary Metrics
  const metrics = useMemo(() => {
    let totalGuests = 0;
    let checkedInCount = 0;
    let pendingBalance = 0;
    let todayCount = 0;

    for (const b of bookings) {
      totalGuests += b.guestCount || 0;
      if (b.checkInStatus === "CHECKED_IN") {
        checkedInCount++;
      }
      if (b.balanceAmount > 0 && b.status !== "CANCELLED" && b.status !== "NO_SHOW") {
        pendingBalance += b.balanceAmount;
      }
      if (b.bookingDate === todayStr) {
        todayCount++;
      }
    }

    return {
      totalCount: bookings.length,
      totalGuests,
      checkedInCount,
      pendingBalance,
      todayCount,
    };
  }, [bookings, todayStr]);

  return (
    <div className="admin-page space-y-5">
      <header className="admin-page-head">
        <div>
          <p className="admin-eyebrow">Manage public and exclusive family reservations</p>
          <h1 className="admin-title">Bookings</h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Link href="/admin/scan" className="admin-btn-secondary">
            <Camera className="w-4 h-4 text-[#55657a]" />
            <span>Scan QR</span>
          </Link>
          {canCreateBooking && (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="admin-btn-primary"
            >
              <Plus className="w-4 h-4" />
              <span>New booking</span>
            </button>
          )}
        </div>
      </header>

      {/* 1. Unified KPI Summary Ribbon */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="admin-kpi">
          <div className="flex items-center justify-between gap-2">
            <span className="admin-kpi-icon blue">
              <Calendar className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Bookings in view</p>
          <strong className="mt-0.5 text-2xl font-bold tracking-tight text-[#182638] tabular-nums">
            {metrics.totalCount}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a] tabular-nums">
            {metrics.todayCount} scheduled today
          </small>
        </div>

        <div className="admin-kpi">
          <div className="flex items-center justify-between gap-2">
            <span className="admin-kpi-icon violet">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Expected guests</p>
          <strong className="mt-0.5 text-2xl font-bold tracking-tight text-[#182638] tabular-nums">
            {metrics.totalGuests}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a]">Total swimmers</small>
        </div>

        <div className="admin-kpi">
          <div className="flex items-center justify-between gap-2">
            <span className="admin-kpi-icon mint">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Admitted / in pool</p>
          <strong className="mt-0.5 text-2xl font-bold tracking-tight text-emerald-700 tabular-nums">
            {metrics.checkedInCount}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a]">Checked in</small>
        </div>

        <div
          onClick={() => setFilterPendingBalanceOnly(!filterPendingBalanceOnly)}
          className={`admin-kpi cursor-pointer transition-all ${
            filterPendingBalanceOnly ? "ring-2 ring-amber-400 border-amber-300 bg-amber-50/40" : "hover:border-[#8ca7c6]"
          }`}
          title="Click to filter bookings with pending balance"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="admin-kpi-icon apricot">
              <IndianRupee className="w-4 h-4" />
            </span>
            <span className="text-xs font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md">
              {filterPendingBalanceOnly ? "Filtered" : "Click to filter"}
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Pending counter due</p>
          <strong
            className={`mt-0.5 text-2xl font-bold tracking-tight tabular-nums ${
              metrics.pendingBalance > 0 ? "text-amber-700" : "text-[#182638]"
            }`}
          >
            ₹{metrics.pendingBalance.toLocaleString("en-IN")}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a]">Payable at counter</small>
        </div>
      </div>

      {/* 2. Top Filter Bar (Segmented Type Tabs + Today Toggle + Date/Status/Search) */}
      <div className="admin-card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div className="admin-tabs">
            <button
              type="button"
              data-active={filterType === "ALL" && !filterPendingBalanceOnly}
              onClick={() => {
                setFilterType("ALL");
                setFilterPendingBalanceOnly(false);
              }}
              className="admin-tab"
            >
              All bookings
            </button>
            <button
              type="button"
              data-active={filterType === "PUBLIC"}
              onClick={() => setFilterType("PUBLIC")}
              className="admin-tab"
            >
              Public swimming
            </button>
            <button
              type="button"
              data-active={filterType === "FAMILY"}
              onClick={() => setFilterType("FAMILY")}
              className="admin-tab"
            >
              Family booking
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (selectedDate === todayStr) {
                setSelectedDate("");
              } else {
                setSelectedDate(todayStr);
              }
            }}
            className={`h-9 px-3 rounded-[10px] text-xs font-semibold transition inline-flex items-center gap-1.5 border ${
              selectedDate === todayStr
                ? "bg-emerald-600 border-emerald-600 text-white"
                : "bg-white border-[#dfe6ed] text-[#182638] hover:border-[#8ca7c6]"
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Today only</span>
          </button>
        </div>

        <div className="flex flex-col md:flex-row items-center justify-between gap-3 text-xs pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            <div className="flex items-center gap-1.5">
              <div className="relative">
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="pl-8 pr-3 h-9 bg-slate-50 border border-[#dfe6ed] rounded-[10px] text-xs font-semibold text-[#182638] tabular-nums focus:bg-white transition"
                />
                <Calendar className="w-3.5 h-3.5 text-[#55657a] absolute left-2.5 top-2.5 pointer-events-none" />
              </div>
              {selectedDate ? (
                <button
                  type="button"
                  onClick={() => setSelectedDate("")}
                  className="px-2.5 h-9 rounded-[10px] text-xs font-semibold text-[#55657a] hover:text-[#182638] bg-slate-100 hover:bg-slate-200 transition whitespace-nowrap"
                  title="View bookings across all dates"
                >
                All Dates
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSelectedDate(todayStr)}
                className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-[#245bcb] bg-blue-50 hover:bg-blue-100 transition whitespace-nowrap"
                title="Filter to today's bookings"
              >
                Today
              </button>
            )}
          </div>

          {/* Status Dropdown */}
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="px-3.5 py-2 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs font-bold text-slate-800 focus:bg-white focus:ring-2 focus:ring-[#245bcb]/20 transition"
          >
            <option value="ALL">All Status</option>
            <option value="CONFIRMED">Confirmed</option>
            <option value="COMPLETED">Completed</option>
            <option value="NO_SHOW">No-Show</option>
            <option value="CANCELLED">Cancelled</option>
          </select>

          {(selectedDate !== todayStr || filterStatus !== "ALL" || search || filterPendingBalanceOnly) && (
            <button
              onClick={() => {
                setSelectedDate(todayStr);
                setFilterStatus("ALL");
                setSearch("");
                setFilterPendingBalanceOnly(false);
              }}
              className="text-xs text-rose-600 font-bold hover:underline px-1.5"
            >
              Reset to Today
            </button>
          )}
        </div>

        {/* Search Input */}
        <form onSubmit={handleSearchSubmit} className="flex-1 w-full md:max-w-md flex items-center gap-2">
          <div className="relative flex-1">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by ID, name or phone..."
              className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs text-slate-900 focus:bg-white focus:ring-2 focus:ring-[#245bcb]/20 transition-all font-medium"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="text-slate-400 hover:text-slate-600 p-0.5 absolute right-2.5 top-2.5 rounded"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="bg-[#245bcb] hover:bg-[#184ba9] text-white px-4 py-2 rounded-2xl font-bold active:scale-95 transition text-xs shadow-sm"
          >
            Search
          </button>
        </form>
        </div>
      </div>

      {/* Active Filter Banner */}
      {search && (
        <div className="bg-purple-50/80 border border-purple-200/80 p-3 rounded-2xl flex items-center justify-between gap-2 text-xs shadow-sm animate-in fade-in">
          <div className="flex items-center gap-2">
            <span className="font-bold text-purple-900">Active Filter:</span>
            <span className="tabular-nums bg-white px-2.5 py-0.5 rounded-lg border border-purple-200 text-purple-950 font-bold text-xs">
              {search}
            </span>
            <span className="text-slate-500 text-xs hidden sm:inline">
              Showing matching reservation details
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSearch("")}
            className="text-xs font-bold text-[#245bcb] hover:underline flex items-center gap-1"
          >
            <span>Clear Filter / Show All</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* API Load Error Notice */}
      {loadError && (
        <div className="px-4 py-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-2xl flex items-center justify-between gap-3 text-xs font-medium">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => fetchBookings()}
            className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* 4. Bookings Ledger Table & Mobile Cards */}
      <div className="admin-card overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-[#55657a] text-xs">Loading bookings ledger...</div>
        ) : displayedBookings.length > 0 ? (
          <>
            {/* Mobile Card Layout */}
            <div className="md:hidden divide-y divide-slate-100 text-xs">
              {displayedBookings.map((b) => {
                const isCheckedIn = b.checkInStatus === "CHECKED_IN";
                const isToday = b.bookingDate === todayStr;
                const isPast = b.bookingDate < todayStr;
                const isFuture = b.bookingDate > todayStr;
                const isSlotEnded = isPast || (isToday && currentTimeStr >= b.endTime);

                return (
                  <div key={`mob-${b.id}`} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900 text-sm">{b.customerName}</div>
                        <div className="text-[11px] font-bold text-[#245bcb] tabular-nums">{b.id}</div>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          b.type === "FAMILY"
                            ? "bg-purple-100 text-purple-800"
                            : "bg-sky-100 text-sky-800"
                        }`}
                      >
                        {b.type === "FAMILY" ? "Family" : "Public"}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 tabular-nums">
                      <span className="font-semibold text-slate-800">
                        {b.bookingDate} · {formatSlotTime(b.startTime)} – {formatSlotTime(b.endTime)}
                      </span>
                      <span>{b.guestCount} {b.guestCount === 1 ? "Swimmer" : "Swimmers"}</span>
                      <MaskedPhone phone={b.customerPhone} entityType="BOOKING" entityId={b.id} />
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <div className="tabular-nums">
                        <span className="font-bold text-slate-900">₹{b.totalAmount}</span>
                        {b.balanceAmount > 0 ? (
                          <span className="ml-2 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900">
                            Due ₹{b.balanceAmount}
                          </span>
                        ) : (
                          <span className="ml-2 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
                            Fully Paid
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500">{b.status}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {b.status === "CONFIRMED" && !isCheckedIn && !isSlotEnded && !isFuture && canCheckInBooking && (
                        <button
                          type="button"
                          onClick={() => handleAdmitBooking(b.id)}
                          className="px-3 py-1.5 rounded-xl bg-[#245bcb] text-white font-bold text-xs"
                        >
                          Admit Guest
                        </button>
                      )}
                      {isCheckedIn && canCheckInBooking && (
                        <button
                          type="button"
                          onClick={() => handleCheckoutBooking(b)}
                          className="px-3 py-1.5 rounded-xl bg-slate-900 text-white font-bold text-xs"
                        >
                          Check Out
                        </button>
                      )}
                      {b.balanceAmount > 0 && (b.status === "CONFIRMED" || b.status === "NO_SHOW") && canCollectPayment && (
                        <button
                          type="button"
                          onClick={() => {
                            setCollectingBooking(b);
                            setCollectAmount(b.balanceAmount);
                            setBalanceActionMode(b.status === "NO_SHOW" ? "WAIVE" : "COLLECT");
                            setWaiveReason("");
                            setCollectError(null);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-amber-500 text-white font-bold text-xs"
                        >
                          {b.status === "NO_SHOW" ? `Write off ₹${b.balanceAmount}` : `Collect ₹${b.balanceAmount}`}
                        </button>
                      )}
                      {canEditBooking && b.status === "CONFIRMED" && (
                        <button
                          type="button"
                          onClick={() => setEditingBooking(b)}
                          className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs"
                        >
                          Edit
                        </button>
                      )}
                      {b.status === "CONFIRMED" && !isCheckedIn && (
                        <button
                          type="button"
                          onClick={() => setCancellingBooking(b)}
                          className="px-3 py-1.5 rounded-xl bg-rose-50 text-rose-700 font-bold text-xs"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs text-[#182638]">
              <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
                <tr>
                  <th className="px-4 py-3 min-w-[170px] whitespace-nowrap">Session time</th>
                  <th className="px-4 py-3 min-w-[175px] whitespace-nowrap">Booking ID</th>
                  <th className="px-4 py-3 min-w-[130px] whitespace-nowrap">Type</th>
                  <th className="px-4 py-3 min-w-[100px] whitespace-nowrap">Guests</th>
                  <th className="px-4 py-3 min-w-[190px] whitespace-nowrap">Customer</th>
                  <th className="px-4 py-3 min-w-[125px] whitespace-nowrap">Payment</th>
                  <th className="px-4 py-3 min-w-[110px] whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 min-w-[210px] whitespace-nowrap text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedBookings.map((b) => {
                  const isCheckedIn = b.checkInStatus === "CHECKED_IN";
                  const isToday = b.bookingDate === todayStr;
                  const isPast = b.bookingDate < todayStr;
                  const isFuture = b.bookingDate > todayStr;
                  const isSlotEnded = isPast || (isToday && currentTimeStr >= b.endTime);

                  return (
                    <tr key={b.id} className="hover:bg-blue-50/30 transition-colors">
                      {/* Session Time */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-bold text-slate-900 text-xs tabular-nums">
                          {formatSlotTime(b.startTime)} – {formatSlotTime(b.endTime)}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-xs text-slate-600 font-semibold tabular-nums">
                          <span>{b.bookingDate}</span>
                          {isToday ? (
                            <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-emerald-100 text-emerald-800">
                              Today
                            </span>
                          ) : isPast ? (
                            <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-amber-100 text-amber-900 border border-amber-200">
                              Past Date
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-blue-100 text-blue-800 border border-blue-200">
                              Upcoming
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Booking ID (Zero Wrapping + 1-Click Copy) */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-[#245bcb] tabular-nums tracking-tight text-xs tabular-nums whitespace-nowrap">
                            {b.id}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyId(b.id)}
                            className="p-1 text-slate-400 hover:text-slate-800 transition rounded"
                            title="Copy Booking ID"
                          >
                            {copiedId === b.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </td>

                      {/* Type Badge (Single Line Pill) */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-full text-xs font-bold tracking-tight whitespace-nowrap ${b.type === "FAMILY"
                            ? "bg-purple-100 text-purple-800 border border-purple-200/60"
                            : "bg-sky-100 text-sky-800 border border-sky-200/60"
                            }`}
                        >
                          {b.type === "FAMILY" ? "Family Session" : "Public Swimming"}
                        </span>
                      </td>

                      {/* Guests */}
                      <td className="px-4 py-3.5 whitespace-nowrap font-bold text-slate-900 text-xs tabular-nums">
                        {b.guestCount} {b.guestCount === 1 ? "Swimmer" : "Swimmers"}
                      </td>

                      {/* Customer Info (High Contrast Phone & Name) */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-bold text-slate-900 text-xs">{b.customerName}</div>
                        <div className="flex items-center gap-2 mt-0.5">
                          <MaskedPhone
                            phone={b.customerPhone}
                            entityType="BOOKING"
                            entityId={b.id}
                            className="text-slate-700 font-semibold"
                          />
                          {b.customerPlace && (
                            <span className="inline-flex items-center gap-0.5 text-xs text-cyan-800 bg-cyan-50 px-1.5 py-0.5 rounded font-semibold whitespace-nowrap">
                              <MapPin className="w-2.5 h-2.5" />
                              <span>{b.customerPlace}</span>
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Payment (Clear Balance Warning) */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-bold text-slate-900 tabular-nums text-xs">₹{b.totalAmount}</div>
                        <div className="mt-0.5">
                          {b.balanceAmount > 0 ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-200 tabular-nums whitespace-nowrap">
                              Due: ₹{b.balanceAmount}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                              Fully Paid
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Status (Single Line Badge) */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex flex-col gap-1 items-start">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold tracking-tight whitespace-nowrap ${isCheckedIn
                              ? "bg-sky-100 text-sky-800 border border-sky-200/80"
                              : b.status === "CONFIRMED"
                                ? "bg-emerald-100 text-emerald-800 border border-emerald-200/80"
                                : b.status === "COMPLETED"
                                  ? "bg-teal-100 text-teal-800 border border-teal-200/80"
                                  : b.status === "NO_SHOW"
                                    ? "bg-slate-100 text-slate-700 border border-slate-300/80"
                                    : b.status === "CANCELLED"
                                      ? "bg-rose-100 text-rose-800 border border-rose-200/80"
                                      : "bg-amber-100 text-amber-800 border border-amber-200/80"
                              }`}
                          >
                            {isCheckedIn ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 text-sky-600" />
                                <span>Checked In</span>
                              </>
                            ) : b.status === "CONFIRMED" ? (
                              <>
                                <div className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                                <span>Confirmed</span>
                              </>
                            ) : b.status === "COMPLETED" ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 text-teal-600" />
                                <span>Completed</span>
                              </>
                            ) : b.status === "NO_SHOW" ? (
                              <span>No-Show</span>
                            ) : b.status === "CANCELLED" ? (
                              <span>Cancelled</span>
                            ) : (
                              b.status
                            )}
                          </span>

                          {/* Pending Cancel Request Notice */}
                          {b.status === "CONFIRMED" && b.cancellationReason && (
                            <span
                              title={b.cancellationReason}
                              className="px-2 py-0.5 rounded-md text-xs font-bold bg-amber-50 text-amber-800 border border-amber-300 shadow-sm flex items-center gap-1"
                            >
                              <AlertCircle className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                              <span>Cancel Pending</span>
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Actions (Segmented Toolbar, Zero Wrapping) */}
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Utility Icons Group (WhatsApp, SMS, Edit, Cancel) */}
                          <div className="inline-flex items-center bg-slate-50 border border-slate-200/80 rounded-xl p-0.5 gap-0.5">
                            {/* 1-Click WhatsApp Pass */}
                            <button
                              type="button"
                              onClick={() => handleWhatsAppPass(b)}
                              title="Send Pass on WhatsApp"
                              className="p-1 rounded-lg text-emerald-700 hover:bg-emerald-100 transition active:scale-95"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                            </button>

                            {/* 1-Click SMS Pass */}
                            <button
                              type="button"
                              onClick={() => handleSendSms(b)}
                              title="Send SMS Pass"
                              className="p-1 rounded-lg text-[#245bcb] hover:bg-blue-100 transition active:scale-95"
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>

                            {/* 80mm Thermal Slip */}
                            <button
                              type="button"
                              onClick={() =>
                                setThermalSlip({
                                  title:
                                    b.type === "FAMILY" ? "FAMILY BOOKING SLIP" : "PUBLIC BOOKING SLIP",
                                  referenceId: b.id,
                                  customerName: b.customerName,
                                  customerPhone: b.customerPhone,
                                  sessionType: b.type === "FAMILY" ? "EXCLUSIVE FAMILY" : "PUBLIC",
                                  dateStr: b.bookingDate,
                                  timeWindow: `${formatSlotTime(b.startTime)} - ${formatSlotTime(b.endTime)}`,
                                  guests: b.guestCount,
                                  lockerNumber: b.lockerNumber || null,
                                  lineItems: [
                                    {
                                      label: `${b.type} (${b.durationHours}h, ${b.guestCount}p)`,
                                      amount: b.totalAmount,
                                    },
                                  ],
                                  totalAmount: b.totalAmount,
                                  paidAmount: b.totalPaid,
                                  balanceAmount: b.balanceAmount,
                                  paymentMethod:
                                    b.payments?.[0]?.method ||
                                    (b.isStaffCreated ? "CASH" : "GATEWAY"),
                                })
                              }
                              title="Print 80mm Thermal Slip"
                              className="p-1 rounded-lg text-slate-600 hover:bg-slate-200 transition active:scale-95"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>

                            {/* Edit Booking (Confirmed Only + BOOKINGS_EDIT) */}
                            {canEditBooking && b.status === "CONFIRMED" && (
                              <button
                                type="button"
                                onClick={() => setEditingBooking(b)}
                                title="Edit Booking details"
                                className="p-1 rounded-lg text-slate-700 hover:bg-slate-200 transition active:scale-95"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* Cancel / Request Cancel Booking */}
                            {b.status === "CONFIRMED" && !isCheckedIn && (
                              <button
                                type="button"
                                onClick={() => setCancellingBooking(b)}
                                title={
                                  canApproveCancel
                                    ? "Cancel Booking & Release Slot"
                                    : "Request Cancellation from Owner"
                                }
                                className="p-1 rounded-lg text-rose-600 hover:bg-rose-100 transition active:scale-95"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          {/* Primary Operational Action */}
                          {b.checkInStatus === "CHECKED_OUT" || b.status === "COMPLETED" ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Completed</span>
                            </span>
                          ) : b.status === "NO_SHOW" ? (
                            <div className="inline-flex items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
                                <span>No-Show</span>
                              </span>
                              {b.balanceAmount > 0 && canCollectPayment && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCollectingBooking(b);
                                    setCollectAmount(b.balanceAmount);
                                    setBalanceActionMode("WAIVE");
                                    setWaiveReason("");
                                    setCollectError(null);
                                  }}
                                  className="px-2.5 py-1 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 whitespace-nowrap transition"
                                >
                                  Write off ₹{b.balanceAmount}
                                </button>
                              )}
                            </div>
                          ) : isCheckedIn ? (
                            canCheckInBooking ? (
                              <button
                                type="button"
                                onClick={() => handleCheckoutBooking(b)}
                                className="bg-slate-800 hover:bg-slate-900 active:scale-95 text-white font-bold px-2.5 py-1 rounded-xl text-xs shadow-sm transition whitespace-nowrap"
                              >
                                Check Out
                              </button>
                            ) : (
                              <span className="px-2.5 py-1 rounded-xl text-xs font-bold bg-sky-50 text-sky-700 border border-sky-200 whitespace-nowrap">
                                In Pool
                              </span>
                            )
                          ) : b.balanceAmount > 0 && b.status === "CONFIRMED" ? (
                            <div className="inline-flex items-center gap-1.5">
                              {canCollectPayment ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCollectingBooking(b);
                                    setCollectAmount(b.balanceAmount);
                                    setBalanceActionMode("COLLECT");
                                    setWaiveReason("");
                                    setCollectError(null);
                                  }}
                                  className="bg-amber-500 hover:bg-amber-600 active:scale-95 text-white font-bold px-2.5 py-1 rounded-xl text-xs shadow-sm transition whitespace-nowrap"
                                >
                                  Collect ₹{b.balanceAmount}
                                </button>
                              ) : (
                                <span className="px-2.5 py-1 rounded-xl text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                                  Due ₹{b.balanceAmount}
                                </span>
                              )}
                              {isSlotEnded && canCheckInBooking && (
                                <button
                                  type="button"
                                  disabled={updatingBookingId === b.id}
                                  onClick={() => handleUpdateBookingStatus(b.id, "NO_SHOW")}
                                  title="Guest never arrived — mark as No-Show"
                                  className="bg-slate-100 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 active:scale-95 text-slate-700 border border-slate-200 font-bold px-2.5 py-1 rounded-xl text-xs transition whitespace-nowrap disabled:opacity-50"
                                >
                                  No-Show
                                </button>
                              )}
                            </div>
                          ) : b.status === "CONFIRMED" ? (
                            isSlotEnded ? (
                              canCheckInBooking ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={updatingBookingId === b.id}
                                    onClick={() => handleUpdateBookingStatus(b.id, "COMPLETED")}
                                    title="Staff forgot Admit Guest? Mark session completed"
                                    className="bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-bold px-2.5 py-1 rounded-xl text-xs shadow-sm transition whitespace-nowrap inline-flex items-center gap-1 disabled:opacity-50"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>Complete</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={updatingBookingId === b.id}
                                    onClick={() => handleUpdateBookingStatus(b.id, "NO_SHOW")}
                                    title="Guest never arrived — mark as No-Show"
                                    className="bg-slate-100 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 active:scale-95 text-slate-700 border border-slate-200 font-bold px-2.5 py-1 rounded-xl text-xs transition whitespace-nowrap disabled:opacity-50"
                                  >
                                    No-Show
                                  </button>
                                </div>
                              ) : null
                            ) : isFuture ? (
                              canEditBooking ? (
                                <button
                                  type="button"
                                  onClick={() => setEditingBooking(b)}
                                  title="Booking is scheduled for a future date. Edit date to today before admitting."
                                  className="bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700 border border-slate-300 font-bold px-2.5 py-1 rounded-xl text-xs shadow-sm transition whitespace-nowrap"
                                >
                                  Reschedule Today
                                </button>
                              ) : null
                            ) : canCheckInBooking ? (
                              <button
                                type="button"
                                onClick={() => handleAdmitBooking(b.id)}
                                className="bg-[#245bcb] hover:bg-[#184ba9] active:scale-95 text-white font-bold px-3 py-1 rounded-xl shadow-sm active:scale-95 transition whitespace-nowrap"
                              >
                                Admit Guest
                              </button>
                            ) : null
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        ) : (
          <div className="p-8 text-center text-slate-400 text-xs">
            No bookings found matching current filters.
          </div>
        )}
      </div>

      {/* Collect Balance Modal */}
      {collectingBooking && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900 text-sm">Collect Counter Balance</h3>
              <button
                onClick={() => setCollectingBooking(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {collectError && (
              <div className="p-3 bg-red-50 text-red-700 text-xs rounded-xl flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{collectError}</span>
              </div>
            )}

            <form onSubmit={handleCollectBalance} className="space-y-3 text-xs">
              <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 space-y-1.5">
                <div className="flex justify-between font-semibold">
                  <span>Pass ID:</span>
                  <span className="tabular-nums text-[#245bcb] font-bold">{collectingBooking.id}</span>
                </div>
                <div className="flex justify-between font-semibold">
                  <span>Customer:</span>
                  <span className="text-slate-900">{collectingBooking.customerName}</span>
                </div>
                <div className="flex justify-between font-bold text-slate-900 text-sm pt-1 border-t border-slate-200/60">
                  <span>Pending Balance:</span>
                  <span className="text-amber-600">₹{collectingBooking.balanceAmount}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setBalanceActionMode("COLLECT");
                    setCollectError(null);
                  }}
                  className={`py-1.5 rounded-lg font-bold transition ${
                    balanceActionMode === "COLLECT"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  Collect Payment
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBalanceActionMode("WAIVE");
                    setCollectError(null);
                  }}
                  className={`py-1.5 rounded-lg font-bold transition ${
                    balanceActionMode === "WAIVE"
                      ? "bg-white text-rose-700 shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  Waive / Write-off
                </button>
              </div>

              {balanceActionMode === "COLLECT" ? (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Method</label>
                  <select
                    value={collectMethod}
                    onChange={(e) => setCollectMethod(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                  >
                    <option value="CASH">Cash at Counter</option>
                    <option value="UPI">UPI QR Scanner</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Waive / Write-off Reason *
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={waiveReason}
                    onChange={(e) => setWaiveReason(e.target.value)}
                    placeholder="e.g. Guest did not attend / approved courtesy waive"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium resize-none"
                  />
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {balanceActionMode === "WAIVE" ? "Amount to Waive (₹)" : "Amount to Collect (₹)"}
                </label>
                <input
                  type="number"
                  min={1}
                  max={collectingBooking.balanceAmount}
                  value={collectAmount}
                  onChange={(e) => setCollectAmount(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCollectingBooking(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={collecting}
                  className={`px-4 py-2 rounded-xl text-white font-bold ${
                    balanceActionMode === "WAIVE"
                      ? "bg-rose-600 hover:bg-rose-700"
                      : "bg-emerald-600 hover:bg-emerald-700"
                  }`}
                >
                  {collecting
                    ? "Recording..."
                    : balanceActionMode === "WAIVE"
                    ? `Waive ₹${collectAmount}`
                    : `Confirm ₹${collectAmount}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modern Smart Staff Booking Modal — keep open on success so QR/WhatsApp receipt confirmation works */}
      {showCreateModal && (
        <StaffBookingModal
          isOpen={showCreateModal}
          onClose={() => setShowCreateModal(false)}
          onSuccess={() => {
            fetchBookings();
          }}
        />
      )}

      {/* Admin Edit Booking Modal */}
      {editingBooking && (
        <EditBookingModal
          booking={editingBooking}
          isOpen={!!editingBooking}
          onClose={() => setEditingBooking(null)}
          onRequestCancel={(b) => setCancellingBooking(b)}
          onSuccess={() => {
            setEditingBooking(null);
            fetchBookings();
            setToastMsg("Booking updated & customer notified!");
            setTimeout(() => setToastMsg(null), 3500);
          }}
        />
      )}

      {/* Admin Cancel Booking Modal */}
      {cancellingBooking && (
        <CancelBookingModal
          booking={cancellingBooking}
          isOpen={!!cancellingBooking}
          userRole={userRole}
          canApproveCancel={canApproveCancel}
          onClose={() => setCancellingBooking(null)}
          onSuccess={() => {
            setCancellingBooking(null);
            fetchBookings();
            setToastMsg(
              canApproveCancel
                ? "Booking cancelled & slot released!"
                : "Cancellation request submitted for owner approval."
            );
            setTimeout(() => setToastMsg(null), 4000);
          }}
        />
      )}

      {/* Overstay & Deposit Exit Settlement Modal (Online Bookings with held deposits/overstay) */}
      {checkoutBookingTarget && (
        <WalkInCheckoutModal
          walkIn={checkoutBookingTarget}
          onClose={() => setCheckoutBookingTarget(null)}
          onCompleted={({ walkIn, overstayCollected, depositRefunded }) => {
            setCheckoutBookingTarget(null);
            setToastMsg(
              `${walkIn.customerName || "Booking"} checked out.${
                overstayCollected > 0 ? ` Overstay ₹${overstayCollected} settled.` : ""
              }${depositRefunded > 0 ? ` Refunded ₹${depositRefunded} deposit.` : ""}`
            );
            setTimeout(() => setToastMsg(null), 4000);
            fetchBookings();
          }}
          onOpenThermalSlip={(w, details) => {
            const totalSettled = details.overstayCollected;
            setThermalSlip({
              title: "BOOKING EXIT SLIP",
              receiptNumber: w.receiptNumber || undefined,
              referenceId: w.id || checkoutBookingTarget?.id || "",
              customerName: checkoutBookingTarget?.customerName || w.customerName || "Guest",
              customerPhone: checkoutBookingTarget?.customerPhone || w.customerPhone || null,
              sessionType: "ONLINE BOOKING",
              dateStr: todayStr,
              guests: checkoutBookingTarget?.visitorCount || 1,
              lockerNumber: checkoutBookingTarget?.lockerNumber || null,
              lineItems: [
                ...(totalSettled > 0 ? [{ label: "Overstay Settled", amount: totalSettled }] : []),
                ...(details.depositRefunded > 0
                  ? [{ label: "Deposit Returned", amount: details.depositRefunded }]
                  : []),
              ],
              totalAmount: totalSettled,
              paidAmount: totalSettled,
              refundedDeposit: details.depositRefunded || undefined,
              paymentMethod: details.overstayPaymentMethod || checkoutBookingTarget?.paymentMethod || "CASH",
            });
          }}
        />
      )}

      {thermalSlip && (
        <ThermalReceiptSlipModal slip={thermalSlip} onClose={() => setThermalSlip(null)} />
      )}

      {/* Operational Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 bg-[#0F172A] text-white px-4 py-3 rounded-2xl shadow-2xl border border-slate-700/80 text-xs font-semibold flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}

export default function AdminBookingsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-slate-400 text-xs">
          Loading bookings ledger...
        </div>
      }
    >
      <AdminBookingsContent />
    </Suspense>
  );
}
