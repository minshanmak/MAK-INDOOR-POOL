import { NextRequest, NextResponse } from "next/server";
import { createTemporaryHold } from "@/lib/booking-engine";
import { isValidIsoDate, isValidTimeSlot } from "@/lib/phone";
import { getPoolDate, getPoolHour } from "@/lib/timezone";
import { getCurrentUser } from "@/lib/session";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getSafeClientError } from "@/lib/api-error";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_VIEW) &&
    !hasPermission(user.role, user.permissions, PERMISSIONS.WALKIN_MANAGE)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const now = new Date();
  await prisma.slotHold.updateMany({
    where: { status: "ACTIVE", expiresAt: { lte: now } },
    data: { status: "EXPIRED" },
  });

  const activeHolds = await prisma.slotHold.findMany({
    where: { status: "ACTIVE", expiresAt: { gt: now } },
    orderBy: [{ date: "asc" }, { startTime: "asc" }],
  });

  const holdLogs =
    activeHolds.length > 0
      ? await prisma.auditLog.findMany({
          where: {
            entityType: "SLOT_HOLD",
            entityId: { in: activeHolds.map((h) => h.holdToken) },
            action: "CREATE",
          },
          select: { entityId: true, details: true },
        })
      : [];

  const noteByToken = new Map<string, string>();
  for (const log of holdLogs) {
    if (log.entityId && !noteByToken.has(log.entityId)) {
      noteByToken.set(log.entityId, log.details);
    }
  }

  return NextResponse.json({
    holds: activeHolds.map((h) => {
      const note = noteByToken.get(h.holdToken) || null;
      let callerName: string | null = null;
      if (note && note.startsWith("Caller: ")) {
        const rawCaller = note.slice(8);
        const parenIdx = rawCaller.lastIndexOf(" (");
        callerName = (parenIdx > 0 ? rawCaller.slice(0, parenIdx) : rawCaller).trim() || null;
      }
      return {
        ...h,
        note,
        callerName,
      };
    }),
  });
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_CREATE) &&
    !hasPermission(user.role, user.permissions, PERMISSIONS.WALKIN_MANAGE)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const holdToken = searchParams.get("holdToken")?.trim();
  if (!holdToken) {
    return NextResponse.json({ error: "holdToken is required." }, { status: 400 });
  }

  const existing = await prisma.slotHold.findUnique({ where: { holdToken } });
  if (!existing) {
    return NextResponse.json({ error: "Hold not found." }, { status: 404 });
  }
  if (existing.status !== "ACTIVE") {
    return NextResponse.json({ success: true, alreadyReleased: true });
  }

  await prisma.$transaction(async (tx) => {
    await tx.slotHold.update({
      where: { holdToken },
      data: { status: "EXPIRED" },
    });
    await tx.auditLog.create({
      data: {
        entityType: "SLOT_HOLD",
        entityId: holdToken,
        action: "DELETE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Staff released ${existing.bookingType} hold for ${existing.date} ${existing.startTime}-${existing.endTime}.`,
      },
    });
  });

  return NextResponse.json({ success: true });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { bookingType, startTime, endTime, guestCount, excludeHoldToken, callerName } = body;
    const date = body.date || body.bookingDate;

    if (!bookingType || !date || !startTime || !endTime || !guestCount) {
      return NextResponse.json(
        { error: "Missing required booking slot details." },
        { status: 400 }
      );
    }

    if (bookingType !== "PUBLIC" && bookingType !== "FAMILY") {
      return NextResponse.json(
        { error: "Invalid booking type." },
        { status: 400 }
      );
    }

    if (
      !isValidIsoDate(date) ||
      !isValidTimeSlot(startTime) ||
      !isValidTimeSlot(endTime, true)
    ) {
      return NextResponse.json(
        { error: "Invalid date or time format." },
        { status: 400 }
      );
    }

    const parsedGuests = Number(guestCount);
    if (!Number.isInteger(parsedGuests) || parsedGuests < 1) {
      return NextResponse.json(
        { error: "Guest count must be a positive whole number." },
        { status: 400 }
      );
    }

    const now = new Date();
    const todayStr = getPoolDate(now);
    const currentISTHour = getPoolHour(now);
    const startHour = parseInt(startTime.split(":")[0], 10);

    if (date < todayStr || (date === todayStr && startHour <= currentISTHour)) {
      return NextResponse.json(
        { error: "Cannot reserve a slot that has already started or passed." },
        { status: 400 }
      );
    }

    const hold = await createTemporaryHold({
      bookingType,
      date,
      startTime,
      endTime,
      guestCount: parsedGuests,
      excludeHoldToken:
        typeof excludeHoldToken === "string" && excludeHoldToken.trim()
          ? excludeHoldToken.trim()
          : undefined,
    });

    const user = await getCurrentUser();
    if (user) {
      const cleanCaller = typeof callerName === "string" && callerName.trim()
        ? `Caller: ${callerName.trim().slice(0, 60)}`
        : "Counter soft hold";
      await prisma.auditLog.create({
        data: {
          entityType: "SLOT_HOLD",
          entityId: hold.holdToken,
          action: "CREATE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `${cleanCaller} (${bookingType} ${date} ${startTime}-${endTime}, ${parsedGuests} guests)`,
        },
      });
    }

    return NextResponse.json({
      success: true,
      holdToken: hold.holdToken,
      expiresAt: hold.expiresAt,
      holdTtlMinutes: hold.holdTtlMinutes,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: getSafeClientError(err, "Could not reserve temporary slot hold.") },
      { status: 400 }
    );
  }
}
