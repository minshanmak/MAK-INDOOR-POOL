import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPassword, createSessionToken } from "@/lib/auth";
import { normalizeIndianPhone10 } from "@/lib/phone";
import { parseUserPermissions } from "@/lib/permissions";

const IP_RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS_PER_IP = 15;
const ipAttemptsMap = new Map<string, { count: number; resetAt: number }>();

const UNIFORM_LOGIN_ERROR = "Invalid credentials or account unavailable.";

function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

function isIpRateLimited(ip: string, nowMs: number): boolean {
  // Periodic pruning when map grows
  if (ipAttemptsMap.size > 500) {
    Array.from(ipAttemptsMap.entries()).forEach(([k, v]) => {
      if (v.resetAt <= nowMs) ipAttemptsMap.delete(k);
    });
  }
  const entry = ipAttemptsMap.get(ip);
  if (!entry || entry.resetAt <= nowMs) return false;
  return entry.count >= MAX_ATTEMPTS_PER_IP;
}

function recordFailedIpAttempt(ip: string, nowMs: number) {
  const entry = ipAttemptsMap.get(ip);
  if (!entry || entry.resetAt <= nowMs) {
    ipAttemptsMap.set(ip, { count: 1, resetAt: nowMs + IP_RATE_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export async function POST(req: NextRequest) {
  const clientIp = getClientIp(req);
  const nowMs = Date.now();

  if (isIpRateLimited(clientIp, nowMs)) {
    return NextResponse.json(
      { error: "Too many login attempts from this network. Please try again in 15 minutes." },
      { status: 429 }
    );
  }

  try {
    const body = await req.json();
    const identifier = body?.identifier;
    const password = body?.password;

    if (
      typeof identifier !== "string" ||
      typeof password !== "string" ||
      !identifier.trim() ||
      !password
    ) {
      return NextResponse.json(
        { error: "Phone or email, and password are required." },
        { status: 400 }
      );
    }

    const cleanIdentifier = identifier.trim();
    const normPhone = normalizeIndianPhone10(cleanIdentifier);

    const orConditions: any[] = [{ email: cleanIdentifier.toLowerCase() }];
    if (normPhone) {
      orConditions.push(
        { phone: normPhone },
        { phone: `+91${normPhone}` },
        { phone: `91${normPhone}` },
        { phone: cleanIdentifier }
      );
    } else {
      orConditions.push({ phone: cleanIdentifier });
    }

    const user = await prisma.user.findFirst({
      where: { OR: orConditions },
    });

    const now = new Date(nowMs);

    // Uniform response for non-existent, inactive, or locked accounts
    if (!user || user.status !== "ACTIVE" || (user.lockoutUntil && user.lockoutUntil > now)) {
      recordFailedIpAttempt(clientIp, nowMs);
      return NextResponse.json({ error: UNIFORM_LOGIN_ERROR }, { status: 401 });
    }

    const isValid = await verifyPassword(password, user.passwordHash);
    if (!isValid) {
      recordFailedIpAttempt(clientIp, nowMs);
      const baseAttempts =
        user.lockoutUntil && user.lockoutUntil <= now ? 0 : user.failedLoginAttempts;
      const failed = baseAttempts + 1;
      const lockoutUntil = failed >= 5 ? new Date(nowMs + 15 * 60 * 1000) : null;

      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: failed,
          lockoutUntil,
        },
      });

      if (failed >= 5) {
        await prisma.auditLog
          .create({
            data: {
              entityType: "USER",
              entityId: user.id,
              action: "ACCOUNT_LOCKED",
              performedByUserId: user.id,
              userRole: user.role,
              ipAddress: clientIp !== "unknown" ? clientIp : null,
              details: `Account temporarily locked after ${failed} failed login attempts.`,
            },
          })
          .catch(() => {});
      }

      return NextResponse.json({ error: UNIFORM_LOGIN_ERROR }, { status: 401 });
    }

    // Reset failed attempts on success
    ipAttemptsMap.delete(clientIp);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockoutUntil: null,
      },
    });

    await prisma.auditLog
      .create({
        data: {
          entityType: "USER",
          entityId: user.id,
          action: "STAFF_LOGIN",
          performedByUserId: user.id,
          userRole: user.role,
          ipAddress: clientIp !== "unknown" ? clientIp : null,
          details: `User ${user.name} (${user.role}) signed in successfully.`,
        },
      })
      .catch(() => {});

    const sessionToken = await createSessionToken({
      userId: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      role: user.role as "SUPER_ADMIN" | "POOL_OWNER" | "STAFF",
      permissions: user.permissions,
      tokenVersion: user.tokenVersion,
    });

    const expiryHours = Math.max(1, Number(process.env.SESSION_EXPIRY_HOURS) || 24);
    const response = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        role: user.role,
        permissions: parseUserPermissions(user.permissions),
      },
    });

    response.cookies.set("mak_session", sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * expiryHours,
      path: "/",
    });

    return response;
  } catch (err: any) {
    console.error("Login error:", err);
    const msg = String(err?.message || "");
    if (
      err?.name === "PrismaClientInitializationError" ||
      msg.includes("Can't reach database server") ||
      msg.includes("ECONNREFUSED") ||
      msg.includes("ETIMEDOUT")
    ) {
      return NextResponse.json(
        { error: "Service temporarily unavailable. Please try signing in again in a moment." },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Authentication failed. Please try again." },
      { status: 500 }
    );
  }
}
