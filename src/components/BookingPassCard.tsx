"use client";

import React, { useEffect, useState, useRef } from "react";
import QRCode from "qrcode";
import MakLogo from "@/components/MakLogo";
import {
  Download,
  Copy,
  Check,
  MessageCircle,
  Printer,
} from "lucide-react";
import { formatSlotTime } from "@/lib/timezone";
import {
  DEFAULT_FACILITY_BRANDING,
  toTelHref,
  toWhatsAppHref,
} from "@/lib/settings-validation";
import ThermalReceiptSlipModal, { ThermalSlipData } from "@/components/admin/ThermalReceiptSlip";

interface BookingPassProps {
  booking: {
    id: string;
    qrToken?: string | null;
    type: string;
    bookingDate: string;
    startTime: string;
    endTime: string;
    guestCount: number;
    customerName: string;
    customerPhone: string;
    customerPlace?: string | null;
    totalAmount: number;
    totalPaid: number;
    balanceAmount: number;
    paymentStatus: string;
    status: string;
  };
  showActions?: boolean;
}

export default function BookingPassCard({ booking, showActions = true }: BookingPassProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [thermalSlip, setThermalSlip] = useState<ThermalSlipData | null>(null);
  const [facility, setFacility] = useState(DEFAULT_FACILITY_BRANDING);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/pool-config")
      .then((res) => res.json())
      .then((cfg) => {
        if (cfg && !cfg.error) {
          setFacility({
            poolName: cfg.poolName || DEFAULT_FACILITY_BRANDING.poolName,
            address: cfg.address || DEFAULT_FACILITY_BRANDING.address,
            contactPhone: cfg.contactPhone || DEFAULT_FACILITY_BRANDING.contactPhone,
            contactEmail: cfg.contactEmail || DEFAULT_FACILITY_BRANDING.contactEmail,
          });
        }
      })
      .catch(() => {});
  }, []);

  // Generate QR code data URL (encodes the booking verification URL)
  useEffect(() => {
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : process.env.NEXT_PUBLIC_APP_URL || "https://makindoorpool.vercel.app";
    const scanPayload = `${origin}/admin/scan?code=${booking.qrToken || booking.id}`;

    QRCode.toDataURL(scanPayload, {
      width: 320,
      margin: 1,
      color: {
        dark: "#0F172A",
        light: "#FFFFFF",
      },
      errorCorrectionLevel: "H",
    })
      .then((url) => setQrDataUrl(url))
      .catch((err) => console.error("QR Code generation error", err));
  }, [booking.id, booking.qrToken]);

  const handleCopyId = () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(booking.id).catch(() => {});
      }
    } catch {}
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleWhatsAppShare = () => {
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : process.env.NEXT_PUBLIC_APP_URL || "https://makindoorpool.vercel.app";
    const passUrl = `${origin}/booking-status?ref=${booking.id}&phone=${booking.customerPhone}`;

    const text =
      `${facility.poolName} - Booking Pass\n\n` +
      `Pass ID: ${booking.id}\n` +
      `Session: ${booking.type === "FAMILY" ? "Private Family" : "Public Swimming"}\n` +
      `Date: ${booking.bookingDate}\n` +
      `Time: ${formatSlotTime(booking.startTime)} – ${formatSlotTime(booking.endTime)}\n` +
      `Guests: ${booking.guestCount}\n` +
      `Name: ${booking.customerName}${booking.customerPlace ? ` (${booking.customerPlace})` : ""}\n` +
      `Paid Online: ₹${booking.totalPaid}\n` +
      (booking.balanceAmount > 0
        ? `Balance at Counter: ₹${booking.balanceAmount}\n`
        : `Payment: Paid in Full\n`) +
      `\nView QR Pass:\n${passUrl}\n\n` +
      `Address: ${facility.address}`;

    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, "_blank");
  };

  const handleDownloadTicket = async () => {
    setDownloading(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 880;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Canvas background
      ctx.fillStyle = "#F1F5F9";
      ctx.fillRect(0, 0, 640, 880);

      // Clean white card
      ctx.fillStyle = "#FFFFFF";
      ctx.strokeStyle = "#E2E8F0";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(32, 32, 576, 816, 20);
      ctx.fill();
      ctx.stroke();

      // Official Dark Swimmer Logo on White
      try {
        const logoImg = new Image();
        logoImg.crossOrigin = "anonymous";
        await new Promise((resolve) => {
          logoImg.onload = resolve;
          logoImg.onerror = resolve;
          logoImg.src = "/images/mak-logo.png";
        });
        if (logoImg.width > 0) {
          ctx.drawImage(logoImg, 64, 58, 98, 52);
        }
      } catch {}

      const shortAddr =
        facility.address.length > 52
          ? `${facility.address.slice(0, 49)}...`
          : facility.address;

      ctx.fillStyle = "#0F172A";
      ctx.font = "700 17px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(facility.poolName, 174, 80);

      ctx.fillStyle = "#64748B";
      ctx.font = "400 12px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.fillText(shortAddr, 174, 102);

      // Session badge text on right
      const isFamily = booking.type === "FAMILY";
      ctx.textAlign = "right";
      ctx.fillStyle = isFamily ? "#6D28D9" : "#1D4ED8";
      ctx.font = "600 13px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.fillText(isFamily ? "Private Family" : "Public Swimming", 576, 80);

      ctx.fillStyle = "#475569";
      ctx.font = "500 12px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.fillText(booking.bookingDate, 576, 102);

      // Top divider
      ctx.strokeStyle = "#E2E8F0";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(64, 134);
      ctx.lineTo(576, 134);
      ctx.stroke();

      // QR Code
      if (qrDataUrl) {
        const qrImg = new Image();
        qrImg.crossOrigin = "anonymous";
        await new Promise((resolve) => {
          qrImg.onload = resolve;
          qrImg.onerror = resolve;
          qrImg.src = qrDataUrl;
        });
        if (qrImg.width > 0) {
          ctx.strokeStyle = "#E2E8F0";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(190, 166, 260, 260, 16);
          ctx.stroke();
          ctx.drawImage(qrImg, 202, 178, 236, 236);
        }
      }

      ctx.fillStyle = "#64748B";
      ctx.font = "500 13px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Present this QR code at reception for entry", 320, 456);

      // Dashed divider
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = "#CBD5E1";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(64, 486);
      ctx.lineTo(576, 486);
      ctx.stroke();
      ctx.setLineDash([]);

      // Row 1: Pass ID & Swimmers
      ctx.textAlign = "left";
      ctx.fillStyle = "#64748B";
      ctx.font = "500 12px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.fillText("Pass ID", 64, 524);
      ctx.fillText("Guests", 350, 524);

      ctx.fillStyle = "#0F172A";
      ctx.font = "700 16px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.fillText(booking.id, 64, 548);
      ctx.fillText(
        `${booking.guestCount} ${booking.guestCount === 1 ? "Swimmer" : "Swimmers"}`,
        350,
        548
      );

      // Row 2: Guest Name & Session Time
      ctx.fillStyle = "#64748B";
      ctx.font = "500 12px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.fillText("Guest Name", 64, 594);
      ctx.fillText("Session Time", 350, 594);

      ctx.fillStyle = "#0F172A";
      ctx.font = "600 15px 'Plus Jakarta Sans', system-ui, sans-serif";
      const guestLabel = booking.customerPlace
        ? `${booking.customerName} (${booking.customerPlace})`
        : booking.customerName;
      ctx.fillText(guestLabel.slice(0, 28), 64, 618);
      ctx.fillText(`${formatSlotTime(booking.startTime)} – ${formatSlotTime(booking.endTime)}`, 350, 618);

      // Financial Summary Box
      ctx.fillStyle = "#F8FAFC";
      ctx.strokeStyle = "#E2E8F0";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(64, 660, 512, 86, 14);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#64748B";
      ctx.font = "500 12px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.fillText("Paid Online", 88, 690);
      ctx.fillText("Balance Due at Counter", 350, 690);

      ctx.fillStyle = "#047857";
      ctx.font = "700 18px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.fillText(`₹${booking.totalPaid.toLocaleString("en-IN")}`, 88, 720);

      ctx.fillStyle = booking.balanceAmount > 0 ? "#B45309" : "#047857";
      ctx.font = "700 18px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.fillText(
        booking.balanceAmount > 0
          ? `₹${booking.balanceAmount.toLocaleString("en-IN")}`
          : "₹0 (Paid)",
        350,
        720
      );

      // Footer
      ctx.textAlign = "center";
      ctx.fillStyle = "#64748B";
      ctx.font = "500 12px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.fillText(`Helpline: ${facility.contactPhone} • ${shortAddr}`, 320, 804);

      const downloadUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = downloadUrl;
      a.download = `MAK-Pool-Pass-${booking.id}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      console.error("Ticket download error", err);
    } finally {
      setDownloading(false);
    }
  };

  const handlePrintA4Pass = () => {
    if (typeof window === "undefined") return;
    document.body.classList.remove("printing-thermal", "printing-report");
    document.body.classList.add("printing-pass");
    const cleanup = () => {
      document.body.classList.remove("printing-pass");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
    setTimeout(cleanup, 1500);
  };

  const isFamily = booking.type === "FAMILY";

  return (
    <div className="space-y-3.5 max-w-md mx-auto font-sans">
      {/* Clean Minimal Entry Pass Card */}
      <div
        id="booking-receipt"
        ref={cardRef}
        className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
      >
        {/* Clean White Brand Header */}
        <div className="px-5 py-4 sm:px-6 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <MakLogo light={false} size="sm" />
            <p className="text-xs text-slate-500 mt-1 leading-snug line-clamp-1">
              {facility.address}
            </p>
          </div>
          <div className="text-right shrink-0 space-y-1">
            <span
              className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                isFamily
                  ? "bg-purple-50 text-purple-700 border border-purple-200"
                  : "bg-sky-50 text-[#1D68BD] border border-sky-200"
              }`}
            >
              {isFamily ? "Private Family" : "Public Swimming"}
            </span>
            <p className="text-xs font-medium text-slate-600 tabular-nums">
              {booking.bookingDate}
            </p>
          </div>
        </div>

        {/* QR Code Section */}
        <div className="px-6 py-5 print:py-4 bg-white text-center space-y-2.5">
          <div className="inline-block p-2.5 rounded-2xl bg-white border border-slate-200">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR Pass for ${booking.id}`}
                className="w-44 h-44 print:w-36 print:h-36 mx-auto rounded-lg block"
              />
            ) : (
              <div className="w-44 h-44 print:w-36 print:h-36 flex items-center justify-center bg-slate-50 rounded-lg text-slate-400 text-xs">
                Generating QR...
              </div>
            )}
          </div>
          <p className="text-xs text-slate-500 font-medium">
            Show this QR code at reception for entry
          </p>
        </div>

        {/* Clean Dashed Divider */}
        <div className="px-6">
          <div className="border-t border-dashed border-slate-200" />
        </div>

        {/* Structured Pass Details */}
        <div className="p-5 sm:p-6 print:p-4 space-y-4 print:space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-4 pb-3.5 print:pb-2.5 border-b border-slate-100">
            <div>
              <span className="text-xs font-medium text-slate-500 block">Pass ID</span>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="font-bold text-sm text-slate-900 tabular-nums">{booking.id}</span>
                <button
                  type="button"
                  onClick={handleCopyId}
                  className="p-1 text-slate-400 hover:text-slate-800 transition print:hidden"
                  title="Copy Pass ID"
                  aria-label="Copy Pass ID"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="text-right">
              <span className="text-xs font-medium text-slate-500 block">Guests</span>
              <span className="font-semibold text-sm text-slate-900 mt-0.5 block tabular-nums">
                {booking.guestCount} {booking.guestCount === 1 ? "Swimmer" : "Swimmers"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 pb-3.5 print:pb-2.5 border-b border-slate-100">
            <div className="min-w-0">
              <span className="text-xs font-medium text-slate-500 block">Guest Name</span>
              <span className="font-semibold text-sm text-slate-900 block mt-0.5 truncate">
                {booking.customerName}
                {booking.customerPlace ? ` (${booking.customerPlace})` : ""}
              </span>
            </div>
            <div className="text-right">
              <span className="text-xs font-medium text-slate-500 block">Session Time</span>
              <span className="font-semibold text-sm text-slate-900 block mt-0.5 tabular-nums">
                {formatSlotTime(booking.startTime)} – {formatSlotTime(booking.endTime)}
              </span>
            </div>
          </div>

          {/* Payment Summary */}
          <div className="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-3">
            <div>
              <span className="text-xs font-medium text-slate-500 block">Paid Online</span>
              <span className="font-bold text-emerald-700 text-base tabular-nums">
                ₹{booking.totalPaid.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="text-right">
              <span className="text-xs font-medium text-slate-500 block">Balance Due</span>
              <span
                className={`font-bold text-base tabular-nums ${
                  booking.balanceAmount > 0 ? "text-amber-700" : "text-emerald-700"
                }`}
              >
                {booking.balanceAmount > 0
                  ? `₹${booking.balanceAmount.toLocaleString("en-IN")}`
                  : "₹0 (Paid)"}
              </span>
            </div>
          </div>

          {/* Print-Only Helpline Footer */}
          <div className="hidden print:flex items-center justify-between pt-2 border-t border-slate-200 text-xs text-slate-500">
            <span>Helpline: {facility.contactPhone}</span>
            <span>Valid for booked date &amp; slot</span>
          </div>
        </div>
      </div>

      {/* Delivery Note */}
      <p className="print:hidden text-center text-xs text-slate-500">
        Pass details sent via SMS &amp; WhatsApp to{" "}
        <strong className="font-semibold text-slate-800 tabular-nums">{booking.customerPhone}</strong>
      </p>

      {/* Action Buttons */}
      {showActions && (
        <div className="space-y-2 print:hidden">
          <button
            type="button"
            onClick={handleWhatsAppShare}
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2.5 rounded-xl text-xs transition flex items-center justify-center gap-2"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Open &amp; Share on WhatsApp</span>
          </button>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleDownloadTicket}
              disabled={downloading}
              className="w-full bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 font-semibold py-2.5 rounded-xl text-xs transition flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span>{downloading ? "Saving..." : "Download"}</span>
            </button>
            <button
              type="button"
              onClick={handlePrintA4Pass}
              className="w-full bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 font-semibold py-2.5 rounded-xl text-xs transition flex items-center justify-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5 text-slate-500" />
              <span>Print A4 Pass</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setThermalSlip({
                  title: booking.type === "FAMILY" ? "FAMILY BOOKING SLIP" : "PUBLIC BOOKING SLIP",
                  referenceId: booking.id,
                  customerName: booking.customerName,
                  customerPhone: booking.customerPhone,
                  sessionType: booking.type === "FAMILY" ? "EXCLUSIVE FAMILY" : "PUBLIC",
                  dateStr: booking.bookingDate,
                  timeWindow: `${formatSlotTime(booking.startTime)} - ${formatSlotTime(booking.endTime)}`,
                  guests: booking.guestCount,
                  lineItems: [{ label: `${booking.type} Booking (${booking.guestCount}p)`, amount: booking.totalAmount }],
                  totalAmount: booking.totalAmount,
                  paidAmount: booking.totalPaid,
                  balanceAmount: booking.balanceAmount,
                  paymentMethod: booking.paymentStatus === "PAID" ? "PAID" : "ONLINE/PARTIAL",
                })
              }
              className="w-full bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 font-semibold py-2.5 rounded-xl text-xs transition flex items-center justify-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5 text-[#1D68BD]" />
              <span>80mm Slip</span>
            </button>
          </div>
          <ThermalReceiptSlipModal slip={thermalSlip} onClose={() => setThermalSlip(null)} />
        </div>
      )}

      {/* Support Link */}
      <div className="print:hidden text-center text-xs text-slate-500 pt-1">
        Need help or changes? Call{" "}
        <a href={toTelHref(facility.contactPhone)} className="text-[#1D68BD] font-semibold hover:underline tabular-nums">
          {facility.contactPhone}
        </a>{" "}
        or{" "}
        <a
          href={toWhatsAppHref(facility.contactPhone)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-emerald-700 font-semibold hover:underline"
        >
          WhatsApp Reception
        </a>
      </div>
    </div>
  );
}
