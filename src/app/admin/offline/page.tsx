"use client";

import React, { useState, useEffect, useCallback } from "react";
import { formatPoolTime } from "@/lib/timezone";
import { offlineStore } from "@/lib/offline-store";
import type { OfflineSyncQueueItem } from "@/lib/counter-types";
import {
  WifiOff,
  Wifi,
  RefreshCw,
  UploadCloud,
  FileClock,
  AlertTriangle,
  Trash2,
} from "lucide-react";

export default function AdminOfflineSyncPage() {
  const [isOnline, setIsOnline] = useState(true);
  const [offlineQueue, setOfflineQueue] = useState<OfflineSyncQueueItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [syncLog, setSyncLog] = useState<string[]>([]);

  const [ratePerHour, setRatePerHour] = useState(150);
  const [offlineVisitorCount, setOfflineVisitorCount] = useState(2);
  const [offlineDuration, setOfflineDuration] = useState(1);
  const [offlineCustName, setOfflineCustName] = useState("");
  const [offlinePaymentMethod, setOfflinePaymentMethod] = useState<"CASH" | "UPI">("CASH");

  const reloadQueue = useCallback(() => {
    setOfflineQueue(offlineStore.getPendingQueue());
  }, []);

  useEffect(() => {
    setIsOnline(navigator.onLine);
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    reloadQueue();

    fetch("/api/pool-config")
      .then((res) => res.json())
      .then((cfg) => {
        if (cfg?.defaultPublicRate) setRatePerHour(Number(cfg.defaultPublicRate));
      })
      .catch(() => {});

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [reloadQueue]);

  const handleQueueOfflineWalkin = (e: React.FormEvent) => {
    e.preventDefault();
    const totalCharge = offlineVisitorCount * offlineDuration * ratePerHour;
    offlineStore.enqueueAction("WALKIN_CREATE", {
      action: "CHECK_IN",
      visitorCount: offlineVisitorCount,
      durationHours: offlineDuration,
      ratePerHour,
      calculatedCharge: totalCharge,
      collectedAmount: totalCharge,
      paymentMethod: offlinePaymentMethod,
      customerName: offlineCustName.trim() || `Walk-in (${offlineVisitorCount} Guests)`,
    });
    setOfflineCustName("");
    reloadQueue();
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
            collectedAmount:
              item.payload.collectedAmount ??
              (item.payload.visitorCount || 1) *
                (item.payload.durationHours || 1) *
                (item.payload.ratePerHour || ratePerHour),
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
            body: JSON.stringify(item.payload),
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
    reloadQueue();
    setSyncing(false);
  };

  const handleDismissItem = (id: string) => {
    offlineStore.markSynced(id);
    reloadQueue();
  };

  const previewAmount = offlineVisitorCount * offlineDuration * ratePerHour;

  return (
    <div className="space-y-4 max-w-7xl mx-auto pb-12">
      <div className="flex justify-end items-center pb-1">
        <button
          type="button"
          onClick={() => setIsOnline(!isOnline)}
          className={`px-3.5 py-2 rounded-2xl border text-xs font-bold transition flex items-center gap-1.5 shadow-sm ${
            isOnline
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-amber-100 border-amber-300 text-amber-900"
          }`}
        >
          {isOnline ? (
            <Wifi className="w-4 h-4 text-emerald-600" />
          ) : (
            <WifiOff className="w-4 h-4 text-amber-600" />
          )}
          <span>
            {isOnline ? "Network: Online (Simulate Offline)" : "Network: Offline (Simulated)"}
          </span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4 text-xs">
          <div className="flex justify-between items-center border-b border-slate-100 pb-3">
            <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <FileClock className="w-4 h-4 text-amber-600" />
              Queue Operational Entry (Local Only)
            </h2>
            <span className="bg-amber-100 text-amber-800 text-[10px] font-bold px-2 py-0.5 rounded">
              Local Storage
            </span>
          </div>

          <p className="text-slate-600">
            Records saved here are stored safely in browser storage ({" "}
            <strong>₹{ratePerHour}/person/hr</strong>) until synchronized with the live server.
          </p>

          <form onSubmit={handleQueueOfflineWalkin} className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Swimmers</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={offlineVisitorCount}
                  onChange={(e) => setOfflineVisitorCount(Math.max(1, Number(e.target.value)))}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Duration</label>
                <select
                  value={offlineDuration}
                  onChange={(e) => setOfflineDuration(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                >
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
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                >
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Customer / Group Name
              </label>
              <input
                type="text"
                value={offlineCustName}
                onChange={(e) => setOfflineCustName(e.target.value)}
                placeholder="Walk-in Swimmer"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>

            <button
              type="submit"
              className="w-full bg-slate-800 hover:bg-slate-900 text-white font-bold py-2.5 rounded-xl"
            >
              Queue Entry (₹{previewAmount} • Local Storage)
            </button>
          </form>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4 text-xs flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <UploadCloud className="w-4 h-4 text-[#1D68BD]" />
                Pending Synchronization Queue ({offlineQueue.length})
              </h2>
            </div>

            <div className="mt-3 space-y-2 max-h-64 overflow-y-auto">
              {offlineQueue.length > 0 ? (
                offlineQueue.map((item) => (
                  <div
                    key={item.id}
                    className={`p-3 rounded-xl space-y-1 border ${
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
                          className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
                            item.status === "CONFLICT"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-amber-100 text-amber-900"
                          }`}
                        >
                          {item.status === "CONFLICT" ? "SYNC FAILED" : "NOT SERVER CONFIRMED"}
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
                    <div className="text-[11px] text-slate-500 flex justify-between">
                      <span>
                        Amount: ₹{item.payload?.collectedAmount ?? 0} (
                        {item.payload?.paymentMethod || "CASH"})
                      </span>
                      <span>Queued: {formatPoolTime(new Date(item.createdAt))}</span>
                    </div>
                    {item.error && (
                      <div className="text-[11px] text-rose-700 font-semibold flex items-center gap-1 pt-0.5">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>{item.error}</span>
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <div className="p-6 text-center text-slate-400">
                  Queue is empty. All records synchronized.
                </div>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={handleProcessSync}
              disabled={offlineQueue.length === 0 || syncing}
              className="w-full bg-[#1D68BD] hover:bg-[#155299] disabled:opacity-50 text-white font-bold py-2.5 rounded-xl shadow flex items-center justify-center gap-2"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? "animate-spin" : ""}`} />
              {syncing
                ? "Synchronizing to Database..."
                : `Synchronize ${offlineQueue.length} Record(s)`}
            </button>
          </div>
        </div>
      </div>

      {syncLog.length > 0 && (
        <div className="bg-slate-900 text-slate-200 p-4 rounded-2xl text-xs font-mono space-y-1">
          <span className="font-bold text-sky-400 block mb-1">
            Synchronization Audit Log:
          </span>
          {syncLog.map((log, i) => (
            <div key={i}>&gt; {log}</div>
          ))}
        </div>
      )}
    </div>
  );
}
