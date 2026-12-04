"use client";

import React, { useEffect, useState } from "react";
import { Printer, X } from "lucide-react";
import { DEFAULT_RECEIPT_FOOTER } from "@/lib/settings-validation";

export interface ThermalLineItem {
  label: string;
  amount: number;
}

export interface ThermalFacilityInfo {
  poolName?: string;
  address?: string;
  contactPhone?: string;
  receiptFooter?: string | null;
}

export interface ThermalSlipData {
  title: string;
  receiptNumber?: string;
  referenceId: string;
  customerName: string;
  customerPhone?: string | null;
  sessionType: string;
  dateStr: string;
  timeWindow?: string;
  guests?: number;
  lockerNumber?: string | null;
  lineItems: ThermalLineItem[];
  totalAmount: number;
  paidAmount: number;
  balanceAmount?: number;
  refundedDeposit?: number;
  paymentMethod: string;
  notes?: string | null;
}

interface ThermalReceiptSlipModalProps {
  slip: ThermalSlipData | null;
  facility?: ThermalFacilityInfo;
  onClose: () => void;
}

const DEFAULT_FACILITY: Required<ThermalFacilityInfo> = {
  poolName: "M.A.K Indoor Pool",
  address: "Kalathingalpara, Moonniyur, Malappuram, Kerala",
  contactPhone: "+91 99477 14716",
  receiptFooter: DEFAULT_RECEIPT_FOOTER,
};

let cachedFacility: { data: Required<ThermalFacilityInfo>; fetchedAt: number } | null = null;

