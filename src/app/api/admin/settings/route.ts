import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import {
  getGatewayDiagnostics,
  validateSettingsPayload,
} from "@/lib/settings-validation";
import { getPoolDate } from "@/lib/timezone";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.SETTINGS_MANAGE)) {
    return NextResponse.json(
      { error: "Forbidden: Only authorized owners can view system settings." },
      { status: 403 }
    );
  }

  const todayStr = getPoolDate();
  const [settings, activeWalkIns, activeMembers, upcomingBookingsCount] = await Promise.all([
    prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
    }),
    prisma.walkIn.count({ where: { status: "ACTIVE" } }),
    prisma.memberCheckIn.count({ where: { status: "ACTIVE" } }),
    prisma.booking.count({
      where: {
        bookingDate: { gte: todayStr },
        status: { in: ["CONFIRMED", "HOLD"] },
        checkInStatus: { not: "CHECKED_OUT" },
      },
    }),
  ]);

  return NextResponse.json({
    settings,
    operationalImpact: {
      activeInPoolCount: activeWalkIns + activeMembers,
      upcomingBookingsCount,
    },
    gatewayStatus: getGatewayDiagnostics(),
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasPermission(user.role, user.permissions, PERMISSIONS.SETTINGS_MANAGE)) {
    return NextResponse.json(
      { error: "Forbidden: Only the Pool Owner can modify system settings." },
      { status: 403 }
    );
  }

  const body = await req.json();
  const existing = await prisma.poolSetting.findUnique({
    where: { id: "singleton_settings" },
  });

  const validated = validateSettingsPayload(body, existing);
  if (validated.error || !validated.data) {
    return NextResponse.json(
      { error: validated.error || "Invalid settings payload." },
      { status: 400 }
    );
  }

  const data = validated.data;
  const changed = validated.changedFields || [];
  const auditSummary =
    changed.length > 0
      ? `Owner updated settings (${changed.join(", ")}). Public: ₹${data.defaultPublicRate}/hr, Family: ₹${data.defaultFamilyBaseRate}/hr, Cap: ${data.maxCapacity}, Maint: ${data.maintenanceMode}`
      : `Owner saved settings (no field diffs).`;

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.poolSetting.upsert({
      where: { id: "singleton_settings" },
      create: {
        id: "singleton_settings",
        ...data,
      },
      update: {
        ...data,
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "SETTING",
        entityId: "singleton_settings",
        action: "UPDATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: auditSummary,
      },
    });

    return saved;
  });

  return NextResponse.json({ success: true, settings: updated });
}
