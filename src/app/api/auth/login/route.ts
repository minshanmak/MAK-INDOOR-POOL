import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPassword, createSessionToken } from "@/lib/auth";
import { normalizeIndianPhone10 } from "@/lib/phone";
import { parseUserPermissions } from "@/lib/permissions";

export async function POST(req: NextRequest) {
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

    // Find user by normalized phone or case-insensitive email
    const user = await prisma.user.findFirst({
      where: { OR: orConditions },
    });

    if (!user) {
      return NextResponse.json(
        { error: "Invalid credentials. Please check your phone/email and password." },
        { status: 401 }
      );
    }

    // Check account status
    if (user.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "This staff account has been deactivated. Please contact the pool owner." },
        { status: 403 }
      );
    }

    const now = new Date();

    // Check temporary lockout
    if (user.lockoutUntil && user.lockoutUntil > now) {
      const waitMin = Math.ceil((user.lockoutUntil.getTime() - now.getTime()) / 60000);
      return NextResponse.json(
        { error: `Too many failed attempts. Account temporarily locked for ${waitMin} minutes.` },
        { status: 423 }
      );
    }

    // Verify password
    const isValid = await verifyPassword(password, user.passwordHash);
    if (!isValid) {
      // Reset base counter if previous lockout already expired
      const baseAttempts =
        user.lockoutUntil && user.lockoutUntil <= now ? 0 : user.failedLoginAttempts;
      const failed = baseAttempts + 1;
      const lockoutUntil = failed >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;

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
              details: `Account temporarily locked after ${failed} failed login attempts.`,
            },
          })
          .catch(() => {});
      }

      return NextResponse.json(
        {
          error:
            failed >= 5
              ? "Too many failed attempts. Account locked for 15 minutes."
              : `Invalid credentials. (${Math.max(0, 5 - failed)} attempts remaining before temporary lockout)`,
        },
        { status: 401 }
      );
    }

    // Reset failed attempts on success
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

    // Set secure HTTP-only cookie matching JWT lifetime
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
        { error: "Database connection timed out. Please try signing in again in a moment." },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "An unexpected error occurred during login." },
      { status: 500 }
    );
  }
}
