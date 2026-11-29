import bcrypt from "bcryptjs";
export type { SessionPayload } from "./jwt";
export {
  createSessionToken,
  verifySessionToken,
  createOtpProofToken,
  verifyOtpProofToken,
} from "./jwt";

/** Hash a plaintext password using bcrypt. */
export async function hashPassword(plainText: string): Promise<string> {
  return bcrypt.hash(plainText, 10);
}

/** Verify a plaintext password against a stored bcrypt hash. */
export async function verifyPassword(plainText: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plainText, hash);
}
