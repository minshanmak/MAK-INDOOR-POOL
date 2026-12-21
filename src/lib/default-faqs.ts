export type FaqCategory = "SESSIONS" | "PRICING" | "BOOKING" | "SAFETY";

export interface FaqItem {
  id: string;
  category: FaqCategory;
  question: string;
  answer: string;
}

export const FAQ_CATEGORIES = [
  { id: "ALL", label: "All Questions" },
  { id: "SESSIONS", label: "Sessions & Timing" },
  { id: "PRICING", label: "Pricing & Advance" },
  { id: "BOOKING", label: "Booking & Rescheduling" },
  { id: "SAFETY", label: "Safety & Hygiene" },
] as const;

export const FAQ_CATEGORY_LABELS: Record<FaqCategory, string> = {
  SESSIONS: "Sessions & Timing",
  PRICING: "Pricing & Advance",
  BOOKING: "Booking & Rescheduling",
  SAFETY: "Safety & Hygiene",
};

const VALID_FAQ_CATEGORIES = new Set<FaqCategory>([
  "SESSIONS",
  "PRICING",
  "BOOKING",
  "SAFETY",
]);

export interface FaqTemplateParams {
  publicHoursLabel?: string;
  fullHoursLabel?: string;
  publicRate?: number;
  poolCapacity?: number;
  familyBaseRate?: number;
  familyBaseGuests?: number;
  familyExtraRate?: number;
  familyAdvanceAmount?: number;
  holdTtlMinutes?: number;
  rescheduleCutoffHours?: number;
}

function formatHour12(hour: number): string {
  const h = ((Number(hour) % 24) + 24) % 24;
  if (h === 0) return "12:00 AM";
  if (h === 12) return "12:00 PM";
  return h > 12 ? `${h - 12}:00 PM` : `${h}:00 AM`;
}

export function buildFaqTemplateParamsFromSettings(s?: {
  openHour?: number;
  publicEndHour?: number;
  closeHour?: number;
  defaultPublicRate?: number;
  maxCapacity?: number;
  defaultFamilyBaseRate?: number;
  familyBaseGuests?: number;
  familyExtraRate?: number;
  familyAdvanceAmount?: number;
  holdTtlMinutes?: number;
  rescheduleCutoffHours?: number;
} | null): FaqTemplateParams {
  const open = s?.openHour ?? 9;
  const pubEnd = s?.publicEndHour ?? 16;
  const close = s?.closeHour ?? 23;
  return {
    publicHoursLabel: `${formatHour12(open)} – ${formatHour12(pubEnd)}`,
    fullHoursLabel: `${formatHour12(open)} – ${formatHour12(close)}`,
    publicRate: s?.defaultPublicRate ?? 150,
    poolCapacity: s?.maxCapacity ?? 25,
    familyBaseRate: s?.defaultFamilyBaseRate ?? 1500,
    familyBaseGuests: s?.familyBaseGuests ?? 12,
    familyExtraRate: s?.familyExtraRate ?? 100,
    familyAdvanceAmount: s?.familyAdvanceAmount ?? 750,
    holdTtlMinutes: s?.holdTtlMinutes ?? 15,
    rescheduleCutoffHours: s?.rescheduleCutoffHours ?? 6,
  };
}

