import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const settings = await prisma.poolSetting.findUnique({
    where: { id: "singleton_settings" },
  });

  return NextResponse.json({ settings });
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

  const numOr = (val: unknown, fallback: number): number => {
    if (val === undefined || val === null || val === "") return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : NaN;
  };

  const poolName =
    typeof body.poolName === "string" && body.poolName.trim()
      ? body.poolName.trim()
      : existing?.poolName || "M.A.K Indoor Pool";
  const address =
    typeof body.address === "string" && body.address.trim()
      ? body.address.trim()
      : existing?.address || "M.A.K Indoor Pool, Kerala, India";
  const contactPhone =
    typeof body.contactPhone === "string" && body.contactPhone.trim()
      ? body.contactPhone.trim()
      : existing?.contactPhone || "+91 98765 43210";
  const contactEmail =
    typeof body.contactEmail === "string" && body.contactEmail.trim()
      ? body.contactEmail.trim()
      : existing?.contactEmail || "info@makindoorpool.com";

  const openHour = numOr(body.openHour, existing?.openHour ?? 9);
  const closeHour = numOr(body.closeHour, existing?.closeHour ?? 23);
  const publicEndHour = numOr(body.publicEndHour, existing?.publicEndHour ?? 16);
  const maxCapacity = numOr(body.maxCapacity, existing?.maxCapacity ?? 25);
  const defaultPublicRate = numOr(body.defaultPublicRate, existing?.defaultPublicRate ?? 150);
  const defaultFamilyBaseRate = numOr(
    body.defaultFamilyBaseRate,
    existing?.defaultFamilyBaseRate ?? 1500
  );
  const familyBaseGuests = numOr(body.familyBaseGuests, existing?.familyBaseGuests ?? 12);
  const familyExtraRate = numOr(body.familyExtraRate, existing?.familyExtraRate ?? 100);
  const familyAdvanceAmount = numOr(
    body.familyAdvanceAmount,
    existing?.familyAdvanceAmount ?? 750
  );
  const holdTtlMinutes = numOr(body.holdTtlMinutes, existing?.holdTtlMinutes ?? 15);
  const cancellationCutoffHours = numOr(
    body.cancellationCutoffHours,
    existing?.cancellationCutoffHours ?? 12
  );
  const rescheduleCutoffHours = numOr(
    body.rescheduleCutoffHours,
    existing?.rescheduleCutoffHours ?? 6
  );

  const numericChecks = [
    openHour,
    closeHour,
    publicEndHour,
    maxCapacity,
    defaultPublicRate,
    defaultFamilyBaseRate,
    familyBaseGuests,
    familyExtraRate,
    familyAdvanceAmount,
    holdTtlMinutes,
    cancellationCutoffHours,
    rescheduleCutoffHours,
  ];
  if (numericChecks.some((v) => Number.isNaN(v) || v < 0)) {
    return NextResponse.json(
      { error: "All numeric settings must be valid non-negative numbers." },
      { status: 400 }
    );
  }

  if (
    !Number.isInteger(openHour) ||
    !Number.isInteger(closeHour) ||
    !Number.isInteger(publicEndHour) ||
    openHour < 0 ||
    openHour >= publicEndHour ||
    publicEndHour > closeHour ||
    closeHour > 24
  ) {
    return NextResponse.json(
      {
        error:
          "Operating hours must satisfy: 0 <= Opening Hour < Public End Hour <= Closing Hour <= 24.",
      },
      { status: 400 }
    );
  }

  if (
    maxCapacity < 1 ||
    defaultPublicRate <= 0 ||
    defaultFamilyBaseRate <= 0 ||
    familyBaseGuests < 1 ||
    holdTtlMinutes < 1
  ) {
    return NextResponse.json(
      {
        error:
          "Pool capacity, rates, family base guests, and hold TTL must be positive numbers.",
      },
      { status: 400 }
    );
  }

  const maintenanceMode =
    body.maintenanceMode !== undefined
      ? Boolean(body.maintenanceMode)
      : existing?.maintenanceMode ?? false;
  const maintenanceMessage =
    body.maintenanceMessage !== undefined
      ? body.maintenanceMessage
        ? String(body.maintenanceMessage).trim()
        : null
      : existing?.maintenanceMessage ?? null;
  const galleryData =
    body.galleryData !== undefined
      ? typeof body.galleryData === "string"
        ? body.galleryData
        : JSON.stringify(body.galleryData)
      : existing?.galleryData ?? undefined;

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.poolSetting.upsert({
      where: { id: "singleton_settings" },
      create: {
        id: "singleton_settings",
        poolName,
        address,
        contactPhone,
        contactEmail,
        openHour,
        closeHour,
        publicEndHour,
        maxCapacity,
        defaultPublicRate,
        defaultFamilyBaseRate,
        familyBaseGuests,
        familyExtraRate,
        familyAdvanceAmount,
        holdTtlMinutes,
        maintenanceMode,
        maintenanceMessage,
        cancellationCutoffHours,
        rescheduleCutoffHours,
        galleryData,
      },
      update: {
        poolName,
        address,
        contactPhone,
        contactEmail,
        openHour,
        closeHour,
        publicEndHour,
        maxCapacity,
        defaultPublicRate,
        defaultFamilyBaseRate,
        familyBaseGuests,
        familyExtraRate,
        familyAdvanceAmount,
        holdTtlMinutes,
        maintenanceMode,
        maintenanceMessage,
        cancellationCutoffHours,
        rescheduleCutoffHours,
        galleryData,
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "SETTING",
        entityId: "singleton_settings",
        action: "UPDATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Owner updated pool settings. Public rate: ₹${defaultPublicRate}/hr, Family rate: ₹${defaultFamilyBaseRate}/hr, Capacity: ${maxCapacity}, Maintenance: ${maintenanceMode}`,
      },
    });

    return saved;
  });

  return NextResponse.json({ success: true, settings: updated });
}
