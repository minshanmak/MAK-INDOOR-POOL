"use client";

import React, { useState, useEffect, useRef, Suspense, useMemo } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";

const BookingPassCard = dynamic(() => import("@/components/BookingPassCard"), {
  ssr: false,
  loading: () => (
    <div className="p-6 text-center text-xs text-slate-400">Loading entry pass...</div>
  ),
});
import Link from "next/link";
import { sanitizeIndianPhoneInput } from "@/lib/phone";
import PhoneEmailButton, {
  PHONE_EMAIL_CLIENT_ID,
  openPhoneEmailPopup,
} from "@/components/PhoneEmailButton";
import {
  Calendar,
  Clock,
  Users,
  CheckCircle2,
  AlertCircle,
  CreditCard,
  ChevronDown,
  ChevronLeft,
  Lock,
  ArrowRight,
  ShieldCheck,
  MapPin,
  LocateFixed,
  Phone,
  User,
  Mail,
  Smartphone,
  Timer,
  Check,
  Sun,
  Moon,
  X,
  RefreshCw,
} from "lucide-react";
import { getPoolDate, getPoolHour } from "@/lib/timezone";
import { calculateBookingPrice } from "@/lib/pricing";
import {
  DEFAULT_FACILITY_BRANDING,
  isValidContactEmail,
  toWhatsAppHref,
} from "@/lib/settings-validation";
import {
  extractPlaceFromBigDataCloud,
  extractPlaceOptionsFromBigDataCloud,
  extractPlaceOptionsFromPhoton,
  formatDistanceLabel,
  getLocalPoolSuggestions,
  mergePlaceOptions,
  PlaceSuggestion,
  searchLocalPoolSuggestions,
} from "@/lib/reverse-geocode";

