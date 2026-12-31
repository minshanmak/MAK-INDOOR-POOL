import { SignJWT, jwtVerify } from "jose";

function getJwtSecretBytes(): Uint8Array {
  const envSecret = process.env.JWT_SECRET;
  if (!envSecret && process.env.NODE_ENV === "production") {
    throw new Error("CRITICAL SECURITY ERROR: JWT_SECRET environment variable must be set in production.");
  }
  const secret =
    envSecret || "mak_pool_development_jwt_secret_key_32_characters_long_min_security";
  return new TextEncoder().encode(secret);
}

export interface SessionPayload {
  userId: string;
  name: string;
  phone: string;
  email?: string | null;
  role: "SUPER_ADMIN" | "POOL_OWNER" | "STAFF";
  permissions: string; // JSON string
  tokenVersion?: number;
}

export async function createSessionToken(payload: SessionPayload): Promise<string> {
  const expiryHours = Math.max(1, Number(process.env.SESSION_EXPIRY_HOURS) || 24);
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${expiryHours}h`)
    .sign(getJwtSecretBytes());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes());
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}

/**
 * Short-lived cryptographic proof token issued upon successful OTP verification.
 * Prevents unauthenticated API callers from bypassing SMS/WhatsApp OTP checks.
 */
export async function createOtpProofToken(
  phone10: string,
  purpose: "NEW_BOOKING" | "LOOKUP" = "NEW_BOOKING"
): Promise<string> {
  return new SignJWT({ phone: phone10, purpose, tokenType: "OTP_PROOF" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30m")
    .sign(getJwtSecretBytes());
}

export async function verifyOtpProofToken(
  token: unknown,
  expectedPhone10: string,
  expectedPurpose?: "NEW_BOOKING" | "LOOKUP"
): Promise<boolean> {
  if (typeof token !== "string" || !token) return false;
  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes());
    if (payload.tokenType !== "OTP_PROOF") return false;
    if (payload.phone !== expectedPhone10) return false;
    if (expectedPurpose && payload.purpose !== expectedPurpose) return false;
    return true;
  } catch {
    return false;
  }
}
