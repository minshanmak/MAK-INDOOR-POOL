import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth";
import { hasPermission, parseUserPermissions, PERMISSIONS } from "@/lib/permissions";
import { normalizeIndianPhone10 } from "@/lib/phone";
import { isValidContactEmail } from "@/lib/settings-validation";

const SAFE_USER_SELECT = {
  id: true,
  name: true,
  phone: true,
  email: true,
  role: true,
  status: true,
  permissions: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasPermission(user.role, user.permissions, PERMISSIONS.STAFF_MANAGE)) {
    return NextResponse.json(
      { error: "Forbidden: Staff management requires Owner privileges" },
      { status: 403 }
    );
  }

  const staff = await prisma.user.findMany({
    select: SAFE_USER_SELECT,
    orderBy: { createdAt: "asc" },
  });

  return NextResponse.json({
    currentUserRole: user.role,
    currentUserId: user.userId,
    staff: staff.map((s) => ({
      ...s,
      permissions: parseUserPermissions(s.permissions),
    })),
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.STAFF_MANAGE)) {
    return NextResponse.json({ error: "Forbidden: Owner only action" }, { status: 403 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }
  const { action, userId, name, phone, email, password, role, permissions, status } = body;

  if (action === "CREATE") {
    if (!name || String(name).trim().length < 2 || !phone || !password) {
      return NextResponse.json(
        { error: "Name (min 2 chars), phone, and initial password are required." },
        { status: 400 }
      );
    }

    if (String(password).trim().length < 10) {
      return NextResponse.json(
        { error: "Initial password must be at least 10 non-whitespace characters." },
        { status: 400 }
      );
    }

    const normPhone = normalizeIndianPhone10(phone);
    if (!normPhone) {
      return NextResponse.json(
        { error: "Please provide a valid 10-digit mobile number." },
        { status: 400 }
      );
    }

    const cleanEmail =
      typeof email === "string" && email.trim() ? email.trim().toLowerCase() : null;
    if (cleanEmail && !isValidContactEmail(cleanEmail)) {
      return NextResponse.json(
        { error: "Please enter a valid email address (or leave blank)." },
        { status: 400 }
      );
    }
    const targetRole =
      role === "POOL_OWNER" || role === "SUPER_ADMIN" || role === "STAFF"
        ? role
        : "STAFF";

    if (targetRole === "SUPER_ADMIN" && user.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { error: "Only an existing Super Admin can create a Super Admin account." },
        { status: 403 }
      );
    }

    const orConditions: any[] = [
      { phone: normPhone },
      { phone: `+91${normPhone}` },
      { phone: `91${normPhone}` },
    ];
    if (cleanEmail) {
      orConditions.push({ email: cleanEmail });
    }

    const existing = await prisma.user.findFirst({
      where: { OR: orConditions },
    });
    if (existing) {
      return NextResponse.json(
        { error: "A user with this phone or email already exists." },
        { status: 400 }
      );
    }

    const rawPerms = Array.isArray(permissions)
      ? permissions.filter((p): p is string => typeof p === "string")
      : [];
    const cleanPermissions =
      targetRole === "STAFF" && rawPerms.length === 0 ? ["NONE"] : rawPerms;

    const passwordHash = await hashPassword(String(password));
    const newUser = await prisma.user.create({
      data: {
        name: String(name).trim(),
        phone: normPhone,
        email: cleanEmail,
        passwordHash,
        role: targetRole,
        status: "ACTIVE",
        permissions: JSON.stringify(cleanPermissions),
      },
      select: SAFE_USER_SELECT,
    });

    await prisma.auditLog.create({
      data: {
        entityType: "USER",
        entityId: newUser.id,
        action: "CREATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Created new staff account for ${newUser.name} (${normPhone}) with role ${targetRole}`,
      },
    });

    return NextResponse.json({
      success: true,
      user: {
        ...newUser,
        permissions: parseUserPermissions(newUser.permissions),
      },
    });
  }

  if (action === "UPDATE_STATUS") {
    if (!userId || !status) {
      return NextResponse.json(
        { error: "userId and status are required." },
        { status: 400 }
      );
    }
    if (status !== "ACTIVE" && status !== "INACTIVE" && status !== "SUSPENDED") {
      return NextResponse.json({ error: "Invalid account status." }, { status: 400 });
    }
    if (userId === user.userId && status !== "ACTIVE") {
      return NextResponse.json(
        { error: "You cannot deactivate your own logged-in account." },
        { status: 400 }
      );
    }

    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) {
      return NextResponse.json({ error: "Staff account not found." }, { status: 404 });
    }
    if (target.role === "SUPER_ADMIN" && user.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { error: "Forbidden: Cannot modify Super Admin account." },
        { status: 403 }
      );
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        status,
        ...(status !== "ACTIVE" ? { tokenVersion: { increment: 1 } } : {}),
      },
      select: SAFE_USER_SELECT,
    });

    await prisma.auditLog.create({
      data: {
        entityType: "USER",
        entityId: updated.id,
        action: "UPDATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Changed status of user ${updated.name} to ${status}`,
      },
    });

    return NextResponse.json({
      success: true,
      user: {
        ...updated,
        permissions: parseUserPermissions(updated.permissions),
      },
    });
  }

  if (action === "UPDATE_PERMISSIONS") {
    if (!userId || !Array.isArray(permissions)) {
      return NextResponse.json(
        { error: "userId and permissions array are required." },
        { status: 400 }
      );
    }

    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) {
      return NextResponse.json({ error: "Staff account not found." }, { status: 404 });
    }
    if (target.role === "SUPER_ADMIN" && user.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { error: "Forbidden: Cannot modify Super Admin permissions." },
        { status: 403 }
      );
    }

    const rawClean = permissions.filter((p): p is string => typeof p === "string");
    const nextRole =
      role === "STAFF" || role === "POOL_OWNER" || role === "SUPER_ADMIN"
        ? role
        : target.role;
    if (nextRole === "SUPER_ADMIN" && user.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { error: "Only Super Admin can promote an account to Super Admin." },
        { status: 403 }
      );
    }

    // Empty array on STAFF revokes all permissions via explicit ["NONE"] marker unless resetToDefaults is requested
    const resetToDefaults = Boolean(body.resetToDefaults);
    const cleanPermissions =
      nextRole === "STAFF" && rawClean.length === 0 && !resetToDefaults
        ? ["NONE"]
        : rawClean;

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        role: nextRole,
        permissions: JSON.stringify(cleanPermissions),
      },
      select: SAFE_USER_SELECT,
    });

    await prisma.auditLog.create({
      data: {
        entityType: "USER",
        entityId: updated.id,
        action: "UPDATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Updated role (${nextRole}) and permissions (${cleanPermissions.join(", ") || "default"}) for ${updated.name}`,
      },
    });

    return NextResponse.json({
      success: true,
      user: {
        ...updated,
        permissions: parseUserPermissions(updated.permissions),
      },
    });
  }

  if (action === "RESET_PASSWORD") {
    if (!userId || !password || String(password).trim().length < 10) {
      return NextResponse.json(
        { error: "userId and new password (min 10 non-whitespace characters) are required." },
        { status: 400 }
      );
    }

    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) {
      return NextResponse.json({ error: "Staff account not found." }, { status: 404 });
    }
    if (target.role === "SUPER_ADMIN" && user.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { error: "Forbidden: Cannot reset Super Admin password." },
        { status: 403 }
      );
    }

    const passwordHash = await hashPassword(String(password));
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash,
        failedLoginAttempts: 0,
        lockoutUntil: null,
        tokenVersion: { increment: 1 },
      },
      select: SAFE_USER_SELECT,
    });

    await prisma.auditLog.create({
      data: {
        entityType: "USER",
        entityId: updated.id,
        action: "OVERRIDE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Reset password and cleared lockouts for ${updated.name}`,
      },
    });

    return NextResponse.json({ success: true, user: updated });
  }

  if (action === "UPDATE_PROFILE") {
    if (!userId) {
      return NextResponse.json({ error: "userId is required." }, { status: 400 });
    }

    const cleanName = typeof name === "string" ? name.trim() : "";
    if (cleanName.length < 2 || cleanName.length > 80) {
      return NextResponse.json(
        { error: "Name must be between 2 and 80 characters." },
        { status: 400 }
      );
    }

    const rawEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (rawEmail && !isValidContactEmail(rawEmail)) {
      return NextResponse.json(
        { error: "Please enter a valid email address (or leave blank)." },
        { status: 400 }
      );
    }

    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) {
      return NextResponse.json({ error: "Staff account not found." }, { status: 404 });
    }
    if (target.role === "SUPER_ADMIN" && user.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { error: "Forbidden: Only a Super Admin can edit a Super Admin account." },
        { status: 403 }
      );
    }

    let nextPhone = target.phone;
    if (typeof phone === "string" && phone.trim()) {
      const normPhone = normalizeIndianPhone10(phone);
      if (!normPhone) {
        return NextResponse.json(
          { error: "Please provide a valid 10-digit mobile number." },
          { status: 400 }
        );
      }
      nextPhone = normPhone;
    }

    const dupChecks: any[] = [];
    if (rawEmail) dupChecks.push({ email: rawEmail });
    if (nextPhone !== target.phone) {
      dupChecks.push(
        { phone: nextPhone },
        { phone: `+91${nextPhone}` },
        { phone: `91${nextPhone}` }
      );
    }

    if (dupChecks.length > 0) {
      const conflict = await prisma.user.findFirst({
        where: {
          id: { not: target.id },
          OR: dupChecks,
        },
      });
      if (conflict) {
        return NextResponse.json(
          { error: "Another user with this phone or email already exists." },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        name: cleanName,
        email: rawEmail || null,
        phone: nextPhone,
      },
      select: SAFE_USER_SELECT,
    });

    await prisma.auditLog.create({
      data: {
        entityType: "USER",
        entityId: updated.id,
        action: "UPDATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Updated profile details (${updated.name}, email: ${updated.email || "none"}, phone: ${updated.phone}) for ${target.role}.`,
      },
    });

    return NextResponse.json({
      success: true,
      user: {
        ...updated,
        permissions: parseUserPermissions(updated.permissions),
      },
    });
  }

  return NextResponse.json({ error: "Invalid action." }, { status: 400 });
}
