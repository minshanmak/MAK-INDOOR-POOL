"use client";

import React, { useState, useEffect, useRef, useCallback, Suspense, Component, ErrorInfo } from "react";
import { useSearchParams } from "next/navigation";
import {
  Camera,
  Search,
  CheckCircle2,
  AlertTriangle,
  Clock,
  RefreshCw,
  X,
  Volume2,
  VolumeX,
  ShieldCheck,
  RotateCcw,
} from "lucide-react";
import { formatSlotTime, getPoolDate } from "@/lib/timezone";
import { offlineStore } from "@/lib/offline-store";
import ThermalReceiptSlipModal, { ThermalSlipData } from "@/components/admin/ThermalReceiptSlip";
import AddonPickerGrid from "@/components/admin/AddonPickerGrid";
import { KeyRound, Printer, ShoppingBag, Ticket } from "lucide-react";

// ==========================================
// 1. Error Boundary Component
// Prevents any camera/DOM exception from crashing the React tree
// ==========================================
interface ErrorBoundaryProps {
  children: React.ReactNode;
}
interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ScanErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("ScanErrorBoundary caught an error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-xl mx-auto p-6 bg-white rounded-2xl border border-red-200 shadow-sm text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">Scanner Encountered an Issue</h3>
            <p className="text-xs text-slate-500 mt-1">
              Your device camera or browser may have restricted scanner access. You can still look up passes manually.
            </p>
          </div>
          <button
            onClick={() => {
              this.setState({ hasError: false, error: null });
              window.location.reload();
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#245bcb] hover:bg-[#184ba9] text-white rounded-xl text-xs font-bold transition shadow-sm"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reload Scanner</span>
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ==========================================
// 2. Main Scan Page Content
// ==========================================
function AdminScanContent() {
  const searchParams = useSearchParams();
  const urlCode = searchParams.get("code") || searchParams.get("ref");

  const [activeTab, setActiveTab] = useState<"CAMERA" | "MANUAL">("CAMERA");
  const [manualCode, setManualCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [scanResult, setScanResult] = useState<any | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Admission state
  const [collectPaymentMethod, setCollectPaymentMethod] = useState<"CASH" | "UPI">("CASH");
  const [admitting, setAdmitting] = useState(false);
  const [addonCatalog, setAddonCatalog] = useState<any[]>([]);
  const [selectedAddons, setSelectedAddons] = useState<Record<string, number>>({});
  const [lockerNumber, setLockerNumber] = useState("");
  const [thermalSlip, setThermalSlip] = useState<ThermalSlipData | null>(null);

  useEffect(() => {
    fetch("/api/admin/addons")
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setAddonCatalog(d.items || []))
      .catch(() => {});
  }, []);

  // Camera scanner state
  const [soundEnabled, setSoundEnabled] = useState(true);
  const scannerRef = useRef<any>(null);
  const isProcessingRef = useRef(false);
  const isStoppingRef = useRef(false);
  const handledUrlCodeRef = useRef<string | null>(null);

  // Web Audio API beep sound for feedback
  const playBeep = useCallback((isSuccess = true) => {
    if (!soundEnabled || typeof window === "undefined") return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (isSuccess) {
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(1760, ctx.currentTime + 0.15);
        gain.gain.setValueAtTime(0.2, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.2);
        osc.start();
        osc.stop(ctx.currentTime + 0.2);
      } else {
        osc.frequency.setValueAtTime(300, ctx.currentTime);
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
        osc.start();
        osc.stop(ctx.currentTime + 0.3);
      }
    } catch {
      // AudioContext policy safe catch
    }
  }, [soundEnabled]);

  // Safely stop scanner instance
  const stopScannerSafely = useCallback(async () => {
    if (!scannerRef.current || isStoppingRef.current) return;
    isStoppingRef.current = true;
    try {
      const scanner = scannerRef.current;
      const isScanning =
        scanner.isScanning ||
        (typeof scanner.getState === "function" && scanner.getState() === 2);
      if (isScanning) {
        await scanner.stop();
      }
    } catch (err) {
      console.warn("Scanner stop safely handled", err);
    } finally {
      scannerRef.current = null;
      isStoppingRef.current = false;
    }
  }, []);

  // Verify Pass by code/ID
  const verifyCode = useCallback(async (codeToVerify: string) => {
    if (!codeToVerify || isProcessingRef.current) return;
    isProcessingRef.current = true;
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    // Haptic feedback on mobile devices
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      try {
        navigator.vibrate([80, 40, 80]);
      } catch {}
    }

    // Extract raw code if a full URL was scanned
    let cleanCode = codeToVerify.trim();
    if (cleanCode.includes("http://") || cleanCode.includes("https://")) {
      try {
        const url = new URL(cleanCode);
        cleanCode = url.searchParams.get("code") || url.searchParams.get("ref") || cleanCode;
      } catch {
        // Continue with raw code
      }
    }

    try {
      const res = await fetch(`/api/admin/bookings/scan?code=${encodeURIComponent(cleanCode)}`);
      const data = await res.json();

      if (!res.ok) {
        playBeep(false);
        throw new Error(data.error || "Pass verification failed.");
      }

      playBeep(true);
      setScanResult(data);
    } catch (err: any) {
      // Offline fallback: Check offline cached bookings & local token verification
      const offlineCheck = offlineStore.verifyOfflinePass(cleanCode);
      if (offlineCheck.valid && offlineCheck.bookingId) {
        const cachedBookings = offlineStore.getCachedTodayBookings();
        const matchedBooking = cachedBookings.find(
          (b) => b.id.toLowerCase() === (offlineCheck.bookingId || "").toLowerCase()
        );

        if (matchedBooking) {
          const paidOffline = matchedBooking.totalPaid ?? matchedBooking.advancePaid ?? 0;
          playBeep(true);
          setScanResult({
            valid: true,
            alreadyAdmitted: matchedBooking.checkInStatus === "CHECKED_IN",
            timingStatus: "ON_TIME",
            timingMessage: "Verified Offline (Local Cache)",
            isOffline: true,
            booking: {
              id: matchedBooking.id,
              customerName: matchedBooking.customerName,
              customerPhone: matchedBooking.customerPhone,
              customerPlace: matchedBooking.customerPlace || "Counter Swimmer",
              guestCount: matchedBooking.guestCount,
              type: matchedBooking.type,
              bookingDate: matchedBooking.bookingDate || getPoolDate(),
              startTime: matchedBooking.startTime,
              endTime: matchedBooking.endTime,
              durationHours: matchedBooking.durationHours,
              totalAmount: matchedBooking.totalAmount,
              totalPaid: paidOffline,
              balanceAmount: matchedBooking.balanceAmount,
            },
          });
          return;
        }
      }

      playBeep(false);
      setErrorMsg(offlineCheck.reason || err.message || "Could not verify QR code.");
    } finally {
      setLoading(false);
      isProcessingRef.current = false;
    }
  }, [playBeep]);

  // Handle URL query parameter (?code=...) on initial mount or param change only
  useEffect(() => {
    if (urlCode && urlCode !== handledUrlCodeRef.current) {
      handledUrlCodeRef.current = urlCode;
      setActiveTab("MANUAL");
      setManualCode(urlCode);
      verifyCode(urlCode);
    }
  }, [urlCode, verifyCode]);

  // Setup and Manage HTML5 QR Code Scanner
  useEffect(() => {
    let isMounted = true;

    // If on MANUAL tab or if a scanResult is already showing, stop camera
    if (activeTab !== "CAMERA" || scanResult) {
      stopScannerSafely();
      return;
    }

    async function initScanner() {
      try {
        setCameraError(null);
        if (typeof window === "undefined") return;

        // Verify camera APIs exist on current device/protocol
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          setCameraError(
            "Camera hardware or secure HTTPS context unavailable. Use Manual Lookup below."
          );
          return;
        }

        const html5Module: any = await import("html5-qrcode");
        const Html5QrcodeClass =
          html5Module.Html5Qrcode || html5Module.default?.Html5Qrcode || html5Module.default;

        if (!Html5QrcodeClass) {
          throw new Error("Scanner engine could not be initialized.");
        }

        if (!isMounted) return;

        const scannerId = "qr-reader-viewport";
        const element = document.getElementById(scannerId);
        if (!element) return;

        // Clean any old scanner first
        await stopScannerSafely();
        if (!isMounted) return;

        const html5QrCode = new Html5QrcodeClass(scannerId);
        scannerRef.current = html5QrCode;

        await html5QrCode.start(
          { facingMode: "environment" }, // Back camera on mobile
          {
            fps: 10,
            qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
              const size = Math.max(
                180,
                Math.min(260, Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.68))
              );
              return { width: size, height: size };
            },
            aspectRatio: 1.0,
          },
          (decodedText: string) => {
            // QR code detected: safely pause camera before processing
            if (!isProcessingRef.current && isMounted) {
              try {
                if (html5QrCode.isScanning) {
                  html5QrCode.pause(true);
                }
              } catch {}
              verifyCode(decodedText);
            }
          },
          () => {} // Safe suppression of frame scanning errors
        );
      } catch (err: any) {
        if (!isMounted) return;
        console.warn("Camera init notification:", err?.message || err);
        setCameraError(
          "Camera unavailable or permission denied. Please allow camera access or use Manual Lookup below."
        );
      }
    }

    const timer = setTimeout(initScanner, 350);

    return () => {
      isMounted = false;
      clearTimeout(timer);
      stopScannerSafely();
    };
  }, [activeTab, scanResult, stopScannerSafely, verifyCode]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (manualCode.trim()) {
      verifyCode(manualCode.trim());
    }
  };

  const addonFeeTotal = addonCatalog.reduce(
    (s, item) => s + (selectedAddons[item.id] || 0) * (item.unitPrice || 0),
    0
  );
  const addonDepositTotal = addonCatalog.reduce(
    (s, item) => s + (selectedAddons[item.id] || 0) * (item.depositAmount || 0),
    0
  );
  const addonExtraPay = addonFeeTotal + addonDepositTotal;

  const handleAdmit = async () => {
    const isMember = scanResult?.kind === "MEMBER_PASS";
    if (!isMember && !scanResult?.booking?.id) return;
    if (isMember && !scanResult?.memberPass?.id) return;

    setAdmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const addonsPayload = Object.entries(selectedAddons)
      .filter(([, qty]) => qty > 0)
      .map(([addonId, quantity]) => ({
        addonId,
        quantity,
        lockerNumber: lockerNumber.trim() || undefined,
      }));

    try {
      if (isMember) {
        const res = await fetch("/api/admin/bookings/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "MEMBER_PASS",
            memberPassId: scanResult.memberPass.id,
            paymentMethod: collectPaymentMethod,
            lockerNumber: lockerNumber.trim() || undefined,
            addons: addonsPayload,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Member admission failed.");

        playBeep(true);
        setSuccessMsg(data.message || "Member admitted!");
        setScanResult((prev: any) => ({
          ...prev,
          alreadyAdmitted: true,
          memberPass: data.memberPass,
        }));
        return;
      }

      const balanceAmount = scanResult.booking.balanceAmount || 0;

      // Check if offline
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        offlineStore.enqueueAction("CHECK_IN", {
          kind: "BOOKING",
          bookingId: scanResult.booking.id,
          paymentMethod: collectPaymentMethod,
          collectedAmount: balanceAmount > 0 ? balanceAmount : 0,
          lockerNumber: lockerNumber.trim() || undefined,
        });
        offlineStore.markCachedBookingCheckedIn(scanResult.booking.id);

        const hasSkippedCounterItems = addonsPayload.length > 0;
        playBeep(true);
        setSuccessMsg(
          `${scanResult.booking.customerName} (${scanResult.booking.guestCount} Guests) admitted offline.${
            hasSkippedCounterItems
              ? " Note: Rental add-ons must be recorded separately once back online."
              : " Saved on this device and queued for server sync."
          }`
        );

        setScanResult((prev: any) => ({
          ...prev,
          alreadyAdmitted: true,
          booking: {
            ...prev.booking,
            checkInStatus: "CHECKED_IN",
            balanceAmount: 0,
            totalPaid: (prev.booking.totalPaid || 0) + balanceAmount,
            paymentStatus: "PAID",
          },
        }));
        return;
      }

      const res = await fetch("/api/admin/bookings/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "BOOKING",
          bookingId: scanResult.booking.id,
          paymentMethod: collectPaymentMethod,
          collectedAmount: balanceAmount > 0 ? balanceAmount : 0,
          lockerNumber: lockerNumber.trim() || undefined,
          addons: addonsPayload,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Admission failed.");
      }

      playBeep(true);
      setSuccessMsg(
        `${data.booking.customerName} (${data.booking.guestCount} Guests) admitted successfully!${
          balanceAmount + addonExtraPay > 0
            ? ` Collected ₹${balanceAmount + addonExtraPay} via ${collectPaymentMethod}.`
            : ""
        }`
      );

      // Update local state to show already admitted
      setScanResult((prev: any) => ({
        ...prev,
        alreadyAdmitted: true,
        booking: {
          ...prev.booking,
          checkInStatus: "CHECKED_IN",
          balanceAmount: 0,
          totalPaid: prev.booking.totalAmount,
          paymentStatus: "PAID",
          lockerNumber: lockerNumber.trim() || prev.booking.lockerNumber || null,
        },
      }));
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to admit.");
    } finally {
      setAdmitting(false);
    }
  };

  const handleResetScanner = () => {
    setScanResult(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    setManualCode("");
    setSelectedAddons({});
    setLockerNumber("");
    isProcessingRef.current = false;
  };

  return (
    <div className="admin-page space-y-5">
      <header className="admin-page-head">
        <div>
          <p className="admin-eyebrow">Scan customer booking passes and member QR badges on arrival</p>
          <h1 className="admin-title">QR admission scanner</h1>
        </div>

        <div className="flex items-center gap-2">
          <div className="admin-tabs">
            <button
              type="button"
              data-active={activeTab === "CAMERA"}
              onClick={() => {
                setActiveTab("CAMERA");
                handleResetScanner();
              }}
              className="admin-tab inline-flex items-center gap-1.5"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Camera scanner</span>
            </button>
            <button
              type="button"
              data-active={activeTab === "MANUAL"}
              onClick={() => {
                setActiveTab("MANUAL");
                handleResetScanner();
              }}
              className="admin-tab inline-flex items-center gap-1.5"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Manual lookup</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="admin-btn-secondary px-3"
            title={soundEnabled ? "Mute audio beep" : "Enable audio beep"}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-[#245bcb]" /> : <VolumeX className="w-4 h-4 text-[#55657a]" />}
          </button>
        </div>
      </header>

      <div className="max-w-xl mx-auto space-y-4">

      {/* CAMERA VIEWPORT CONTAINER:
          Kept persistently in DOM to prevent html5-qrcode crashes on unmount.
          Hidden via CSS when not on CAMERA tab or when viewing scan results. */}
      <div
        className={`bg-slate-900 rounded-2xl p-4 sm:p-5 shadow-xl border border-slate-800/90 text-center relative overflow-hidden transition-all ${
          activeTab === "CAMERA" && !scanResult ? "block" : "hidden"
        }`}
      >
        <div className="flex items-center justify-between gap-2 max-w-[340px] mx-auto mb-3">
          <div className="text-xs font-semibold text-slate-200 flex items-center gap-2 text-left">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span>Point camera at Booking Pass QR</span>
          </div>
          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 shrink-0">
            Live
          </span>
        </div>

        <div className="relative mx-auto w-full max-w-[340px] aspect-square rounded-2xl overflow-hidden bg-slate-950 ring-1 ring-white/10 shadow-2xl flex items-center justify-center">
          {/* HTML5 QR Code Container (Always mounted) */}
          <div id="qr-reader-viewport" className="w-full h-full" />

          {/* Single Clean Viewfinder Overlay (Matches 68% qrbox region) */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="relative w-[68%] h-[68%] rounded-2xl border border-white/15 shadow-[0_0_0_9999px_rgba(2,6,23,0.52)] overflow-hidden">
              <span className="absolute top-0 left-0 w-6 h-6 border-t-[3px] border-l-[3px] border-sky-400 rounded-tl-xl" />
              <span className="absolute top-0 right-0 w-6 h-6 border-t-[3px] border-r-[3px] border-sky-400 rounded-tr-xl" />
              <span className="absolute bottom-0 left-0 w-6 h-6 border-b-[3px] border-l-[3px] border-sky-400 rounded-bl-xl" />
              <span className="absolute bottom-0 right-0 w-6 h-6 border-b-[3px] border-r-[3px] border-sky-400 rounded-br-xl" />
              <div className="qr-scan-beam absolute left-3 right-3 h-0.5 bg-gradient-to-r from-transparent via-sky-400 to-transparent shadow-[0_0_8px_rgba(56,189,248,0.85)]" />
            </div>
          </div>

          {loading && (
            <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm flex flex-col items-center justify-center text-white text-xs font-bold gap-2">
              <RefreshCw className="w-6 h-6 animate-spin text-sky-400" />
              <span>Verifying Booking Pass...</span>
            </div>
          )}
        </div>

        {cameraError && (
          <div className="mt-3 p-4 bg-slate-950/90 border border-amber-400/40 rounded-xl text-left text-xs space-y-3 max-w-[340px] mx-auto">
            <div className="flex items-start gap-2 text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold text-white">Camera Unavailable</p>
                <p className="font-medium text-amber-200/90">{cameraError}</p>
              </div>
            </div>
            <form onSubmit={handleManualSubmit} className="space-y-2">
              <input
                type="text"
                placeholder="Enter Pass ID or 10-digit mobile"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-white text-slate-900 text-xs font-semibold placeholder:text-slate-400"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={loading || !manualCode.trim()}
                  className="flex-1 h-9 px-3 bg-[#245bcb] hover:bg-[#184ba9] disabled:opacity-50 text-white font-bold rounded-lg text-xs transition"
                >
                  Look Up Pass
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("MANUAL")}
                  className="h-9 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold rounded-lg text-xs transition"
                >
                  Manual Tab
                </button>
              </div>
            </form>
          </div>
        )}

        <p className="text-xs text-slate-400 mt-3">
          Supports mobile camera, tablet, or webcams.
        </p>
      </div>

      {/* Manual Lookup Form (Shown when tab is MANUAL and no active result) */}
      {activeTab === "MANUAL" && !scanResult && (
        <div className="admin-card p-6 space-y-4">
          <h2 className="font-bold text-base text-[#182638]">Enter booking ID or phone number</h2>
          <p className="text-xs text-[#55657a]">
            Enter the customer Pass ID (e.g. MAK-20261109-001) or 10-digit mobile number.
          </p>

          <form onSubmit={handleManualSubmit} className="space-y-3">
            <div className="relative">
              <input
                type="text"
                placeholder="e.g. MAK-20261207-001 or 9876543210"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                className="w-full h-11 pl-4 pr-10 bg-slate-50 border border-[#dfe6ed] rounded-[10px] text-sm font-semibold text-[#182638] focus:bg-white transition"
              />
              <Search className="w-4 h-4 text-[#55657a] absolute right-3.5 top-3.5 pointer-events-none" />
            </div>

            <button
              type="submit"
              disabled={loading || !manualCode.trim()}
              className="w-full admin-btn-primary disabled:opacity-50"
            >
              {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              <span>Verify &amp; load pass</span>
            </button>
          </form>
        </div>
      )}

      {/* Error Message */}
      {errorMsg && (
        <div className="p-4 bg-red-50 border border-red-200 text-red-700 rounded-2xl text-xs flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
            <span className="font-semibold">{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="text-red-500 hover:text-red-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Success Message */}
      {successMsg && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span className="font-semibold">{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)} className="text-emerald-600 hover:text-emerald-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Member Pass Verification Card */}
      {scanResult && scanResult.kind === "MEMBER_PASS" && scanResult.memberPass && (
        <div className="admin-card overflow-hidden space-y-4">
          <div className="p-5 bg-[#f7f9fc] border-b border-[#dfe6ed]">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-[#245bcb] inline-flex items-center gap-1">
                  <Ticket className="w-3.5 h-3.5" />
                  <span>Member pass</span>
                </span>
                <h3 className="text-base font-bold text-[#182638] tabular-nums mt-0.5">{scanResult.memberPass.id}</h3>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-md text-xs font-semibold ${
                  scanResult.valid
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-rose-50 text-rose-700"
                }`}
              >
                {scanResult.alreadyAdmitted
                  ? "In pool"
                  : scanResult.valid
                  ? "Eligible"
                  : scanResult.memberPass.status}
              </span>
            </div>
            <p className="text-xs text-[#55657a] mt-2">{scanResult.timingMessage}</p>
          </div>

          <div className="p-6 space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 pb-3 border-b border-slate-100">
              <div>
                <span className="text-xs text-slate-400 uppercase font-bold block">Member</span>
                <span className="font-bold text-sm text-slate-900">
                  {scanResult.memberPass.customerName}
                </span>
                <span className="block text-xs text-slate-500 tabular-nums">
                  {scanResult.memberPass.customerPhone}
                </span>
              </div>
              <div className="text-right">
                <span className="text-xs text-slate-400 uppercase font-bold block">Plan &amp; Quota</span>
                <span className="font-bold text-slate-900 block">
                  {scanResult.memberPass.plan?.name}
                </span>
                <span className="tabular-nums font-bold text-[#245bcb]">
                  {scanResult.memberPass.totalSessions !== null &&
                  scanResult.memberPass.totalSessions !== undefined
                    ? `${scanResult.memberPass.remainingSessions}/${scanResult.memberPass.totalSessions} sessions left`
                    : `Valid until ${scanResult.memberPass.expiryDate}`}
                </span>
              </div>
            </div>

            {!scanResult.alreadyAdmitted && scanResult.valid && addonCatalog.length > 0 && (
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                  <ShoppingBag className="w-3.5 h-3.5 text-[#245bcb]" />
                  <span>Optional Counter Rentals / Locker Deposit:</span>
                </label>
                <AddonPickerGrid
                  items={addonCatalog}
                  quantities={selectedAddons}
                  onChange={setSelectedAddons}
                  compact
                />
                <input
                  type="text"
                  placeholder="Locker or band # (optional)"
                  value={lockerNumber}
                  onChange={(e) => setLockerNumber(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl tabular-nums text-xs"
                />
              </div>
            )}

            {addonExtraPay > 0 && !scanResult.alreadyAdmitted && (
              <div className="grid grid-cols-2 gap-2">
                {(["CASH", "UPI"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setCollectPaymentMethod(m)}
                    className={`py-2 rounded-xl text-xs font-bold border ${
                      collectPaymentMethod === m
                        ? "bg-[#245bcb] text-white border-[#245bcb]"
                        : "bg-slate-50 text-slate-700 border-slate-200"
                    }`}
                  >
                    {m} (₹{addonExtraPay})
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-2 pt-1">
              {scanResult.valid && !scanResult.alreadyAdmitted ? (
                <button
                  type="button"
                  onClick={handleAdmit}
                  disabled={admitting}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3.5 rounded-2xl text-xs flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {admitting
                      ? "Admitting Member..."
                      : `Admit Member${addonExtraPay > 0 ? ` (+₹${addonExtraPay})` : ""}`}
                  </span>
                </button>
              ) : scanResult.alreadyAdmitted ? (
                <div className="flex gap-2">
                  <div className="flex-1 p-3 bg-slate-100 text-slate-600 rounded-2xl text-center text-xs font-bold">
                    Member admitted{lockerNumber ? ` (Locker #${lockerNumber})` : ""}.
                  </div>
                  {(addonExtraPay > 0 || lockerNumber.trim()) && (
                    <button
                      type="button"
                      onClick={() =>
                        setThermalSlip({
                          title: "MEMBER POS SLIP",
                          referenceId: scanResult.memberPass.id,
                          customerName: scanResult.memberPass.customerName,
                          customerPhone: scanResult.memberPass.customerPhone,
                          sessionType: `MEMBER · ${scanResult.memberPass.plan?.name || "PASS"}`,
                          dateStr: getPoolDate(),
                          guests: 1,
                          lockerNumber: lockerNumber.trim() || null,
                          lineItems: addonCatalog
                            .filter((item) => (selectedAddons[item.id] || 0) > 0)
                            .map((item) => ({
                              label: `${item.name} x${selectedAddons[item.id]}`,
                              amount:
                                selectedAddons[item.id] *
                                ((item.unitPrice || 0) + (item.depositAmount || 0)),
                            })),
                          totalAmount: addonExtraPay,
                          paidAmount: addonExtraPay,
                          balanceAmount: 0,
                          paymentMethod: collectPaymentMethod,
                        })
                      }
                      className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl text-xs font-bold flex items-center gap-1.5"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>80mm Slip</span>
                    </button>
                  )}
                </div>
              ) : null}
              <button
                type="button"
                onClick={handleResetScanner}
                className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 rounded-2xl text-xs"
              >
                Scan Next Swimmer / Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Verification Result Card & Admission Panel */}
      {scanResult && scanResult.kind !== "MEMBER_PASS" && scanResult.booking && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden space-y-4">
          {/* Card Header Status */}
          <div className="p-5 bg-[#f7f9fc] border-b border-[#dfe6ed]">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-[#245bcb] block">
                  {scanResult.booking.status === "CANCELLED" ? "Cancelled pass" : "Verified booking pass"}
                </span>
                <h3 className="text-base font-bold text-[#182638] tabular-nums tracking-tight mt-0.5">
                  {scanResult.booking.id}
                </h3>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-md text-xs font-semibold ${
                  scanResult.booking.status === "CANCELLED"
                    ? "bg-rose-50 text-rose-700"
                    : scanResult.alreadyAdmitted
                    ? "bg-slate-200 text-[#182638]"
                    : "bg-emerald-50 text-emerald-700"
                }`}
              >
                {scanResult.booking.status === "CANCELLED"
                  ? "Cancelled"
                  : scanResult.alreadyAdmitted
                  ? "Already admitted"
                  : "Valid pass"}
              </span>
            </div>

            <div className="mt-3 pt-3 border-t border-slate-200/80 flex items-center justify-between text-xs font-semibold text-[#55657a]">
              <span className="flex items-center gap-1.5 text-[#182638]">
                <Clock className="w-3.5 h-3.5 text-[#245bcb]" />
                <span>{scanResult.timingMessage}</span>
              </span>
              <span className="tabular-nums text-xs text-[#55657a]">{scanResult.booking.bookingDate}</span>
            </div>
          </div>

          {/* Details Body */}
          <div className="p-6 space-y-4 text-xs">
            {/* Customer & Swimmers Grid */}
            <div className="grid grid-cols-2 gap-3 pb-3 border-b border-slate-100">
              <div>
                <span className="text-xs text-slate-400 uppercase font-bold block">Customer</span>
                <span className="font-bold text-sm text-slate-900 block mt-0.5">
                  {scanResult.booking.customerName}
                </span>
                <span className="text-xs text-slate-500 tabular-nums">{scanResult.booking.customerPhone}</span>
              </div>
              <div className="text-right">
                <span className="text-xs text-slate-400 uppercase font-bold block">Swimmers</span>
                <span className="font-bold text-base text-slate-900 block mt-0.5">
                  {scanResult.booking.guestCount} Guests
                </span>
                <span className="text-xs text-purple-700 font-bold uppercase">
                  {scanResult.booking.type === "FAMILY" ? "Exclusive Family" : "Public Session"}
                </span>
              </div>
            </div>

            {/* Session Time & Location */}
            <div className="grid grid-cols-2 gap-3 pb-3 border-b border-slate-100">
              <div>
                <span className="text-xs text-slate-400 uppercase font-bold block">Session Time</span>
                <span className="font-bold tabular-nums text-slate-900 block mt-0.5">
                  {formatSlotTime(scanResult.booking.startTime)} – {formatSlotTime(scanResult.booking.endTime)}
                </span>
                <span className="text-xs text-slate-500">
                  {scanResult.booking.durationHours} Hour{scanResult.booking.durationHours > 1 ? "s" : ""}
                </span>
              </div>
              <div className="text-right">
                <span className="text-xs text-slate-400 uppercase font-bold block">Customer Town</span>
                <span className="font-semibold text-slate-800 block mt-0.5">
                  {scanResult.booking.customerPlace || "Not specified"}
                </span>
              </div>
            </div>

            {/* Financial & Balance Details */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600">Total Booking Price:</span>
                <span className="font-bold text-slate-900 tabular-nums">₹{scanResult.booking.totalAmount}</span>
              </div>
              <div className="flex items-center justify-between text-emerald-700">
                <span className="text-xs font-bold">Paid Online:</span>
                <span className="font-bold tabular-nums">₹{scanResult.booking.totalPaid}</span>
              </div>

              <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Balance on Arrival:</span>
                  <span className="text-xs text-slate-400">Due before entering pool</span>
                </div>
                <span
                  className={`text-base font-bold tabular-nums ${
                    scanResult.booking.balanceAmount > 0 ? "text-rose-600" : "text-emerald-700"
                  }`}
                >
                  ₹{scanResult.booking.balanceAmount}
                </span>
              </div>
            </div>

            {/* Optional Add-ons, Locker & Payment Method Selector */}
            {!scanResult.alreadyAdmitted && scanResult.booking.status !== "CANCELLED" && (
              <div className="space-y-2.5 pt-1">
                {addonCatalog.length > 0 && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                      <ShoppingBag className="w-3.5 h-3.5 text-[#245bcb]" />
                      <span>Counter Rentals / Locker Deposit (Optional):</span>
                    </label>
                    <AddonPickerGrid
                      items={addonCatalog}
                      quantities={selectedAddons}
                      onChange={setSelectedAddons}
                      compact
                    />
                  </div>
                )}

                <div className="relative">
                  <input
                    type="text"
                    placeholder="Assign locker or band # (optional)"
                    value={lockerNumber}
                    onChange={(e) => setLockerNumber(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl tabular-nums text-xs font-bold"
                  />
                  <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                </div>

                {(scanResult.booking.balanceAmount + addonExtraPay) > 0 && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-800">
                      Collect Now (₹{scanResult.booking.balanceAmount + addonExtraPay}) via:
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setCollectPaymentMethod("CASH")}
                        className={`py-2.5 rounded-xl text-xs font-bold border transition ${
                          collectPaymentMethod === "CASH"
                            ? "bg-[#245bcb] text-white border-[#245bcb] shadow-sm"
                            : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
                        }`}
                      >
                        Cash Counter
                      </button>
                      <button
                        type="button"
                        onClick={() => setCollectPaymentMethod("UPI")}
                        className={`py-2.5 rounded-xl text-xs font-bold border transition ${
                          collectPaymentMethod === "UPI"
                            ? "bg-[#9333EA] text-white border-[#9333EA] shadow-sm"
                            : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
                        }`}
                      >
                        UPI (GPay / PhonePe)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Action Buttons */}
            <div className="pt-2 space-y-2">
              {scanResult.booking.status === "CANCELLED" ? (
                <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl text-center text-xs font-bold">
                  DO NOT ADMIT — This reservation was cancelled.
                </div>
              ) : !scanResult.alreadyAdmitted ? (
                <button
                  type="button"
                  onClick={handleAdmit}
                  disabled={admitting}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-bold py-3 rounded-xl text-xs shadow-sm transition flex items-center justify-center gap-2"
                >
                  {admitting ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>
                    {admitting
                      ? "Admitting..."
                      : scanResult.booking.balanceAmount + addonExtraPay > 0
                      ? `Collect ₹${scanResult.booking.balanceAmount + addonExtraPay} & Admit (${scanResult.booking.guestCount} Guests)`
                      : `Admit Swimmers (${scanResult.booking.guestCount} Guests)`}
                  </span>
                </button>
              ) : (
                <div className="flex gap-2">
                  <div className="flex-1 p-3 bg-slate-100 text-slate-600 rounded-2xl text-center text-xs font-bold">
                    Swimmers admitted{scanResult.booking.lockerNumber ? ` (Locker #${scanResult.booking.lockerNumber})` : ""}.
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setThermalSlip({
                        title: "ADMISSION SLIP",
                        referenceId: scanResult.booking.id,
                        customerName: scanResult.booking.customerName,
                        customerPhone: scanResult.booking.customerPhone,
                        sessionType: scanResult.booking.type,
                        dateStr: scanResult.booking.bookingDate || getPoolDate(),
                        timeWindow: `${formatSlotTime(scanResult.booking.startTime)} - ${formatSlotTime(scanResult.booking.endTime)}`,
                        guests: scanResult.booking.guestCount,
                        lockerNumber: scanResult.booking.lockerNumber || lockerNumber || null,
                        lineItems: [
                          { label: `${scanResult.booking.type} Entry`, amount: scanResult.booking.totalAmount },
                          ...addonCatalog
                            .filter((item) => (selectedAddons[item.id] || 0) > 0)
                            .map((item) => ({
                              label: `${item.name} x${selectedAddons[item.id]}`,
                              amount: selectedAddons[item.id] * ((item.unitPrice || 0) + (item.depositAmount || 0)),
                            })),
                        ],
                        totalAmount: scanResult.booking.totalAmount + addonExtraPay,
                        paidAmount: scanResult.booking.totalPaid + addonExtraPay,
                        balanceAmount: scanResult.booking.balanceAmount,
                        paymentMethod: collectPaymentMethod,
                      })
                    }
                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl text-xs font-bold flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>80mm Slip</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleResetScanner}
                className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 rounded-2xl text-xs transition"
              >
                Scan Next Swimmer / Reset
              </button>
            </div>
          </div>
        </div>
      )}
      <ThermalReceiptSlipModal slip={thermalSlip} onClose={() => setThermalSlip(null)} />
      </div>
    </div>
  );
}

// Fallback skeleton while Suspense resolves
function ScanPageSkeleton() {
  return (
    <div className="admin-page space-y-4 animate-pulse">
      <div className="max-w-xl mx-auto space-y-4">
        <div className="admin-card p-5 h-32" />
        <div className="admin-card p-4 h-80" />
      </div>
    </div>
  );
}

// ==========================================
// 3. Exported Component wrapped in Error Boundary and Suspense
// ==========================================
export default function AdminScanPage() {
  return (
    <ScanErrorBoundary>
      <Suspense fallback={<ScanPageSkeleton />}>
        <AdminScanContent />
      </Suspense>
    </ScanErrorBoundary>
  );
}
