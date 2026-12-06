const VALID_TX_REF_REGEX = /^[A-Za-z0-9][A-Za-z0-9._:/-]{2,63}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validates optional user/gateway-supplied transaction references (UTR, TRX, CTR, etc.).
 */
export function normalizeTransactionRef(raw: unknown): {
  valid: boolean;
  value?: string;
  error?: string;
} {
  if (raw === undefined || raw === null) {
    return { valid: true, value: undefined };
  }
  const trimmed = String(raw).trim();
  if (!trimmed) {
    return { valid: true, value: undefined };
  }
  if (trimmed.length < 3 || trimmed.length > 64) {
    return {
      valid: false,
      error: "Transaction reference must be between 3 and 64 characters.",
    };
  }
  if (!VALID_TX_REF_REGEX.test(trimmed)) {
    return {
      valid: false,
      error:
        "Transaction reference may only contain letters, numbers, and - _ . : / characters.",
    };
  }
  return { valid: true, value: trimmed };
}

/**
 * Returns true if the value matches a raw internal UUID rather than a human-readable payment reference.
 */
export function isUuidLikeRef(val?: string | null): boolean {
  return Boolean(val && UUID_REGEX.test(val.trim()));
}

/**
 * Formats a stored payment transactionRef cleanly for ledger display, replacing missing
 * or raw UUID values with a compact PAY-XXXXXXXX code.
 */
export function formatDisplayTransactionRef(
  txRef?: string | null,
  fallbackId?: string | null
): string {
  const trimmed = (txRef || "").trim();
  if (trimmed && trimmed !== "-" && !isUuidLikeRef(trimmed)) {
    return trimmed;
  }
  const cleanFallback = (fallbackId || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase();
  return cleanFallback ? `PAY-${cleanFallback}` : "-";
}