export function triggerThermalPrint() {
  if (typeof window === "undefined") return;
  document.body.classList.add("printing-thermal");
  const cleanup = () => {
    document.body.classList.remove("printing-thermal");
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
  setTimeout(cleanup, 1500);
}

/**
 * Reusable 72mm thermal receipt paper layout used both for POS printing
 * and live preview inside System Settings.
 */
export function ThermalReceiptPaper({
  slip,
  facility,
  id = "thermal-receipt",
}: {
  slip: ThermalSlipData;
  facility?: ThermalFacilityInfo;
  id?: string;
}) {
  const poolName = (facility?.poolName || DEFAULT_FACILITY.poolName).toUpperCase();
  const address = facility?.address || DEFAULT_FACILITY.address;
  const contactPhone = facility?.contactPhone || DEFAULT_FACILITY.contactPhone;
  const footerLines = (facility?.receiptFooter || DEFAULT_RECEIPT_FOOTER)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  return (
    <div
      id={id}
      className="w-[72mm] bg-white text-black p-3 shadow-sm font-mono text-[11px] leading-snug border border-dashed border-slate-300"
    >
      <div className="text-center border-b border-dashed border-black pb-2 mb-2">
        <div className="text-sm font-black tracking-tight">{poolName}</div>
        <div className="text-[10px]">{address}</div>
        <div className="text-[10px]">Ph: {contactPhone}</div>
        <div className="mt-1 font-bold uppercase text-[10px] tracking-wider">
          {slip.title}
        </div>
      </div>

      <div className="space-y-0.5 text-[10px] border-b border-dashed border-black pb-2 mb-2">
        {slip.receiptNumber && (
          <div className="flex justify-between">
            <span>Receipt:</span>
            <span className="font-bold">{slip.receiptNumber}</span>
          </div>
        )}
        <div className="flex justify-between">
          <span>Ref ID:</span>
          <span className="font-bold">{slip.referenceId.slice(0, 18)}</span>
        </div>
        <div className="flex justify-between">
          <span>Date:</span>
          <span>{slip.dateStr}</span>
        </div>
        {slip.timeWindow && (
          <div className="flex justify-between">
            <span>Slot:</span>
            <span className="font-bold">{slip.timeWindow}</span>
          </div>
        )}
        <div className="flex justify-between">
          <span>Type:</span>
          <span>{slip.sessionType}</span>
        </div>
        <div className="flex justify-between">
          <span>Guest:</span>
          <span className="font-bold truncate max-w-[38mm]">{slip.customerName}</span>
        </div>
        {slip.customerPhone && (
          <div className="flex justify-between">
            <span>Mobile:</span>
            <span>{slip.customerPhone}</span>
          </div>
        )}
        {typeof slip.guests === "number" && (
          <div className="flex justify-between">
            <span>Swimmers:</span>
            <span>{slip.guests}</span>
          </div>
        )}
        {slip.lockerNumber && (
          <div className="flex justify-between">
            <span>Locker / Band:</span>
            <span className="font-bold">#{slip.lockerNumber}</span>
          </div>
        )}
      </div>

      <div className="space-y-1 border-b border-dashed border-black pb-2 mb-2 text-[10px]">
        {slip.lineItems.map((item, idx) => (
          <div key={idx} className="flex justify-between gap-2">
            <span className="truncate">{item.label}</span>
            <span className="font-bold shrink-0">₹{item.amount}</span>
          </div>
        ))}
      </div>

      <div className="space-y-1 text-[11px] border-b border-dashed border-black pb-2 mb-2">
        <div className="flex justify-between font-bold">
          <span>TOTAL BILL</span>
          <span>₹{slip.totalAmount}</span>
        </div>
        <div className="flex justify-between font-black text-xs">
          <span>PAID ({slip.paymentMethod})</span>
          <span>₹{slip.paidAmount}</span>
        </div>
        {(slip.balanceAmount ?? 0) > 0 && (
          <div className="flex justify-between font-bold">
            <span>BALANCE DUE</span>
            <span>₹{slip.balanceAmount}</span>
          </div>
        )}
        {(slip.refundedDeposit ?? 0) > 0 && (
          <div className="flex justify-between font-bold">
            <span>DEPOSIT RETURNED</span>
            <span>₹{slip.refundedDeposit}</span>
          </div>
        )}
      </div>

      {slip.notes && (
        <div className="text-[9px] text-center mb-2">{slip.notes}</div>
      )}

      <div className="text-center text-[9px] space-y-0.5 pt-1">
        {footerLines.map((line, i) => (
          <div key={i} className={i === 0 ? "font-bold" : ""}>
            {line}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ThermalReceiptSlipModal({
  slip,
  facility: facilityProp,
  onClose,
}: ThermalReceiptSlipModalProps) {
  const [liveFacility, setLiveFacility] = useState<Required<ThermalFacilityInfo>>(
    cachedFacility?.data || DEFAULT_FACILITY
  );

  useEffect(() => {
    if (!slip || facilityProp) return;
    const now = Date.now();
    if (cachedFacility && now - cachedFacility.fetchedAt < 60_000) {
      setLiveFacility(cachedFacility.data);
      return;
    }

    let cancelled = false;
    fetch("/api/pool-config")
      .then((res) => (res.ok ? res.json() : null))
      .then((cfg) => {
        if (!cfg || cancelled) return;
        const resolved: Required<ThermalFacilityInfo> = {
          poolName: cfg.poolName || DEFAULT_FACILITY.poolName,
          address: cfg.address || DEFAULT_FACILITY.address,
          contactPhone: cfg.contactPhone || DEFAULT_FACILITY.contactPhone,
          receiptFooter: cfg.receiptFooter || DEFAULT_FACILITY.receiptFooter,
        };
        cachedFacility = { data: resolved, fetchedAt: Date.now() };
        setLiveFacility(resolved);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [slip, facilityProp]);

  if (!slip) return null;

  const activeFacility = facilityProp
    ? {
        poolName: facilityProp.poolName || DEFAULT_FACILITY.poolName,
        address: facilityProp.address || DEFAULT_FACILITY.address,
        contactPhone: facilityProp.contactPhone || DEFAULT_FACILITY.contactPhone,
        receiptFooter: facilityProp.receiptFooter || DEFAULT_FACILITY.receiptFooter,
      }
    : liveFacility;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
            <Printer className="w-4 h-4 text-[#1D68BD]" />
            <span>80mm Thermal POS Slip</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 bg-slate-100 flex justify-center max-h-[70vh] overflow-y-auto">
          <ThermalReceiptPaper slip={slip} facility={activeFacility} />
        </div>

        <div className="p-4 border-t border-slate-100 flex gap-2 bg-white">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs"
          >
            Close
          </button>
          <button
            type="button"
            onClick={triggerThermalPrint}
            className="flex-1 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print 80mm Slip</span>
          </button>
        </div>
      </div>
    </div>
  );
}
