import { cookies } from "next/headers";
import { verifySessionToken, type SessionPayload } from "./jwt";
import { prisma } from "./prisma";

/**
 * Returns the authenticated staff/admin user after validating both the signed
 * session cookie AND the user's current database status/role/permissions/tokenVersion.
 */
export async function getCurrentUser(): Promise<SessionPayload | null> {
  const cookieStore = cookies();
  const token = cookieStore.get("mak_session")?.value;
  if (!token) return null;

  const payload = await verifySessionToken(token);
  if (!payload?.userId) return null;

  try {
    const dbUser = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        role: true,
        permissions: true,
        status: true,
        tokenVersion: true,
      },
    });

    if (!dbUser || dbUser.status !== "ACTIVE") {
      return null;
    }

    const tokenVer = typeof payload.tokenVersion === "number" ? payload.tokenVersion : 1;
    if (tokenVer !== dbUser.tokenVersion) {
      return null;
    }

    return {
      userId: dbUser.id,
      name: dbUser.name,
      phone: dbUser.phone,
      email: dbUser.email,
      role: dbUser.role as SessionPayload["role"],
      permissions: dbUser.permissions,
      tokenVersion: dbUser.tokenVersion,
    };
  } catch {
    return null;
  }
}
