"use client";

import React, { useState, useEffect, useCallback } from "react";
import { formatPoolTime } from "@/lib/timezone";
import { offlineStore } from "@/lib/offline-store";
import { normalizeIndianPhone10, sanitizeIndianPhoneInput } from "@/lib/phone";
import type { OfflineSyncQueueItem } from "@/lib/counter-types";
import {
  WifiOff,
  Wifi,
  RefreshCw,
  UploadCloud,
  FileClock,
  AlertTriangle,
  Trash2,
  Database,
  Download,
} from "lucide-react";

export default function AdminOfflineSyncPage() {
  const [isOnline, setIsOnline] = useState(true);
  const [offlineQueue, setOfflineQueue] = useState<OfflineSyncQueueItem[]>([]);
  const [cacheStats, setCacheStats] = useState<{ count: number; cachedAt: number | null }>({
    count: 0,
    cachedAt: null,
  });
  const [refreshingCache, setRefreshingCache] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncLog, setSyncLog] = useState<string[]>([]);

  const [ratePerHour, setRatePerHour] = useState<number | null>(null);
  const [configLoading, setConfigLoading] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);
  const [offlineVisitorCount, setOfflineVisitorCount] = useState(2);
  const [offlineDuration, setOfflineDuration] = useState(1);
  const [offlineCustName, setOfflineCustName] = useState("");
  const [offlineCustPhone, setOfflineCustPhone] = useState("");
  const [offlinePaymentMethod, setOfflinePaymentMethod] = useState<"CASH" | "UPI">("CASH");
  const [formError, setFormError] = useState<string | null>(null);

  const reloadLocalState = useCallback(() => {
    setOfflineQueue(offlineStore.getPendingQueue());
    setCacheStats(offlineStore.getCacheStats());
  }, []);

  const loadPoolRate = useCallback(() => {
    setConfigLoading(true);
    setConfigError(null);
    fetch("/api/pool-config")
      .then(async (res) => {
        const cfg = await res.json().catch(() => ({}));
        if (!res.ok || cfg?.error || typeof cfg?.defaultPublicRate !== "number") {
          throw new Error(cfg?.error || "Live pool rate unavailable.");
        }
        setRatePerHour(Number(cfg.defaultPublicRate));
      })
      .catch((err: any) => {
        setRatePerHour(null);
        setConfigError(err?.message || "Failed to load live pricing config.");
      })
      .finally(() => {
        setConfigLoading(false);
      });
  }, []);

  useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    reloadLocalState();
    loadPoolRate();

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [reloadLocalState, loadPoolRate]);

  const handleRefreshBookingCache = async () => {
    if (!isOnline) return;
    setRefreshingCache(true);
    try {
      const res = await fetch("/api/admin/metrics");
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not refresh booking cache.");
      if (Array.isArray(json.todayBookings)) {
        offlineStore.cacheTodayBookings(json.todayBookings);
        reloadLocalState();
      }
    } catch (err: any) {
      setSyncLog((prev) => [`Cache refresh failed: ${err.message}`, ...prev]);
    } finally {
      setRefreshingCache(false);
    }
  };

  const handleQueueOfflineWalkin = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (ratePerHour === null) {
      setFormError("Live hourly rate has not loaded. Retry fetching configuration before queueing entries.");
      return;
    }

    let cleanPhone: string | null = null;
    if (offlineCustPhone.trim()) {
      const norm = normalizeIndianPhone10(offlineCustPhone);
      if (!norm) {
        setFormError("Please enter a valid 10-digit Indian mobile number (or leave blank).");
        return;
      }
      cleanPhone = norm;
    }

    const totalCharge = Math.round(offlineVisitorCount * offlineDuration * ratePerHour * 100) / 100;
    offlineStore.enqueueAction("WALKIN_CREATE", {
      action: "CHECK_IN",
      visitorCount: offlineVisitorCount,
      durationHours: offlineDuration,
      ratePerHour,
      calculatedCharge: totalCharge,
      collectedAmount: totalCharge,
      paymentMethod: offlinePaymentMethod,
      customerName: offlineCustName.trim() || `Walk-in (${offlineVisitorCount} Guests)`,
      customerPhone: cleanPhone,
    });
    setOfflineCustName("");
    setOfflineCustPhone("");
    reloadLocalState();
  };

  const handleProcessSync = async () => {
    const queue = offlineStore.getPendingQueue();
    if (queue.length === 0) return;

    setSyncing(true);
    const logs: string[] = [];

    for (const item of queue) {
      try {
        if (item.action === "WALKIN_CREATE") {
          const payload = {
            ...item.payload,
            action: "CHECK_IN",
            offlineQueueId: item.id,
            offlineCheckInAt: new Date(item.createdAt).toISOString(),
            collectedAmount:
              item.payload.collectedAmount ??
              Math.round(
                (item.payload.visitorCount || 1) *
                  (item.payload.durationHours || 1) *
                  (item.payload.ratePerHour || ratePerHour) *
                  100
              ) / 100,
          };
          const res = await fetch("/api/admin/walkins", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          const json = await res.json().catch(() => ({}));
          if (res.ok) {
            offlineStore.markSynced(item.id);
            logs.push(
              `Synced ${item.localReceiptNumber || item.id} (${payload.customerName}, ₹${payload.collectedAmount}) to server.`
            );
          } else {
            const reason = json.error || `Server rejected (${res.status})`;
            offlineStore.markConflict(item.id, reason);
            logs.push(`Failed ${item.localReceiptNumber || item.id}: ${reason}`);
          }
        } else if (item.action === "CHECK_IN") {
          const res = await fetch("/api/admin/bookings/scan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...item.payload,
              kind: "BOOKING",
              offlineQueueId: item.id,
              offlineAdmittedAt: new Date(item.createdAt).toISOString(),
            }),
          });
          const json = await res.json().catch(() => ({}));
          if (res.ok) {
            offlineStore.markSynced(item.id);
            logs.push(`Synced check-in for booking ${item.payload?.bookingId || item.id}.`);
          } else {
            const reason = json.error || `Server rejected (${res.status})`;
            offlineStore.markConflict(item.id, reason);
            logs.push(`Failed check-in ${item.id}: ${reason}`);
          }
        } else {
          offlineStore.markConflict(item.id, `Unsupported queued action: ${item.action}`);
          logs.push(`Skipped ${item.id}: unsupported action ${item.action}`);
        }
      } catch (err: any) {
        offlineStore.markConflict(item.id, err.message || "Network error");
        logs.push(`Network error for ${item.id}: ${err.message}`);
      }
    }

    setSyncLog(logs);
    reloadLocalState();
    setSyncing(false);
  };

  const handleDismissItem = (id: string) => {
    offlineStore.markSynced(id);
    reloadLocalState();
  };

  const handleClearConflicts = () => {
    offlineStore.clearConflicts();
    reloadLocalState();
  };

  const handleExportQueue = () => {
    const queue = offlineStore.getPendingQueue();
    const blob = new Blob([JSON.stringify(queue, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mak-offline-queue-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const previewAmount =
    ratePerHour !== null
      ? Math.round(offlineVisitorCount * offlineDuration * ratePerHour * 100) / 100
      : null;
  const conflictCount = offlineQueue.filter((i) => i.status === "CONFLICT").length;

  return (
    <div className="admin-page space-y-5">
      <header className="admin-page-head">
        <div>
          <p className="admin-eyebrow">Local emergency counter queue and booking cache</p>
          <h1 className="admin-title">Offline operations</h1>
        </div>
        <button
          type="button"
          onClick={handleRefreshBookingCache}
          disabled={!isOnline || refreshingCache}
          className="admin-btn-secondary disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${refreshingCache ? "animate-spin text-[#245bcb]" : "text-[#55657a]"}`} />
          <span>{refreshingCache ? "Refreshing..." : "Refresh booking cache"}</span>
        </button>
      </header>

      {/* Status & Local Cache Readiness Bar */}
      <div className="admin-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <div
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${
              isOnline
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-amber-50 border-amber-300 text-amber-900"
            }`}
          >
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-amber-600" />
            )}
            <span>{isOnline ? "Online — Ready to sync" : "Offline mode — Saving locally"}</span>
          </div>

          <div className="text-xs text-[#55657a] flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-[#55657a]" />
            <span>
              Cached today bookings:{" "}
              <strong className="tabular-nums text-[#182638]">{cacheStats.count}</strong>
            </span>
            {cacheStats.cachedAt && (
              <span className="text-xs text-[#55657a]">
                (Updated {formatPoolTime(new Date(cacheStats.cachedAt), true)})
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Emergency Local Walk-in Entry */}
        <div className="admin-card p-5 space-y-4 text-xs">
          <div className="flex justify-between items-center border-b border-slate-100 pb-3">
            <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <FileClock className="w-4 h-4 text-amber-600" />
              <span>Emergency Offline Walk-in Queue</span>
            </h2>
            <span className="bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold px-2 py-0.5 rounded">
              Local Storage
            </span>
          </div>

          <p className="text-slate-600">
            Entries queued here are stored on this device with their exact entry time (
            <strong>₹{ratePerHour}/person/hr</strong>) until synchronized to the server.
          </p>

          {formError && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-medium">
              {formError}
            </div>
          )}

          <form onSubmit={handleQueueOfflineWalkin} className="space-y-3">
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Swimmers</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  required
                  value={offlineVisitorCount}
                  onChange={(e) =>
                    setOfflineVisitorCount(Math.min(50, Math.max(1, Number(e.target.value) || 1)))
                  }
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Duration</label>
                <select
                  value={offlineDuration}
                  onChange={(e) => setOfflineDuration(Number(e.target.value))}
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
                >
                  <option value={0.5}>30 Mins</option>
                  <option value={1}>1 Hour</option>
                  <option value={2}>2 Hours</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Method</label>
                <select
                  value={offlinePaymentMethod}
                  onChange={(e) =>
                    setOfflinePaymentMethod(e.target.value === "UPI" ? "UPI" : "CASH")
                  }
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Customer / Group Name
                </label>
                <input
                  type="text"
                  value={offlineCustName}
                  onChange={(e) => setOfflineCustName(e.target.value)}
                  placeholder="Customer name (optional)"
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Phone (Optional)
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={12}
                  value={offlineCustPhone}
                  onChange={(e) => setOfflineCustPhone(sanitizeIndianPhoneInput(e.target.value))}
                  placeholder="Enter 10-digit mobile number"
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
            </div>

            {configLoading ? (
              <div className="h-10 rounded-lg bg-slate-100 animate-pulse" />
            ) : configError || ratePerHour === null ? (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 space-y-2">
                <p className="font-semibold">{configError || "Pricing configuration unavailable."}</p>
                <button
                  type="button"
                  onClick={loadPoolRate}
                  className="px-3 py-1 rounded bg-rose-600 text-white font-bold"
                >
                  Retry Loading Rate
                </button>
              </div>
            ) : (
              <button
                type="submit"
                className="w-full admin-btn-primary"
              >
                Queue Offline Entry (₹{previewAmount})
              </button>
            )}
          </form>
        </div>

        {/* Pending Queue & Server Sync */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4 text-xs flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center border-b border-slate-100 pb-3 gap-2">
              <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <UploadCloud className="w-4 h-4 text-[#245bcb]" />
                <span>Pending Synchronization Queue ({offlineQueue.length})</span>
              </h2>
              <div className="flex items-center gap-1.5">
                {offlineQueue.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportQueue}
                    className="px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1"
                    title="Export local queue backup as JSON"
                  >
                    <Download className="w-3 h-3" />
                    <span>Export</span>
                  </button>
                )}
                {conflictCount > 0 && (
                  <button
                    type="button"
                    onClick={handleClearConflicts}
                    className="px-2 py-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold"
                  >
                    Clear Failed ({conflictCount})
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3 space-y-2 max-h-64 overflow-y-auto">
              {offlineQueue.length > 0 ? (
                offlineQueue.map((item) => (
                  <div
                    key={item.id}
                    className={`p-3 rounded-lg space-y-1 border ${
                      item.status === "CONFLICT"
                        ? "bg-rose-50/70 border-rose-200"
                        : "bg-amber-50/60 border-amber-200"
                    }`}
                  >
                    <div className="flex justify-between items-center gap-2">
                      <span className="font-bold text-slate-900">
                        {item.action === "CHECK_IN"
                          ? `Booking Check-In (${item.payload?.bookingId || item.id})`
                          : `${item.payload?.customerName || item.action} (${item.payload?.visitorCount || 1} Swimmers)`}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-xs font-bold px-1.5 py-0.5 rounded ${
                            item.status === "CONFLICT"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-amber-100 text-amber-900"
                          }`}
                        >
                          {item.status === "CONFLICT" ? "Sync Failed" : "Pending Sync"}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDismissItem(item.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded"
                          title="Discard queued item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-xs text-slate-500 flex justify-between">
                      <span>
                        Amount: ₹{item.payload?.collectedAmount ?? 0} (
                        {item.payload?.paymentMethod || "CASH"})
                      </span>
                      <span className="tabular-nums">
                        Queued: {formatPoolTime(new Date(item.createdAt), true)}
                      </span>
                    </div>
                    {item.error && (
                      <div className="text-xs text-rose-700 font-semibold flex items-center gap-1 pt-0.5">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>{item.error}</span>
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <div className="p-6 text-center text-slate-400">
                  Queue is empty. All local records synchronized.
                </div>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={handleProcessSync}
              disabled={offlineQueue.length === 0 || syncing || !isOnline}
              className="w-full bg-[#245bcb] hover:bg-[#184ba9] disabled:opacity-50 text-white font-semibold py-2.5 rounded-lg flex items-center justify-center gap-2 transition"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? "animate-spin" : ""}`} />
              <span>
                {syncing
                  ? "Synchronizing to Database..."
                  : !isOnline
                  ? "Waiting for Internet Connection..."
                  : `Synchronize ${offlineQueue.length} Record(s)`}
              </span>
            </button>
          </div>
        </div>
      </div>

      {syncLog.length > 0 && (
        <div className="admin-card bg-[#f7f9fc] p-4 text-xs text-[#182638] tabular-nums space-y-1">
          <span className="font-bold text-[#245bcb] block mb-1">
            Synchronization log
          </span>
          {syncLog.map((log, i) => (
            <div key={i} className="text-[#55657a]">
              {log}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
