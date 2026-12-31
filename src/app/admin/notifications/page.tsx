"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { formatPoolDateTime } from "@/lib/timezone";
import {
  Bell,
  AlertTriangle,
  AlertCircle,
  Clock,
  Droplets,
  Coins,
  CalendarCheck,
  CheckCircle2,
  RefreshCw,
  ArrowRight,
  ShieldAlert,
  MessageSquareWarning,
  ShoppingBag,
  SlidersHorizontal,
  Check,
  ExternalLink,
  BellOff,
} from "lucide-react";

interface NotificationItem {
  id: string;
  category: "OPERATIONS" | "SAFETY" | "BOOKING" | "FINANCE" | "COMPLAINT";
  priority: "URGENT" | "IMPORTANT" | "INFO";
  title: string;
  message: string;
  time: string;
  actionUrl: string;
  actionLabel: string;
  createdAt: string;
}

const READ_STORAGE_KEY = "mak_admin_read_notifications_v1";
const SNOOZE_STORAGE_KEY = "mak_admin_snoozed_notifications_v1";

export default function AdminNotificationsPage() {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<"ALL" | "URGENT" | "SAFETY" | "OPERATIONS" | "FINANCE" | "COMPLAINT">("ALL");
  const [readIds, setReadIds] = useState<string[]>([]);
  const [snoozedMap, setSnoozedMap] = useState<Record<string, number>>({});

  // Load read & snoozed notification IDs from local storage
  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem(READ_STORAGE_KEY);
        if (stored) setReadIds(JSON.parse(stored));
        const snoozedRaw = localStorage.getItem(SNOOZE_STORAGE_KEY);
        if (snoozedRaw) {
          const parsed = JSON.parse(snoozedRaw);
          const nowMs = Date.now();
          const active: Record<string, number> = {};
          for (const [k, exp] of Object.entries(parsed || {})) {
            if (typeof exp === "number" && exp > nowMs) active[k] = exp;
          }
          setSnoozedMap(active);
        }
      } catch {}
    }
  }, []);

  const fetchNotifications = useCallback(async (isSilent = false) => {
    if (!isSilent) setRefreshing(true);
    setFetchError(null);
    try {
      const res = await fetch("/api/admin/notifications");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not load notifications.");
      const list: NotificationItem[] = data.notifications || [];
      setNotifications(list);

      // Auto-clear stale read/snooze IDs for alerts already resolved on server
      const liveIds = new Set(list.map((n) => n.id));
      setReadIds((prev) => {
        const pruned = prev.filter((id) => liveIds.has(id));
        if (pruned.length !== prev.length && typeof window !== "undefined") {
          try {
            localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(pruned));
          } catch {}
        }
        return pruned;
      });
    } catch (err: any) {
      console.error("Notifications fetch error", err);
      setFetchError(err?.message || "Could not load notifications.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const snoozeAlert = (id: string, minutes = 60) => {
    const next = { ...snoozedMap, [id]: Date.now() + minutes * 60 * 1000 };
    setSnoozedMap(next);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(SNOOZE_STORAGE_KEY, JSON.stringify(next));
      } catch {}
    }
  };

  const clearSnoozes = () => {
    setSnoozedMap({});
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem(SNOOZE_STORAGE_KEY);
      } catch {}
    }
  };

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchNotifications(true);
      }
    }, 25000);
    return () => clearInterval(interval);
  }, [fetchNotifications]);

  const markAsRead = (id: string) => {
    const updated = Array.from(new Set([...readIds, id]));
    setReadIds(updated);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(updated));
      } catch {}
    }
  };

  const markAllAsRead = () => {
    const allIds = notifications.map((n) => n.id);
    const updated = Array.from(new Set([...readIds, ...allIds]));
    setReadIds(updated);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(updated));
      } catch {}
    }
  };

  const clearAllRead = () => {
    setReadIds([]);
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem(READ_STORAGE_KEY);
      } catch {}
    }
  };

  const unreadNotifications = notifications.filter((n) => !readIds.includes(n.id));

  const filteredList = notifications.filter((n) => {
    if (activeFilter === "ALL") return true;
    if (activeFilter === "URGENT") return n.priority === "URGENT";
    return n.category === activeFilter;
  });

  const urgentCount = unreadNotifications.filter((n) => n.priority === "URGENT").length;
  const operationsCount = unreadNotifications.filter((n) => n.category === "OPERATIONS" || n.category === "SAFETY").length;
  const financeCount = unreadNotifications.filter((n) => n.category === "FINANCE").length;

  if (loading) {
    return (
      <div className="min-h-[460px] flex flex-col items-center justify-center gap-3 bg-white rounded-xl p-8 border border-slate-200 shadow-sm">
        <div className="w-7 h-7 border-2 border-[#245bcb] border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-bold text-slate-600">Loading operations notifications...</p>
      </div>
    );
  }

  return (
    <div className="admin-page space-y-5">
      <header className="admin-page-head">
        <div>
          <p className="admin-eyebrow">Operational alerts, water safety checks, and pending balances</p>
          <h1 className="admin-title">Notifications center</h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {unreadNotifications.length > 0 && (
            <button
              type="button"
              onClick={markAllAsRead}
              className="admin-btn-secondary"
            >
              <Check className="w-4 h-4 text-[#55657a]" />
              <span>Mark all read</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => fetchNotifications()}
            disabled={refreshing}
            className="admin-btn-secondary"
            title="Refresh alerts"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin text-[#245bcb]" : "text-[#55657a]"}`} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {fetchError && (
        <div className="px-4 py-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{fetchError}</span>
          <button
            type="button"
            onClick={() => fetchNotifications()}
            className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold"
          >
            Retry
          </button>
        </div>
      )}

      {/* 1. Unified Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="admin-kpi">
          <div className="flex items-center justify-between gap-2">
            <span className="admin-kpi-icon blue">
              <Bell className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Active alerts</p>
          <strong className="mt-0.5 text-2xl font-bold tracking-tight text-[#182638] tabular-nums">
            {unreadNotifications.length}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a]">Requires attention</small>
        </div>

        <div className="admin-kpi">
          <div className="flex items-center justify-between gap-2">
            <span className="admin-kpi-icon rose">
              <AlertCircle className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Urgent</p>
          <strong className="mt-0.5 text-2xl font-bold tracking-tight text-rose-600 tabular-nums">
            {urgentCount}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a]">Immediate action</small>
        </div>

        <div className="admin-kpi">
          <div className="flex items-center justify-between gap-2">
            <span className="admin-kpi-icon violet">
              <Droplets className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Operations &amp; safety</p>
          <strong className="mt-0.5 text-2xl font-bold tracking-tight text-[#182638] tabular-nums">
            {operationsCount}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a]">Pool &amp; session status</small>
        </div>

        <div className="admin-kpi">
          <div className="flex items-center justify-between gap-2">
            <span className="admin-kpi-icon mint">
              <Coins className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Financial &amp; balances</p>
          <strong className="mt-0.5 text-2xl font-bold tracking-tight text-emerald-700 tabular-nums">
            {financeCount}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a]">Pending collections</small>
        </div>
      </div>

      {/* 2. Controls & Filter Bar */}
      <div className="admin-card p-3 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="admin-tabs overflow-x-auto max-w-full">
          {[
            { id: "ALL", label: "All alerts", count: notifications.length },
            { id: "URGENT", label: "Urgent", count: urgentCount },
            { id: "SAFETY", label: "Water & safety" },
            { id: "OPERATIONS", label: "Operations" },
            { id: "FINANCE", label: "Finances" },
            { id: "COMPLAINT", label: "Complaints" },
          ].map((tab) => {
            const isActive = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-active={isActive}
                onClick={() => setActiveFilter(tab.id as any)}
                className="admin-tab inline-flex items-center gap-1.5"
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && tab.count > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-[#182638] text-xs tabular-nums">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {Object.keys(snoozedMap).length > 0 && (
            <button
              type="button"
              onClick={clearSnoozes}
              className="text-xs font-semibold text-amber-700 hover:underline"
            >
              Clear snoozed ({Object.keys(snoozedMap).length})
            </button>
          )}
          {readIds.length > 0 && (
            <button
              type="button"
              onClick={clearAllRead}
              className="text-xs font-semibold text-[#55657a] hover:text-[#182638]"
            >
              Reset read
            </button>
          )}
        </div>
      </div>

      {/* 3. Notifications List */}
      <div className="space-y-2.5">
        {filteredList.filter((item) => !(snoozedMap[item.id] && snoozedMap[item.id] > Date.now())).length === 0 ? (
          <div className="bg-white rounded-xl p-12 text-center border border-slate-200 shadow-sm space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6 stroke-[1.75]" />
            </div>
            <div>
              <h3 className="font-bold text-base text-slate-900">All Operations Clear</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                No active operational alerts or pending items found for this category. All pool tests, bookings, and balances are up to date.
              </p>
            </div>
          </div>
        ) : (
          filteredList
            .filter((item) => !(snoozedMap[item.id] && snoozedMap[item.id] > Date.now()))
            .map((item) => {
            const isRead = readIds.includes(item.id);
            const isUrgent = item.priority === "URGENT";
            const isImportant = item.priority === "IMPORTANT";

            // Category Icon & Accent
            let IconComponent = Bell;
            let iconBg = "bg-slate-100 text-slate-700";
            if (item.category === "SAFETY") {
              IconComponent = Droplets;
              iconBg = isUrgent ? "bg-red-50 text-red-600" : "bg-sky-50 text-sky-700";
            } else if (item.category === "OPERATIONS" && item.id.startsWith("addon-")) {
              IconComponent = ShoppingBag;
              iconBg = isUrgent ? "bg-rose-50 text-rose-600" : "bg-amber-100/80 text-amber-700";
            } else if (item.category === "OPERATIONS") {
              IconComponent = Clock;
              iconBg = isUrgent ? "bg-rose-50 text-rose-600" : "bg-indigo-50 text-indigo-700";
            } else if (item.category === "FINANCE") {
              IconComponent = Coins;
              iconBg = "bg-emerald-50 text-emerald-700";
            } else if (item.category === "COMPLAINT") {
              IconComponent = MessageSquareWarning;
              iconBg = "bg-amber-50 text-amber-700";
            }

            return (
              <div
                key={item.id}
                className={`p-4 sm:p-5 rounded-xl border transition-all duration-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  isRead
                    ? "bg-white/60 border-slate-200/60 opacity-60"
                    : isUrgent
                    ? "bg-rose-50/70 border-rose-200 shadow-sm shadow-rose-200/30"
                    : isImportant
                    ? "bg-amber-50/50 border-amber-200"
                    : "bg-white border-slate-200 shadow-sm"
                }`}
              >
                {/* Left Content */}
                <div className="flex items-start gap-3.5">
                  <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${iconBg}`}>
                    <IconComponent className="w-5 h-5 stroke-[1.75]" />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded-md text-xs font-bold ${
                          isUrgent
                            ? "bg-rose-600 text-white"
                            : isImportant
                            ? "bg-amber-600 text-white"
                            : "bg-slate-200 text-slate-700"
                        }`}
                      >
                        {item.priority}
                      </span>

                      <span className="text-xs font-semibold text-slate-500 flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3 stroke-[1.75]" />
                        <span>
                          {item.time}
                          {item.createdAt ? ` · ${formatPoolDateTime(item.createdAt)}` : ""}
                        </span>
                      </span>

                      {isRead && (
                        <span className="text-xs font-bold text-slate-400 ">
                          Read
                        </span>
                      )}
                    </div>

                    <h4 className="font-bold text-sm text-slate-900 leading-tight">
                      {item.title}
                    </h4>

                    <p className="text-xs text-slate-600 font-medium leading-relaxed max-w-2xl">
                      {item.message}
                    </p>
                  </div>
                </div>

                {/* Right Action Buttons */}
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => snoozeAlert(item.id, 60)}
                    className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition inline-flex items-center gap-1"
                    title="Snooze this alert for 1 hour"
                  >
                    <BellOff className="w-3.5 h-3.5" />
                    <span>Snooze 1h</span>
                  </button>
                  {!isRead && (
                    <button
                      type="button"
                      onClick={() => markAsRead(item.id)}
                      className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-semibold transition"
                      title="Mark as read"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[1.75]" />
                    </button>
                  )}

                  <Link
                    href={item.actionUrl}
                    className={`min-h-[44px] px-4 py-2 rounded-2xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm ${
                      isUrgent
                        ? "bg-rose-600 hover:bg-rose-700 text-white"
                        : "bg-[#245bcb] hover:bg-[#184ba9] text-white"
                    }`}
                  >
                    <span>{item.actionLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5 stroke-[1.75]" />
                  </Link>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

