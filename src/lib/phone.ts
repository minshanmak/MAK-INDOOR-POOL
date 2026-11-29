/**
 * Shared phone normalization and matching helpers.
 * Prevents short/empty phone IDOR bypasses and duplicate +91/raw customer records.
 */

export function normalizeIndianPhone10(rawPhone: unknown): string | null {
  if (typeof rawPhone !== "string") return null;
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.length < 10) return null;
  return digits.slice(-10);
}

/**
 * Strictly checks whether a stored phone and a queried phone represent the same 10-digit subscriber.
 * Never matches empty strings or partial suffixes (< 10 digits).
 */
export function doesPhoneMatch(storedPhone: unknown, queryPhone: unknown): boolean {
  const normStored = normalizeIndianPhone10(storedPhone);
  const normQuery = normalizeIndianPhone10(queryPhone);
  if (!normStored || !normQuery) return false;
  return normStored === normQuery;
}

/**
 * Validates YYYY-MM-DD calendar date format and real calendar validity.
 */
export function isValidIsoDate(dateStr: unknown): dateStr is string {
  if (typeof dateStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Validates HH:mm (00:00 - 23:59, plus 23:00/24:00 end boundary if allowed).
 */
export function isValidTimeSlot(timeStr: unknown, allowMidnightEnd = false): timeStr is string {
  if (typeof timeStr !== "string" || !/^\d{2}:\d{2}$/.test(timeStr)) return false;
  const [h, m] = timeStr.split(":").map(Number);
  if (allowMidnightEnd && h === 24 && m === 0) return true;
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

/**
 * Escapes a CSV cell and neutralizes spreadsheet formula injection (=, +, -, @, tab, CR).
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const needsFormulaGuard = /^[=+\-@\t\r]/.test(raw);
  const safe = needsFormulaGuard ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}
