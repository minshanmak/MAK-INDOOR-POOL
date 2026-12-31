/**
 * Prevents leaking internal Prisma, database, filesystem, or third-party stack details
 * to API clients while preserving explicit, single-line domain validation messages.
 */
const INTERNAL_ERROR_PATTERNS = [
  /prisma/i,
  /invocation/i,
  /enotfound/i,
  /econnrefused/i,
  /econnreset/i,
  /etimedout/i,
  /postgres/i,
  /neon\.tech/i,
  /database/i,
  /\bsql\b/i,
  /cannot read properties/i,
  /typeerror/i,
  /referenceerror/i,
  /syntaxerror/i,
  /fetch failed/i,
  /getaddrinfo/i,
  /unique constraint/i,
  /foreign key constraint/i,
  /[\r\n]/,
];

export function getSafeClientError(err: unknown, fallback: string): string {
  if (!err || typeof err !== "object") return fallback;

  const anyErr = err as { name?: unknown; code?: unknown; message?: unknown };
  const name = typeof anyErr.name === "string" ? anyErr.name : "";
  const code = typeof anyErr.code === "string" ? anyErr.code : "";
  const message = typeof anyErr.message === "string" ? anyErr.message.trim() : "";

  if (!message || message.length > 220) return fallback;
  if (name.includes("Prisma") || /^P\d{4}$/.test(code)) return fallback;

  for (const pattern of INTERNAL_ERROR_PATTERNS) {
    if (pattern.test(message)) return fallback;
  }

  return message;
}
