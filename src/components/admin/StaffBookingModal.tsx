"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  X,
  Calendar,
  Clock,
  Users,
  AlertCircle,
  CheckCircle2,
  Phone,
  User,
  MapPin,
  CreditCard,
  Banknote,
  Waves,
  RefreshCw,
  Printer,
  Copy,
  ChevronRight,
  ShieldCheck,
  MessageCircle,
  Send,
} from "lucide-react";
import { getPoolDate, getPoolHour } from "@/lib/timezone";
import { normalizeIndianPhone10, sanitizeIndianPhoneInput } from "@/lib/phone";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import {
  DEFAULT_STAFF_QUICK_PLACES,
  getLocalPlaceDirectory,
} from "@/lib/reverse-geocode";
import ThermalReceiptSlipModal, { ThermalSlipData } from "@/components/admin/ThermalReceiptSlip";

interface StaffBookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (booking: any) => void;
  defaultBookingType?: "FAMILY" | "PUBLIC";
  defaultDate?: string;
  defaultSlot?: string;
}

interface SlotInfo {
  slot: string;
  status: "AVAILABLE" | "BOOKED" | "HELD" | "PAST";
  reason?: string;
  currentOccupancy?: number;
  remainingCapacity?: number;
}

export default function StaffBookingModal({
  isOpen,
  onClose,
  onSuccess,
  defaultBookingType = "FAMILY",
  defaultDate,
  defaultSlot,
}: StaffBookingModalProps) {
  const todayStr = useMemo(() => getPoolDate(), []);
  const tomorrowStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return getPoolDate(d);
  }, []);

  // Form states
  const [bookingType, setBookingType] = useState<"FAMILY" | "PUBLIC">(defaultBookingType);
  const [selectedDate, setSelectedDate] = useState<string>(defaultDate || todayStr);
  const [selectedSlot, setSelectedSlot] = useState<string>(defaultSlot || "16:00");
  const [durationHours, setDurationHours] = useState<number>(1);
  const [guestCount, setGuestCount] = useState<number>(defaultBookingType === "FAMILY" ? 10 : 2);

  // Customer states
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerPlace, setCustomerPlace] = useState("");
  const [staffNotes, setStaffNotes] = useState("");
  const [showPlaceDropdown, setShowPlaceDropdown] = useState(false);
  const [highlightedPlaceIdx, setHighlightedPlaceIdx] = useState(0);
  const [recentPlaces, setRecentPlaces] = useState<string[]>([]);
  const [matchedCustomer, setMatchedCustomer] = useState<{
    name: string;
    place: string | null;
  } | null>(null);
  const placeDropdownRef = useRef<HTMLDivElement | null>(null);

  const localPlaceDirectory = useMemo(() => getLocalPlaceDirectory(), []);

  // Payment states
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "UPI">("CASH");
  const [advanceAmount, setAdvanceAmount] = useState<number>(0);
  const [paymentMode, setPaymentMode] = useState<"MIN" | "FULL" | "CUSTOM">("MIN");
  const [overrideAdvanceReason, setOverrideAdvanceReason] = useState<string>("");
  const [userRole, setUserRole] = useState<string>("STAFF");
  const [userPermissionsJson, setUserPermissionsJson] = useState<string | null>(null);

  // Slots availability state
  const [daySlots, setDaySlots] = useState<Record<string, SlotInfo>>({});
  const [loadingSlots, setLoadingSlots] = useState(false);

  // Settings (strictly loaded from live PoolSetting — fail closed if unavailable)
  const [configLoaded, setConfigLoaded] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [pricingConfig, setPricingConfig] = useState({
    defaultPublicRate: 0,
    defaultFamilyBaseRate: 0,
    familyBaseGuests: 12,
    familyExtraRate: 0,
    familyAdvanceAmount: 0,
    maxCapacity: 25,
    publicEndHour: 16,
    openHour: 9,
    closeHour: 23,
    poolName: "M.A.K Indoor Pool",
    address: "Kalathingalpara, Moonniyur",
    phone: "+91 99477 14716",
  });

  // UI state
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successBooking, setSuccessBooking] = useState<any | null>(null);
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);
  const [smsSending, setSmsSending] = useState(false);
  const [smsSent, setSmsSent] = useState(false);
  const [thermalSlip, setThermalSlip] = useState<ThermalSlipData | null>(null);

  // Load fresh pool settings, user permissions, and default to next future slot
  useEffect(() => {
    if (!isOpen) return;
    setSuccessBooking(null);
    setErrorMsg(null);
    setConfigError(null);
    setConfigLoaded(false);
    setSmsSent(false);
    setPaymentMode("MIN");
    setOverrideAdvanceReason("");
    setDurationHours(1);
    setCustomerName("");
    setCustomerPhone("");
    setCustomerPlace("");
    setStaffNotes("");
    setShowPlaceDropdown(false);
    setHighlightedPlaceIdx(0);
    setMatchedCustomer(null);
    setPaymentMethod("CASH");
    try {
      const saved = JSON.parse(localStorage.getItem("mak_staff_recent_places") || "[]");
      if (Array.isArray(saved)) {
        setRecentPlaces(saved.filter((p): p is string => typeof p === "string" && p.trim().length > 1));
      }
    } catch {
      // Ignore storage failures
    }
    setSelectedDate(defaultDate || todayStr);
    const nextType = defaultBookingType || "FAMILY";
    setBookingType(nextType);
    setGuestCount(nextType === "FAMILY" ? 10 : 2);

    const curIstHr = getPoolHour();
    const nextFutureHr = Math.min(22, Math.max(9, curIstHr + 1));
    setSelectedSlot(defaultSlot || `${String(nextFutureHr).padStart(2, "0")}:00`);

    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((me) => {
        if (me?.user?.role) setUserRole(me.user.role);
        if (Array.isArray(me?.user?.permissions)) {
          setUserPermissionsJson(
            me.user.permissions.length > 0 ? JSON.stringify(me.user.permissions) : null
          );
        }
      })
      .catch(() => {});

    fetch("/api/pool-config")
      .then(async (res) => {
        const cfg = await res.json().catch(() => ({}));
        if (!res.ok || !cfg || cfg.error || typeof cfg.defaultPublicRate !== "number") {
          throw new Error(cfg?.error || "Live pool pricing settings are unavailable.");
        }
        setPricingConfig((prev) => ({
          ...prev,
          defaultPublicRate: cfg.defaultPublicRate,
          defaultFamilyBaseRate: cfg.defaultFamilyBaseRate,
          familyBaseGuests: cfg.familyBaseGuests,
          familyExtraRate: cfg.familyExtraRate,
          familyAdvanceAmount: cfg.familyAdvanceAmount,
          maxCapacity: cfg.maxCapacity,
          publicEndHour: cfg.publicEndHour,
          openHour: cfg.openHour,
          closeHour: cfg.closeHour,
          poolName: cfg.poolName || prev.poolName,
          address: cfg.address || prev.address,
          phone: cfg.contactPhone || cfg.phone || prev.phone,
        }));
        setConfigLoaded(true);
      })
      .catch((err: any) => {
        setConfigError(err?.message || "Could not load live pool pricing config.");
        setConfigLoaded(false);
      });
  }, [isOpen, defaultBookingType, defaultSlot, defaultDate, todayStr]);

  // Fetch slots availability when date or bookingType changes
  const fetchAvailability = useCallback(async () => {
    if (!selectedDate) return;
    setLoadingSlots(true);
    try {
      const res = await fetch(
        `/api/availability?date=${encodeURIComponent(selectedDate)}&type=${encodeURIComponent(bookingType)}`
      );
      const data = await res.json();
      if (data && data.slots) {
        setDaySlots(data.slots);
      }
    } catch (err) {
      console.error("Error fetching day slots:", err);
    } finally {
      setLoadingSlots(false);
    }
  }, [selectedDate, bookingType]);

  useEffect(() => {
    if (isOpen) {
      fetchAvailability();
    }
  }, [isOpen, fetchAvailability]);

  // Calculate pricing
  const pricing = useMemo(() => {
    if (bookingType === "PUBLIC") {
      const total = guestCount * durationHours * pricingConfig.defaultPublicRate;
      return {
        basePrice: total,
        extraGuestsPrice: 0,
        totalPrice: total,
        suggestedAdvance: total, // Public normally pays full
      };
    } else {
      // Family
      const base = durationHours * pricingConfig.defaultFamilyBaseRate;
      const extraGuests = Math.max(0, guestCount - pricingConfig.familyBaseGuests);
      const extraGuestsPrice = extraGuests * pricingConfig.familyExtraRate * durationHours;
      const total = base + extraGuestsPrice;
      const suggestedAdvance = pricingConfig.familyAdvanceAmount;
      return {
        basePrice: base,
        extraGuestsPrice,
        totalPrice: total,
        suggestedAdvance,
      };
    }
  }, [bookingType, guestCount, durationHours, pricingConfig]);

  // Keep advanceAmount synced with selected payment mode and pricing changes
  useEffect(() => {
    if (paymentMode === "MIN") {
      setAdvanceAmount(Math.min(pricing.totalPrice, pricing.suggestedAdvance));
    } else if (paymentMode === "FULL") {
      setAdvanceAmount(pricing.totalPrice);
    } else {
      setAdvanceAmount((prev) => Math.min(pricing.totalPrice, Math.max(0, prev)));
    }
  }, [pricing.suggestedAdvance, pricing.totalPrice, paymentMode]);

  // Helper: format 24h to 12h label
  const format12Hour = (time24: string) => {
    const [h, m] = time24.split(":").map(Number);
    const period = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(h12).padStart(2, "0")}:${String(m || 0).padStart(2, "0")} ${period}`;
  };

  // Helper: calculate end time
  const getEndTime = (start: string, duration: number) => {
    const [h, m] = start.split(":").map(Number);
    const totalMinutes = h * 60 + (m || 0) + duration * 60;
    const endH = Math.floor(totalMinutes / 60);
    const endM = totalMinutes % 60;
    return `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
  };

  const calculatedEndTime = useMemo(() => {
    return getEndTime(selectedSlot, durationHours);
  }, [selectedSlot, durationHours]);

  // Multi-hour slot & operating-hours boundary check
  const maxEndHour =
    bookingType === "PUBLIC"
      ? pricingConfig.publicEndHour || 16
      : pricingConfig.closeHour || 23;

  const slotConflict = useMemo(() => {
    if (!selectedSlot) return null;
    const [startH] = selectedSlot.split(":").map(Number);
    for (let i = 0; i < durationHours; i++) {
      const nextH = startH + i;
      const nextSlotKey = `${String(nextH).padStart(2, "0")}:00`;
      if (nextH >= maxEndHour) {
        return {
          slotKey: nextSlotKey,
          label: `${format12Hour(`${String(maxEndHour).padStart(2, "0")}:00`)} cutoff`,
          status: "CLOSED" as const,
          reason: `Duration exceeds closing cutoff (${format12Hour(`${String(maxEndHour).padStart(2, "0")}:00`)})`,
        };
      }
      const slotData = daySlots[nextSlotKey];
      if (slotData && slotData.status !== "AVAILABLE") {
        return {
          slotKey: nextSlotKey,
          label: `${format12Hour(nextSlotKey)} – ${format12Hour(`${String(nextH + 1).padStart(2, "0")}:00`)}`,
          status: slotData.status,
          reason: slotData.reason || `Slot is ${slotData.status.toLowerCase()}`,
        };
      }
    }
    return null;
  }, [selectedSlot, durationHours, daySlots, maxEndHour]);

  const maxGuestsForSelection = useMemo(() => {
    if (bookingType === "FAMILY") return pricingConfig.maxCapacity || 25;
    const [startH] = (selectedSlot || "09:00").split(":").map(Number);
    let minCap = pricingConfig.maxCapacity || 25;
    for (let i = 0; i < durationHours; i++) {
      const key = `${String(startH + i).padStart(2, "0")}:00`;
      const cap = daySlots[key]?.remainingCapacity;
      if (cap !== undefined) {
        minCap = Math.min(minCap, cap);
      }
    }
    return Math.max(0, minCap);
  }, [bookingType, selectedSlot, durationHours, daySlots, pricingConfig.maxCapacity]);

  // Available slots array
  const slotList = useMemo(() => {
    const list: { key: string; label: string; info: SlotInfo }[] = [];
    const openH = pricingConfig.openHour || 9;
    const closeH = pricingConfig.closeHour || 23;
    const pubEndH = pricingConfig.publicEndHour || 16;

    const startH = openH;
    const endH = bookingType === "PUBLIC" ? pubEndH : closeH;

    for (let h = startH; h < endH; h++) {
      const key = `${String(h).padStart(2, "0")}:00`;
      const endKey = `${String(h + 1).padStart(2, "0")}:00`;
      const label = `${format12Hour(key)} – ${format12Hour(endKey)}`;
      const info = daySlots[key] || { slot: key, status: "AVAILABLE" };
      list.push({ key, label, info });
    }
    return list;
  }, [bookingType, pricingConfig, daySlots]);

  // Auto-select first future available slot if currently selected slot is invalid or past
  useEffect(() => {
    if (slotList.length > 0) {
      const currentIstHr = getPoolHour();
      const isFutureSlot = (key: string) =>
        selectedDate > todayStr || parseInt(key.split(":")[0], 10) > currentIstHr;

      const currentSelectedData = daySlots[selectedSlot];
      const isCurrentValid =
        slotList.some((s) => s.key === selectedSlot) &&
        isFutureSlot(selectedSlot) &&
        (!currentSelectedData || currentSelectedData.status === "AVAILABLE");

      if (!isCurrentValid) {
        const firstAvailable = slotList.find(
          (s) => s.info.status === "AVAILABLE" && isFutureSlot(s.key)
        );
        if (firstAvailable) {
          setSelectedSlot(firstAvailable.key);
        }
      }
    }
  }, [slotList, daySlots, selectedSlot, selectedDate, todayStr]);

  const canOverrideAdvance =
    hasPermission(userRole, userPermissionsJson, PERMISSIONS.BOOKINGS_EDIT) ||
    hasPermission(userRole, userPermissionsJson, PERMISSIONS.PAYMENTS_CREATE);
  const minimumRequiredAdvance = Math.min(pricing.totalPrice, pricing.suggestedAdvance);
  const isBelowMinimumAdvance =
    configLoaded && advanceAmount < Math.max(0, minimumRequiredAdvance - 0.01);

  // Close place dropdown on outside click
  useEffect(() => {
    if (!showPlaceDropdown) return;
    const handleOutside = (e: MouseEvent) => {
      if (placeDropdownRef.current && !placeDropdownRef.current.contains(e.target as Node)) {
        setShowPlaceDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [showPlaceDropdown]);

  // Returning customer auto-fill when staff enters a complete 10-digit mobile
  useEffect(() => {
    if (!isOpen) return;
    const norm = normalizeIndianPhone10(customerPhone);
    if (!norm) {
      setMatchedCustomer(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/admin/customers?search=${encodeURIComponent(norm)}&limit=5`
        );
        if (!res.ok || cancelled) return;
        const json = await res.json();
        const list = Array.isArray(json?.customers) ? json.customers : [];
        const exact = list.find((c: any) => c.phone === norm) || (list.length === 1 ? list[0] : null);
        if (!exact || cancelled) {
          setMatchedCustomer(null);
          return;
        }
        setMatchedCustomer({ name: exact.name, place: exact.place || null });
        if (exact.name) {
          setCustomerName((prev) => (prev.trim() ? prev : exact.name));
        }
        if (exact.place) {
          setCustomerPlace((prev) => (prev.trim() ? prev : exact.place));
        }
      } catch {
        // Ignore lookup error cleanly
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [customerPhone, isOpen]);

  const quickPlaceChips = useMemo(() => {
    const merged: string[] = [];
    const seen = new Set<string>();
    for (const p of [...recentPlaces, ...DEFAULT_STAFF_QUICK_PLACES]) {
      const clean = p.trim();
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) continue;
      seen.add(key);
      merged.push(clean);
      if (merged.length >= 8) break;
    }
    return merged;
  }, [recentPlaces]);

  const filteredPlaceSuggestions = useMemo(() => {
    const q = customerPlace.trim().toLowerCase();
    const recentItems = recentPlaces.map((name) => ({ name, label: "Recent" }));
    const seen = new Set<string>();
    const combined = [...recentItems, ...localPlaceDirectory].filter((item) => {
      const key = item.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (!q) return combined.slice(0, 10);
    const startsWith = combined.filter((item) => item.name.toLowerCase().startsWith(q));
    const contains = combined.filter(
      (item) => !item.name.toLowerCase().startsWith(q) && item.name.toLowerCase().includes(q)
    );
    return [...startsWith, ...contains].slice(0, 10);
  }, [customerPlace, recentPlaces, localPlaceDirectory]);

  const selectQuickPlace = (placeName: string) => {
    setCustomerPlace(placeName);
    setShowPlaceDropdown(false);
    setHighlightedPlaceIdx(0);
  };

  if (!isOpen) return null;

  // Handle Form Submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!configLoaded || configError) {
      setErrorMsg(configError || "Pool pricing is still loading. Please wait or retry.");
      return;
    }

    const curIstHr = getPoolHour();
    const selStartHr = parseInt(selectedSlot.split(":")[0], 10);
    if (selectedDate < todayStr || (selectedDate === todayStr && selStartHr <= curIstHr)) {
      setErrorMsg("Cannot create a booking for a past date or slot that has already started.");
      return;
    }

    // Validations
    if (!customerName.trim()) {
      setErrorMsg("Please enter customer name.");
      return;
    }
    const cleanPhone = customerPhone.replace(/\D/g, "");
    if (cleanPhone.length < 10) {
      setErrorMsg("Please enter a valid 10-digit mobile number.");
      return;
    }
    const cleanPlace = customerPlace.trim();
    if (cleanPlace.length < 2) {
      setErrorMsg("Please enter customer place / town.");
      return;
    }
    if (slotConflict) {
      setErrorMsg(
        slotConflict.reason ||
          `Cannot book ${durationHours} hours: Slot ${slotConflict.label} is already ${slotConflict.status}.`
      );
      return;
    }
    if (guestCount > maxGuestsForSelection) {
      setErrorMsg(
        bookingType === "PUBLIC"
          ? `Only ${maxGuestsForSelection} spot(s) remain across the selected hours. Reduce guest count or pick another slot.`
          : `Family sessions support up to ${maxGuestsForSelection} guests max.`
      );
      return;
    }
    if (advanceAmount < 0 || advanceAmount > pricing.totalPrice + 0.01) {
      setErrorMsg(`Initial payment must be between ₹0 and ₹${pricing.totalPrice}.`);
      return;
    }
    if (isBelowMinimumAdvance) {
      if (!canOverrideAdvance) {
        setErrorMsg(
          `Minimum advance of ₹${minimumRequiredAdvance} is required. You lack override permission for Pay-later/lower advance.`
        );
        return;
      }
      if (overrideAdvanceReason.trim().length < 3) {
        setErrorMsg("Please provide a brief reason (min 3 characters) for Pay-later / reduced advance override.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload = {
        bookingType,
        date: selectedDate,
        startTime: selectedSlot,
        endTime: calculatedEndTime,
        guestCount: Number(guestCount),
        customerName: customerName.trim(),
        customerPhone: cleanPhone,
        customerPlace: cleanPlace,
        notes: staffNotes.trim() || undefined,
        isStaffCreated: true,
        paymentMethod,
        initialAmount: Number(advanceAmount),
        overrideAdvanceReason: isBelowMinimumAdvance ? overrideAdvanceReason.trim() : undefined,
      };

      const res = await fetch("/api/bookings/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to confirm staff booking.");
      }

      try {
        const nextRecent = [
          cleanPlace,
          ...recentPlaces.filter((p) => p.toLowerCase() !== cleanPlace.toLowerCase()),
        ].slice(0, 5);
        setRecentPlaces(nextRecent);
        localStorage.setItem("mak_staff_recent_places", JSON.stringify(nextRecent));
      } catch {
        // Ignore storage failures
      }

      setSuccessBooking(data.booking || { id: data.bookingId, ...payload });
      onSuccess(data.booking || data);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to create booking.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyWhatsApp = () => {
    if (!successBooking) return;
    const msg = `*${pricingConfig.poolName.toUpperCase()} — BOOKING CONFIRMATION*\n\n` +
      `Booking ID: *${successBooking.id}*\n` +
      `Name: ${customerName}\n` +
      `Date: ${selectedDate}\n` +
      `Time: ${format12Hour(selectedSlot)} - ${format12Hour(calculatedEndTime)} (${durationHours} Hr)\n` +
      `Guests: ${guestCount} Person(s)\n` +
      `Type: ${bookingType === "FAMILY" ? "Family (Exclusive Session)" : "Public Swimming"}\n` +
      `Total: ₹${pricing.totalPrice}\n` +
      `Paid: ₹${advanceAmount} (${paymentMethod})\n` +
      `Balance Due: ₹${Math.max(0, pricing.totalPrice - advanceAmount)}\n\n` +
      `Location: ${pricingConfig.address}\n` +
      `Thank you for booking with us!`;

    navigator.clipboard?.writeText?.(msg);
    setCopiedWhatsApp(true);
    setTimeout(() => setCopiedWhatsApp(false), 3000);
  };

  const handleDirectWhatsApp = () => {
    if (!customerPhone || !successBooking) return;
    const cleanPhone = customerPhone.replace(/\D/g, "").slice(-10);
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const passUrl = `${origin}/booking-status?ref=${successBooking.id}&phone=${cleanPhone}`;
    const msg =
      `*${pricingConfig.poolName.toUpperCase()} - BOOKING CONFIRMED*\n\n` +
      `Hello *${customerName}*, your pool reservation is locked!\n\n` +
      `Pass ID: ${successBooking.id}\n` +
      `Date: ${selectedDate}\n` +
      `Time Slot: ${format12Hour(selectedSlot)} - ${format12Hour(calculatedEndTime)}\n` +
      `Guests: ${guestCount} Person(s)\n` +
      `Type: ${bookingType === "FAMILY" ? "Family (Exclusive Session)" : "Public Swimming"}\n\n` +
      `Total: ₹${pricing.totalPrice}\n` +
      `Paid: ₹${advanceAmount} (${paymentMethod})\n` +
      (pricing.totalPrice - advanceAmount > 0 ? `Balance Due: ₹${pricing.totalPrice - advanceAmount}\n\n` : `Status: Fully Paid\n\n`) +
      `Digital Pass:\n${passUrl}\n\n` +
      `${pricingConfig.address} | ${pricingConfig.phone}`;
    window.open(`https://wa.me/91${cleanPhone}?text=${encodeURIComponent(msg)}`, "_blank");
  };

  const handleDirectSms = async () => {
    if (!successBooking) return;
    setSmsSending(true);
    try {
      await fetch("/api/bookings/send-confirmation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: successBooking.id, channel: "SMS" }),
      });
      setSmsSent(true);
    } catch {
      // Ignore
    } finally {
      setSmsSending(false);
    }
  };

  const handleResetAndClose = () => {
    setSuccessBooking(null);
    setErrorMsg(null);
    setSmsSent(false);
    setSmsSending(false);
    setCustomerName("");
    setCustomerPhone("");
    setCustomerPlace("");
    setStaffNotes("");
    setPaymentMode("MIN");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in overflow-y-auto">
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto">
        {/* Success View */}
        {successBooking ? (
          <div className="p-6 sm:p-8 space-y-6 text-center">
            <div className="w-16 h-16 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle2 className="w-9 h-9 stroke-[2]" />
            </div>

            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 uppercase tracking-wide">
                <ShieldCheck className="w-3.5 h-3.5" />
                Slot Locked & Confirmed
              </span>
              <h2 className="text-base font-bold text-slate-900 tracking-tight">
                Staff Booking Created!
              </h2>
              <p className="text-xs text-slate-500 font-medium">
                Reference ID: <span className="font-bold text-blue-600 tabular-nums">{successBooking.id}</span>
              </p>
            </div>

            {/* Receipt Summary Card */}
            <div id="booking-receipt" className="bg-slate-50 rounded-2xl p-4 sm:p-5 text-left border border-slate-200/80 space-y-3 text-xs">
              <div className="pb-2 border-b border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-900">M.A.K Indoor Pool — Booking Receipt</span>
                <span className="tabular-nums font-bold text-[#1D68BD]">{successBooking.id}</span>
              </div>
              <div className="grid grid-cols-2 gap-3 pb-3 border-b border-slate-200">
                <div>
                  <span className="text-slate-400 font-bold block text-xs">Customer</span>
                  <span className="font-bold text-slate-900">{customerName}</span>
                  <span className="text-slate-500 block text-xs">{customerPhone}</span>
                </div>
                <div className="text-right">
                  <span className="text-slate-400 font-bold block text-xs">Session Date</span>
                  <span className="font-bold text-slate-900">{selectedDate}</span>
                  <span className="text-purple-700 font-bold block text-xs">
                    {bookingType === "FAMILY" ? "Family (Exclusive)" : "Public"}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 py-1">
                <div>
                  <span className="text-slate-400 font-bold block text-xs">Time Slot</span>
                  <span className="font-bold text-slate-800">
                    {format12Hour(selectedSlot)} – {format12Hour(calculatedEndTime)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold block text-xs">Duration</span>
                  <span className="font-bold text-slate-800">{durationHours} Hour(s)</span>
                </div>
                <div className="text-right">
                  <span className="text-slate-400 font-bold block text-xs">Guests</span>
                  <span className="font-bold text-slate-800">{guestCount} Swimmers</span>
                </div>
              </div>

              <div className="bg-white rounded-xl p-3 border border-slate-200/80 flex items-center justify-between">
                <div>
                  <span className="text-xs text-slate-400 font-bold block">Total Amount</span>
                  <span className="text-sm font-bold text-slate-900">₹{pricing.totalPrice}</span>
                </div>
                <div className="text-center">
                  <span className="text-xs text-emerald-600 font-bold block">Paid ({paymentMethod})</span>
                  <span className="text-sm font-bold text-emerald-700">₹{advanceAmount}</span>
                </div>
                <div className="text-right">
                  <span className="text-xs text-rose-500 font-bold block">Balance Due</span>
                  <span className="text-sm font-bold text-rose-600">
                    ₹{Math.max(0, pricing.totalPrice - advanceAmount)}
                  </span>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={handleDirectWhatsApp}
                className="px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-semibold text-xs shadow-md shadow-emerald-700/20 transition flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" />
                <span>WhatsApp to Customer</span>
              </button>

              <button
                type="button"
                onClick={handleDirectSms}
                disabled={smsSending || smsSent}
                className="px-4 py-2.5 rounded-2xl bg-sky-600 hover:bg-sky-700 active:scale-95 text-white font-semibold text-xs shadow-md shadow-blue-700/20 transition flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Send className="w-4 h-4" />
                <span>{smsSent ? "SMS Sent!" : smsSending ? "Sending..." : "Send SMS"}</span>
              </button>

              <button
                type="button"
                onClick={handleCopyWhatsApp}
                className="px-3.5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700 font-semibold text-xs transition flex items-center justify-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedWhatsApp ? "Copied!" : "Copy"}</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="px-3.5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700 font-semibold text-xs transition flex items-center justify-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>

              <button
                type="button"
                onClick={() => setThermalSlip({
                  title: "STAFF BOOKING SLIP",
                  referenceId: successBooking.id,
                  customerName,
                  customerPhone,
                  sessionType: bookingType === "FAMILY" ? "EXCLUSIVE FAMILY" : "PUBLIC",
                  dateStr: selectedDate,
                  timeWindow: `${format12Hour(selectedSlot)} - ${format12Hour(calculatedEndTime)}`,
                  guests: guestCount,
                  lineItems: [{ label: `${bookingType} (${durationHours}h, ${guestCount}p)`, amount: pricing.totalPrice }],
                  totalAmount: pricing.totalPrice,
                  paidAmount: advanceAmount,
                  balanceAmount: Math.max(0, pricing.totalPrice - advanceAmount),
                  paymentMethod,
                })}
                className="px-3.5 py-2.5 rounded-2xl bg-sky-50 hover:bg-sky-100 border border-sky-200 active:scale-95 text-[#1D68BD] font-semibold text-xs transition flex items-center justify-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>80mm Slip</span>
              </button>

              <button
                type="button"
                onClick={handleResetAndClose}
                className="px-5 py-2.5 rounded-2xl bg-[#0F172A] hover:bg-slate-800 active:scale-95 text-white font-semibold text-xs shadow-md transition"
              >
                Done
              </button>
            </div>
            <ThermalReceiptSlipModal slip={thermalSlip} onClose={() => setThermalSlip(null)} />
          </div>
        ) : (
          /* Normal Booking Creation Form */
          <div>
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-sky-50/40">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#1D68BD] text-white flex items-center justify-center shadow-sm">
                  <Calendar className="w-5 h-5 stroke-[1.75]" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 tracking-tight flex items-center gap-2">
                    <span>New Staff Booking</span>
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                      Front Desk
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Visual slot selection & live auto pricing
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="text-slate-400 hover:text-slate-700 p-1.5 rounded-xl hover:bg-slate-100 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 text-xs max-h-[80vh] overflow-y-auto">
              {configError && (
                <div className="p-3.5 bg-rose-50 text-rose-800 text-xs rounded-2xl border border-rose-200 font-semibold">
                  {configError}
                </div>
              )}
              {!configLoaded && !configError && (
                <div className="p-4 rounded-2xl bg-slate-100 animate-pulse text-xs text-slate-500 font-medium">
                  Loading live pool pricing &amp; operating hours...
                </div>
              )}
              {errorMsg && (
                <div className="p-3.5 bg-rose-50 text-rose-700 text-xs rounded-2xl flex items-start gap-2 border border-rose-200">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="font-bold">{errorMsg}</span>
                </div>
              )}

              {/* 1. Session Type Toggle */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  1. Select Booking Type
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setBookingType("FAMILY");
                      setGuestCount(10);
                    }}
                    className={`p-3 rounded-2xl text-left border transition flex items-center gap-3 ${
                      bookingType === "FAMILY"
                        ? "bg-purple-50 border-purple-500 ring-2 ring-purple-500/20 text-purple-950 font-bold shadow-sm"
                        : "bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700 font-bold"
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        bookingType === "FAMILY" ? "bg-purple-600 text-white" : "bg-white text-purple-600"
                      }`}
                    >
                      <Users className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-bold text-xs">Family (Exclusive)</div>
                      <div className="text-xs text-purple-700 font-medium">
                        {format12Hour(`${String(pricingConfig.openHour).padStart(2, "0")}:00`)} – {format12Hour(`${String(pricingConfig.closeHour).padStart(2, "0")}:00`)} • Exclusive
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setBookingType("PUBLIC");
                      setGuestCount(2);
                    }}
                    className={`p-3 rounded-2xl text-left border transition flex items-center gap-3 ${
                      bookingType === "PUBLIC"
                        ? "bg-sky-50 border-[#1D68BD] ring-2 ring-blue-500/20 text-sky-950 font-bold shadow-sm"
                        : "bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700 font-bold"
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        bookingType === "PUBLIC" ? "bg-[#1D68BD] text-white" : "bg-white text-[#1D68BD]"
                      }`}
                    >
                      <Waves className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-bold text-xs">Public Swimming</div>
                      <div className="text-xs text-sky-700 font-medium">
                        {format12Hour(`${String(pricingConfig.openHour).padStart(2, "0")}:00`)} – {format12Hour(`${String(pricingConfig.publicEndHour).padStart(2, "0")}:00`)} • General
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              {/* 2. Date Picker + Quick Chips */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-700">
                    2. Select Date
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedDate(todayStr)}
                      className={`px-2.5 py-1 rounded-xl text-xs font-bold transition ${
                        selectedDate === todayStr
                          ? "bg-[#1D68BD] text-white"
                          : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                      }`}
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedDate(tomorrowStr)}
                      className={`px-2.5 py-1 rounded-xl text-xs font-bold transition ${
                        selectedDate === tomorrowStr
                          ? "bg-[#1D68BD] text-white"
                          : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                      }`}
                    >
                      Tomorrow
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <input
                    type="date"
                    required
                    min={todayStr}
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200/80 rounded-2xl font-bold text-slate-800 text-xs focus:bg-white focus:ring-2 focus:ring-[#1D68BD]/20 transition"
                  />
                  <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                </div>
              </div>

              {/* 3. Visual Slot Selector */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-700">
                    3. Choose Available Time Slot
                  </label>
                  <button
                    type="button"
                    onClick={fetchAvailability}
                    disabled={loadingSlots}
                    className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingSlots ? "animate-spin" : ""}`} />
                    <span>Refresh Slots</span>
                  </button>
                </div>

                {loadingSlots ? (
                  <div className="p-6 text-center text-slate-400 font-bold bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin text-[#1D68BD]" />
                    <span>Checking live availability...</span>
                  </div>
                ) : slotList.length === 0 ? (
                  <div className="p-4 text-center text-slate-400 bg-slate-50 rounded-2xl border border-slate-100">
                    No slots scheduled for this session type.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[180px] overflow-y-auto p-1 bg-slate-50/60 rounded-2xl border border-slate-100">
                    {slotList.map(({ key, label, info }) => {
                      const isAvailable = info.status === "AVAILABLE";
                      const isSelected = selectedSlot === key;

                      return (
                        <button
                          key={key}
                          type="button"
                          disabled={!isAvailable}
                          onClick={() => setSelectedSlot(key)}
                          className={`p-2 rounded-xl text-left border transition relative flex flex-col justify-between ${
                            isSelected
                              ? "bg-[#1D68BD] text-white border-[#1D68BD] shadow-md shadow-blue-700/20 ring-2 ring-blue-500/30"
                              : isAvailable
                              ? "bg-white hover:bg-emerald-50/60 border-slate-200 text-slate-800"
                              : "bg-slate-100/70 border-slate-200 text-slate-400 cursor-not-allowed opacity-60"
                          }`}
                        >
                          <div className="font-bold text-xs leading-tight">
                            {format12Hour(key)}
                          </div>
                          <div className="flex items-center justify-between mt-1 text-xs font-bold">
                            <span
                              className={`px-1.5 py-0.5 rounded-md uppercase tracking-wider ${
                                isSelected
                                  ? "bg-white/20 text-white"
                                  : isAvailable
                                  ? "bg-emerald-100 text-emerald-800"
                                  : info.status === "BOOKED"
                                  ? "bg-purple-100 text-purple-800"
                                  : "bg-slate-200 text-slate-600"
                              }`}
                            >
                              {info.status === "AVAILABLE" ? "Open" : info.status}
                            </span>
                            {bookingType === "PUBLIC" && isAvailable && info.remainingCapacity !== undefined && (
                              <span className={isSelected ? "text-blue-100" : "text-slate-500"}>
                                {info.remainingCapacity} free
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Duration pills & Consecutive Conflict Warning */}
                <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-600 text-xs">Duration:</span>
                    {[1, 2, 3].map((dur) => {
                      const [sH] = (selectedSlot || "09:00").split(":").map(Number);
                      const exceedsCap = sH + dur > maxEndHour;
                      return (
                        <button
                          key={dur}
                          type="button"
                          disabled={exceedsCap}
                          onClick={() => setDurationHours(dur)}
                          className={`px-3 py-1.5 rounded-xl font-bold text-xs transition ${
                            exceedsCap
                              ? "bg-slate-100 text-slate-300 cursor-not-allowed"
                              : durationHours === dur
                              ? "bg-[#1D68BD] text-white shadow-sm"
                              : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                          }`}
                        >
                          {dur} {dur === 1 ? "Hour" : "Hours"}
                        </button>
                      );
                    })}
                  </div>

                  <div className="text-xs font-bold text-slate-700">
                    Reserved Slot:{" "}
                    <span className="text-blue-700">
                      {format12Hour(selectedSlot)} – {format12Hour(calculatedEndTime)}
                    </span>
                  </div>
                </div>

                {slotConflict && (
                  <div className="p-2.5 bg-amber-50 text-amber-800 text-xs rounded-xl flex items-center gap-2 border border-amber-200">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>
                      Next slot ({slotConflict.label}) is already <strong>{slotConflict.status}</strong>. Please choose 1 Hour or a different starting slot.
                    </span>
                  </div>
                )}
              </div>

              {/* 4. Guest Count & Live Calculated Amount */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                {/* Guests counter */}
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700">
                    Number of Guests
                  </label>
                  <div className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-2xl border border-slate-200/80">
                    <button
                      type="button"
                      onClick={() => setGuestCount(Math.max(1, guestCount - 1))}
                      className="w-8 h-8 rounded-xl bg-white hover:bg-slate-100 text-slate-700 font-bold shadow-sm flex items-center justify-center transition"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, maxGuestsForSelection)}
                      value={guestCount}
                      onChange={(e) => {
                        const parsed = parseInt(e.target.value, 10);
                        setGuestCount(
                          Number.isFinite(parsed)
                            ? Math.min(Math.max(1, maxGuestsForSelection), Math.max(1, parsed))
                            : 1
                        );
                      }}
                      className="w-full text-center font-bold text-sm bg-transparent border-0 focus:ring-0 text-slate-900"
                    />
                    <button
                      type="button"
                      disabled={guestCount >= maxGuestsForSelection}
                      onClick={() => setGuestCount(Math.min(maxGuestsForSelection, guestCount + 1))}
                      className="w-8 h-8 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 font-bold shadow-sm flex items-center justify-center transition"
                    >
                      +
                    </button>
                  </div>
                  <span className="text-xs text-slate-400 font-medium block">
                    {bookingType === "FAMILY"
                      ? `Includes up to ${pricingConfig.familyBaseGuests} swimmers (extra ₹${pricingConfig.familyExtraRate}/hr each)`
                      : `Standard ₹${pricingConfig.defaultPublicRate}/person/hr`}
                  </span>
                </div>

                {/* Auto Pricing Card */}
                <div className="bg-blue-50/70 border border-blue-100 rounded-2xl p-3 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-blue-900">Total Calculated Amount</span>
                    <span className="text-base font-bold text-blue-900 tabular-nums">
                      ₹{pricing.totalPrice}
                    </span>
                  </div>
                  <div className="text-xs text-blue-700 font-medium mt-0.5">
                    {bookingType === "FAMILY"
                      ? `${durationHours}h base: ₹${pricing.basePrice}${pricing.extraGuestsPrice > 0 ? ` + extra guests ₹${pricing.extraGuestsPrice}` : ""}`
                      : `${guestCount} swimmers × ${durationHours}h × ₹${pricingConfig.defaultPublicRate}`}
                  </div>
                  <div className="mt-2 pt-2 border-t border-blue-200/60 flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-600">Balance on Arrival:</span>
                    <span className="font-bold text-rose-600">
                      ₹{Math.max(0, pricing.totalPrice - advanceAmount)}
                    </span>
                  </div>
                </div>
              </div>

              {/* 5. Payment Collection & Method */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">
                      Initial Advance / Amount Paid
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMode("FULL");
                        setAdvanceAmount(pricing.totalPrice);
                      }}
                      className={`text-xs font-bold hover:underline ${
                        paymentMode === "FULL" || advanceAmount === pricing.totalPrice
                          ? "text-emerald-700"
                          : "text-blue-700"
                      }`}
                    >
                      Pay Full (₹{pricing.totalPrice})
                    </button>
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 font-bold text-slate-400">₹</span>
                    <input
                      type="number"
                      min={0}
                      value={advanceAmount}
                      max={pricing.totalPrice}
                      onChange={(e) => {
                        setPaymentMode("CUSTOM");
                        const parsed = parseFloat(e.target.value);
                        setAdvanceAmount(
                          Number.isFinite(parsed)
                            ? Math.min(pricing.totalPrice, Math.max(0, parsed))
                            : 0
                        );
                      }}
                      className="w-full pl-7 pr-3 py-2 bg-slate-50 border border-slate-200/80 rounded-2xl font-bold text-xs text-slate-800"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMode("MIN");
                        setOverrideAdvanceReason("");
                        setAdvanceAmount(Math.min(pricing.totalPrice, pricing.suggestedAdvance));
                      }}
                      className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700"
                    >
                      Min Advance (₹{pricing.suggestedAdvance})
                    </button>
                    {canOverrideAdvance && (
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMode("CUSTOM");
                          setAdvanceAmount(0);
                        }}
                        className="px-2 py-0.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-xs font-bold text-amber-800 border border-amber-200"
                      >
                        ₹0 (Pay Later)
                      </button>
                    )}
                  </div>
                  {isBelowMinimumAdvance && (
                    <div className="mt-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
                      <label className="block text-[11px] font-bold text-amber-900">
                        Pay-Later / Advance Override Reason *
                      </label>
                      <input
                        type="text"
                        required
                        minLength={3}
                        placeholder="e.g. Regular customer arriving in 30 mins / owner approval"
                        value={overrideAdvanceReason}
                        onChange={(e) => setOverrideAdvanceReason(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-medium text-slate-900"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Payment Method
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod("CASH")}
                      className={`py-2 px-3 rounded-2xl border font-bold text-xs flex items-center justify-center gap-1.5 transition ${
                        paymentMethod === "CASH"
                          ? "bg-emerald-50 border-emerald-500 text-emerald-800 ring-2 ring-emerald-500/20"
                          : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      <Banknote className="w-4 h-4" />
                      <span>Cash</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod("UPI")}
                      className={`py-2 px-3 rounded-2xl border font-bold text-xs flex items-center justify-center gap-1.5 transition ${
                        paymentMethod === "UPI"
                          ? "bg-blue-50 border-[#1D68BD] text-blue-800 ring-2 ring-blue-500/20"
                          : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>UPI</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* 6. Customer Details */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <span className="block text-xs font-bold text-slate-700">
                  Customer Information
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="relative">
                    <input
                      type="text"
                      required
                      placeholder="Customer name *"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs font-bold text-slate-800 focus:bg-white focus:ring-2 focus:ring-[#1D68BD]/20 transition"
                    />
                    <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                  </div>

                  <div className="relative">
                    <input
                      type="tel"
                      required
                      inputMode="numeric"
                      maxLength={12}
                      placeholder="10-digit mobile number *"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(sanitizeIndianPhoneInput(e.target.value))}
                      className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs font-bold text-slate-800 focus:bg-white focus:ring-2 focus:ring-[#1D68BD]/20 transition tabular-nums"
                    />
                    <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                  </div>

                  <div ref={placeDropdownRef} className="relative">
                    <input
                      type="text"
                      required
                      minLength={2}
                      placeholder="Place or town *"
                      value={customerPlace}
                      onFocus={() => {
                        setShowPlaceDropdown(true);
                        setHighlightedPlaceIdx(0);
                      }}
                      onChange={(e) => {
                        setCustomerPlace(e.target.value);
                        setShowPlaceDropdown(true);
                        setHighlightedPlaceIdx(0);
                      }}
                      onKeyDown={(e) => {
                        if (!showPlaceDropdown || filteredPlaceSuggestions.length === 0) return;
                        if (e.key === "ArrowDown") {
                          e.preventDefault();
                          setHighlightedPlaceIdx((i) =>
                            Math.min(filteredPlaceSuggestions.length - 1, i + 1)
                          );
                        } else if (e.key === "ArrowUp") {
                          e.preventDefault();
                          setHighlightedPlaceIdx((i) => Math.max(0, i - 1));
                        } else if (e.key === "Enter") {
                          const picked = filteredPlaceSuggestions[highlightedPlaceIdx];
                          if (picked) {
                            e.preventDefault();
                            selectQuickPlace(picked.name);
                          }
                        } else if (e.key === "Escape") {
                          setShowPlaceDropdown(false);
                        }
                      }}
                      className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs font-bold text-slate-800 focus:bg-white focus:ring-2 focus:ring-[#1D68BD]/20 transition"
                    />
                    <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />

                    {showPlaceDropdown && filteredPlaceSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 bottom-full mb-1 z-30 max-h-48 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg divide-y divide-slate-100">
                        {filteredPlaceSuggestions.map((opt, idx) => (
                          <button
                            key={opt.name}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              selectQuickPlace(opt.name);
                            }}
                            className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition ${
                              idx === highlightedPlaceIdx
                                ? "bg-sky-50 text-[#1D68BD]"
                                : "hover:bg-slate-50 text-slate-800"
                            }`}
                          >
                            <span className="font-bold truncate">{opt.name}</span>
                            <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                              {opt.label}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Returning customer pill + 1-tap quick place chips */}
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {matchedCustomer && (
                    <button
                      type="button"
                      onClick={() => {
                        if (matchedCustomer.name) setCustomerName(matchedCustomer.name);
                        if (matchedCustomer.place) setCustomerPlace(matchedCustomer.place);
                      }}
                      className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold hover:bg-emerald-100 transition"
                    >
                      Returning: {matchedCustomer.name}
                      {matchedCustomer.place ? ` · ${matchedCustomer.place}` : ""}
                    </button>
                  )}
                  <span className="text-[11px] font-semibold text-slate-400">Quick place:</span>
                  {quickPlaceChips.map((placeChip) => {
                    const active =
                      customerPlace.trim().toLowerCase() === placeChip.toLowerCase();
                    return (
                      <button
                        key={placeChip}
                        type="button"
                        onClick={() => selectQuickPlace(placeChip)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition ${
                          active
                            ? "bg-[#1D68BD] text-white"
                            : "bg-slate-100 hover:bg-sky-50 hover:text-[#1D68BD] text-slate-700"
                        }`}
                      >
                        {placeChip}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="text"
                  placeholder="Staff Notes (Optional: e.g. Birthday pool party, VIP)"
                  value={staffNotes}
                  onChange={(e) => setStaffNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs font-medium text-slate-700"
                />
              </div>

              {/* Submit Buttons */}
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!configLoaded || !!configError || submitting || !!slotConflict || maxGuestsForSelection < 1}
                  className="px-6 py-2.5 rounded-2xl bg-[#1D68BD] hover:bg-[#155299] active:scale-95 text-white font-bold shadow-md shadow-blue-700/20 transition flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Confirming & Locking...</span>
                    </>
                  ) : (
                    <>
                      <span>Confirm & Lock Slot</span>
                      <ChevronRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
