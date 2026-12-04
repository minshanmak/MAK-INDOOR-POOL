"use client";

import React, { useEffect, useState } from "react";
import { KeyRound, RefreshCw, X } from "lucide-react";

interface HeldDepositsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSettled: (msg: string) => void;
  onError: (msg: string) => void;
}

export default function HeldDepositsModal({
  isOpen,
  onClose,
  onSettled,
  onError,
}: HeldDepositsModalProps) {
  const [deposits, setDeposits] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);

  const loadHeld = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/addons");
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "Could not load held deposits.");
      }
      const json = await res.json();
      setDeposits(json.heldDeposits || []);
    } catch (err: any) {
      onError(err?.message || "Failed to load held deposits.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) loadHeld();
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAction = async (
    orderId: string,
    action: "RETURN_DEPOSIT" | "FORFEIT_DEPOSIT",
    refundMethod: "CASH" | "UPI" = "CASH"
  ) => {
    setActingId(orderId);
    try {
      const res = await fetch("/api/admin/addons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, orderId, refundMethod }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not settle deposit.");
      await loadHeld();
      onSettled(
        action === "RETURN_DEPOSIT"
          ? `Refunded deposit via ${refundMethod} and restored rental stock if tracked.`
          : "Marked deposit as forfeited."
      );
    } catch (err: any) {
      onError(err.message || "Deposit settlement failed.");
    } finally {
      setActingId(null);
    }
  };

  const totalHeld = deposits.reduce((s, d) => s + (d.depositTotal || 0), 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
      <div
        className="w-full max-w-lg bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]"
        role="dialog"
        aria-modal="true"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-amber-600" />
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Active Held Deposits ({deposits.length})
              </h3>
              <p className="text-[11px] text-slate-500">
                Total held across rentals &amp; lockers: <span className="font-mono font-bold text-slate-900">₹{totalHeld}</span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={loadHeld}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
              title="Refresh"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {loading && deposits.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">Loading held deposits...</div>
          ) : deposits.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No active held rental or locker deposits right now.
            </div>
          ) : (
            deposits.map((dep) => {
              const guest =
                dep.walkIn?.customerName ||
                dep.booking?.customerName ||
                dep.memberCheckIn?.memberPass?.customerName ||
                "Counter Walk-up";
              return (
                <div key={dep.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900">
                        {dep.itemName} ×{dep.quantity}
                      </span>
                      {dep.lockerNumber && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 font-mono text-[10px] font-bold">
                          #{dep.lockerNumber}
                        </span>
                      )}
                      <span className="font-mono font-bold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 text-[10px]">
                        ₹{dep.depositTotal} HELD
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Guest: <span className="font-semibold text-slate-700">{guest}</span> · Paid {dep.paymentMethod}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={actingId === dep.id}
                      onClick={() => handleAction(dep.id, "RETURN_DEPOSIT", "CASH")}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]"
                    >
                      Return Cash
                    </button>
                    <button
                      type="button"
                      disabled={actingId === dep.id}
                      onClick={() => handleAction(dep.id, "RETURN_DEPOSIT", "UPI")}
                      className="px-2.5 py-1.5 rounded-lg border border-emerald-200 text-emerald-700 hover:bg-emerald-50 font-bold text-[11px]"
                    >
                      UPI
                    </button>
                    <button
                      type="button"
                      disabled={actingId === dep.id}
                      onClick={() => handleAction(dep.id, "FORFEIT_DEPOSIT")}
                      className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold text-[11px]"
                    >
                      Forfeit
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
