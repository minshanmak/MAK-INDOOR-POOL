"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { X, MessageCircle, Printer, CheckCircle2, Ticket } from "lucide-react";

interface MemberPassCardModalProps {
  pass: any | null;
  onClose: () => void;
  onPrintThermal?: (pass: any) => void;
}

export default function MemberPassCardModal({
  pass,
  onClose,
  onPrintThermal,
}: MemberPassCardModalProps) {
  const [qrUrl, setQrUrl] = useState("");
  const [poolBrand, setPoolBrand] = useState({
    poolName: "M.A.K Indoor Pool",
    address: "Moonniyur",
  });

  useEffect(() => {
    fetch("/api/pool-config")
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (cfg) {
          setPoolBrand({
            poolName: cfg.poolName || "M.A.K Indoor Pool",
            address: cfg.address || "Moonniyur",
          });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!pass) return;
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const payload = `${origin}/admin/scan?code=${pass.qrToken || pass.id}`;
    QRCode.toDataURL(payload, { width: 280, margin: 1, errorCorrectionLevel: "H" })
      .then(setQrUrl)
      .catch(() => {});
  }, [pass]);

  if (!pass) return null;

  const handleWhatsApp = () => {
    const text =
      `*${poolBrand.poolName.toUpperCase()} - MEMBER PASS*\n\n` +
      `*Pass ID:* ${pass.id}\n` +
      `*Member:* ${pass.customerName}\n` +
      `*Plan:* ${pass.plan?.name || "Membership"}\n` +
      `*Valid:* ${pass.startDate} to ${pass.expiryDate}\n` +
      (pass.totalSessions !== null && pass.totalSessions !== undefined
        ? `*Sessions:* ${pass.remainingSessions} / ${pass.totalSessions} left\n`
        : `*Access:* Unlimited Public Sessions\n`) +
      `*Scan Code:* ${pass.qrToken || pass.id}\n\n` +
      `Show this Pass ID or QR at ${poolBrand.poolName} (${poolBrand.address}) for fast admission!`;
    const cleanPhone = String(pass.customerPhone || "").replace(/\D/g, "").slice(-10);
    window.open(`https://wa.me/91${cleanPhone}?text=${encodeURIComponent(text)}`, "_blank");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
      <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-sm overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-r from-[#0F172A] to-[#1D68BD] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Ticket className="w-5 h-5 text-cyan-300" />
            <div>
              <h3 className="text-sm font-bold tracking-tight">{pass.id}</h3>
              <p className="text-[11px] text-sky-200">{pass.plan?.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 text-center space-y-4">
          {qrUrl && (
            <div className="inline-block p-3 bg-white rounded-2xl border-2 border-slate-100 shadow-sm">
              <img src={qrUrl} alt="Member QR Pass" className="w-44 h-44 mx-auto" />
            </div>
          )}

          <div>
            <h4 className="text-base font-bold text-slate-900">{pass.customerName}</h4>
            <p className="text-xs text-slate-500 font-mono">{pass.customerPhone}</p>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-2xl border border-slate-100 text-left">
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Valid Until</span>
              <span className="font-mono font-bold text-slate-900">{pass.expiryDate}</span>
            </div>
            <div className="text-right">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Sessions</span>
              <span className="font-mono font-bold text-[#1D68BD]">
                {pass.totalSessions !== null && pass.totalSessions !== undefined
                  ? `${pass.remainingSessions} / ${pass.totalSessions} left`
                  : "Unlimited"}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold text-emerald-700">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Status: {pass.status}</span>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={handleWhatsApp}
              className="py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </button>
            {onPrintThermal && (
              <button
                type="button"
                onClick={() => onPrintThermal(pass)}
                className="py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>80mm Slip</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
