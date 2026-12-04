import { normalizeIndianPhone10 } from "@/lib/phone";

export type MembershipPlanType = "UNLIMITED_MONTHLY" | "SESSION_PACK";

export interface MembershipPlanFormInput {
  name: string;
  planType: MembershipPlanType;
  validityDays: number;
  totalSessions: number | null;
  sessionDurationHours: number;
  price: number;
}

export interface MembershipPlanPreset extends MembershipPlanFormInput {
  badge: string;
  description: string;
}

export const MEMBERSHIP_PLAN_PRESETS: MembershipPlanPreset[] = [
  {
    name: "Quarterly Unlimited Pass",
    planType: "UNLIMITED_MONTHLY",
    validityDays: 90,
    totalSessions: null,
    sessionDurationHours: 1,
    price: 3900,
    badge: "90 Days • Unlimited",
    description: "1 daily public visit for 3 months",
  },
  {
    name: "5-Session Swim Pack",
    planType: "SESSION_PACK",
    validityDays: 30,
    totalSessions: 5,
    sessionDurationHours: 1,
    price: 650,
    badge: "5 Visits • 30d",
    description: "Starter 5-punch pack for occasional swimmers",
  },
  {
    name: "20-Session Value Pack",
    planType: "SESSION_PACK",
    validityDays: 90,
    totalSessions: 20,
    sessionDurationHours: 1,
    price: 2100,
    badge: "20 Visits • 90d",
    description: "Best value punch pack valid for 90 days",
  },
  {
    name: "2-Hour Coaching 12-Pack",
    planType: "SESSION_PACK",
    validityDays: 60,
    totalSessions: 12,
    sessionDurationHours: 2,
    price: 2400,
    badge: "12 Visits • 2h/visit",
    description: "Extended 2-hour session allowance per check-in",
  },
];

export interface ValidatedMembershipPlanResult {
  error?: string;
  data?: MembershipPlanFormInput;
}

/**
 * Validates and normalizes create/update payloads for membership plans
 * across both client forms and the authoritative admin API route.
 */
export function validateMembershipPlanPayload(
  body: Record<string, any>
): ValidatedMembershipPlanResult {
  const name = String(body.name ?? "").trim();
  if (name.length < 2 || name.length > 80) {
    return { error: "Plan name must be between 2 and 80 characters." };
  }

  const rawType = String(body.planType || "UNLIMITED_MONTHLY");
  if (rawType !== "UNLIMITED_MONTHLY" && rawType !== "SESSION_PACK") {
    return { error: "Plan type must be Unlimited Days or Session Punch Pack." };
  }
  const planType: MembershipPlanType = rawType;

  const validityDays = Number(body.validityDays);
  if (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > 365) {
    return { error: "Validity days must be a whole number between 1 and 365." };
  }

  let totalSessions: number | null = null;
  if (planType === "SESSION_PACK") {
    const parsedSessions = Number(body.totalSessions);
    if (!Number.isInteger(parsedSessions) || parsedSessions < 1 || parsedSessions > 500) {
      return { error: "Total sessions must be a whole number between 1 and 500." };
    }
    totalSessions = parsedSessions;
  }

  const sessionDurationHours = Number(body.sessionDurationHours ?? 1);
  if (
    !Number.isFinite(sessionDurationHours) ||
    sessionDurationHours < 0.5 ||
    sessionDurationHours > 12 ||
    Math.round(sessionDurationHours * 2) !== sessionDurationHours * 2
  ) {
    return { error: "Duration per visit must be between 0.5 and 12 hours (in 0.5 hr steps)." };
  }

  const price = Number(body.price);
  if (!Number.isFinite(price) || price < 1 || price > 500000) {
    return { error: "Plan price must be between ₹1 and ₹5,00,000." };
  }

  return {
    data: {
      name,
      planType,
      validityDays,
      totalSessions,
      sessionDurationHours,
      price: Math.round(price * 100) / 100,
    },
  };
}

export interface ValidatedMemberPassIssueResult {
  error?: string;
  data?: {
    planId: string;
    customerName: string;
    customerPhone: string;
    customerPlace: string | null;
    notes: string | null;
    paymentMethod: "CASH" | "UPI";
  };
}

/**
 * Validates member pass issuance details before creating a Customer, MemberPass, Payment, and Receipt.
 */
export function validateMemberPassIssuePayload(
  body: Record<string, any>
): ValidatedMemberPassIssueResult {
  const planId = String(body.planId ?? "").trim();
  if (!planId) {
    return { error: "Please select an active membership plan." };
  }

  const customerName = String(body.customerName ?? "").trim();
  if (customerName.length < 2 || customerName.length > 80) {
    return { error: "Member full name must be between 2 and 80 characters." };
  }

  const rawPhone = String(body.customerPhone ?? "").trim();
  const digits = rawPhone.replace(/\D/g, "");
  const norm10 = normalizeIndianPhone10(rawPhone);
  if (!norm10 || digits.length > 13 || /^0{10}$/.test(norm10)) {
    return { error: "Please enter a valid 10-digit mobile number." };
  }

  const customerPlaceRaw = body.customerPlace !== undefined ? String(body.customerPlace ?? "").trim() : "";
  if (customerPlaceRaw.length > 80) {
    return { error: "Place must be 80 characters or fewer." };
  }

  const notesRaw = body.notes !== undefined ? String(body.notes ?? "").trim() : "";
  if (notesRaw.length > 300) {
    return { error: "Notes must be 300 characters or fewer." };
  }

  const rawMethod = body.paymentMethod === undefined ? "CASH" : String(body.paymentMethod).trim();
  if (rawMethod !== "CASH" && rawMethod !== "UPI") {
    return { error: "Payment method must be CASH or UPI." };
  }

  return {
    data: {
      planId,
      customerName,
      customerPhone: norm10,
      customerPlace: customerPlaceRaw || null,
      notes: notesRaw || null,
      paymentMethod: rawMethod,
    },
  };
}

/**
 * Computes the true lifecycle status of a pass when reactivating from SUSPENDED
 * or evaluating current expiry / remaining-session exhaustion.
 */
export function resolveMemberPassStatus(
  pass: {
    expiryDate: string;
    totalSessions?: number | null;
    remainingSessions?: number | null;
  },
  todayStr: string
): "ACTIVE" | "EXPIRED" | "EXHAUSTED" {
  if (pass.expiryDate < todayStr) {
    return "EXPIRED";
  }
  if (
    pass.totalSessions !== null &&
    pass.totalSessions !== undefined &&
    (pass.remainingSessions ?? 0) <= 0
  ) {
    return "EXHAUSTED";
  }
  return "ACTIVE";
}

export function formatPoolHour12(hour: number): string {
  const norm = ((Math.trunc(hour) % 24) + 24) % 24;
  const period = norm >= 12 ? "PM" : "AM";
  const hr = norm % 12 === 0 ? 12 : norm % 12;
  return `${hr}:00 ${period}`;
}