export function getDefaultFaqs(params: FaqTemplateParams = {}): FaqItem[] {
  const publicHoursLabel = params.publicHoursLabel ?? "9:00 AM – 4:00 PM";
  const fullHoursLabel = params.fullHoursLabel ?? "9:00 AM – 11:00 PM";
  const publicRate = params.publicRate ?? 150;
  const poolCapacity = params.poolCapacity ?? 25;
  const familyBaseRate = params.familyBaseRate ?? 1500;
  const familyBaseGuests = params.familyBaseGuests ?? 12;
  const familyExtraRate = params.familyExtraRate ?? 100;
  const familyAdvanceAmount = params.familyAdvanceAmount ?? 750;
  const holdTtlMinutes = params.holdTtlMinutes ?? 15;
  const rescheduleCutoffHours = params.rescheduleCutoffHours ?? 6;

  return [
    {
      id: "faq-1",
      category: "SESSIONS",
      question: "What is the difference between Public Swimming and Exclusive Family Booking?",
      answer: `Public Swimming (${publicHoursLabel}) is open to individual visitors and charges ₹${publicRate}/person/hour with shared pool access (max ${poolCapacity} swimmers). Exclusive Family Booking (${fullHoursLabel} full day & evening) reserves the entire pool 100% exclusively for your group (₹${familyBaseRate.toLocaleString("en-IN")}/hr up to ${familyBaseGuests} persons, +₹${familyExtraRate}/hr for extra guests). No strangers or outside swimmers are admitted during family slots.`,
    },
    {
      id: "faq-2",
      category: "SESSIONS",
      question: "Is access to the Kids Pool included in my booking?",
      answer:
        "Yes, access to both the Main Pool and the shallow Kids Pool is completely included with every booking at no extra cost. Whether you book a Public Swimming pass or an Exclusive Family session, your family has full access to the Kids Pool (adult supervision is required for children under 12).",
    },
    {
      id: "faq-3",
      category: "PRICING",
      question: "How much advance payment is required for family bookings?",
      answer: `A flat advance of ₹${familyAdvanceAmount.toLocaleString("en-IN")} is required at the time of online reservation to hold and lock your slot (held for ${holdTtlMinutes} minutes during checkout). The remaining balance can be paid upon arrival at the pool counter via Cash or UPI.`,
    },
    {
      id: "faq-4",
      category: "BOOKING",
      question: "Can I reschedule my booking if my plans change?",
      answer:
        rescheduleCutoffHours === 0
          ? "Yes! You can reschedule your booking online anytime before your confirmed start time without any fee, as long as another slot is available."
          : `Yes! You can reschedule your booking online up to ${rescheduleCutoffHours} hour${rescheduleCutoffHours === 1 ? "" : "s"} before your confirmed start time without any fee, as long as another slot is available.`,
    },
    {
      id: "faq-5",
      category: "SAFETY",
      question: "Are swimming costumes / outfits provided or required?",
      answer:
        "Proper synthetic or nylon swimwear (swimsuits, swim trunks, rashguards, burkinis) is mandatory for water hygiene. We also have sanitized rental costumes and swimming caps available at the reception counter for a nominal fee.",
    },
    {
      id: "faq-6",
      category: "SAFETY",
      question: "Is the pool deep? Is it safe for non-swimmers and toddlers?",
      answer:
        "The pool features a gradual slope from a shallow 2.5 ft entry zone (ideal for children and beginners) up to 5 ft in the deep section. Flotation rings and kids life jackets are provided free of charge.",
    },
    {
      id: "faq-7",
      category: "SAFETY",
      question: "How clean is the water?",
      answer:
        "We maintain hospital-grade water hygiene with continuous sand filtration and UV sterilizers. Our duty staff tests and logs the pH (7.2–7.6) and chlorine levels twice daily before shifts begin.",
    },
  ];
}

export const DEFAULT_FAQS: FaqItem[] = getDefaultFaqs();

/**
 * Parses serialized FAQ JSON stored in PoolSetting.faqData, falling back safely to defaults.
 */
export function parseFaqItems(
  rawJson: string | null | undefined,
  params?: FaqTemplateParams
): FaqItem[] {
  if (!rawJson) return getDefaultFaqs(params);
  try {
    const parsed = JSON.parse(rawJson);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const cleaned: FaqItem[] = [];
      for (let i = 0; i < parsed.length; i++) {
        const entry = parsed[i];
        if (!entry || typeof entry !== "object") continue;
        const question = String(entry.question || "").trim();
        const answer = String(entry.answer || "").trim();
        if (!question || !answer) continue;
        const category = VALID_FAQ_CATEGORIES.has(entry.category)
          ? (entry.category as FaqCategory)
          : "SESSIONS";
        cleaned.push({
          id: String(entry.id || `faq-${i + 1}`).trim() || `faq-${i + 1}`,
          category,
          question,
          answer,
        });
      }
      if (cleaned.length > 0) return cleaned;
    }
  } catch (err) {
    console.error("Failed to parse FAQ JSON", err);
  }
  return getDefaultFaqs(params);
}

/**
 * Validates and normalizes FAQ array/JSON submitted from Admin Settings.
 */
export function validateFaqListPayload(raw: unknown): {
  valid: boolean;
  serialized?: string;
  items?: FaqItem[];
  error?: string;
} {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return { valid: false, error: "FAQ data must be valid JSON." };
    }
  }

  if (!Array.isArray(list)) {
    return { valid: false, error: "FAQ data must be a list of questions and answers." };
  }
  if (list.length === 0) {
    return { valid: false, error: "Keep at least 1 FAQ item or reset to defaults." };
  }
  if (list.length > 40) {
    return { valid: false, error: "Maximum 40 FAQ items are allowed." };
  }

  const normalized: FaqItem[] = [];
  for (let i = 0; i < list.length; i++) {
    const row = list[i] as Record<string, any> | null;
    if (!row || typeof row !== "object") {
      return { valid: false, error: `FAQ item #${i + 1} is invalid.` };
    }
    const question = String(row.question ?? "").trim();
    const answer = String(row.answer ?? "").trim();
    const category = String(row.category ?? "").trim() as FaqCategory;

    if (question.length < 3 || question.length > 200) {
      return {
        valid: false,
        error: `FAQ #${i + 1}: Question must be between 3 and 200 characters.`,
      };
    }
    if (answer.length < 5 || answer.length > 1000) {
      return {
        valid: false,
        error: `FAQ #${i + 1}: Answer must be between 5 and 1000 characters.`,
      };
    }
    if (!VALID_FAQ_CATEGORIES.has(category)) {
      return {
        valid: false,
        error: `FAQ #${i + 1}: Choose a valid FAQ category.`,
      };
    }

    const id =
      String(row.id ?? `faq-${i + 1}`)
        .trim()
        .slice(0, 64) || `faq-${i + 1}`;
    normalized.push({ id, category, question, answer });
  }

  return {
    valid: true,
    items: normalized,
    serialized: JSON.stringify(normalized),
  };
}
