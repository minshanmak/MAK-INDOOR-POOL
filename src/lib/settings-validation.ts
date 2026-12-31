import { validateFaqListPayload } from "@/lib/default-faqs";
import { isValidSiteImageSrc, validateSiteMediaPayload } from "@/lib/site-media";

export const DEFAULT_RECEIPT_FOOTER =
  "Shower mandatory before pool entry.\nThank you for visiting M.A.K Pool!";

export const DEFAULT_FACILITY_BRANDING = {
  poolName: "M.A.K Indoor Pool",
  address: "Kalathingalpara, Near MAK Auditorium, Moonniyur, Malappuram, Kerala 676311",
  contactPhone: "+91 99477 14716",
  contactEmail: "info@makindoorpool.com",
};

export function isValidContactPhone(phone: string): boolean {
  const trimmed = phone.trim();
  if (!/^[+\d\s()-]{7,25}$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

export function isValidContactEmail(email: string): boolean {
  const trimmed = email.trim();
  return trimmed.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function toTelHref(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `tel:+91${digits}`;
  return `tel:+${digits || "919947714716"}`;
}

export function toWhatsAppHref(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `https://wa.me/91${digits}`;
  return `https://wa.me/${digits || "919947714716"}`;
}

export interface SettingsValidationResult {
  error?: string;
  data?: {
    poolName: string;
    address: string;
    contactPhone: string;
    contactEmail: string;
    openHour: number;
    closeHour: number;
    publicEndHour: number;
    maxCapacity: number;
    defaultPublicRate: number;
    defaultFamilyBaseRate: number;
    familyBaseGuests: number;
    familyExtraRate: number;
    familyAdvanceAmount: number;
    holdTtlMinutes: number;
    maintenanceMode: boolean;
    maintenanceMessage: string | null;
    cancellationCutoffHours: number;
    rescheduleCutoffHours: number;
    receiptFooter: string | null;
    galleryData?: string;
    faqData?: string;
    siteMediaData?: string;
  };
  changedFields?: string[];
}

export interface GatewayDiagnostics {
  whatsappProvider: string;
  whatsappConfigured: boolean;
  smsProvider: string;
  smsConfigured: boolean;
  emailProvider: string;
  emailConfigured: boolean;
  appUrl: string;
}

const numOr = (val: unknown, fallback: number): number => {
  if (val === undefined || val === null || val === "") return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : NaN;
};

/**
 * Validates and normalizes pool system settings updates, enforcing
 * cross-field business invariants and computing a compact field diff.
 */
export function validateSettingsPayload(
  body: Record<string, any>,
  existing?: Record<string, any> | null
): SettingsValidationResult {
  const poolName =
    body.poolName !== undefined
      ? String(body.poolName ?? "").trim()
      : existing?.poolName || DEFAULT_FACILITY_BRANDING.poolName;
  if (poolName.length < 2 || poolName.length > 80) {
    return { error: "Pool name must be between 2 and 80 characters." };
  }

  const address =
    body.address !== undefined
      ? String(body.address ?? "").trim()
      : existing?.address || DEFAULT_FACILITY_BRANDING.address;
  if (address.length < 5 || address.length > 240) {
    return { error: "Facility address must be between 5 and 240 characters." };
  }

  const contactPhone =
    body.contactPhone !== undefined
      ? String(body.contactPhone ?? "").trim()
      : existing?.contactPhone || DEFAULT_FACILITY_BRANDING.contactPhone;
  if (!isValidContactPhone(contactPhone)) {
    return {
      error: "Contact phone must be a valid phone number (10–15 digits).",
    };
  }

  const contactEmail =
    body.contactEmail !== undefined
      ? String(body.contactEmail ?? "").trim()
      : existing?.contactEmail || DEFAULT_FACILITY_BRANDING.contactEmail;
  if (!contactEmail || !isValidContactEmail(contactEmail)) {
    return { error: "Contact email address must be valid." };
  }

  const openHour = numOr(body.openHour, existing?.openHour ?? 9);
  const closeHour = numOr(body.closeHour, existing?.closeHour ?? 23);
  const publicEndHour = numOr(body.publicEndHour, existing?.publicEndHour ?? 16);
  const maxCapacity = numOr(body.maxCapacity, existing?.maxCapacity ?? 25);
  const defaultPublicRate = numOr(body.defaultPublicRate, existing?.defaultPublicRate ?? 150);
  const defaultFamilyBaseRate = numOr(
    body.defaultFamilyBaseRate,
    existing?.defaultFamilyBaseRate ?? 1500
  );
  const familyBaseGuests = numOr(body.familyBaseGuests, existing?.familyBaseGuests ?? 12);
  const familyExtraRate = numOr(body.familyExtraRate, existing?.familyExtraRate ?? 100);
  const familyAdvanceAmount = numOr(
    body.familyAdvanceAmount,
    existing?.familyAdvanceAmount ?? 750
  );
  const holdTtlMinutes = numOr(body.holdTtlMinutes, existing?.holdTtlMinutes ?? 15);
  const cancellationCutoffHours = numOr(
    body.cancellationCutoffHours,
    existing?.cancellationCutoffHours ?? 12
  );
  const rescheduleCutoffHours = numOr(
    body.rescheduleCutoffHours,
    existing?.rescheduleCutoffHours ?? 6
  );

  const numericChecks = [
    openHour,
    closeHour,
    publicEndHour,
    maxCapacity,
    defaultPublicRate,
    defaultFamilyBaseRate,
    familyBaseGuests,
    familyExtraRate,
    familyAdvanceAmount,
    holdTtlMinutes,
    cancellationCutoffHours,
    rescheduleCutoffHours,
  ];
  if (numericChecks.some((v) => Number.isNaN(v) || v < 0)) {
    return { error: "All numeric settings must be valid non-negative numbers." };
  }

  if (
    !Number.isInteger(openHour) ||
    !Number.isInteger(closeHour) ||
    !Number.isInteger(publicEndHour) ||
    openHour < 0 ||
    openHour >= publicEndHour ||
    publicEndHour > closeHour ||
    closeHour > 24
  ) {
    return {
      error:
        "Operating hours must satisfy: 0 <= Opening Hour < Public End Hour <= Closing Hour <= 24.",
    };
  }

  if (
    maxCapacity < 1 ||
    defaultPublicRate <= 0 ||
    defaultFamilyBaseRate <= 0 ||
    familyBaseGuests < 1 ||
    holdTtlMinutes < 1
  ) {
    return {
      error:
        "Pool capacity, rates, family base guests, and hold TTL must be positive numbers.",
    };
  }

  if (!Number.isInteger(maxCapacity) || maxCapacity > 200) {
    return {
      error: "Maximum pool capacity must be a whole number between 1 and 200.",
    };
  }

  if (!Number.isInteger(familyBaseGuests)) {
    return {
      error: "Family included guest count must be a whole number.",
    };
  }

  if (!Number.isInteger(holdTtlMinutes) || holdTtlMinutes < 1 || holdTtlMinutes > 60) {
    return {
      error: "Checkout slot hold duration must be a whole number between 1 and 60 minutes.",
    };
  }

  if (
    !Number.isInteger(cancellationCutoffHours) ||
    cancellationCutoffHours < 0 ||
    cancellationCutoffHours > 168
  ) {
    return {
      error: "Cancellation cutoff must be a whole number between 0 and 168 hours.",
    };
  }

  if (
    !Number.isInteger(rescheduleCutoffHours) ||
    rescheduleCutoffHours < 0 ||
    rescheduleCutoffHours > 168
  ) {
    return {
      error: "Reschedule cutoff must be a whole number between 0 and 168 hours.",
    };
  }

  if (defaultPublicRate > 10000) {
    return { error: "Public swimming rate cannot exceed ₹10,000 / hr." };
  }

  if (defaultFamilyBaseRate > 100000) {
    return { error: "Family base rate cannot exceed ₹1,00,000 / hr." };
  }

  if (familyExtraRate > 10000) {
    return { error: "Family extra guest rate cannot exceed ₹10,000 / hr." };
  }

  if (familyAdvanceAmount > defaultFamilyBaseRate) {
    return {
      error:
        "Family advance required cannot exceed the 1-hour Family Base Rate.",
    };
  }

  if (familyBaseGuests > maxCapacity) {
    return {
      error:
        "Family included guest count cannot exceed maximum pool capacity.",
    };
  }

  if (rescheduleCutoffHours > cancellationCutoffHours) {
    return {
      error:
        "Reschedule cutoff hours cannot be greater than cancellation cutoff hours.",
    };
  }

  const maintenanceMode =
    body.maintenanceMode !== undefined
      ? Boolean(body.maintenanceMode)
      : existing?.maintenanceMode ?? false;
  const maintenanceMessage =
    body.maintenanceMessage !== undefined
      ? body.maintenanceMessage
        ? String(body.maintenanceMessage).trim()
        : null
      : existing?.maintenanceMessage ?? null;

  if (maintenanceMessage && maintenanceMessage.length > 280) {
    return {
      error: "Maintenance notice message cannot exceed 280 characters.",
    };
  }

  if (maintenanceMode && (!maintenanceMessage || maintenanceMessage.length < 5)) {
    return {
      error:
        "When Emergency Maintenance Mode is enabled, provide a customer notice message (at least 5 characters).",
    };
  }
  const receiptFooter =
    body.receiptFooter !== undefined
      ? body.receiptFooter
        ? String(body.receiptFooter).trim().slice(0, 240)
        : null
      : existing?.receiptFooter ?? null;
  const galleryData =
    body.galleryData !== undefined
      ? typeof body.galleryData === "string"
        ? body.galleryData
        : JSON.stringify(body.galleryData)
      : existing?.galleryData ?? undefined;

  let faqData: string | undefined = existing?.faqData ?? undefined;
  if (body.faqData !== undefined && body.faqData !== null && body.faqData !== "") {
    const faqValidation = validateFaqListPayload(body.faqData);
    if (!faqValidation.valid || !faqValidation.serialized) {
      return { error: faqValidation.error || "Invalid FAQ list data." };
    }
    faqData = faqValidation.serialized;
  }

  let siteMediaData: string | undefined = existing?.siteMediaData ?? undefined;
  if (
    body.siteMediaData !== undefined &&
    body.siteMediaData !== null &&
    body.siteMediaData !== ""
  ) {
    const mediaValidation = validateSiteMediaPayload(body.siteMediaData);
    if (!mediaValidation.valid || !mediaValidation.serialized) {
      return { error: mediaValidation.error || "Invalid site media configuration." };
    }
    siteMediaData = mediaValidation.serialized;
  }

  const data = {
    poolName,
    address,
    contactPhone,
    contactEmail,
    openHour,
    closeHour,
    publicEndHour,
    maxCapacity,
    defaultPublicRate,
    defaultFamilyBaseRate,
    familyBaseGuests,
    familyExtraRate,
    familyAdvanceAmount,
    holdTtlMinutes,
    maintenanceMode,
    maintenanceMessage,
    cancellationCutoffHours,
    rescheduleCutoffHours,
    receiptFooter,
    galleryData,
    faqData,
    siteMediaData,
  };

  const trackKeys: (keyof typeof data)[] = [
    "poolName",
    "address",
    "contactPhone",
    "contactEmail",
    "openHour",
    "publicEndHour",
    "closeHour",
    "maxCapacity",
    "defaultPublicRate",
    "defaultFamilyBaseRate",
    "familyBaseGuests",
    "familyExtraRate",
    "familyAdvanceAmount",
    "holdTtlMinutes",
    "cancellationCutoffHours",
    "rescheduleCutoffHours",
    "maintenanceMode",
    "maintenanceMessage",
    "receiptFooter",
    "galleryData",
    "faqData",
    "siteMediaData",
  ];

  const changedFields = trackKeys.filter((k) => {
    if (!existing) return true;
    return (existing[k] ?? null) !== (data[k] ?? null);
  });

  return { data, changedFields };
}

/**
 * Returns non-secret operational diagnostics for notification gateways.
 */
export function getGatewayDiagnostics(): GatewayDiagnostics {
  const whatsappProvider = process.env.WHATSAPP_PROVIDER || "SIMULATED";
  const smsProvider = process.env.SMS_PROVIDER || "SIMULATED";
  const emailProvider = process.env.EMAIL_PROVIDER || "SIMULATED";

  const whatsappConfigured =
    (whatsappProvider === "META_CLOUD" &&
      Boolean(process.env.WHATSAPP_API_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID)) ||
    (whatsappProvider === "TWILIO" &&
      Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN));

  const smsConfigured =
    (smsProvider === "FAST2SMS" && Boolean(process.env.FAST2SMS_API_KEY)) ||
    (smsProvider === "TEXTBEE" && Boolean((process.env.TEXTBEE_API_KEY || "").trim())) ||
    (smsProvider === "TWILIO" &&
      Boolean(
        process.env.TWILIO_ACCOUNT_SID &&
          process.env.TWILIO_AUTH_TOKEN &&
          process.env.TWILIO_FROM_PHONE
      ));

  const emailConfigured = emailProvider !== "SIMULATED";

  return {
    whatsappProvider,
    whatsappConfigured,
    smsProvider,
    smsConfigured,
    emailProvider,
    emailConfigured,
    appUrl: process.env.NEXT_PUBLIC_APP_URL || "https://makindoorpool.vercel.app",
  };
}

export type SettingsSection =
  | "general"
  | "pricing"
  | "hours"
  | "rules"
  | "addons"
  | "receipts"
  | "gallery"
  | "faqs"
  | "system";

export interface SettingsSectionValidation {
  fields: {
    nameInvalid: boolean;
    phoneInvalid: boolean;
    emailInvalid: boolean;
    addressInvalid: boolean;
    publicRateInvalid: boolean;
    familyBaseInvalid: boolean;
    baseGuestsInvalid: boolean;
    extraRateInvalid: boolean;
    advanceInvalid: boolean;
    openInvalid: boolean;
    publicEndInvalid: boolean;
    closeInvalid: boolean;
    capInvalid: boolean;
    holdInvalid: boolean;
    cancelInvalid: boolean;
    rescheduleInvalid: boolean;
    receiptFooterInvalid: boolean;
    maintenanceMessageInvalid: boolean;
  };
  sectionInvalid: Record<SettingsSection, boolean>;
  firstInvalidSection: SettingsSection | null;
}

/**
 * Evaluates per-field and per-section validation flags for the Admin Settings UI
 * using identical business invariants to `validateSettingsPayload`.
 */
export function getSettingsValidationMap(s: {
  poolName: string;
  address: string;
  contactPhone: string;
  contactEmail: string;
  openHour: number;
  closeHour: number;
  publicEndHour: number;
  maxCapacity: number;
  defaultPublicRate: number;
  defaultFamilyBaseRate: number;
  familyBaseGuests: number;
  familyExtraRate: number;
  familyAdvanceAmount: number;
  holdTtlMinutes: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  cancellationCutoffHours: number;
  rescheduleCutoffHours: number;
  receiptFooter: string;
}): SettingsSectionValidation {
  const nameLen = String(s.poolName ?? "").trim().length;
  const addrLen = String(s.address ?? "").trim().length;
  const nameInvalid = nameLen < 2 || nameLen > 80;
  const phoneInvalid = !isValidContactPhone(String(s.contactPhone ?? ""));
  const emailInvalid = !isValidContactEmail(String(s.contactEmail ?? ""));
  const addressInvalid = addrLen < 5 || addrLen > 240;

  const publicRateInvalid =
    !Number.isFinite(s.defaultPublicRate) || s.defaultPublicRate <= 0 || s.defaultPublicRate > 10000;
  const familyBaseInvalid =
    !Number.isFinite(s.defaultFamilyBaseRate) ||
    s.defaultFamilyBaseRate <= 0 ||
    s.defaultFamilyBaseRate > 100000;
  const baseGuestsInvalid =
    !Number.isInteger(s.familyBaseGuests) ||
    s.familyBaseGuests < 1 ||
    (Number.isFinite(s.maxCapacity) && s.familyBaseGuests > s.maxCapacity);
  const extraRateInvalid =
    !Number.isFinite(s.familyExtraRate) || s.familyExtraRate < 0 || s.familyExtraRate > 10000;
  const advanceInvalid =
    !Number.isFinite(s.familyAdvanceAmount) ||
    s.familyAdvanceAmount < 0 ||
    (Number.isFinite(s.defaultFamilyBaseRate) && s.familyAdvanceAmount > s.defaultFamilyBaseRate);

  const openInvalid =
    !Number.isInteger(s.openHour) ||
    s.openHour < 0 ||
    (Number.isFinite(s.publicEndHour) ? s.openHour >= s.publicEndHour : false);
  const publicEndInvalid =
    !Number.isInteger(s.publicEndHour) ||
    (Number.isFinite(s.openHour) && s.publicEndHour <= s.openHour) ||
    (Number.isFinite(s.closeHour) && s.publicEndHour > s.closeHour);
  const closeInvalid =
    !Number.isInteger(s.closeHour) ||
    (Number.isFinite(s.publicEndHour) && s.closeHour < s.publicEndHour) ||
    s.closeHour > 24;
  const capInvalid =
    !Number.isInteger(s.maxCapacity) ||
    s.maxCapacity < 1 ||
    s.maxCapacity > 200 ||
    (Number.isFinite(s.familyBaseGuests) && s.maxCapacity < s.familyBaseGuests);

  const holdInvalid =
    !Number.isInteger(s.holdTtlMinutes) || s.holdTtlMinutes < 1 || s.holdTtlMinutes > 60;
  const cancelInvalid =
    !Number.isInteger(s.cancellationCutoffHours) ||
    s.cancellationCutoffHours < 0 ||
    s.cancellationCutoffHours > 168;
  const rescheduleInvalid =
    !Number.isInteger(s.rescheduleCutoffHours) ||
    s.rescheduleCutoffHours < 0 ||
    s.rescheduleCutoffHours > 168 ||
    (Number.isFinite(s.cancellationCutoffHours) &&
      s.rescheduleCutoffHours > s.cancellationCutoffHours);

  const receiptFooterInvalid = String(s.receiptFooter ?? "").trim().length > 240;
  const msgLen = String(s.maintenanceMessage ?? "").trim().length;
  const maintenanceMessageInvalid =
    msgLen > 280 || (Boolean(s.maintenanceMode) && msgLen < 5);

  const sectionInvalid: Record<SettingsSection, boolean> = {
    general: nameInvalid || phoneInvalid || emailInvalid || addressInvalid,
    pricing:
      publicRateInvalid ||
      familyBaseInvalid ||
      baseGuestsInvalid ||
      extraRateInvalid ||
      advanceInvalid,
    hours: openInvalid || publicEndInvalid || closeInvalid || capInvalid,
    rules: holdInvalid || cancelInvalid || rescheduleInvalid,
    addons: false,
    receipts: receiptFooterInvalid,
    gallery: false,
    faqs: false,
    system: maintenanceMessageInvalid,
  };

  const order: SettingsSection[] = [
    "general",
    "pricing",
    "hours",
    "rules",
    "receipts",
    "system",
  ];
  const firstInvalidSection = order.find((sec) => sectionInvalid[sec]) || null;

  return {
    fields: {
      nameInvalid,
      phoneInvalid,
      emailInvalid,
      addressInvalid,
      publicRateInvalid,
      familyBaseInvalid,
      baseGuestsInvalid,
      extraRateInvalid,
      advanceInvalid,
      openInvalid,
      publicEndInvalid,
      closeInvalid,
      capInvalid,
      holdInvalid,
      cancelInvalid,
      rescheduleInvalid,
      receiptFooterInvalid,
      maintenanceMessageInvalid,
    },
    sectionInvalid,
    firstInvalidSection,
  };
}

export function isValidGalleryImageUrl(src: string): boolean {
  return isValidSiteImageSrc(src);
}