function BookingContent() {
  const searchParams = useSearchParams();
  const paramType = searchParams.get("type")?.toUpperCase();
  const initialType: "PUBLIC" | "FAMILY" = paramType === "PUBLIC" ? "PUBLIC" : "FAMILY";
  const paramGuests = parseInt(searchParams.get("guests") || "", 10);
  const paramHours = parseInt(searchParams.get("hours") || "", 10);

  // Streamlined 3-Step Wizard:
  // Step 1: Session & Slot (Type, Date, Time Slot, Duration & Guests, Price)
  // Step 2: Guest Details & Order Summary (Name, Phone, Place, Notes)
  // Step 3: Slot Hold & Checkout (15-min hold, UPI/Card/NetBanking, Instant Pass)
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [hasScrolledStep1, setHasScrolledStep1] = useState(false);
  const step1BottomRef = useRef<HTMLDivElement | null>(null);

  const [bookingType, setBookingType] = useState<"PUBLIC" | "FAMILY">(initialType);
  const [date, setDate] = useState<string>("");
  const [startTime, setStartTime] = useState<string>(initialType === "FAMILY" ? "16:00" : "10:00");
  const [durationHours, setDurationHours] = useState<number>(
    Number.isInteger(paramHours) && paramHours >= 1 && paramHours <= 4 ? paramHours : 1
  );
  const [guestCount, setGuestCount] = useState<number>(
    Number.isInteger(paramGuests) && paramGuests >= 1
      ? paramGuests
      : initialType === "FAMILY"
        ? 12
        : 2
  );
  const hasExplicitGuestsParam = Number.isInteger(paramGuests) && paramGuests >= 1;
  const prevTypeRef = useRef<"PUBLIC" | "FAMILY">(initialType);

  // Time Slot Filter (All vs Day vs Evening)
  const [slotFilter, setSlotFilter] = useState<"ALL" | "DAY" | "EVENING">("ALL");

  // Customer Contact Info
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPlace, setCustomerPlace] = useState("");
  const [locatingPlace, setLocatingPlace] = useState(false);
  const [placeOptions, setPlaceOptions] = useState<PlaceSuggestion[]>([]);
  const [locationAccuracyM, setLocationAccuracyM] = useState<number | null>(null);
  const [showPlaceDropdown, setShowPlaceDropdown] = useState(false);
  const placeWrapperRef = useRef<HTMLDivElement | null>(null);
  const [notes, setNotes] = useState("");

  // Payment Method & Family Option choice
  const [selectedPayMethod, setSelectedPayMethod] = useState<"UPI" | "CARD" | "NETBANKING">("UPI");
  const [paymentOption, setPaymentOption] = useState<"ADVANCE" | "FULL">("ADVANCE");
  const [simulatedOrder, setSimulatedOrder] = useState<{
    orderId: string;
    amount: number;
    keyId?: string;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    phone?: string;
    place?: string;
  }>({});

  useEffect(() => {
    if (!showPlaceDropdown) return;
    const onPointerDown = (e: MouseEvent) => {
      if (placeWrapperRef.current && !placeWrapperRef.current.contains(e.target as Node)) {
        setShowPlaceDropdown(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [showPlaceDropdown]);

  const handleUseCurrentLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setFieldErrors((prev) => ({
        ...prev,
        place: "Location access is not supported by this browser. Please enter your town manually.",
      }));
      return;
    }

    setLocatingPlace(true);
    setFieldErrors((prev) => ({ ...prev, place: undefined }));

    const processPosition = async (position: GeolocationPosition) => {
      try {
        const { latitude, longitude, accuracy } = position.coords;
        setLocationAccuracyM(
          typeof accuracy === "number" && Number.isFinite(accuracy) ? Math.round(accuracy) : null
        );
        let detectedPlace = "";
        let detectedOptions: PlaceSuggestion[] = [];
        let apiError = "";

        try {
          const res = await fetch(
            `/api/reverse-geocode?lat=${encodeURIComponent(String(latitude))}&lon=${encodeURIComponent(
              String(longitude)
            )}`
          );
          const data = await res.json().catch(() => ({}));
          if (res.ok && data.place) {
            detectedPlace = String(data.place).trim();
            if (Array.isArray(data.options)) {
              detectedOptions = data.options.filter(
                (opt: any): opt is PlaceSuggestion =>
                  Boolean(opt && typeof opt.name === "string" && opt.name.trim())
              );
            }
          } else if (data?.error) {
            apiError = String(data.error);
          }
        } catch {
          // Fall through to client-side fallback below
        }

        if (!detectedPlace || detectedOptions.length < 3) {
          const [photonRes, bdcRes] = await Promise.allSettled([
            fetch(
              `https://photon.komoot.io/reverse?lat=${encodeURIComponent(
                String(latitude)
              )}&lon=${encodeURIComponent(String(longitude))}&limit=6&lang=en`
            ).then((r) => (r.ok ? r.json() : null)),
            fetch(
              `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
                String(latitude)
              )}&longitude=${encodeURIComponent(String(longitude))}&localityLanguage=en`
            ).then((r) => (r.ok ? r.json() : null)),
          ]);

          const photonOptions =
            photonRes.status === "fulfilled"
              ? extractPlaceOptionsFromPhoton(photonRes.value, latitude, longitude)
              : [];
          const bdcJson = bdcRes.status === "fulfilled" ? bdcRes.value : null;
          const bdcOptions = extractPlaceOptionsFromBigDataCloud(bdcJson);
          const localOptions = getLocalPoolSuggestions(latitude, longitude);

          detectedOptions = mergePlaceOptions(
            detectedOptions,
            localOptions,
            photonOptions,
            bdcOptions
          ).slice(0, 22);

          if (!detectedPlace) {
            detectedPlace =
              detectedOptions[0]?.name || extractPlaceFromBigDataCloud(bdcJson) || "";
          }
        }

        if (!detectedPlace) {
          setFieldErrors((prev) => ({
            ...prev,
            place: apiError || "Could not detect your town. Please enter it manually.",
          }));
          return;
        }

        const finalOptions =
          detectedOptions.length > 0
            ? detectedOptions
            : [{ name: detectedPlace, label: "Detected Place" }];
        setPlaceOptions(finalOptions);
        // Only auto-fill the text box when GPS lock is reasonably close (<= 2.5 km);
        // on coarse laptop/tower Wi-Fi IP locations, show suggestions without overwriting with a distant guess.
        const isCoarseLocation =
          typeof accuracy === "number" && Number.isFinite(accuracy) && accuracy > 2500;
        if (!isCoarseLocation || !customerPlace.trim()) {
          if (!isCoarseLocation) {
            setCustomerPlace(detectedPlace);
          }
        }
        setShowPlaceDropdown(true);
        setFieldErrors((prev) => ({ ...prev, place: undefined }));
        if (error) setError(null);
      } catch {
        setFieldErrors((prev) => ({
          ...prev,
          place: "Could not look up your location. Please enter your town manually.",
        }));
      } finally {
        setLocatingPlace(false);
      }
    };

    const handleGeoError = (geoErr: GeolocationPositionError) => {
      let message = "Could not access your location. Please enter your town manually.";
      if (geoErr.code === 1) {
        message =
          typeof window !== "undefined" && !window.isSecureContext
            ? "Location requires HTTPS on mobile browsers. Please enter your town manually."
            : "Location permission was denied. Please allow access or enter your town manually.";
      } else if (geoErr.code === 3) {
        message = "Location request timed out. Please try again or enter your town manually.";
      }
      setFieldErrors((prev) => ({ ...prev, place: message }));
      setLocatingPlace(false);
    };

    // Sample high-accuracy GPS briefly via watchPosition so mobile phones upgrade from coarse cell lock to satellite GPS (<= 35m)
    let bestPosition: GeolocationPosition | null = null;
    let settled = false;
    let watchId: number | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;

    const finalizeWatch = () => {
      if (settled) return;
      settled = true;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      if (settleTimer !== null) clearTimeout(settleTimer);
      if (bestPosition) {
        void processPosition(bestPosition);
      }
    };

    watchId = navigator.geolocation.watchPosition(
      (position) => {
        if (!bestPosition || position.coords.accuracy < bestPosition.coords.accuracy) {
          bestPosition = position;
        }
        if (position.coords.accuracy <= 35) {
          finalizeWatch();
        }
      },
      (geoErr) => {
        if (bestPosition) {
          finalizeWatch();
          return;
        }
        settled = true;
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        if (settleTimer !== null) clearTimeout(settleTimer);
        if (geoErr.code === 3 || geoErr.code === 2) {
          navigator.geolocation.getCurrentPosition(processPosition, handleGeoError, {
            enableHighAccuracy: false,
            timeout: 8000,
            maximumAge: 60000,
          });
          return;
        }
        handleGeoError(geoErr);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );

    settleTimer = setTimeout(() => {
      if (bestPosition) {
        finalizeWatch();
      } else if (!settled) {
        settled = true;
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        navigator.geolocation.getCurrentPosition(processPosition, handleGeoError, {
          enableHighAccuracy: false,
          timeout: 8000,
          maximumAge: 60000,
        });
      }
    }, 3500);
  };

  // Mobile OTP Verification State
  const [isPhoneVerified, setIsPhoneVerified] = useState(false);
  const [verifiedPhone, setVerifiedPhone] = useState("");
  const [otpProofToken, setOtpProofToken] = useState<string | null>(null);
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [proceedAfterOtp, setProceedAfterOtp] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpTimer, setOtpTimer] = useState(0);
  const [debugOtp, setDebugOtp] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const proceedAfterOtpRef = useRef(false);
  const usePhoneEmail = Boolean(PHONE_EMAIL_CLIENT_ID);

  // Timer countdown for resending OTP
  useEffect(() => {
    let interval: any = null;
    if (otpTimer > 0) {
      interval = setInterval(() => {
        setOtpTimer((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [otpTimer]);

  // Server-Authoritative State
  const [availResult, setAvailResult] = useState<any>(null);
  const [daySlots, setDaySlots] = useState<Record<string, { status: string; reason?: string; remainingCapacity?: number }>>({});
  const [holdToken, setHoldToken] = useState<string | null>(null);
  const [holdExpiresAt, setHoldExpiresAt] = useState<Date | null>(null);
  const [holdTtlMinutes, setHoldTtlMinutes] = useState<number>(15);
  const [maxCapacity, setMaxCapacity] = useState<number>(25);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [poolConfig, setPoolConfig] = useState({
    openHour: 9,
    closeHour: 23,
    publicEndHour: 16,
    defaultPublicRate: 0,
    defaultFamilyBaseRate: 0,
    familyBaseGuests: 12,
    familyExtraRate: 0,
    familyAdvanceAmount: 0,
    maintenanceMode: false,
    maintenanceMessage: null as string | null,
    cancellationCutoffHours: 12,
    rescheduleCutoffHours: 6,
    poolName: DEFAULT_FACILITY_BRANDING.poolName,
    address: DEFAULT_FACILITY_BRANDING.address,
    contactPhone: DEFAULT_FACILITY_BRANDING.contactPhone,
    contactEmail: DEFAULT_FACILITY_BRANDING.contactEmail,
  });
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<any>(null);

  const loadPoolConfig = () => {
    setConfigError(null);
    fetch("/api/pool-config")
      .then(async (res) => {
        const cfg = await res.json().catch(() => ({}));
        if (!res.ok || cfg?.error || typeof cfg?.defaultPublicRate !== "number") {
          throw new Error(cfg?.error || "Unable to load live pool pricing and schedule.");
        }
        setPoolConfig((prev) => ({ ...prev, ...cfg }));
        const resolvedMax = cfg.maxCapacity || 25;
        if (cfg.maxCapacity) setMaxCapacity(cfg.maxCapacity);
        if (cfg.holdTtlMinutes) setHoldTtlMinutes(cfg.holdTtlMinutes);
        setGuestCount((prev) => {
          if (!hasExplicitGuestsParam && initialType === "FAMILY" && prev === 12 && cfg.familyBaseGuests) {
            return Math.min(resolvedMax, cfg.familyBaseGuests);
          }
          return Math.min(resolvedMax, Math.max(1, prev));
        });
        setConfigLoaded(true);
      })
      .catch((err: any) => {
        setConfigLoaded(false);
        setConfigError(err?.message || "Unable to load pool pricing and schedule. Please retry.");
      });
  };

  useEffect(() => {
    loadPoolConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasExplicitGuestsParam, initialType]);

  // Pool Timezone helper values (Asia/Kolkata)
  const todayIST = useMemo(() => getPoolDate(), []);
  const tomorrowIST = useMemo(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return getPoolDate(d);
  }, []);
  const dayAfterIST = useMemo(() => {
    const d = new Date(Date.now() + 48 * 60 * 60 * 1000);
    return getPoolDate(d);
  }, []);
  const currentISTHour = useMemo(() => getPoolHour(), []);

  // Format date & hour helpers synced strictly in Asia/Kolkata
  const formatDateLabel = (dateStr: string) => {
    if (!dateStr) return "";
    return new Date(`${dateStr}T12:00:00+05:30`).toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      weekday: "short",
      day: "numeric",
      month: "short",
    });
  };
  const fmtCfgHour12 = (h: number) => {
    const norm = ((h % 24) + 24) % 24;
    const period = norm >= 12 ? "PM" : "AM";
    const hr = norm % 12 === 0 ? 12 : norm % 12;
    return `${hr}:00 ${period}`;
  };
  const fmtCfgHourShort = (h: number) => {
    const norm = ((h % 24) + 24) % 24;
    const period = norm >= 12 ? "PM" : "AM";
    const hr = norm % 12 === 0 ? 12 : norm % 12;
    return `${hr} ${period}`;
  };

  // Synchronize with URL search parameter if changed
  useEffect(() => {
    if (paramType === "PUBLIC" || paramType === "FAMILY") {
      setBookingType(paramType);
    }
  }, [paramType]);

  // Fetch authoritative slot availability for the selected date and session type
  useEffect(() => {
    if (!date) return;
    let isCancelled = false;

    const fetchDaySlots = async () => {
      try {
        const res = await fetch(`/api/availability?date=${encodeURIComponent(date)}&type=${encodeURIComponent(bookingType)}`);
        const json = await res.json();
        if (!isCancelled && json.slots) {
          setDaySlots(json.slots);
          if (json.holdTtlMinutes) setHoldTtlMinutes(json.holdTtlMinutes);
          if (json.maxCapacity) setMaxCapacity(json.maxCapacity);
        }
      } catch (e) {
        console.error("Failed to load day slots", e);
      }
    };

    fetchDaySlots();
    return () => {
      isCancelled = true;
    };
  }, [date, bookingType]);

  // Handle switching between PUBLIC and FAMILY defaults using live PoolSetting bounds
  useEffect(() => {
    const openSlot = `${String(poolConfig.openHour).padStart(2, "0")}:00`;
    const typeChanged = prevTypeRef.current !== bookingType;
    prevTypeRef.current = bookingType;

    if (bookingType === "PUBLIC") {
      if (currentISTHour >= poolConfig.publicEndHour) {
        setDate((prev) => (!prev || (typeChanged && prev === todayIST) ? tomorrowIST : prev));
        setStartTime((prev) => (typeChanged || !prev ? openSlot : prev));
      } else {
        setDate((prev) => prev || todayIST);
        if (typeChanged || !date) {
          if (currentISTHour >= poolConfig.openHour && currentISTHour < poolConfig.publicEndHour - 1) {
            setStartTime(`${String(currentISTHour + 1).padStart(2, "0")}:00`);
          } else {
            setStartTime(openSlot);
          }
        }
      }
      if (typeChanged) {
        setGuestCount((prev) => Math.min(maxCapacity, prev > 10 ? 2 : prev || 2));
        setDurationHours(1);
      }
    } else {
      // FAMILY
      if (currentISTHour >= poolConfig.closeHour) {
        setDate((prev) => (!prev || (typeChanged && prev === todayIST) ? tomorrowIST : prev));
        setStartTime((prev) => (typeChanged || !prev ? openSlot : prev));
      } else {
        setDate((prev) => prev || todayIST);
        if (typeChanged || !date) {
          if (currentISTHour >= poolConfig.openHour && currentISTHour < poolConfig.closeHour - 1) {
            setStartTime(`${String(currentISTHour + 1).padStart(2, "0")}:00`);
          } else {
            setStartTime(openSlot);
          }
        }
      }
      if (typeChanged) {
        setGuestCount((prev) =>
          Math.min(
            maxCapacity,
            prev < 4 ? poolConfig.familyBaseGuests : prev || poolConfig.familyBaseGuests
          )
        );
        setDurationHours(1);
      }
    }
  }, [
    bookingType,
    date,
    todayIST,
    tomorrowIST,
    currentISTHour,
    poolConfig.openHour,
    poolConfig.publicEndHour,
    poolConfig.closeHour,
    poolConfig.familyBaseGuests,
    maxCapacity,
  ]);

  // Clamp guest count whenever maxCapacity updates from PoolSetting
  useEffect(() => {
    setGuestCount((prev) => Math.min(maxCapacity, Math.max(1, prev)));
  }, [maxCapacity]);

  // Real-time countdown for the 15-minute slot hold
  useEffect(() => {
    if (!holdExpiresAt || wizardStep !== 3 || confirmedBooking) {
      setSecondsRemaining(null);
      return;
    }

    const updateTimer = () => {
      const nowTime = new Date().getTime();
      const expiry = new Date(holdExpiresAt).getTime();
      const diffSecs = Math.max(0, Math.floor((expiry - nowTime) / 1000));
      setSecondsRemaining(diffSecs);
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [holdExpiresAt, wizardStep, confirmedBooking]);

  // Session limits & duration clamping
  const sessionEndHour =
    bookingType === "PUBLIC" ? poolConfig.publicEndHour : poolConfig.closeHour;
  const [startH] = startTime.split(":").map(Number);
  const maxAllowedHours = Math.max(
    1,
    Math.min(4, sessionEndHour - (startH || poolConfig.openHour))
  );

  useEffect(() => {
    if (durationHours > maxAllowedHours) {
      setDurationHours(maxAllowedHours);
    }
  }, [startTime, maxAllowedHours, durationHours]);

  const isDurationColliding = (start: string, duration: number) => {
    const [startH] = start.split(":").map(Number);
    for (let offset = 1; offset < duration; offset++) {
      const intermediateSlot = `${String(startH + offset).padStart(2, "0")}:00`;
      const status = daySlots[intermediateSlot]?.status;
      if (status === "BOOKED" || status === "HELD") {
        return true;
      }
    }
    return false;
  };

  const getEndTime = (start: string, duration: number): string => {
    const [h, m] = start.split(":").map(Number);
    const totalMinutes = (h || 0) * 60 + (m || 0) + duration * 60;
    const endH = Math.floor(totalMinutes / 60);
    const endM = totalMinutes % 60;
    return `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
  };

  const endTime = getEndTime(startTime, durationHours);
  const currentAvailKey = `${date}|${startTime}|${endTime}|${bookingType}|${guestCount}`;

  // Authoritative availability & pricing query (debounced & abortable so rapid guest +/- taps never lag)
  useEffect(() => {
    if (!date || !startTime || !endTime) return;
    let isCancelled = false;
    const controller = new AbortController();

    const timer = window.setTimeout(async () => {
      try {
        const queryParams = new URLSearchParams({
          date,
          startTime,
          endTime,
          type: bookingType,
          guests: String(guestCount),
        });
        const res = await fetch(`/api/availability?${queryParams.toString()}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (!isCancelled) {
          if (!res.ok) {
            setAvailResult({ available: false, reason: data.error, _queryKey: currentAvailKey });
          } else {
            setAvailResult({ ...data, _queryKey: currentAvailKey });
            if (data.slots) setDaySlots(data.slots);
            if (data.holdTtlMinutes) setHoldTtlMinutes(data.holdTtlMinutes);
            if (data.maxCapacity) setMaxCapacity(data.maxCapacity);
          }
        }
      } catch (err: any) {
        if (!isCancelled && err?.name !== "AbortError") {
          console.error("Availability query failed", err);
        }
      }
    }, 120);

    return () => {
      isCancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [date, startTime, endTime, bookingType, guestCount, currentAvailKey]);

  const formatTimeSlot = (time24: string) => {
    if (!time24) return "";
    const [h, m] = time24.split(":").map(Number);
    const hNorm = h % 24;
    const period = hNorm >= 12 ? "PM" : "AM";
    const h12 = hNorm % 12 === 0 ? 12 : hNorm % 12;
    return `${String(h12).padStart(2, "0")}:${String(m || 0).padStart(2, "0")} ${period}`;
  };

  // Available Slot Choices (dynamic from PoolSetting)
  const publicSlots = useMemo(() => {
    const arr: string[] = [];
    for (let h = poolConfig.openHour; h < poolConfig.publicEndHour; h++) {
      arr.push(`${String(h).padStart(2, "0")}:00`);
    }
    return arr;
  }, [poolConfig.openHour, poolConfig.publicEndHour]);

  const familySlots = useMemo(() => {
    const arr: string[] = [];
    for (let h = poolConfig.openHour; h < poolConfig.closeHour; h++) {
      arr.push(`${String(h).padStart(2, "0")}:00`);
    }
    return arr;
  }, [poolConfig.openHour, poolConfig.closeHour]);
  const allSlots = bookingType === "PUBLIC" ? publicSlots : familySlots;

  const activeSlots = useMemo(() => {
    if (bookingType === "PUBLIC" || slotFilter === "ALL") return allSlots;
    if (slotFilter === "DAY") {
      return allSlots.filter((s) => Number(s.split(":")[0]) < poolConfig.publicEndHour);
    }
    return allSlots.filter((s) => Number(s.split(":")[0]) >= poolConfig.publicEndHour);
  }, [allSlots, bookingType, slotFilter, poolConfig.publicEndHour]);

  const isSlotPastToday = (slot: string) => {
    if (date !== todayIST) return false;
    const [slotH] = slot.split(":").map(Number);
    return slotH <= currentISTHour;
  };

  // Auto-pick first available slot if currently selected is outside hours or invalid
  useEffect(() => {
    if (!daySlots || Object.keys(daySlots).length === 0) return;
    const currentStatus = daySlots[startTime]?.status;
    if (
      !activeSlots.includes(startTime) ||
      currentStatus === "BOOKED" ||
      currentStatus === "HELD" ||
      currentStatus === "PAST"
    ) {
      const firstAvail = activeSlots.find((s) => daySlots[s]?.status === "AVAILABLE");
      if (firstAvail) setStartTime(firstAvail);
    }
  }, [daySlots, startTime, activeSlots]);

  // Pricing calculations (instant synchronous UI math using authoritative poolConfig; confirmed by matched server response)
  const isFamily = bookingType === "FAMILY";
  const clientPricing = useMemo(
    () =>
      calculateBookingPrice(bookingType, Math.max(1, durationHours), Math.max(1, guestCount), {
        defaultPublicRate: poolConfig.defaultPublicRate,
        defaultFamilyBaseRate: poolConfig.defaultFamilyBaseRate,
        familyBaseGuests: poolConfig.familyBaseGuests,
        familyExtraRate: poolConfig.familyExtraRate,
        familyAdvanceAmount: poolConfig.familyAdvanceAmount,
      }),
    [bookingType, durationHours, guestCount, poolConfig]
  );

  const isAvailSynced = availResult?._queryKey === currentAvailKey;
  const activePricing =
    isAvailSynced && availResult?.pricing ? availResult.pricing : clientPricing;

  const extraGuests = isFamily ? Math.max(0, guestCount - poolConfig.familyBaseGuests) : 0;
  const extraGuestFee = activePricing.extraGuestPrice;
  const computedTotal = activePricing.totalPrice;

  const baseAdvanceAmount = isFamily
    ? Math.min(computedTotal, activePricing.advanceRequired)
    : computedTotal;

  const requiredPaymentAmount =
    isFamily && paymentOption === "FULL" ? computedTotal : baseAdvanceAmount;

  const remainingArrivalBalance = isFamily
    ? Math.max(0, computedTotal - requiredPaymentAmount)
    : 0;

  // Require scrolling to the bottom of Step 1 so guests review date, slot, duration & guest count
  useEffect(() => {
    if (wizardStep !== 1 || confirmedBooking || !configLoaded) return;
    setHasScrolledStep1(false);

    const checkStep1BottomReached = () => {
      if (!step1BottomRef.current) return;
      const rect = step1BottomRef.current.getBoundingClientRect();
      const stickyBarClearance = 84;
      const atPageBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24;
      if (rect.top <= window.innerHeight - stickyBarClearance || atPageBottom) {
        setHasScrolledStep1(true);
      }
    };

    const rafId = window.requestAnimationFrame(checkStep1BottomReached);
    window.addEventListener("scroll", checkStep1BottomReached, { passive: true });
    window.addEventListener("resize", checkStep1BottomReached);

    const observer =
      typeof IntersectionObserver !== "undefined" && step1BottomRef.current
        ? new IntersectionObserver(
          (entries) => {
            if (entries.some((e) => e.isIntersecting)) {
              setHasScrolledStep1(true);
            }
          },
          { rootMargin: "0px 0px -84px 0px", threshold: 0 }
        )
        : null;

    if (observer && step1BottomRef.current) {
      observer.observe(step1BottomRef.current);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", checkStep1BottomReached);
      window.removeEventListener("resize", checkStep1BottomReached);
      observer?.disconnect();
    };
  }, [wizardStep, confirmedBooking, configLoaded]);

  // Step navigation
  const goToStep = (stepNumber: 1 | 2 | 3) => {
    setError(null);
    setWizardStep(stepNumber);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Validation from Step 1 to Step 2
  const handleValidateStep1 = () => {
    if (!hasScrolledStep1) return;
    setError(null);
    if (!date) {
      setError("Please select a date.");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const slotInfo = daySlots[startTime];
    const isPast = isSlotPastToday(startTime) || slotInfo?.status === "PAST";
    if (isPast || slotInfo?.status === "BOOKED" || slotInfo?.status === "HELD") {
      setError("The selected start time slot is unavailable. Please pick an open slot.");
      window.scrollTo({ top: 180, behavior: "smooth" });
      return;
    }
    if (isDurationColliding(startTime, durationHours)) {
      setError("Selected duration overlaps with an existing booking. Please pick fewer hours.");
      window.scrollTo({ top: 250, behavior: "smooth" });
      return;
    }
    if (availResult && availResult._queryKey === currentAvailKey && !availResult.available) {
      setError(availResult.reason || "Selected slot or guest count is unavailable.");
      window.scrollTo({ top: 250, behavior: "smooth" });
      return;
    }
    goToStep(2);
  };

  const validateStep2Details = (options?: {
    phoneOverride?: string;
  }): boolean => {
    const errors: { name?: string; phone?: string; place?: string } = {};

    if (!customerName.trim() || customerName.trim().length < 2) {
      errors.name = "Please enter your Full Name (at least 2 characters).";
    }
    const effectivePhone = options?.phoneOverride ?? customerPhone;
    const cleanPhone = effectivePhone.replace(/\D/g, "");
    if (!effectivePhone.trim()) {
      errors.phone = "Please enter your 10-digit Mobile Number.";
    } else if (cleanPhone.length < 10) {
      errors.phone = "Please enter a valid 10-digit Indian mobile number.";
    }
    if (customerEmail.trim() && !isValidContactEmail(customerEmail.trim())) {
      setError("Please enter a valid email address.");
      return false;
    }
    if (!customerPlace.trim()) {
      errors.place = "Please enter or select your Place / Town.";
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      const firstError = errors.phone || errors.name || errors.place || "Please check required fields.";
      setError(firstError);

      const cardEl = document.getElementById("guest-info-card");
      if (cardEl) {
        cardEl.scrollIntoView({ behavior: "smooth", block: "center" });
      } else {
        window.scrollTo({ top: 120, behavior: "smooth" });
      }
      return false;
    }

    setFieldErrors({});
    return true;
  };

  // Step 2 to Step 3: Verify OTP on mobile and hold slot for 15 minutes
  const handleProceedToPayment = async () => {
    setError(null);
    if (!validateStep2Details()) return;

    // Check if phone number is verified with OTP
    if (!isPhoneVerified || verifiedPhone !== customerPhone) {
      if (usePhoneEmail) {
        const clean10 = customerPhone.replace(/\D/g, "").slice(-10);
        proceedAfterOtpRef.current = true;
        setProceedAfterOtp(true);
        if (!openPhoneEmailPopup(clean10)) {
          proceedAfterOtpRef.current = false;
          setProceedAfterOtp(false);
          setError("Please allow the verification popup window in your browser to verify your mobile number.");
        }
        return;
      }
      await sendBookingOtp(true);
      return;
    }

    // Already verified, proceed to slot hold
    await executeSlotHold();
  };

  const sendBookingOtp = async (autoProceed = false) => {
    const cleanPhone = customerPhone.replace(/\D/g, "");
    if (cleanPhone.length < 10) {
      setFieldErrors((prev) => ({ ...prev, phone: "Please enter a valid 10-digit mobile number." }));
      return;
    }

    if (usePhoneEmail) {
      setError(null);
      setFieldErrors((prev) => ({ ...prev, phone: undefined }));
      proceedAfterOtpRef.current = autoProceed;
      setProceedAfterOtp(autoProceed);
      if (!openPhoneEmailPopup(cleanPhone.slice(-10))) {
        proceedAfterOtpRef.current = false;
        setProceedAfterOtp(false);
        setError("Please allow the verification popup window in your browser to verify your mobile number.");
      }
      return;
    }

    setProceedAfterOtp(autoProceed);
    setOtpSending(true);
    setOtpError(null);
    setDebugOtp(null);

    try {
      const res = await fetch("/api/bookings/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: cleanPhone,
          purpose: "NEW_BOOKING",
          name: customerName.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to send verification code.");
      }

      setShowOtpModal(true);
      setOtpTimer(45);
      if (data.debugOtp) {
        setDebugOtp(data.debugOtp);
      }
    } catch (err: any) {
      setError(err.message || "Failed to send verification code.");
      setOtpError(err.message || "Failed to send verification code.");
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyBookingOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpCode || otpCode.trim().length < 4) {
      setOtpError("Please enter the 4-digit verification code.");
      return;
    }

    setOtpVerifying(true);
    setOtpError(null);

    try {
      const cleanPhone = customerPhone.replace(/\D/g, "");
      const res = await fetch("/api/bookings/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: cleanPhone,
          otp: otpCode.trim(),
          purpose: "NEW_BOOKING",
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Invalid verification code.");
      }

      setIsPhoneVerified(true);
      setVerifiedPhone(customerPhone);
      setOtpProofToken(data.otpProofToken || null);
      setShowOtpModal(false);
      setOtpCode("");

      // Only advance to slot hold & payment if triggered from Proceed to Payment AND all required details (Name, Phone, Place) are filled
      if (proceedAfterOtp && validateStep2Details()) {
        setProceedAfterOtp(false);
        await executeSlotHold();
      } else {
        setProceedAfterOtp(false);
      }
    } catch (err: any) {
      setOtpError(err.message || "Verification failed. Please try again.");
    } finally {
      setOtpVerifying(false);
    }
  };

  const executeSlotHold = async (phoneOverride?: string) => {
    if (!validateStep2Details({ phoneOverride })) return;
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/bookings/hold", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          bookingDate: date,
          startTime,
          endTime,
          bookingType,
          guestCount,
          excludeHoldToken: holdToken || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to hold slot. It may have just been booked.");
      }

      setHoldToken(data.holdToken);
      setHoldExpiresAt(new Date(data.expiresAt));
      if (data.holdTtlMinutes) setHoldTtlMinutes(data.holdTtlMinutes);
      goToStep(3);
    } catch (err: any) {
      setError(err.message || "Could not reserve slot.");
    } finally {
      setLoading(false);
    }
  };

  const verifyPaymentAndConfirm = async (payload: {
    orderId: string;
    paymentId: string;
    signature?: string;
  }) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: payload.orderId,
          paymentId: payload.paymentId,
          signature: payload.signature,
          holdToken,
          paymentOption: isFamily ? paymentOption : "FULL",
          otpProofToken,
          bookingDetails: {
            bookingType,
            date,
            startTime,
            endTime,
            guestCount,
            customerName: customerName.trim(),
            customerPhone: customerPhone.trim(),
            customerEmail: customerEmail.trim() || undefined,
            customerPlace: customerPlace.trim(),
            notes: notes.trim() || undefined,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Payment verification failed.");
      }

      setSimulatedOrder(null);
      setConfirmedBooking(data.booking);
    } catch (err: any) {
      setError(err.message || "Payment verification failed.");
    } finally {
      setLoading(false);
    }
  };

  // Step 3: Create Payment Order and launch Checkout (Simulated or Razorpay)
  const handleCompletePayment = async () => {
    if (secondsRemaining === 0) {
      setError("Your slot hold expired. Refresh the hold to complete booking.");
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const orderRes = await fetch("/api/payments/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          holdToken,
          paymentOption: isFamily ? paymentOption : "FULL",
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerEmail: customerEmail.trim() || undefined,
          otpProofToken,
        }),
      });

      const order = await orderRes.json();
      if (!orderRes.ok) {
        throw new Error(order.error || "Failed to initialize payment checkout.");
      }

      if (order.isZeroAdvance) {
        await verifyPaymentAndConfirm({
          orderId: order.orderId,
          paymentId: `pay_zero_${Date.now()}`,
        });
        return;
      }

      if (order.isSimulated) {
        setLoading(false);
        setSimulatedOrder({
          orderId: order.orderId,
          amount: order.amount,
          keyId: order.keyId,
        });
        return;
      }

      if (order.provider === "RAZORPAY") {
        // Dynamically load Razorpay SDK if not present
        await new Promise<void>((resolve, reject) => {
          if ((window as any).Razorpay) {
            resolve();
            return;
          }
          const script = document.createElement("script");
          script.src = "https://checkout.razorpay.com/v1/checkout.js";
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("Failed to load Razorpay payment SDK."));
          document.body.appendChild(script);
        });

        const RazorpayCtor = (window as any).Razorpay;
        const rzp = new RazorpayCtor({
          key: order.keyId,
          amount: Math.round(order.amount * 100),
          currency: order.currency || "INR",
          name: poolConfig.poolName || DEFAULT_FACILITY_BRANDING.poolName,
          description: `${bookingType === "FAMILY" ? "Exclusive Family" : "Public Swimming"} Session (${date})`,
          order_id: order.orderId,
          prefill: {
            name: customerName.trim(),
            contact: customerPhone.replace(/\D/g, "").slice(-10),
            email: customerEmail.trim() || undefined,
          },
          method: {
            upi: selectedPayMethod === "UPI",
            card: selectedPayMethod === "CARD",
            netbanking: selectedPayMethod === "NETBANKING",
          },
          handler: async (response: any) => {
            await verifyPaymentAndConfirm({
              orderId: response.razorpay_order_id,
              paymentId: response.razorpay_payment_id,
              signature: response.razorpay_signature,
            });
          },
          modal: {
            ondismiss: () => setLoading(false),
          },
        });
        rzp.on("payment.failed", (resp: any) => {
          setError(resp?.error?.description || "Payment was declined. Please retry.");
          setLoading(false);
        });
        rzp.open();
        return;
      }

      if (order.provider === "CASHFREE") {
        if (!order.paymentSessionId) {
          throw new Error("Missing Cashfree payment session.");
        }
        await new Promise<void>((resolve, reject) => {
          if ((window as any).Cashfree) {
            resolve();
            return;
          }
          const script = document.createElement("script");
          script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("Failed to load Cashfree payment SDK."));
          document.body.appendChild(script);
        });

        const cashfreeCtor = (window as any).Cashfree;
        const cashfree = cashfreeCtor({
          mode: order.cashfreeMode === "production" ? "production" : "sandbox",
        });

        const result = await cashfree.checkout({
          paymentSessionId: order.paymentSessionId,
          redirectTarget: "_modal",
        });

        if (result?.error) {
          setError(result.error.message || "Payment was cancelled or failed. Please try again.");
          setLoading(false);
          return;
        }

        if (result?.paymentDetails || result?.order) {
          await verifyPaymentAndConfirm({
            orderId: order.orderId,
            paymentId: result?.paymentDetails?.cf_payment_id
              ? String(result.paymentDetails.cf_payment_id)
              : `cf_chk_${order.orderId}`,
          });
          return;
        }

        setLoading(false);
        return;
      }

      throw new Error(`Unsupported gateway provider: ${order.provider}`);
    } catch (err: any) {
      setError(err.message || "Payment initialization failed.");
      setLoading(false);
    }
  };

  const formatTimer = (totalSeconds: number | null) => {
    if (totalSeconds === null) return `${String(holdTtlMinutes).padStart(2, "0")}:00`;
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 pb-36 sm:pb-28 pt-2 sm:pt-6 selection:bg-[#1D68BD] selection:text-white">
      <div className="max-w-2xl mx-auto px-3.5 sm:px-6 space-y-4 sm:space-y-5">

        {/* Top Navigation & Step Indicator */}
        {!confirmedBooking && (
          <div className="sticky top-0 z-30 -mx-3.5 sm:-mx-6 px-3.5 sm:px-6 pt-2 pb-2.5 bg-slate-50/95 backdrop-blur-md border-b border-slate-200/80 space-y-2">
            <div className="flex items-center justify-between">
              {wizardStep === 1 ? (
                <Link
                  href="/"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-white border border-slate-200 px-3.5 py-1.5 rounded-full shadow-sm transition active:scale-95"
                >
                  <ChevronLeft className="w-3.5 h-3.5 text-slate-400" />
                  <span>Home</span>
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => goToStep((wizardStep - 1) as any)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-white border border-slate-200 px-3.5 py-1.5 rounded-full shadow-sm transition active:scale-95"
                >
                  <ChevronLeft className="w-3.5 h-3.5 text-slate-400" />
                  <span>Back</span>
                </button>
              )}

              {/* Step Badge */}
              <div className="inline-flex items-center gap-2 bg-white border border-slate-200 px-3.5 py-1.5 rounded-full shadow-sm text-xs font-medium text-slate-600">
                <span className="font-semibold text-[#1D68BD]">
                  Step {wizardStep} of 3
                </span>
                <span className="text-slate-300">•</span>
                <span className="text-slate-800 font-medium">
                  {wizardStep === 1 && "Session & Timing"}
                  {wizardStep === 2 && "Guest Details"}
                  {wizardStep === 3 && "Payment"}
                </span>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="grid grid-cols-3 gap-1.5">
              {[1, 2, 3].map((s) => (
                <div
                  key={s}
                  className={`h-1.5 rounded-full transition-all duration-200 ${wizardStep >= s ? "bg-[#1D68BD]" : "bg-slate-200"
                    }`}
                />
              ))}
            </div>
          </div>
        )}

        {/* Floating Mobile Toast Alert */}
        {error && (
          <div className="fixed top-3 left-3 right-3 sm:left-auto sm:right-6 sm:max-w-md z-50 p-3.5 rounded-xl bg-rose-600 text-white shadow-lg flex items-center justify-between gap-3 animate-in slide-in-from-top-3 duration-200">
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertCircle className="w-5 h-5 shrink-0 text-white" />
              <span className="text-xs font-medium leading-tight line-clamp-2">{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              className="w-6 h-6 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center shrink-0 active:scale-90 transition"
              title="Dismiss alert"
            >
              <X className="w-3.5 h-3.5 stroke-[2.5]" />
            </button>
          </div>
        )}

        {/* Maintenance Lockout Notice */}
        {poolConfig.maintenanceMode && !confirmedBooking && (
          <div className="bg-white border border-rose-200 rounded-2xl p-6 sm:p-8 shadow-sm text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold text-slate-900">
                {poolConfig.poolName} — Temporarily Closed for Maintenance
              </h1>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                {poolConfig.maintenanceMessage ||
                  "Online bookings are temporarily paused due to scheduled pool maintenance. Please check back shortly."}
              </p>
            </div>
            <div className="text-xs text-slate-500 inline-flex items-center justify-center gap-1.5 bg-slate-50 border border-slate-200 px-3.5 py-2 rounded-xl">
              <Phone className="w-3.5 h-3.5 text-[#1D68BD]" />
              <span>Reception Helpline:</span>
              <span className="font-bold text-slate-800">{poolConfig.contactPhone}</span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <Link
                href="/"
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
              >
                Back to Home
              </Link>
              <Link
                href="/booking-status"
                className="px-4 py-2.5 rounded-xl bg-[#1D68BD] hover:bg-[#155299] text-white text-xs font-bold transition"
              >
                Check Existing Booking
              </Link>
            </div>
          </div>
        )}

        {configError && (
          <div className="bg-white rounded-2xl p-6 border border-rose-200 shadow-sm text-center space-y-3">
            <p className="text-sm font-bold text-rose-900">Unable to load live rates &amp; availability</p>
            <p className="text-xs text-rose-700">{configError}</p>
            <button
              type="button"
              onClick={loadPoolConfig}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
            >
              Retry
            </button>
          </div>
        )}

        {/* =========================================================================
            STEP 1: SELECT SESSION & SLOTS (Type, Date, Slot, Duration, Guests)
           ========================================================================= */}
        {!configError && !configLoaded && !confirmedBooking && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="h-44 rounded-2xl bg-white border border-slate-200 animate-pulse" />
              <div className="h-44 rounded-2xl bg-white border border-slate-200 animate-pulse" />
            </div>
            <div className="h-32 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          </div>
        )}

        {!configError && configLoaded && !poolConfig.maintenanceMode && wizardStep === 1 && !confirmedBooking && (
          <div className="space-y-4 animate-in fade-in duration-150">
            {/* Clean Header */}
            <div className="text-center space-y-1 pt-1">
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                Book Your Pool Session
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                Private pool rental for families or hourly public swimming passes
              </p>
            </div>

            {/* Session Type Options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Option 1: Family & Group Session */}
              <button
                type="button"
                onClick={() => setBookingType("FAMILY")}
                className={`w-full text-left p-4 sm:p-5 rounded-2xl transition-all relative select-none border-2 ${bookingType === "FAMILY"
                  ? "bg-blue-50/60 border-[#1D68BD] shadow-sm ring-1 ring-[#1D68BD]"
                  : "bg-white hover:bg-slate-50 border-slate-200"
                  }`}
              >
                <div className="flex items-center justify-between pb-2">
                  <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${bookingType === "FAMILY"
                    ? "bg-[#1D68BD] text-white"
                    : "bg-slate-100 text-slate-600"
                    }`}>
                    Private Session
                  </span>

                  <div className={`w-5 h-5 rounded-full flex items-center justify-center transition-all ${bookingType === "FAMILY"
                    ? "bg-[#1D68BD] text-white"
                    : "border-2 border-slate-300"
                    }`}>
                    {bookingType === "FAMILY" && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </div>
                </div>

                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-slate-900">
                    Family &amp; Group Session
                  </h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Entire pool reserved exclusively for your family or group.
                  </p>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-200/80 space-y-1 text-xs text-slate-600">
                  <div className="flex items-center gap-1.5 font-medium">
                    <Clock className="w-3.5 h-3.5 shrink-0 text-[#1D68BD]" />
                    <span>
                      Full day &amp; evening ({fmtCfgHour12(poolConfig.openHour)} – {fmtCfgHour12(poolConfig.closeHour)})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 font-medium">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[#1D68BD]" />
                    <span>Includes Main 25ft Pool &amp; Kids Pool</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-medium">
                    <Users className="w-3.5 h-3.5 shrink-0 text-[#1D68BD]" />
                    <span>Up to {poolConfig.familyBaseGuests} guests included in base rate</span>
                  </div>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-200/80 flex items-baseline justify-between text-slate-900">
                  <div>
                    <span className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                      ₹{poolConfig.defaultFamilyBaseRate.toLocaleString("en-IN")}
                    </span>
                    <span className="text-xs text-slate-500 ml-1">/ hour</span>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                    ₹{poolConfig.familyAdvanceAmount.toLocaleString("en-IN")} advance lock
                  </span>
                </div>
              </button>

              {/* Option 2: Public Swimming */}
              <button
                type="button"
                onClick={() => setBookingType("PUBLIC")}
                className={`w-full text-left p-4 sm:p-5 rounded-2xl transition-all relative select-none border-2 ${bookingType === "PUBLIC"
                  ? "bg-blue-50/60 border-[#1D68BD] shadow-sm ring-1 ring-[#1D68BD]"
                  : "bg-white hover:bg-slate-50 border-slate-200"
                  }`}
              >
                <div className="flex items-center justify-between pb-2">
                  <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${bookingType === "PUBLIC"
                    ? "bg-[#1D68BD] text-white"
                    : "bg-slate-100 text-slate-600"
                    }`}>
                    Public Entry
                  </span>

                  <div className={`w-5 h-5 rounded-full flex items-center justify-center transition-all ${bookingType === "PUBLIC"
                    ? "bg-[#1D68BD] text-white"
                    : "border-2 border-slate-300"
                    }`}>
                    {bookingType === "PUBLIC" && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </div>
                </div>

                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-slate-900">
                    Public Swimming
                  </h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Hourly pass for individuals and kids during public hours.
                  </p>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-200/80 space-y-1 text-xs text-slate-600">
                  <div className="flex items-center gap-1.5 font-medium">
                    <Clock className="w-3.5 h-3.5 shrink-0 text-[#1D68BD]" />
                    <span>
                      Open {fmtCfgHour12(poolConfig.openHour)} – {fmtCfgHour12(poolConfig.publicEndHour)} daily
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 font-medium">
                    <Users className="w-3.5 h-3.5 shrink-0 text-[#1D68BD]" />
                    <span>Pay per individual swimmer (max {maxCapacity})</span>
                  </div>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-200/80 flex items-baseline justify-between text-slate-900">
                  <div>
                    <span className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                      ₹{poolConfig.defaultPublicRate}
                    </span>
                    <span className="text-xs text-slate-500 ml-1">/ swimmer / hr</span>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-700">
                    Daytime only
                  </span>
                </div>
              </button>
            </div>

            {/* Date Selection */}
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#1D68BD]" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    1. Select Date
                  </h3>
                </div>
                <span className="text-xs font-semibold text-slate-700 bg-slate-100 px-2.5 py-0.5 rounded-md tabular-nums">
                  {formatDateLabel(date)}
                </span>
              </div>

              {/* Quick Date Pills */}
              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: "Today", dateVal: todayIST },
                  { label: "Tomorrow", dateVal: tomorrowIST },
                  { label: "Day After", dateVal: dayAfterIST },
                ].map(({ label, dateVal }) => {
                  const isSelected = date === dateVal;
                  const dt = new Date(`${dateVal}T12:00:00+05:30`);
                  const d = parseInt(dateVal.split("-")[2], 10);
                  const dayName = dt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short" });
                  const monthName = dt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", month: "short" });

                  return (
                    <button
                      key={dateVal}
                      type="button"
                      onClick={() => setDate(dateVal)}
                      className={`p-2.5 rounded-xl border text-center transition select-none active:scale-95 ${isSelected
                        ? "bg-[#1D68BD] text-white border-[#1D68BD] shadow-sm"
                        : "bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700"
                        }`}
                    >
                      <div className={`text-xs font-medium ${isSelected ? "text-blue-100" : "text-slate-500"}`}>
                        {label}
                      </div>
                      <div className="text-base font-bold tracking-tight tabular-nums mt-0.5">
                        {d} {monthName}
                      </div>
                      <div className={`text-xs font-normal ${isSelected ? "text-blue-100" : "text-slate-400"}`}>
                        {dayName}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Custom Date Input */}
              <div className="pt-2 flex items-center justify-between text-xs text-slate-500 border-t border-slate-100">
                <span className="text-xs font-medium text-slate-600">Or pick another date:</span>
                <input
                  type="date"
                  min={todayIST}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="px-3 py-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D68BD] cursor-pointer tabular-nums"
                />
              </div>
            </div>

            {/* Time Slot Selection */}
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#1D68BD]" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    2. Select Start Time
                  </h3>
                </div>
                <span className="text-xs font-semibold text-slate-800 bg-slate-100 px-2.5 py-0.5 rounded-md tabular-nums">
                  {formatTimeSlot(startTime)}
                </span>
              </div>

              {/* Day/Evening Tabs for Family */}
              {isFamily && (
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => setSlotFilter("ALL")}
                    className={`flex-1 py-1 rounded-lg transition ${slotFilter === "ALL" ? "bg-white text-slate-900 shadow-sm font-semibold" : "text-slate-600"}`}
                  >
                    All Slots
                  </button>
                  <button
                    type="button"
                    onClick={() => setSlotFilter("DAY")}
                    className={`flex-1 py-1 rounded-lg transition flex items-center justify-center gap-1.5 ${slotFilter === "DAY" ? "bg-white text-slate-900 shadow-sm font-semibold" : "text-slate-600"}`}
                  >
                    <Sun className="w-3.5 h-3.5 text-amber-500" />
                    <span>Day ({fmtCfgHourShort(poolConfig.openHour)}–{fmtCfgHourShort(poolConfig.publicEndHour)})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSlotFilter("EVENING")}
                    className={`flex-1 py-1 rounded-lg transition flex items-center justify-center gap-1.5 ${slotFilter === "EVENING" ? "bg-white text-slate-900 shadow-sm font-semibold" : "text-slate-600"}`}
                  >
                    <Moon className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Evening ({fmtCfgHourShort(poolConfig.publicEndHour)}–{fmtCfgHourShort(poolConfig.closeHour)})</span>
                  </button>
                </div>
              )}

              {/* Slots Grid */}
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {activeSlots.map((slot) => {
                  const slotInfo = daySlots[slot];
                  const isPast = isSlotPastToday(slot) || slotInfo?.status === "PAST";
                  const isBooked = slotInfo?.status === "BOOKED";
                  const isHeld = slotInfo?.status === "HELD";
                  const isDisabled = isPast || isBooked || isHeld;
                  const isSelected = startTime === slot && !isDisabled;

                  return (
                    <button
                      key={slot}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => {
                        if (isDisabled) return;
                        setStartTime(slot);
                      }}
                      className={`p-2.5 rounded-xl border text-center transition-all select-none active:scale-95 ${isSelected
                        ? "bg-[#1D68BD] border-[#1D68BD] text-white shadow-sm font-semibold"
                        : isPast
                          ? "border-slate-100 bg-slate-50 text-slate-400 cursor-not-allowed opacity-50"
                          : isBooked
                            ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                            : isHeld
                              ? "border-amber-200 bg-amber-50/70 text-amber-700 cursor-not-allowed"
                              : "border-slate-200 bg-white hover:border-[#1D68BD] text-slate-800"
                        }`}
                    >
                      <div className="text-xs sm:text-sm font-semibold tracking-tight tabular-nums">
                        {formatTimeSlot(slot)}
                      </div>
                      <div className={`text-[11px] font-medium mt-0.5 ${isSelected
                        ? "text-blue-100"
                        : isPast
                          ? "text-slate-400"
                          : isBooked
                            ? "text-slate-400"
                            : isHeld
                              ? "text-amber-600"
                              : "text-emerald-700"
                        }`}>
                        {isSelected
                          ? "Selected"
                          : isPast
                            ? "Past"
                            : isBooked
                              ? "Booked"
                              : isHeld
                                ? "Held"
                                : bookingType === "PUBLIC" && slotInfo?.remainingCapacity !== undefined && slotInfo.remainingCapacity < 10
                                  ? `${slotInfo.remainingCapacity} Left`
                                  : "Available"}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Minimal Legend */}
              <div className="flex items-center gap-4 text-xs text-slate-500 pt-1.5 border-t border-slate-100">
                <span className="flex items-center gap-1.5 font-normal">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" /> Available
                </span>
                <span className="flex items-center gap-1.5 font-normal">
                  <span className="w-2 h-2 rounded-full bg-[#1D68BD]" /> Selected
                </span>
                <span className="flex items-center gap-1.5 font-normal">
                  <span className="w-2 h-2 rounded-full bg-slate-300" /> Booked / Past
                </span>
              </div>
            </div>

            {/* Duration & Guests */}
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-4">
              {/* Duration Section */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Timer className="w-4 h-4 text-[#1D68BD]" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      3. Duration
                    </h3>
                  </div>
                  <span className="text-xs font-medium text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-md tabular-nums">
                    Until {formatTimeSlot(endTime)}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {[1, 2, 3, 4]
                    .filter((h) => h <= maxAllowedHours)
                    .map((h) => {
                      const collides = isDurationColliding(startTime, h);
                      return (
                        <button
                          key={h}
                          type="button"
                          disabled={collides}
                          onClick={() => setDurationHours(h)}
                          className={`py-2 px-1 rounded-xl border text-center transition select-none active:scale-95 ${collides
                            ? "bg-slate-50 border-slate-200 text-slate-300 cursor-not-allowed"
                            : durationHours === h
                              ? "bg-[#1D68BD] text-white border-[#1D68BD] font-semibold shadow-sm"
                              : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100 font-medium"
                            }`}
                        >
                          <div className="text-xs sm:text-sm tabular-nums">{h} {h === 1 ? "Hour" : "Hours"}</div>
                        </button>
                      );
                    })}
                </div>
              </div>

              {/* Guests Count */}
              <div className="space-y-2.5 pt-3.5 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#1D68BD]" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      4. Number of Guests
                    </h3>
                  </div>
                  <span className="text-xs text-slate-500 font-normal">
                    {isFamily ? `Up to ${maxCapacity} guests` : `Max ${maxCapacity} swimmers`}
                  </span>
                </div>

                {/* Counter Control */}
                <div className="flex items-center justify-between bg-slate-50 rounded-xl p-1.5 border border-slate-200">
                  <button
                    type="button"
                    disabled={guestCount <= 1}
                    onClick={() => setGuestCount(Math.max(1, guestCount - 1))}
                    className="w-10 h-10 rounded-lg bg-white text-slate-700 font-bold hover:bg-slate-100 active:scale-95 border border-slate-200 flex items-center justify-center text-lg select-none transition disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    –
                  </button>
                  <div className="text-center">
                    <span className="text-3xl font-bold tracking-tight text-slate-900 block leading-tight tabular-nums">
                      {guestCount}
                    </span>
                    <span className="text-xs text-slate-500 font-medium">
                      {guestCount === 1 ? "Swimmer" : "Swimmers / Guests"}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={guestCount >= maxCapacity}
                    onClick={() => setGuestCount(Math.min(maxCapacity, guestCount + 1))}
                    className="w-10 h-10 rounded-lg bg-white text-slate-700 font-bold hover:bg-slate-100 active:scale-95 border border-slate-200 flex items-center justify-center text-lg select-none transition disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    +
                  </button>
                </div>

                {/* Quick Selection Chips */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  <span className="text-xs text-slate-400 font-medium shrink-0">Quick select:</span>
                  {isFamily ? (
                    Array.from(
                      new Set([6, 10, poolConfig.familyBaseGuests, 15, 20, maxCapacity])
                    )
                      .filter((num) => num >= 1 && num <= maxCapacity)
                      .sort((a, b) => a - b)
                      .map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setGuestCount(num)}
                          className={`px-3 py-1 rounded-full text-xs font-medium transition shrink-0 active:scale-95 tabular-nums ${guestCount === num ? "bg-[#1D68BD] text-white font-semibold" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                            }`}
                        >
                          {num} {num === poolConfig.familyBaseGuests ? "(Base)" : ""}
                        </button>
                      ))
                  ) : (
                    [1, 2, 4, 6, 8]
                      .filter((num) => num <= maxCapacity)
                      .map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setGuestCount(num)}
                          className={`px-3 py-1 rounded-full text-xs font-medium transition shrink-0 active:scale-95 tabular-nums ${guestCount === num ? "bg-[#1D68BD] text-white font-semibold" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                            }`}
                        >
                          {num}
                        </button>
                      ))
                  )}
                </div>

                {/* Live Instant Price Breakdown */}
                <div className="mt-2 p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1.5">
                  {isFamily ? (
                    <>
                      <div className="flex items-center justify-between text-slate-600">
                        <span>
                          Base rental ({durationHours}h · up to {poolConfig.familyBaseGuests} guests)
                        </span>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          ₹{activePricing.basePrice.toLocaleString("en-IN")}
                        </span>
                      </div>
                      {extraGuests > 0 && (
                        <div className="flex items-center justify-between text-slate-600">
                          <span>
                            Extra guests ({extraGuests} × ₹{poolConfig.familyExtraRate}/hr × {durationHours}h)
                          </span>
                          <span className="font-semibold text-slate-900 tabular-nums">
                            +₹{extraGuestFee.toLocaleString("en-IN")}
                          </span>
                        </div>
                      )}
                      <div className="pt-1.5 border-t border-slate-200/80 flex items-center justify-between font-bold text-slate-900">
                        <span>Session Total</span>
                        <span className="text-[#1D68BD] tabular-nums">
                          ₹{computedTotal.toLocaleString("en-IN")}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between font-semibold text-slate-700">
                      <span>
                        {guestCount} {guestCount === 1 ? "swimmer" : "swimmers"} × {durationHours}h × ₹{poolConfig.defaultPublicRate}
                      </span>
                      <span className="text-sm font-bold text-[#1D68BD] tabular-nums">
                        ₹{computedTotal.toLocaleString("en-IN")}
                      </span>
                    </div>
                  )}

                  {isAvailSynced && availResult?.available === false && availResult?.reason && (
                    <div className="pt-1.5 border-t border-rose-200 text-rose-700 font-medium flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{availResult.reason}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Sentinel marking the bottom of Step 1 options */}
            <div ref={step1BottomRef} className="h-1" aria-hidden="true" />

            {/* Sticky Bottom Action Bar */}
            <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-xl border-t border-slate-200 shadow-lg py-3 px-4 pb-safe">
              <div className="max-w-2xl mx-auto space-y-2">
                {error && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                      <span className="truncate">{error}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setError(null)}
                      className="text-rose-500 hover:text-rose-800 text-xs font-medium shrink-0"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 block">
                      {isFamily ? "Advance Online" : `Total (${guestCount} × ${durationHours}h)`}
                    </span>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums">
                        ₹{requiredPaymentAmount.toLocaleString("en-IN")}
                      </span>
                      {isFamily ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-[11px] font-semibold text-slate-700 tabular-nums">
                          Total ₹{computedTotal.toLocaleString("en-IN")}
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-sky-50 border border-sky-100 text-[11px] font-semibold text-[#1D68BD] tabular-nums">
                          Full amount online &bull; ₹{poolConfig.defaultPublicRate}/hr
                        </span>
                      )}
                    </div>
                    {isFamily && computedTotal > requiredPaymentAmount && (
                      <span className="text-[11px] font-medium text-emerald-700 block mt-0.5 tabular-nums">
                        Balance ₹{(computedTotal - requiredPaymentAmount).toLocaleString("en-IN")} due at pool
                      </span>
                    )}
                    {!hasScrolledStep1 && (
                      <span className="text-[11px] font-medium text-amber-700 block mt-0.5">
                        Scroll down to review all options to continue
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={!hasScrolledStep1}
                    onClick={handleValidateStep1}
                    className={`font-semibold py-3.5 px-6 rounded-xl text-sm transition flex items-center gap-2 group shrink-0 ${hasScrolledStep1
                      ? "bg-[#1D68BD] hover:bg-[#155299] active:scale-95 text-white shadow-md"
                      : "bg-slate-200 text-slate-500 cursor-not-allowed shadow-none"
                      }`}
                  >
                    <span>Continue to Details</span>
                    <ArrowRight
                      className={`w-4 h-4 transition-transform ${hasScrolledStep1 ? "group-hover:translate-x-1" : ""
                        }`}
                    />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* =========================================================================
            STEP 2: GUEST DETAILS & ORDER SUMMARY
           ========================================================================= */}
        {!poolConfig.maintenanceMode && wizardStep === 2 && !confirmedBooking && (
          <div className="space-y-4 animate-in fade-in duration-150">
            <div className="text-center space-y-1 pt-1">
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                Guest Information &amp; Summary
              </h1>
              <p className="text-xs sm:text-sm text-slate-500">
                Please enter your contact details to reserve your slot
              </p>
            </div>

            {/* Order Summary Card */}
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-100">
                Booking Summary
              </h3>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span className="font-normal">Session:</span>
                  <span className="font-medium text-slate-900">
                    {isFamily ? "Family & Group Session (Private Pool)" : "Public Swimming Session"}
                  </span>
                </div>

                <div className="flex justify-between text-slate-600">
                  <span className="font-normal">Date &amp; Time:</span>
                  <span className="font-medium text-slate-900 tabular-nums">
                    {date} • {formatTimeSlot(startTime)} – {formatTimeSlot(endTime)} ({durationHours} hr)
                  </span>
                </div>

                <div className="flex justify-between text-slate-600">
                  <span className="font-normal">Guests:</span>
                  <span className="font-medium text-slate-900 tabular-nums">
                    {guestCount} Swimmers
                  </span>
                </div>

                <div className="flex justify-between text-slate-600 pt-2 border-t border-slate-100">
                  <span className="font-normal">Total Amount:</span>
                  <span className="font-bold text-slate-900 text-sm tabular-nums">₹{computedTotal}</span>
                </div>

                <div className="flex justify-between items-center bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  <span className="font-medium text-slate-800">
                    {isFamily ? "Advance Required Online:" : "Full Amount Payable Online:"}
                  </span>
                  <span className="font-bold text-base text-[#1D68BD] tabular-nums">
                    ₹{requiredPaymentAmount}
                  </span>
                </div>

                {isFamily && remainingArrivalBalance > 0 ? (
                  <p className="text-[11px] text-slate-500 font-normal">
                    * Remaining balance of <strong>₹{remainingArrivalBalance}</strong> is payable at the counter upon arrival (Cash or UPI).
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-500 font-normal">
                    * Public swimming sessions require full payment online to lock your spots.
                  </p>
                )}

                <div className="rounded-xl bg-sky-50/70 border border-sky-200/80 p-3 text-[11px] text-slate-700 space-y-1">
                  <p className="font-semibold text-slate-900">
                    Before proceeding to checkout:
                  </p>
                  <p>
                    &bull; <strong>Mobile OTP check:</strong> We verify your mobile via a quick WhatsApp / SMS OTP before holding your slot.
                  </p>
                  <p>
                    &bull; <strong>Accepted Online Payment Methods:</strong> UPI / QR (GPay, PhonePe, Paytm), Debit &amp; Credit Cards, NetBanking, and Wallets via Cashfree.
                  </p>
                </div>
              </div>
            </div>

            {/* Guest Information Form */}
            <div id="guest-info-card" className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-3.5">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <User className="w-4 h-4 text-[#1D68BD]" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Guest Information
                </h3>
              </div>

              <div className="space-y-3.5">
                {/* Full Name */}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Full Name <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      autoComplete="name"
                      autoCapitalize="words"
                      placeholder="Enter your full name"
                      value={customerName}
                      onChange={(e) => {
                        setCustomerName(e.target.value);
                        if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: undefined }));
                        if (error) setError(null);
                      }}
                      className={`w-full pl-10 pr-3.5 py-3 sm:py-2.5 rounded-xl text-base sm:text-xs font-normal transition focus:outline-none focus:ring-2 ${fieldErrors.name
                        ? "bg-rose-50/80 border-2 border-rose-500 text-rose-950 focus:ring-rose-400/30"
                        : "bg-slate-50 border border-slate-200 text-slate-900 focus:ring-[#1D68BD]"
                        }`}
                    />
                    <User className={`w-4 h-4 absolute left-3 top-3.5 sm:top-3 pointer-events-none ${fieldErrors.name ? "text-rose-500" : "text-slate-400"}`} />
                  </div>
                  {fieldErrors.name && (
                    <p className="text-[11px] font-medium text-rose-600 mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{fieldErrors.name}</span>
                    </p>
                  )}
                </div>

                {/* Mobile & Email */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-medium text-slate-700">
                        Mobile Number <span className="text-rose-500">*</span>
                      </label>
                      {isPhoneVerified && customerPhone === verifiedPhone ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                          <Check className="w-3 h-3 stroke-[2.5]" />
                          <span>Verified</span>
                        </span>
                      ) : (
                        customerPhone.replace(/\D/g, "").length >= 10 && (
                          <button
                            type="button"
                            onClick={() => sendBookingOtp(false)}
                            disabled={otpSending}
                            className="text-[11px] font-semibold text-[#1D68BD] hover:underline"
                          >
                            {otpSending ? "Sending..." : "Verify"}
                          </button>
                        )
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type="tel"
                        required
                        inputMode="numeric"
                        maxLength={12}
                        autoComplete="tel"
                        placeholder="Enter 10-digit mobile number"
                        value={customerPhone}
                        onChange={(e) => {
                          const val = sanitizeIndianPhoneInput(e.target.value);
                          setCustomerPhone(val);
                          if (val !== verifiedPhone) {
                            setIsPhoneVerified(false);
                            setOtpProofToken(null);
                          }
                          if (fieldErrors.phone) setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                          if (error) setError(null);
                        }}
                        className={`w-full pl-10 pr-3.5 py-3 sm:py-2.5 rounded-xl text-base sm:text-xs font-medium tracking-normal tabular-nums transition focus:outline-none focus:ring-2 ${fieldErrors.phone
                          ? "bg-rose-50/80 border-2 border-rose-500 text-rose-950 focus:ring-rose-400/30"
                          : isPhoneVerified && customerPhone === verifiedPhone
                            ? "bg-emerald-50/40 border border-emerald-300 text-slate-900 focus:ring-emerald-400/30"
                            : "bg-slate-50 border border-slate-200 text-slate-900 focus:ring-[#1D68BD]"
                          }`}
                      />
                      <Phone className={`w-4 h-4 absolute left-3 top-3.5 sm:top-3 pointer-events-none ${fieldErrors.phone ? "text-rose-500" : isPhoneVerified && customerPhone === verifiedPhone ? "text-emerald-600" : "text-slate-400"}`} />
                    </div>
                    {usePhoneEmail && (
                      <PhoneEmailButton
                        purpose="NEW_BOOKING"
                        phoneNumber={customerPhone}
                        hiddenTrigger
                        onVerified={async (res) => {
                          setCustomerPhone(res.phone);
                          setVerifiedPhone(res.phone);
                          setIsPhoneVerified(true);
                          setOtpProofToken(res.otpProofToken || null);
                          setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                          setError(null);

                          if (proceedAfterOtpRef.current) {
                            proceedAfterOtpRef.current = false;
                            setProceedAfterOtp(false);
                            await executeSlotHold(res.phone);
                          }
                        }}
                        onError={(msg) => {
                          proceedAfterOtpRef.current = false;
                          setProceedAfterOtp(false);
                          setFieldErrors((prev) => ({ ...prev, phone: msg }));
                          setError(msg);
                        }}
                      />
                    )}
                    {fieldErrors.phone && (
                      <p className="text-[11px] font-medium text-rose-600 mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{fieldErrors.phone}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Email Address <span className="text-slate-400 text-[10px] font-normal">(Optional)</span>
                    </label>
                    <div className="relative">
                      <input
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        placeholder="Enter email address (optional)"
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        className="w-full pl-10 pr-3.5 py-3 sm:py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-xs font-normal text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D68BD] transition"
                      />
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3.5 sm:top-3 pointer-events-none" />
                    </div>
                  </div>
                </div>

                {/* Place / Town */}
                <div ref={placeWrapperRef}>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-medium text-slate-700">
                      Place / Town / City <span className="text-rose-500">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleUseCurrentLocation}
                      disabled={locatingPlace}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-50 hover:bg-sky-100 text-[#1D68BD] border border-sky-200/80 text-[11px] font-semibold transition active:scale-95 disabled:opacity-60 disabled:cursor-wait shrink-0"
                    >
                      {locatingPlace ? (
                        <>
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          <span>Detecting...</span>
                        </>
                      ) : (
                        <>
                          <LocateFixed className="w-3 h-3" />
                          <span>Use current location</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      placeholder="Enter your town"
                      value={customerPlace}
                      onFocus={() => {
                        if (placeOptions.length > 0) setShowPlaceDropdown(true);
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCustomerPlace(val);
                        const matches = searchLocalPoolSuggestions(val);
                        if (matches.length > 0) {
                          setPlaceOptions(matches);
                          setLocationAccuracyM(null);
                          setShowPlaceDropdown(true);
                        } else {
                          setShowPlaceDropdown(false);
                        }
                        if (fieldErrors.place) setFieldErrors((prev) => ({ ...prev, place: undefined }));
                        if (error) setError(null);
                      }}
                      className={`w-full pl-10 ${placeOptions.length > 0 ? "pr-10" : "pr-3.5"} py-3 sm:py-2.5 rounded-xl text-base sm:text-xs font-normal transition focus:outline-none focus:ring-2 ${fieldErrors.place
                        ? "bg-rose-50/80 border-2 border-rose-500 text-rose-950 focus:ring-rose-400/30"
                        : "bg-slate-50 border border-slate-200 text-slate-900 focus:ring-[#1D68BD]"
                        }`}
                    />
                    <MapPin className={`w-4 h-4 absolute left-3 top-3.5 sm:top-3 pointer-events-none ${fieldErrors.place ? "text-rose-500" : "text-slate-400"}`} />

                    {placeOptions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowPlaceDropdown((prev) => !prev)}
                        title="Choose from detected places"
                        aria-label="Choose from detected places"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition"
                      >
                        <ChevronDown className={`w-4 h-4 transition-transform ${showPlaceDropdown ? "rotate-180" : ""}`} />
                      </button>
                    )}

                    {showPlaceDropdown && placeOptions.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
                        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-100">
                          <span className="text-[11px] font-semibold text-slate-500 truncate">
                            {locationAccuracyM !== null && locationAccuracyM > 1500
                              ? `Approx. location (~${(locationAccuracyM / 1000).toFixed(1)} km) — choose or type`
                              : locationAccuracyM !== null && locationAccuracyM <= 150
                                ? `High-accuracy GPS (~${locationAccuracyM} m) — select place`
                                : "Select accurate place"}
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowPlaceDropdown(false)}
                            aria-label="Close suggestions"
                            className="p-0.5 rounded text-slate-400 hover:text-slate-700 shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                          {placeOptions.map((opt) => {
                            const isSelected =
                              customerPlace.trim().toLowerCase() === opt.name.toLowerCase();
                            const distLabel = formatDistanceLabel(opt.distanceKm);
                            return (
                              <button
                                key={`${opt.name}-${opt.label}`}
                                type="button"
                                onClick={() => {
                                  setCustomerPlace(opt.name);
                                  setShowPlaceDropdown(false);
                                  if (fieldErrors.place) {
                                    setFieldErrors((prev) => ({ ...prev, place: undefined }));
                                  }
                                  if (error) setError(null);
                                }}
                                className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 text-xs transition ${isSelected
                                    ? "bg-sky-50 text-[#1D68BD] font-semibold"
                                    : "text-slate-800 hover:bg-slate-50 font-medium"
                                  }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <MapPin
                                    className={`w-3.5 h-3.5 shrink-0 ${isSelected ? "text-[#1D68BD]" : "text-slate-400"
                                      }`}
                                  />
                                  <span className="truncate">{opt.name}</span>
                                </span>
                                <span className="flex items-center gap-1.5 shrink-0">
                                  <span className="text-[10px] font-normal text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                                    {distLabel ? `${opt.label} · ${distLabel}` : opt.label}
                                  </span>
                                  {isSelected && <Check className="w-3.5 h-3.5 text-[#1D68BD]" />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                  {fieldErrors.place && (
                    <p className="text-[11px] font-medium text-rose-600 mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{fieldErrors.place}</span>
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Special Requests <span className="text-slate-400 text-[10px] font-normal">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Any special notes or requests (optional)"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3.5 py-3 sm:py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-xs font-normal text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D68BD] transition"
                  />
                </div>
              </div>
            </div>

            {/* Sticky Bottom Bar for Step 2 */}
            <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-xl border-t border-slate-200 shadow-lg py-3 px-4 pb-safe">
              <div className="max-w-2xl mx-auto space-y-2">
                {error && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                      <span className="truncate">{error}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setError(null)}
                      className="text-rose-500 hover:text-rose-800 text-xs font-medium shrink-0"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => goToStep(1)}
                    className="py-3 px-3 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 transition active:scale-95"
                  >
                    &larr; Back
                  </button>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleProceedToPayment}
                    className="bg-[#1D68BD] hover:bg-[#155299] active:scale-95 text-white font-semibold py-3.5 px-6 rounded-xl text-sm shadow-md transition flex items-center gap-2 group shrink-0"
                  >
                    {loading ? (
                      <span>Reserving slot...</span>
                    ) : (
                      <>
                        <span>Proceed to Payment (₹{requiredPaymentAmount})</span>
                        <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* =========================================================================
            STEP 3: 15-MINUTE HOLD & CHECKOUT
           ========================================================================= */}
        {!poolConfig.maintenanceMode && wizardStep === 3 && !confirmedBooking && (
          <div className="space-y-4 animate-in fade-in duration-150">
            {/* Clean Hold Notice */}
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#1D68BD] text-white flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Slot Reserved ({holdTtlMinutes}-Minute Lock)
                  </div>
                  <div className="text-xs text-slate-600">
                    Held for <span className="font-semibold text-[#1D68BD] tabular-nums">{formatTimer(secondsRemaining)}</span>. Complete payment to confirm. Free reschedule up to{" "}
                    <strong>{poolConfig.rescheduleCutoffHours}h</strong> &amp; cancel up to{" "}
                    <strong>{poolConfig.cancellationCutoffHours}h</strong> before slot.
                  </div>
                </div>
              </div>
            </div>

            {/* Payment Details Card */}
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-4">
              <h3 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-100">
                Payment Details
              </h3>

              <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200 space-y-2 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span className="font-normal">Primary Guest:</span>
                  <span className="font-medium text-slate-900">{customerName} ({customerPhone})</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span className="font-normal">Session:</span>
                  <span className="font-medium text-slate-900 tabular-nums">{date} • {formatTimeSlot(startTime)} ({durationHours}h)</span>
                </div>
                {isFamily && computedTotal > baseAdvanceAmount && (
                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    <span className="block text-[11px] font-semibold text-slate-700">
                      Choose Payment Option
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPaymentOption("ADVANCE")}
                        className={`p-2.5 rounded-xl border text-left transition ${paymentOption === "ADVANCE"
                          ? "bg-sky-50 border-[#1D68BD] text-slate-900"
                          : "bg-white border-slate-200 text-slate-600"
                          }`}
                      >
                        <div className="font-bold text-xs tabular-nums">₹{baseAdvanceAmount} Advance</div>
                        <div className="text-[10px] text-slate-500">Pay balance at counter</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentOption("FULL")}
                        className={`p-2.5 rounded-xl border text-left transition ${paymentOption === "FULL"
                          ? "bg-sky-50 border-[#1D68BD] text-slate-900"
                          : "bg-white border-slate-200 text-slate-600"
                          }`}
                      >
                        <div className="font-bold text-xs tabular-nums">₹{computedTotal} Full</div>
                        <div className="text-[10px] text-slate-500">Nothing due on arrival</div>
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex justify-between text-slate-600 pt-2 border-t border-slate-200">
                  <span className="font-normal">Amount to Pay Now:</span>
                  <span className="font-bold text-base text-emerald-700 tabular-nums">₹{requiredPaymentAmount}</span>
                </div>
                {isFamily && remainingArrivalBalance > 0 && (
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span className="font-normal">Balance Due at Counter:</span>
                    <span className="font-medium text-slate-800 tabular-nums">₹{remainingArrivalBalance}</span>
                  </div>
                )}
              </div>

              {/* Payment Method Selector */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-700">
                  Select Payment Method
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedPayMethod("UPI")}
                    className={`py-3 px-2 rounded-xl border text-center transition active:scale-95 select-none ${selectedPayMethod === "UPI"
                      ? "bg-[#1D68BD] text-white border-[#1D68BD] font-semibold shadow-sm"
                      : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100 font-medium"
                      }`}
                  >
                    <Smartphone className="w-4 h-4 mx-auto mb-1" />
                    <span className="text-xs block">UPI / QR</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedPayMethod("CARD")}
                    className={`py-3 px-2 rounded-xl border text-center transition active:scale-95 select-none ${selectedPayMethod === "CARD"
                      ? "bg-[#1D68BD] text-white border-[#1D68BD] font-semibold shadow-sm"
                      : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100 font-medium"
                      }`}
                  >
                    <CreditCard className="w-4 h-4 mx-auto mb-1" />
                    <span className="text-xs block">Card</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedPayMethod("NETBANKING")}
                    className={`py-3 px-2 rounded-xl border text-center transition active:scale-95 select-none ${selectedPayMethod === "NETBANKING"
                      ? "bg-[#1D68BD] text-white border-[#1D68BD] font-semibold shadow-sm"
                      : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100 font-medium"
                      }`}
                  >
                    <Lock className="w-4 h-4 mx-auto mb-1" />
                    <span className="text-xs block">Net Banking</span>
                  </button>
                </div>
              </div>

              {/* Confirm Payment CTA */}
              <div className="space-y-2 pt-2">
                {secondsRemaining === 0 ? (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => executeSlotHold()}
                    className="w-full bg-amber-600 hover:bg-amber-700 text-white font-semibold py-3.5 rounded-xl text-sm shadow-md transition flex items-center justify-center gap-2"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>{loading ? "Refreshing hold..." : "Hold Expired — Refresh Slot Hold"}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleCompletePayment}
                    className="w-full bg-[#1D68BD] hover:bg-[#155299] active:scale-95 text-white font-semibold py-3.5 rounded-xl text-sm shadow-md transition flex items-center justify-center gap-2 group"
                  >
                    {loading ? (
                      <span>Confirming booking...</span>
                    ) : (
                      <>
                        <span>
                          {requiredPaymentAmount === 0
                            ? "Confirm Reservation (Pay at Counter)"
                            : `Pay ₹${requiredPaymentAmount} & Confirm Booking`}
                        </span>
                        <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => goToStep(2)}
                  className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 transition"
                >
                  &larr; Back to Details
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Clean Support Note */}
        {!confirmedBooking && (
          <div className="pt-4 pb-2 text-center space-y-1 text-xs text-slate-500">
            <div className="flex items-center justify-center gap-1.5 font-medium flex-wrap">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>{poolConfig.address || DEFAULT_FACILITY_BRANDING.address}</span>
              <span className="text-slate-300">•</span>
              <span>
                Daily {fmtCfgHour12(poolConfig.openHour)} – {fmtCfgHour12(poolConfig.closeHour)}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-normal">
              Need help or custom timing? Call / WhatsApp:{" "}
              <a
                href={toWhatsAppHref(poolConfig.contactPhone)}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[#1D68BD] hover:underline"
              >
                {poolConfig.contactPhone || DEFAULT_FACILITY_BRANDING.contactPhone}
              </a>
            </p>
          </div>
        )}

        {/* =========================================================================
            CONFIRMATION PASS (Success State)
           ========================================================================= */}
        {confirmedBooking && (
          <div className="max-w-md mx-auto space-y-4 animate-in fade-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="text-center space-y-1 pb-1">
              <div className="w-12 h-12 mx-auto rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shadow-sm">
                <CheckCircle2 className="w-7 h-7 stroke-[2.5]" />
              </div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                Booking Confirmed
              </h2>
              <p className="text-xs text-slate-500 font-normal">
                Your pool reservation is locked. Show this pass at the counter upon arrival.
              </p>
            </div>

            {/* QR Booking Pass */}
            <BookingPassCard booking={confirmedBooking} showActions={true} />

            <div className="pt-2 text-center space-y-2">
              <Link
                href={`/booking-status?ref=${confirmedBooking.id}&phone=${customerPhone}`}
                className="inline-block text-xs text-[#1D68BD] hover:underline font-semibold py-1"
              >
                Go to Self-Service &amp; Reschedule Portal &rarr;
              </Link>
              <div>
                <Link
                  href="/"
                  className="inline-block text-center text-xs text-slate-500 hover:text-slate-900 font-medium py-1 transition"
                >
                  &larr; Return to Home Page
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* Mobile Verification OTP Modal */}
        {showOtpModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in">
            <div className="w-full max-w-sm bg-white rounded-2xl p-5 sm:p-6 shadow-2xl border border-slate-100 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-sm font-bold text-slate-900 tracking-tight">Verify Mobile Number</h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowOtpModal(false);
                    setOtpError(null);
                  }}
                  className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-slate-500">
                A 4-digit verification code was sent to <strong className="text-slate-900 tabular-nums font-semibold">+91 {customerPhone.replace(/\D/g, "").slice(-10)}</strong> via WhatsApp and SMS.
              </p>

              {otpError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{otpError}</span>
                </div>
              )}

              {debugOtp && (
                <div className="p-2 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-xs flex items-center justify-between font-medium">
                  <span>Test Code: <strong className="font-mono text-xs">{debugOtp}</strong></span>
                  <button
                    type="button"
                    onClick={() => setOtpCode(debugOtp)}
                    className="px-2 py-0.5 rounded-lg bg-amber-200 text-amber-900 font-semibold text-[10px] hover:bg-amber-300 transition"
                  >
                    Auto Fill
                  </button>
                </div>
              )}

              <form onSubmit={handleVerifyBookingOtp} className="space-y-3.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">Enter 4-Digit Code</span>
                    {otpTimer > 0 ? (
                      <span className="text-slate-400 text-[11px]">
                        Resend in <strong className="tabular-nums font-semibold text-slate-600">{otpTimer}s</strong>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => sendBookingOtp(proceedAfterOtp)}
                        disabled={otpSending}
                        className="text-[11px] font-semibold text-[#1D68BD] hover:underline"
                      >
                        Resend Code
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    required
                    autoFocus
                    maxLength={4}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                    placeholder="Enter 4-digit OTP"
                    className="w-full py-2.5 px-3 bg-slate-50 border border-slate-200 rounded-xl text-center text-xl font-bold tracking-widest text-slate-900 focus:bg-white focus:border-[#1D68BD] focus:ring-2 focus:ring-[#1D68BD]/20 tabular-nums transition"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowOtpModal(false);
                      setOtpError(null);
                    }}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition"
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={otpVerifying || otpCode.length < 4}
                    className="px-4 py-2 bg-[#1D68BD] hover:bg-[#155299] active:scale-95 text-white font-semibold rounded-xl text-xs shadow-sm transition flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {otpVerifying ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Verifying...</span>
                      </>
                    ) : (
                      <>
                        <span>Verify &amp; Continue</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Simulated Checkout Confirmation Modal (Test/Staging Mode) */}
        {simulatedOrder && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm">
            <div className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl border border-slate-100 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <span className="text-[10px] uppercase tracking-wider font-bold text-[#1D68BD] block">
                    Test Checkout Gateway
                  </span>
                  <h3 className="text-base font-bold text-slate-900">Authorize Payment</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSimulatedOrder(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                  aria-label="Cancel payment"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200/80 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-500">
                  <span>Order Reference</span>
                  <span className="font-mono text-[11px] font-semibold text-slate-700">
                    {simulatedOrder.orderId.slice(0, 22)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>Method</span>
                  <span className="font-semibold text-slate-800">{selectedPayMethod}</span>
                </div>
                <div className="flex justify-between text-slate-900 pt-2 border-t border-slate-200 font-bold text-sm">
                  <span>Payable Total</span>
                  <span className="text-emerald-700 tabular-nums">₹{simulatedOrder.amount}</span>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() =>
                    verifyPaymentAndConfirm({
                      orderId: simulatedOrder.orderId,
                      paymentId: `pay_sim_${Date.now()}`,
                    })
                  }
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-3 rounded-xl text-xs shadow-sm transition flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{loading ? "Verifying..." : `Authorize ₹${simulatedOrder.amount} Payment`}</span>
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() =>
                    verifyPaymentAndConfirm({
                      orderId: simulatedOrder.orderId,
                      paymentId: `fail_sim_${Date.now()}`,
                    })
                  }
                  className="w-full bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold py-2.5 rounded-xl text-xs transition"
                >
                  Simulate Declined Payment
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

export default function BookNowPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-slate-500 text-xs font-medium">Loading booking engine...</div>}>
      <BookingContent />
    </Suspense>
  );
}
