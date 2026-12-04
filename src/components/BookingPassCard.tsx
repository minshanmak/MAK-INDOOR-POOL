"use client";

import React, { useEffect, useState, useRef } from "react";
import QRCode from "qrcode";
import MakLogo from "@/components/MakLogo";
import {
  Download,
  Share2,
  Calendar,
  Clock,
  Users,
  MapPin,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  ShieldCheck,
  Lock,
  Waves,
  MessageCircle,
  PhoneCall,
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
    const origin = typeof window !== "undefined" ? window.location.origin : "https://makindoorpool.com";
    const scanPayload = `${origin}/admin/scan?code=${booking.qrToken || booking.id}`;

    QRCode.toDataURL(scanPayload, {
      width: 320,
      margin: 1,
      color: {
        dark: "#0F172A", // Deep Slate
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
    const origin = typeof window !== "undefined" ? window.location.origin : "https://makindoorpool.com";
    const passUrl = `${origin}/booking-status?ref=${booking.id}&phone=${booking.customerPhone}`;

    const text =
      `*${facility.poolName.toUpperCase()} - DIGITAL ENTRY PASS*\n\n` +
      `*Pass ID:* ${booking.id}\n` +
      `*Session Type:* ${booking.type === "FAMILY" ? "Exclusive Family & Group" : "Public Swimming"}\n` +
      `*Date:* ${booking.bookingDate}\n` +
      `*Time:* ${formatSlotTime(booking.startTime)} – ${formatSlotTime(booking.endTime)}\n` +
      `*Guests:* ${booking.guestCount} Swimmers\n` +
      `*Guest Name:* ${booking.customerName}${booking.customerPlace ? ` (${booking.customerPlace})` : ""}\n\n` +
      `*Paid Online:* ₹${booking.totalPaid}\n` +
      (booking.balanceAmount > 0
        ? `*Balance Due at Counter:* ₹${booking.balanceAmount}\n`
        : `*Status:* Paid in Full [Verified]\n`) +
      `\n*View & Show Digital QR Pass:* \n${passUrl}\n\n` +
      `*Location:* ${facility.address}\n` +
      `Show this pass at the pool counter for instant admission!`;

    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, "_blank");
  };

  // Client-side image generator for downloading the ticket
  const handleDownloadTicket = async () => {
    setDownloading(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 600;
      canvas.height = 920;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Card Background
      ctx.fillStyle = "#F8FAFC";
      ctx.fillRect(0, 0, 600, 920);

      // Card Body
      ctx.fillStyle = "#FFFFFF";
      ctx.roundRect(30, 30, 540, 860, 24);
      ctx.fill();

      // Top Header (Navy)
      ctx.fillStyle = "#0F172A";
      ctx.beginPath();
      ctx.roundRect(30, 30, 540, 110, [24, 24, 0, 0]);
      ctx.fill();

      // Official Logo on Ticket
      try {
        const logoImg = new Image();
        logoImg.crossOrigin = "anonymous";
        await new Promise((resolve) => {
          logoImg.onload = resolve;
          logoImg.onerror = resolve;
          logoImg.src = "/images/mak-logo-white.png";
        });
        if (logoImg.width > 0) {
          ctx.drawImage(logoImg, 50, 48, 120, 65);
        }
      } catch {}

      const shortAddr =
        facility.address.length > 42
          ? `${facility.address.slice(0, 39)}...`
          : facility.address;

      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 20px system-ui, sans-serif";
      ctx.fillText(facility.poolName.toUpperCase(), 185, 75);

      ctx.fillStyle = "#94A3B8";
      ctx.font = "12px system-ui, sans-serif";
      ctx.fillText(`Digital Entry Pass • ${shortAddr}`, 185, 100);

      // Pass Type Badge
      const isFamily = booking.type === "FAMILY";
      ctx.fillStyle = isFamily ? "#FAF5FF" : "#EFF6FF";
      ctx.roundRect(50, 160, 500, 40, 10);
      ctx.fill();

      ctx.fillStyle = isFamily ? "#7E22CE" : "#1D4ED8";
      ctx.font = "bold 13px system-ui, sans-serif";
      ctx.fillText(
        isFamily ? "EXCLUSIVE FAMILY SESSION" : "PUBLIC SWIMMING SESSION",
        70,
        185
      );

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
          ctx.drawImage(qrImg, 180, 220, 240, 240);
        }
      }

      ctx.fillStyle = "#64748B";
      ctx.font = "12px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Show this QR Code at the pool counter", 300, 485);

      // Perforated line
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = "#CBD5E1";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(30, 510);
      ctx.lineTo(570, 510);
      ctx.stroke();
      ctx.setLineDash([]);

      // Cutout circles
      ctx.fillStyle = "#F8FAFC";
      ctx.beginPath();
      ctx.arc(30, 510, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(570, 510, 16, 0, Math.PI * 2);
      ctx.fill();

      // Booking Details
      ctx.textAlign = "left";
      ctx.fillStyle = "#64748B";
      ctx.font = "bold 11px system-ui, sans-serif";
      ctx.fillText("BOOKING PASS ID", 60, 550);
      ctx.fillText("GUEST NAME", 330, 550);

      ctx.fillStyle = "#0F172A";
      ctx.font = "bold 15px 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
      ctx.fillText(booking.id, 60, 575);
      ctx.font = "bold 15px system-ui, sans-serif";
      ctx.fillText(booking.customerName, 330, 575);

      // Row 2: Date & Time
      ctx.fillStyle = "#64748B";
      ctx.font = "bold 11px system-ui, sans-serif";
      ctx.fillText("DATE", 60, 620);
      ctx.fillText("SESSION TIME", 330, 620);

      ctx.fillStyle = "#0F172A";
      ctx.font = "bold 15px system-ui, sans-serif";
      ctx.fillText(booking.bookingDate, 60, 645);
      ctx.fillText(`${formatSlotTime(booking.startTime)} – ${formatSlotTime(booking.endTime)}`, 330, 645);

      // Row 3: Swimmers & Place
      ctx.fillStyle = "#64748B";
      ctx.font = "bold 11px system-ui, sans-serif";
      ctx.fillText("SWIMMER COUNT", 60, 690);
      ctx.fillText("LOCATION / TOWN", 330, 690);

      ctx.fillStyle = "#0F172A";
      ctx.font = "bold 15px system-ui, sans-serif";
      ctx.fillText(`${booking.guestCount} Swimmers`, 60, 715);
      ctx.fillText(booking.customerPlace || "Kerala", 330, 715);

      // Row 4: Financials
      ctx.fillStyle = "#F1F5F9";
      ctx.roundRect(50, 745, 500, 75, 12);
      ctx.fill();

      ctx.fillStyle = "#64748B";
      ctx.font = "bold 11px system-ui, sans-serif";
      ctx.fillText("PAID ONLINE", 70, 770);
      ctx.fillText("BALANCE ON ARRIVAL", 310, 770);

      ctx.fillStyle = "#15803D";
      ctx.font = "bold 17px 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
      ctx.fillText(`₹${booking.totalPaid}`, 70, 798);

      ctx.fillStyle = booking.balanceAmount > 0 ? "#DC2626" : "#15803D";
      ctx.font = "bold 17px 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
      ctx.fillText(booking.balanceAmount > 0 ? `₹${booking.balanceAmount}` : "₹0 (Fully Paid)", 310, 798);

      // Footer
      ctx.textAlign = "center";
      ctx.fillStyle = "#94A3B8";
      ctx.font = "11px system-ui, sans-serif";
      ctx.fillText(`Helpline: ${facility.contactPhone} • ${shortAddr}`, 300, 860);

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

  const isFamily = booking.type === "FAMILY";

  return (
    <div className="space-y-4 max-w-md mx-auto">
      {/* Boarding Pass Card */}
      <div
        id="booking-receipt"
        ref={cardRef}
        className="bg-white rounded-3xl border border-slate-200/90 shadow-[0_12px_40px_rgba(15,23,42,0.08)] overflow-hidden transition"
      >
        {/* Top Header Banner */}
        <div className="bg-[#0F172A] text-white p-5 sm:p-6 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-32 h-32 bg-sky-500/10 rounded-full blur-2xl" />
          <div className="flex items-center justify-between relative z-10">
            <div>
              <span className="text-[10px] uppercase tracking-wider font-bold text-sky-400 block mb-1">
                Official Entry Pass
              </span>
              <MakLogo light={true} size="md" />
              <p className="text-[11px] text-slate-400 mt-1">{facility.address}</p>
            </div>
            <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center text-sky-400 backdrop-blur-md">
              <ShieldCheck className="w-5 h-5" />
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs">
            <span
              className={`px-3 py-1 rounded-full text-[10px] font-semibold tracking-wide uppercase inline-flex items-center gap-1.5 ${
                isFamily
                  ? "bg-purple-900/60 text-purple-200 border border-purple-700/50"
                  : "bg-blue-900/60 text-blue-200 border border-blue-700/50"
              }`}
            >
              {isFamily ? <Lock className="w-3 h-3 text-purple-300" /> : <Waves className="w-3 h-3 text-blue-300" />}
              <span>{isFamily ? "Private Family Session" : "Public Swimming"}</span>
            </span>
            <span className="font-medium text-slate-300 text-xs tabular-nums">{booking.bookingDate}</span>
          </div>
        </div>

        {/* QR Code Section */}
        <div className="p-6 bg-white text-center space-y-3">
          <div className="inline-block p-3 rounded-2xl bg-slate-50 border border-slate-200/80 shadow-inner">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR Pass for ${booking.id}`}
                className="w-48 h-48 mx-auto rounded-xl block"
              />
            ) : (
              <div className="w-48 h-48 flex items-center justify-center bg-slate-100 rounded-xl text-slate-400 text-xs">
                Generating QR...
              </div>
            )}
          </div>
          <p className="text-[11px] font-semibold text-slate-500">
            Show this QR code at the pool counter for instant admission
          </p>
        </div>

        {/* Perforated Divider */}
        <div className="relative h-5 bg-white flex items-center justify-between px-2 overflow-hidden">
          <div className="w-5 h-5 rounded-full bg-[#F0F5FA] -ml-4 border border-slate-200/60" />
          <div className="w-full border-t-2 border-dashed border-slate-200" />
          <div className="w-5 h-5 rounded-full bg-[#F0F5FA] -mr-4 border border-slate-200/60" />
        </div>

        {/* Pass Details */}
        <div className="p-6 space-y-4 text-xs">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">Pass ID</span>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="font-bold text-sm text-slate-900 tabular-nums">{booking.id}</span>
                <button
                  type="button"
                  onClick={handleCopyId}
                  className="p-1 text-slate-400 hover:text-slate-800 transition"
                  title="Copy Pass ID"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">Swimmers</span>
              <span className="font-semibold text-sm text-slate-900 mt-0.5 block tabular-nums">
                {booking.guestCount} {booking.guestCount === 1 ? "Guest" : "Guests"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pb-3 border-b border-slate-100">
            <div>
              <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">Guest Name</span>
              <span className="font-semibold text-slate-900 block mt-0.5">
                {booking.customerName} {booking.customerPlace ? `(${booking.customerPlace})` : ""}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">Session Time</span>
              <span className="font-semibold text-slate-900 block mt-0.5 tabular-nums">
                {formatSlotTime(booking.startTime)} – {formatSlotTime(booking.endTime)}
              </span>
            </div>
          </div>

          {/* Payment Pill Summary */}
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
            <div>
              <span className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider block">Paid Online</span>
              <span className="font-bold text-emerald-700 text-sm tabular-nums">₹{booking.totalPaid}</span>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider block">Balance Due</span>
              <span
                className={`font-bold text-sm tabular-nums ${
                  booking.balanceAmount > 0 ? "text-amber-700" : "text-emerald-700"
                }`}
              >
                {booking.balanceAmount > 0 ? `₹${booking.balanceAmount}` : "₹0 (Paid)"}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation Delivery Notice */}
      <div className="bg-sky-50/70 border border-sky-200/80 rounded-2xl p-3 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
          <span className="text-slate-700 font-medium text-[11px]">
            Confirmation sent to SMS &amp; WhatsApp:{" "}
            <strong className="font-semibold text-slate-900 tabular-nums">{booking.customerPhone}</strong>
          </span>
        </div>
      </div>

      {/* Action Buttons: Download + WhatsApp */}
      {showActions && (
        <div className="space-y-2.5 pt-1">
          {/* WhatsApp Share Button */}
          <button
            type="button"
            onClick={handleWhatsAppShare}
            className="w-full bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white font-semibold py-3.5 rounded-2xl text-xs shadow-md shadow-emerald-700/20 transition flex items-center justify-center gap-2"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Open &amp; Save Pass on WhatsApp</span>
          </button>

          {/* Download & Print Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleDownloadTicket}
              disabled={downloading}
              className="w-full bg-white hover:bg-slate-50 active:scale-98 border border-slate-200 text-slate-900 font-semibold py-3 rounded-2xl text-xs shadow-sm transition flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4 text-slate-600" />
              <span>{downloading ? "Preparing..." : "Download"}</span>
            </button>
            <button
              type="button"
              onClick={() => typeof window !== "undefined" && window.print()}
              className="w-full bg-white hover:bg-slate-50 active:scale-98 border border-slate-200 text-slate-900 font-semibold py-3 rounded-2xl text-xs shadow-sm transition flex items-center justify-center gap-2"
            >
              <Printer className="w-4 h-4 text-slate-600" />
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
              className="w-full bg-white hover:bg-slate-50 active:scale-98 border border-slate-200 text-slate-900 font-semibold py-3 rounded-2xl text-xs shadow-sm transition flex items-center justify-center gap-2"
            >
              <Printer className="w-4 h-4 text-[#1D68BD]" />
              <span>80mm Slip</span>
            </button>
          </div>
          <ThermalReceiptSlipModal slip={thermalSlip} onClose={() => setThermalSlip(null)} />
        </div>
      )}

      {/* Modification / Help Notice */}
      <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 text-center text-xs space-y-1">
        <span className="text-[11px] font-semibold text-slate-600 block">
          Need to change timing or add swimmers?
        </span>
        <p className="text-[11px] text-slate-500">
          Contact pool reception:{" "}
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
            WhatsApp Help Desk
          </a>
        </p>
      </div>
    </div>
  );
}
