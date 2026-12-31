import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate, getPoolDayBounds, getPoolTime } from "@/lib/timezone";
import { getSafeClientError } from "@/lib/api-error";
import {
  calculatePeakOverlapGuests,
  isTimeOverlapping,
  nextSequentialReceiptNumber,
  timeToMinutes,
} from "@/lib/booking-engine";
import {
  closeStalePreviousDayWalkIns,
  getWalkInOverstayDetails,
  isWalkInOverlapping,
} from "@/lib/walkins";
import {
  computeValidatedAddonLines,
  persistAddonOrdersAndPayments,
  settleHeldAddonDepositsTx,
} from "@/lib/counter-addons";
import { normalizeIndianPhone10 } from "@/lib/phone";

export const dynamic = "force-dynamic";

function formatHour12Label(h: number): string {
  const period = h >= 12 ? "PM" : "AM";
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr}:00 ${period}`;
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !hasPermission(user.role, user.permissions, PERMISSIONS.WALKIN_MANAGE) &&
    !hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_VIEW)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Close ONLY unclosed sessions left from prior IST dates; keep today's swimmers active until physical exit
  await closeStalePreviousDayWalkIns();

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");
  const scope = searchParams.get("scope");

  const now = new Date();
  const todayStr = getPoolDate(now);
  const currentTimeStr = getPoolTime(now);
  const { startOfDay: todayStart, endOfDay: todayEnd } = getPoolDayBounds(todayStr);

  const whereClause: any = {};
  if (status && status !== "all") {
    whereClause.status = status;
  }
  if (scope !== "history" && (!status || status === "all")) {
    whereClause.OR = [
      { status: "ACTIVE" },
      { createdAt: { gte: todayStart, lte: todayEnd } },
    ];
  }

  const [walkIns, activeCount, activeMemberCount, settings, activeBookings, activeHolds] =
    await Promise.all([
      prisma.walkIn.findMany({
        where: whereClause,
        include: {
          addonOrders: true,
          receipts: { orderBy: { issuedAt: "desc" } },
          payments: { where: { status: "SUCCESS" }, orderBy: { createdAt: "asc" } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.walkIn.aggregate({
        where: { status: "ACTIVE" },
        _sum: { visitorCount: true },
      }),
      prisma.memberCheckIn.count({
        where: { status: "ACTIVE" },
      }),
      prisma.poolSetting.findUnique({
        where: { id: "singleton_settings" },
      }),
      prisma.booking.findMany({
        where: {
          bookingDate: todayStr,
          status: "CONFIRMED",
          checkInStatus: { not: "CHECKED_OUT" },
        },
        include: {
          customer: true,
        },
      }),
      prisma.slotHold.findMany({
        where: {
          date: todayStr,
          status: "ACTIVE",
          expiresAt: { gt: now },
        },
      }),
    ]);

  const maxCapacity = settings?.maxCapacity || 25;
  const defaultRate = settings?.defaultPublicRate || 150;

  const currentFamilyBooking = activeBookings.find(
    (b) =>
      b.type === "FAMILY" &&
      (b.checkInStatus === "CHECKED_IN" ||
        (b.startTime <= currentTimeStr && currentTimeStr < b.endTime))
  );
  const currentFamilyHold = activeHolds.find(
    (h) =>
      h.bookingType === "FAMILY" &&
      h.startTime <= currentTimeStr &&
      currentTimeStr < h.endTime
  );

  const currentOnlinePublicGuests = activeBookings
    .filter(
      (b) =>
        b.type === "PUBLIC" &&
        (b.checkInStatus === "CHECKED_IN" ||
          (b.startTime <= currentTimeStr && currentTimeStr < b.endTime))
    )
    .reduce((sum, b) => sum + b.guestCount, 0);

  const currentHeldPublicGuests = activeHolds
    .filter(
      (h) =>
        h.bookingType === "PUBLIC" &&
        h.startTime <= currentTimeStr &&
        currentTimeStr < h.endTime
    )
    .reduce((sum, h) => sum + h.guestCount, 0);

  const activeWalkInVisitors = activeCount._sum.visitorCount || 0;

  let isFamilySessionActive = false;
  let activeFamilyDetails = null;
  let currentActiveVisitors = 0;
  let remainingSpots = 0;

  if (currentFamilyBooking || currentFamilyHold) {
    isFamilySessionActive = true;
    activeFamilyDetails = currentFamilyBooking
      ? {
        customerName:
          currentFamilyBooking.customerName ||
          currentFamilyBooking.customer?.name ||
          "Private Family",
        customerPhone: currentFamilyBooking.customerPhone || null,
        guestCount: currentFamilyBooking.guestCount,
        startTime: currentFamilyBooking.startTime,
        endTime: currentFamilyBooking.endTime,
      }
      : {
        customerName: "Held Private Session",
        customerPhone: null,
        guestCount: currentFamilyHold!.guestCount,
        startTime: currentFamilyHold!.startTime,
        endTime: currentFamilyHold!.endTime,
      };
    currentActiveVisitors = activeFamilyDetails.guestCount;
    remainingSpots = 0;
  } else {
    currentActiveVisitors =
      activeWalkInVisitors +
      currentOnlinePublicGuests +
      activeMemberCount +
      currentHeldPublicGuests;
    remainingSpots = Math.max(0, maxCapacity - currentActiveVisitors);
  }

  const enrichedWalkIns = walkIns.map((w) => {
    const overstay = getWalkInOverstayDetails(w, now);
    const heldDepositAmount = (w.addonOrders || [])
      .filter((o: any) => o.depositStatus === "HELD")
      .reduce((s: number, o: any) => s + (o.depositTotal || 0), 0);
    const refundedDepositAmount = (w.addonOrders || [])
      .filter((o: any) => o.depositStatus === "REFUNDED")
      .reduce((s: number, o: any) => s + (o.depositTotal || 0), 0);
    const primaryReceipt =
      (w.receipts || []).find((r: any) =>
        String(r.itemsSummary || "").includes("Pool Entry")
      ) || w.receipts?.[0];
    return {
      ...w,
      remainingMinutes: overstay.remainingMinutes,
      isExpired: overstay.isExpired,
      isGracePeriod: overstay.isGracePeriod,
      isOverdue: overstay.isOverdue,
      isExpiringSoon: overstay.isExpiringSoon,
      overdueMinutes: overstay.overdueMinutes,
      projectedOverstayCharge: overstay.projectedOverstayCharge,
      heldDepositAmount,
      refundedDepositAmount,
      receiptNumber: primaryReceipt?.receiptNumber || null,
      targetCheckoutTime: overstay.targetEndTime.toISOString(),
    };
  });

  return NextResponse.json({
    walkIns: enrichedWalkIns,
    currentActiveVisitors,
    activeWalkInVisitors,
    activeMemberVisitors: activeMemberCount,
    onlinePublicVisitors: currentOnlinePublicGuests,
    heldPublicVisitors: currentHeldPublicGuests,
    isFamilySessionActive,
    activeFamilyDetails,
    maxCapacity,
    defaultRate,
    remainingSpots,
  });
}

async function checkPublicWalkInWindowAndCapacity(params: {
  todayStr: string;
  startTime: string;
  endTime: string;
  additionalGuests: number;
  excludeWalkInId?: string;
  settings: any;
  now: Date;
  db?: any;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const {
    todayStr,
    startTime,
    endTime,
    additionalGuests,
    excludeWalkInId,
    settings,
    now,
    db = prisma,
  } = params;

  const startMinutes = timeToMinutes(startTime);
  const endMinutes = timeToMinutes(endTime);
  const openHour = settings?.openHour ?? 9;
  const publicEndHour = settings?.publicEndHour ?? 16;
  const maxCapacity = settings?.maxCapacity ?? 25;

  if (
    !Number.isFinite(startMinutes) ||
    !Number.isFinite(endMinutes) ||
    startMinutes >= endMinutes
  ) {
    return {
      ok: false,
      error: "Walk-in session time window must remain within the same IST operating day.",
    };
  }

  if (startMinutes < openHour * 60) {
    return {
      ok: false,
      error: `Pool has not opened yet. Operating hours start at ${formatHour12Label(openHour)}.`,
    };
  }
  if (startMinutes >= publicEndHour * 60) {
    return {
      ok: false,
      error: `Public walk-ins are only permitted during public swimming hours (${formatHour12Label(openHour)} – ${formatHour12Label(publicEndHour)}). Evening hours are reserved exclusively for private family bookings.`,
    };
  }
  if (endMinutes > publicEndHour * 60) {
    return {
      ok: false,
      error: `Walk-in session extends past public swimming cutoff (${formatHour12Label(publicEndHour)}). Reduce duration so swimmers exit before private family hours.`,
    };
  }

  const activeFamilyBookings = await db.booking.findMany({
    where: {
      bookingDate: todayStr,
      type: "FAMILY",
      status: { in: ["CONFIRMED", "HOLD"] },
    },
  });

  for (const fb of activeFamilyBookings) {
    if (isTimeOverlapping(startTime, endTime, fb.startTime, fb.endTime)) {
      return {
        ok: false,
        error: `Cannot admit or extend public walk-ins: The pool is exclusively reserved for a private family booking (${fb.startTime} – ${fb.endTime}).`,
      };
    }
  }

  const activeFamilyHolds = await db.slotHold.findMany({
    where: {
      date: todayStr,
      bookingType: "FAMILY",
      status: "ACTIVE",
      expiresAt: { gt: now },
    },
  });

  for (const hold of activeFamilyHolds) {
    if (isTimeOverlapping(startTime, endTime, hold.startTime, hold.endTime)) {
      return {
        ok: false,
        error: `Cannot admit or extend public walk-ins: A private family checkout is currently in progress (${hold.startTime} – ${hold.endTime}).`,
      };
    }
  }

  await closeStalePreviousDayWalkIns(db, now);

  const [activeWalkIns, activeMemberCheckIns] = await Promise.all([
    db.walkIn.findMany({
      where: {
        status: "ACTIVE",
        ...(excludeWalkInId ? { id: { not: excludeWalkInId } } : {}),
      },
    }),
    db.memberCheckIn.findMany({
      where: { status: "ACTIVE" },
    }),
  ]);
  const overlappingPublicBookings = await db.booking.findMany({
    where: {
      bookingDate: todayStr,
      type: "PUBLIC",
      status: "CONFIRMED",
      checkInStatus: { not: "CHECKED_OUT" },
    },
  });

  const activePublicHolds = await db.slotHold.findMany({
    where: {
      date: todayStr,
      bookingType: "PUBLIC",
      status: "ACTIVE",
      expiresAt: { gt: now },
    },
  });

  const scopedBookings = overlappingPublicBookings.map((b: any) => ({
    ...b,
    // If checked-in early or still physically active in pool right now, include current minute window
    startTime:
      b.checkInStatus === "CHECKED_IN" && b.startTime > startTime ? startTime : b.startTime,
    endTime:
      b.checkInStatus === "CHECKED_IN" && b.endTime < endTime ? endTime : b.endTime,
  }));

  const currentTotalOccupancy = calculatePeakOverlapGuests(
    todayStr,
    startTime,
    endTime,
    scopedBookings,
    activePublicHolds,
    activeWalkIns,
    activeMemberCheckIns
  );

  if (currentTotalOccupancy + additionalGuests > maxCapacity) {
    const remainingSpots = Math.max(0, maxCapacity - currentTotalOccupancy);
    return {
      ok: false,
      error: `Capacity limit reached: Peak simultaneous occupancy in ${startTime}–${endTime} is ${currentTotalOccupancy}/${maxCapacity} swimmers. Only ${remainingSpots} spot(s) left.`,
    };
  }

  return { ok: true };
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.WALKIN_MANAGE)) {
    return NextResponse.json(
      { error: "Forbidden: Walk-in permission required" },
      { status: 403 }
    );
  }

  const body = await req.json();
  const {
    action,
    walkInId,
    visitorCount,
    durationHours,
    ratePerHour,
    overrideCharge,
    overrideReason,
    collectedAmount,
    paymentMethod = "CASH",
    customerName,
    customerPhone,
    addons,
    lockerNumber,
    overstayCollected,
    overstayPaymentMethod = "CASH",
    waiveOverstay,
    depositAction,
    depositRefundMethod = "CASH",
    offlineQueueId,
    offlineCheckInAt,
  } = body;

  const allowedPayMethod =
    paymentMethod === "UPI" || paymentMethod === "GATEWAY" ? paymentMethod : "CASH";

  if (action === "QUICK_ENTRY" || action === "CHECK_IN") {
    const count = parseInt(String(visitorCount), 10);
    const duration = parseFloat(String(durationHours ?? 1));
    if (!Number.isInteger(count) || count < 1 || count > 50) {
      return NextResponse.json(
        { error: "Visitor count must be a valid positive number." },
        { status: 400 }
      );
    }
    if (!Number.isFinite(duration) || duration < 0.5 || duration > 12) {
      return NextResponse.json(
        { error: "Duration must be between 0.5 and 12 hours." },
        { status: 400 }
      );
    }

    const serverNow = new Date();
    let effectiveNow = serverNow;
    let isOfflineReplay = false;
    if (offlineCheckInAt !== undefined && offlineCheckInAt !== null && offlineCheckInAt !== "") {
      const parsedOfflineDate = new Date(offlineCheckInAt);
      const minAllowedMs = serverNow.getTime() - 7 * 24 * 60 * 60 * 1000;
      const maxAllowedMs = serverNow.getTime() + 60 * 1000;
      if (
        Number.isNaN(parsedOfflineDate.getTime()) ||
        parsedOfflineDate.getTime() < minAllowedMs ||
        parsedOfflineDate.getTime() > maxAllowedMs
      ) {
        return NextResponse.json(
          { error: "Offline check-in timestamp is invalid or outside the 7-day sync window." },
          { status: 400 }
        );
      }
      effectiveNow = parsedOfflineDate;
      isOfflineReplay = true;
    }

    const replayKey =
      typeof offlineQueueId === "string" && offlineQueueId.trim()
        ? `OFFLINE-WALKIN-${offlineQueueId.trim().slice(0, 80)}`
        : null;

    if (replayKey) {
      const existingByPayment = await prisma.payment.findUnique({
        where: { idempotencyKey: replayKey },
        include: { walkIn: { include: { addonOrders: true, receipts: { take: 1, orderBy: { issuedAt: "desc" } } } } },
      });
      if (existingByPayment?.walkIn) {
        return NextResponse.json({
          success: true,
          alreadySynced: true,
          walkIn: {
            ...existingByPayment.walkIn,
            receiptNumber: existingByPayment.walkIn.receipts?.[0]?.receiptNumber || null,
          },
        });
      }
      const existingAudit = await prisma.auditLog.findFirst({
        where: { entityType: "PAYMENT", details: { contains: replayKey } },
      });
      if (existingAudit?.entityId) {
        const existingWalkIn = await prisma.walkIn.findUnique({
          where: { id: existingAudit.entityId },
          include: { addonOrders: true, receipts: { take: 1, orderBy: { issuedAt: "desc" } } },
        });
        if (existingWalkIn) {
          return NextResponse.json({
            success: true,
            alreadySynced: true,
            walkIn: {
              ...existingWalkIn,
              receiptNumber: existingWalkIn.receipts?.[0]?.receiptNumber || null,
            },
          });
        }
      }
    }

    const settings = await prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
    });

    if (settings?.maintenanceMode && !isOfflineReplay) {
      return NextResponse.json(
        {
          error:
            settings.maintenanceMessage || "Pool is temporarily closed for maintenance.",
        },
        { status: 400 }
      );
    }

    if (!settings) {
      return NextResponse.json(
        { error: "Pool pricing configuration is missing. Configure rates in Settings first." },
        { status: 503 }
      );
    }

    const authoritativeRate = settings.defaultPublicRate;
    if (!Number.isFinite(authoritativeRate) || authoritativeRate <= 0) {
      return NextResponse.json(
        { error: "Configured walk-in hourly rate is invalid." },
        { status: 503 }
      );
    }
    const rate =
      ratePerHour !== undefined && ratePerHour !== null
        ? Number(ratePerHour)
        : authoritativeRate;
    if (!Number.isFinite(rate) || rate <= 0) {
      return NextResponse.json({ error: "Invalid hourly rate." }, { status: 400 });
    }

    const calculatedCharge = Math.round(count * duration * authoritativeRate * 100) / 100;

    if (
      Math.abs(rate - authoritativeRate) > 0.01 &&
      (!overrideReason || !String(overrideReason).trim())
    ) {
      return NextResponse.json(
        { error: "Custom hourly rates require a mandatory explanation reason." },
        { status: 400 }
      );
    }

    if (
      overrideCharge !== undefined &&
      overrideCharge !== null &&
      Number(overrideCharge) !== calculatedCharge
    ) {
      const ov = Number(overrideCharge);
      if (!Number.isFinite(ov) || ov < 0) {
        return NextResponse.json(
          { error: "Override charge cannot be negative." },
          { status: 400 }
        );
      }
      if (!overrideReason || !String(overrideReason).trim()) {
        return NextResponse.json(
          { error: "Authorized charge overrides require a mandatory explanation reason." },
          { status: 400 }
        );
      }
    }

    let computedAddons: Awaited<ReturnType<typeof computeValidatedAddonLines>>;
    try {
      computedAddons = await computeValidatedAddonLines(addons);
    } catch (err: any) {
      return NextResponse.json(
        { error: getSafeClientError(err, "Invalid counter add-on selection.") },
        { status: 400 }
      );
    }
    const finalCharge =
      overrideCharge !== undefined && overrideCharge !== null
        ? Number(overrideCharge)
        : calculatedCharge;
    const collectedSwim =
      collectedAmount !== undefined && collectedAmount !== null
        ? Number(collectedAmount)
        : finalCharge;

    if (!Number.isFinite(collectedSwim) || collectedSwim < 0) {
      return NextResponse.json(
        { error: "Collected payment amount cannot be negative." },
        { status: 400 }
      );
    }
    const discountAmount = Math.max(0, calculatedCharge - collectedSwim);
    const discountRatio = calculatedCharge > 0 ? discountAmount / calculatedCharge : 0;
    if (
      (Math.abs(collectedSwim - calculatedCharge) > 0.01 ||
        Math.abs(finalCharge - calculatedCharge) > 0.01) &&
      (!overrideReason || String(overrideReason).trim().length < 3)
    ) {
      return NextResponse.json(
        { error: "Walk-in discount or partial/waived collection requires a mandatory reason (min 3 characters)." },
        { status: 400 }
      );
    }
    if (
      calculatedCharge > 0 &&
      (collectedSwim <= 0.01 || discountRatio > 0.2001) &&
      user.role !== "POOL_OWNER" &&
      user.role !== "SUPER_ADMIN"
    ) {
      return NextResponse.json(
        {
          error:
            "Forbidden: Staff walk-in discounts are capped at 20%. Discounts over 20% or ₹0 free entries require Pool Owner approval.",
        },
        { status: 403 }
      );
    }

    const totalCashIn = collectedSwim + computedAddons.totalFee + computedAddons.totalDeposit;
    if (
      totalCashIn > 0 &&
      !hasPermission(user.role, user.permissions, PERMISSIONS.PAYMENTS_CREATE)
    ) {
      return NextResponse.json(
        { error: "Forbidden: You lack permission to record cash/UPI collections." },
        { status: 403 }
      );
    }

    const todayStr = getPoolDate(effectiveNow);
    const currentTimeStr = getPoolTime(effectiveNow);
    const startMinutes = timeToMinutes(currentTimeStr);
    const endMinutes = startMinutes + Math.round(duration * 60);
    const openHour = settings?.openHour ?? 9;
    const publicEndHour = settings?.publicEndHour ?? 16;

    if (endMinutes > 24 * 60 || endMinutes > publicEndHour * 60) {
      return NextResponse.json(
        {
          error: `Walk-in session extends past public swimming cutoff (${formatHour12Label(publicEndHour)}). Public walk-ins run from ${formatHour12Label(openHour)} to ${formatHour12Label(publicEndHour)}.`,
        },
        { status: 400 }
      );
    }

    let cleanPhone: string | null = null;
    if (customerPhone && String(customerPhone).trim()) {
      const normalized = normalizeIndianPhone10(String(customerPhone));
      if (!normalized) {
        return NextResponse.json(
          { error: "Please enter a valid 10-digit Indian mobile number (or leave blank)." },
          { status: 400 }
        );
      }
      cleanPhone = normalized;
    }

    const targetEndTime = `${String(Math.floor(endMinutes / 60)).padStart(2, "0")}:${String(endMinutes % 60).padStart(2, "0")}`;
    const resolvedLocker = lockerNumber
      ? String(lockerNumber).trim().slice(0, 20)
      : computedAddons.lockerNumber;
    const plannedEndTime = new Date(effectiveNow.getTime() + Math.round(duration * 60) * 60 * 1000);
    const alreadyEndedOffline = isOfflineReplay && plannedEndTime.getTime() <= serverNow.getTime();

    try {
      const { entry, receiptNumber } = await prisma.$transaction(
        async (tx) => {
          if (!alreadyEndedOffline) {
            const check = await checkPublicWalkInWindowAndCapacity({
              todayStr,
              startTime: currentTimeStr,
              endTime: targetEndTime,
              additionalGuests: count,
              settings,
              now: effectiveNow,
              db: tx,
            });
            if (!check.ok) {
              throw new Error(check.error);
            }
          }

          const created = await tx.walkIn.create({
            data: {
              visitorCount: count,
              checkInTime: effectiveNow,
              plannedEndTime,
              checkOutTime: alreadyEndedOffline ? plannedEndTime : null,
              durationHours: duration,
              ratePerHour: rate,
              calculatedCharge,
              overrideCharge:
                overrideCharge !== undefined && overrideCharge !== null
                  ? Number(overrideCharge)
                  : null,
              overrideReason: overrideReason ? String(overrideReason).trim() : null,
              lockerNumber: resolvedLocker || null,
              collectedAmount: collectedSwim,
              paymentMethod: allowedPayMethod,
              status: alreadyEndedOffline ? "CHECKED_OUT" : "ACTIVE",
              customerName: customerName?.trim() || null,
              customerPhone: cleanPhone,
              staffUserId: user.userId,
              createdAt: effectiveNow,
            },
          });

          if (collectedSwim > 0) {
            await tx.payment.create({
              data: {
                walkInId: created.id,
                amount: collectedSwim,
                method: allowedPayMethod,
                category: "SWIM",
                status: "SUCCESS",
                transactionRef: `WALKIN-${effectiveNow.getTime()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
                idempotencyKey: replayKey,
                recordedByUserId: user.userId,
                createdAt: effectiveNow,
              },
            });
          }

          if (computedAddons.lines.length > 0) {
            await persistAddonOrdersAndPayments(tx, {
              lines: computedAddons.lines,
              walkInId: created.id,
              defaultLocker: resolvedLocker,
              paymentMethod: allowedPayMethod,
              staffUserId: user.userId,
            });
          }

          let recNum: string | null = null;
          if (totalCashIn > 0) {
            recNum = await nextSequentialReceiptNumber(tx, todayStr.replace(/-/g, ""));
            const summaryItems = [
              { label: `Pool Entry (${count}x ${duration}h)`, amount: collectedSwim },
              ...computedAddons.lines.map((l) => ({
                label: `${l.itemName} x${l.quantity}${l.depositTotal > 0 ? " (Incl. Dep)" : ""}`,
                amount: l.feeTotal + l.depositTotal,
              })),
            ];
            await tx.receipt.create({
              data: {
                receiptNumber: recNum,
                walkInId: created.id,
                customerName: created.customerName || `Walk-in (${count} Guests)`,
                customerPhone: created.customerPhone || "Counter",
                totalAmount: totalCashIn,
                paidAmount: totalCashIn,
                balanceAmount: 0,
                paymentMethod: allowedPayMethod,
                itemsSummary: JSON.stringify(summaryItems),
                issuedAt: effectiveNow,
              },
            });
          }

          await tx.auditLog.create({
            data: {
              entityType: "PAYMENT",
              entityId: created.id,
              action: "CREATE",
              performedByUserId: user.userId,
              userRole: user.role,
              details: `Walk-in ${action} created for ${count} visitor(s) (${duration}h). Pool ₹${collectedSwim}${computedAddons.totalFee > 0 ? ` + Add-ons ₹${computedAddons.totalFee}` : ""}${computedAddons.totalDeposit > 0 ? ` + Deposit ₹${computedAddons.totalDeposit}` : ""} via ${allowedPayMethod}.${resolvedLocker ? ` Locker #${resolvedLocker}.` : ""}${overrideReason ? ` (Override: ${overrideReason})` : ""}${isOfflineReplay ? ` [Synced from offline queue${replayKey ? ` ${replayKey}` : ""}]` : ""}`,
            },
          });

          const withAddons = await tx.walkIn.findUnique({
            where: { id: created.id },
            include: { addonOrders: true },
          });
          return { entry: withAddons!, receiptNumber: recNum };
        },
        { isolationLevel: "Serializable" }
      );

      return NextResponse.json({ success: true, walkIn: { ...entry, receiptNumber } });
    } catch (err: any) {
      return NextResponse.json(
        { error: getSafeClientError(err, "Failed to admit walk-in session.") },
        { status: 400 }
      );
    }
  }

  if (action === "EXTEND") {
    if (!walkInId) {
      return NextResponse.json({ error: "walkInId is required." }, { status: 400 });
    }
    const existing = await prisma.walkIn.findUnique({ where: { id: walkInId } });
    if (!existing) {
      return NextResponse.json({ error: "Walk-in session not found." }, { status: 404 });
    }
    if (existing.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "Only active walk-in sessions can be extended." },
        { status: 400 }
      );
    }

    const newDuration = Number(durationHours) || (existing.durationHours || 1) + 1;
    const addedHours = newDuration - (existing.durationHours || 1);
    if (addedHours <= 0 || newDuration > 12) {
      return NextResponse.json(
        { error: "Invalid extended duration." },
        { status: 400 }
      );
    }

    const expectedExtra =
      Math.round(addedHours * existing.visitorCount * existing.ratePerHour * 100) / 100;
    const rawExtendAmount =
      collectedAmount !== undefined && collectedAmount !== null
        ? Number(collectedAmount)
        : expectedExtra;
    if (!Number.isFinite(rawExtendAmount) || rawExtendAmount < 0) {
      return NextResponse.json(
        { error: "Extension collected amount cannot be negative." },
        { status: 400 }
      );
    }
    if (
      Math.abs(rawExtendAmount - expectedExtra) > 0.01 &&
      (!overrideReason || !String(overrideReason).trim())
    ) {
      return NextResponse.json(
        { error: "Custom extension amounts require an override reason." },
        { status: 400 }
      );
    }
    const extraCollected = rawExtendAmount;
    if (
      extraCollected > 0 &&
      !hasPermission(user.role, user.permissions, PERMISSIONS.PAYMENTS_CREATE)
    ) {
      return NextResponse.json(
        { error: "Forbidden: Payment collection permission required to extend." },
        { status: 403 }
      );
    }

    const now = new Date();
    const todayStr = getPoolDate(now);
    const serverNow = new Date();
    let effectiveNow = serverNow;
    let isOfflineReplay = false;
    if (offlineCheckInAt !== undefined && offlineCheckInAt !== null && offlineCheckInAt !== "") {
      const parsedOfflineDate = new Date(offlineCheckInAt);
      const minAllowedMs = serverNow.getTime() - 7 * 24 * 60 * 60 * 1000;
      const maxAllowedMs = serverNow.getTime() + 60 * 1000;
      if (
        Number.isNaN(parsedOfflineDate.getTime()) ||
        parsedOfflineDate.getTime() < minAllowedMs ||
        parsedOfflineDate.getTime() > maxAllowedMs
      ) {
        return NextResponse.json(
          { error: "Offline check-in timestamp is invalid or outside the 7-day sync window." },
          { status: 400 }
        );
      }
      effectiveNow = parsedOfflineDate;
      isOfflineReplay = true;
    }

    const replayKey =
      typeof offlineQueueId === "string" && offlineQueueId.trim()
        ? `OFFLINE-WALKIN-${offlineQueueId.trim().slice(0, 80)}`
        : null;

    if (replayKey) {
      const existingByPayment = await prisma.payment.findUnique({
        where: { idempotencyKey: replayKey },
        include: { walkIn: { include: { addonOrders: true, receipts: { take: 1, orderBy: { issuedAt: "desc" } } } } },
      });
      if (existingByPayment?.walkIn) {
        return NextResponse.json({
          success: true,
          alreadySynced: true,
          walkIn: {
            ...existingByPayment.walkIn,
            receiptNumber: existingByPayment.walkIn.receipts?.[0]?.receiptNumber || null,
          },
        });
      }
      const existingAudit = await prisma.auditLog.findFirst({
        where: { entityType: "PAYMENT", details: { contains: replayKey } },
      });
      if (existingAudit?.entityId) {
        const existingWalkIn = await prisma.walkIn.findUnique({
          where: { id: existingAudit.entityId },
          include: { addonOrders: true, receipts: { take: 1, orderBy: { issuedAt: "desc" } } },
        });
        if (existingWalkIn) {
          return NextResponse.json({
            success: true,
            alreadySynced: true,
            walkIn: {
              ...existingWalkIn,
              receiptNumber: existingWalkIn.receipts?.[0]?.receiptNumber || null,
            },
          });
        }
      }
    }

    const settings = await prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
    });

    if (settings?.maintenanceMode && !isOfflineReplay) {
      return NextResponse.json(
        {
          error:
            settings.maintenanceMessage || "Pool is temporarily closed for maintenance.",
        },
        { status: 400 }
      );
    }

    const newEndDt = new Date(
      existing.checkInTime.getTime() + newDuration * 60 * 60 * 1000
    );
    const checkInDateStr = getPoolDate(existing.checkInTime);
    const newEndDateStr = getPoolDate(newEndDt);
    if (newEndDateStr !== checkInDateStr || checkInDateStr !== todayStr) {
      return NextResponse.json(
        { error: "Walk-in session cannot extend past midnight IST." },
        { status: 400 }
      );
    }

    const checkInTimeStr = getPoolTime(existing.checkInTime);
    const newEndTimeStr = getPoolTime(newEndDt);

    try {
      const updated = await prisma.$transaction(
        async (tx) => {
          const check = await checkPublicWalkInWindowAndCapacity({
            todayStr,
            startTime: checkInTimeStr,
            endTime: newEndTimeStr,
            additionalGuests: existing.visitorCount,
            excludeWalkInId: existing.id,
            settings,
            now,
            db: tx,
          });
          if (!check.ok) {
            throw new Error(check.error);
          }

          const saved = await tx.walkIn.update({
            where: { id: existing.id },
            data: {
              durationHours: newDuration,
              plannedEndTime: newEndDt,
              calculatedCharge:
                Math.round(
                  existing.visitorCount * newDuration * existing.ratePerHour * 100
                ) / 100,
              collectedAmount:
                Math.round((existing.collectedAmount + extraCollected) * 100) / 100,
            },
          });

          if (extraCollected > 0) {
            await tx.payment.create({
              data: {
                walkInId: existing.id,
                amount: extraCollected,
                method: allowedPayMethod,
                category: "OVERSTAY",
                status: "SUCCESS",
                transactionRef: `WALKIN-EXT-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
                recordedByUserId: user.userId,
                notes: `Walk-in extended by +${addedHours}h`,
              },
            });

            const extReceiptNo = await nextSequentialReceiptNumber(
              tx,
              todayStr.replace(/-/g, "")
            );
            await tx.receipt.create({
              data: {
                receiptNumber: extReceiptNo,
                walkInId: existing.id,
                customerName:
                  existing.customerName || `Walk-in (${existing.visitorCount} Guests)`,
                customerPhone: existing.customerPhone || "Counter",
                totalAmount: extraCollected,
                paidAmount: extraCollected,
                balanceAmount: 0,
                paymentMethod: allowedPayMethod,
                itemsSummary: JSON.stringify([
                  { label: `Session Extension (+${addedHours}h)`, amount: extraCollected },
                ]),
              },
            });
          }

          await tx.auditLog.create({
            data: {
              entityType: "PAYMENT",
              entityId: existing.id,
              action: "UPDATE",
              performedByUserId: user.userId,
              userRole: user.role,
              details: `Extended walk-in session (${existing.visitorCount} guests) to ${newDuration}h total. Collected additional ₹${extraCollected} via ${allowedPayMethod}.${overrideReason ? ` (Override: ${String(overrideReason).trim()})` : ""}`,
            },
          });

          return saved;
        },
        { isolationLevel: "Serializable" }
      );

      return NextResponse.json({ success: true, walkIn: updated });
    } catch (err: any) {
      return NextResponse.json(
        { error: getSafeClientError(err, "Failed to extend walk-in session.") },
        { status: 400 }
      );
    }
  }

  if (action === "CHECK_OUT") {
    if (!walkInId) {
      return NextResponse.json(
        { error: "walkInId is required for check out." },
        { status: 400 }
      );
    }

    const rawOverstay =
      overstayCollected === undefined || overstayCollected === null
        ? 0
        : Number(overstayCollected);
    if (!Number.isFinite(rawOverstay) || rawOverstay < 0) {
      return NextResponse.json({ error: "Invalid overstay payment amount." }, { status: 400 });
    }
    const extraOverstay = rawOverstay;
    if (
      extraOverstay > 0 &&
      !hasPermission(user.role, user.permissions, PERMISSIONS.PAYMENTS_CREATE)
    ) {
      return NextResponse.json(
        { error: "Forbidden: Payment collection permission required to settle overstay." },
        { status: 403 }
      );
    }

    const overstayPayMethod = overstayPaymentMethod === "UPI" ? "UPI" : "CASH";
    const depRefundMethod = depositRefundMethod === "UPI" ? "UPI" : "CASH";
    const depTargetStatus = depositAction === "FORFEITED" ? "FORFEITED" : "REFUNDED";

    try {
      const walkIn = await prisma.$transaction(async (tx) => {
        const existing = await tx.walkIn.findUnique({
          where: { id: walkInId },
          include: { addonOrders: true, receipts: { orderBy: { issuedAt: "desc" }, take: 1 } },
        });
        if (!existing) throw new Error("Walk-in record not found.");
        if (existing.status === "CHECKED_OUT") {
          return {
            ...existing,
            receiptNumber: existing.receipts?.[0]?.receiptNumber || null,
          };
        }

        const checkOutTime = new Date();
        const overstayInfo = getWalkInOverstayDetails(existing, checkOutTime);
        if (
          overstayInfo.isOverdue &&
          overstayInfo.projectedOverstayCharge > 0 &&
          extraOverstay < overstayInfo.projectedOverstayCharge - 0.01 &&
          (!overrideReason || !String(overrideReason).trim())
        ) {
          throw new Error(
            "Waiving or reducing overstay fees requires a mandatory explanation reason."
          );
        }

        const claimed = await tx.walkIn.updateMany({
          where: { id: walkInId, status: "ACTIVE" },
          data: { status: "CHECKED_OUT", checkOutTime },
        });
        if (claimed.count !== 1) {
          const latest = await tx.walkIn.findUnique({
            where: { id: walkInId },
            include: { addonOrders: true, receipts: { orderBy: { issuedAt: "desc" }, take: 1 } },
          });
          return {
            ...(latest || existing),
            receiptNumber: latest?.receipts?.[0]?.receiptNumber || null,
          };
        }

        const actualDurationHours = Math.max(
          0.5,
          Math.round(
            ((checkOutTime.getTime() - existing.checkInTime.getTime()) /
              (1000 * 60 * 60)) *
            10
          ) / 10
        );

        if (extraOverstay > 0) {
          await tx.payment.create({
            data: {
              walkInId: existing.id,
              amount: extraOverstay,
              method: overstayPayMethod,
              category: "OVERSTAY",
              status: "SUCCESS",
              transactionRef: `OVS-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
              recordedByUserId: user.userId,
              notes: `Overstay settlement (${overstayInfo.overdueMinutes} mins overdue)`,
            },
          });
        }

        const heldOrders = (existing.addonOrders || []).filter((o) => o.depositStatus === "HELD");
        let totalSettledDeposit = 0;
        if (heldOrders.length > 0) {
          totalSettledDeposit = await settleHeldAddonDepositsTx(tx, {
            orders: heldOrders,
            targetStatus: depTargetStatus,
            refundMethod: depRefundMethod,
            now: checkOutTime,
          });
        }

        const isReducedOrWaived =
          Boolean(waiveOverstay) ||
          (overstayInfo.projectedOverstayCharge > 0 &&
            extraOverstay < overstayInfo.projectedOverstayCharge - 0.01);

        const updated = await tx.walkIn.update({
          where: { id: walkInId },
          data: {
            overstayMinutes: overstayInfo.overdueMinutes,
            overstayCharge: overstayInfo.projectedOverstayCharge,
            overstaySettledAmount: extraOverstay,
            overstayWaivedReason:
              isReducedOrWaived && overrideReason ? String(overrideReason).trim() : null,
            collectedAmount: Math.round((existing.collectedAmount + extraOverstay) * 100) / 100,
          },
          include: { addonOrders: true },
        });

        let exitReceiptNumber: string | null = null;
        if (extraOverstay > 0 || totalSettledDeposit > 0) {
          exitReceiptNumber = await nextSequentialReceiptNumber(
            tx,
            getPoolDate(checkOutTime).replace(/-/g, "")
          );
          await tx.receipt.create({
            data: {
              receiptNumber: exitReceiptNumber,
              walkInId: updated.id,
              customerName: updated.customerName || `Walk-in (${updated.visitorCount} Guests)`,
              customerPhone: updated.customerPhone || "Counter",
              totalAmount: extraOverstay,
              paidAmount: extraOverstay,
              balanceAmount: 0,
              paymentMethod: extraOverstay > 0 ? overstayPayMethod : depRefundMethod,
              itemsSummary: JSON.stringify([
                ...(extraOverstay > 0
                  ? [{ label: `Overstay (${overstayInfo.overdueMinutes}m)`, amount: extraOverstay }]
                  : []),
                ...(totalSettledDeposit > 0
                  ? [
                    {
                      label:
                        depTargetStatus === "REFUNDED"
                          ? `Deposit Returned (${depRefundMethod})`
                          : "Deposit Forfeited",
                      amount: totalSettledDeposit,
                    },
                  ]
                  : []),
              ]),
            },
          });
        }

        await tx.auditLog.create({
          data: {
            entityType: "PAYMENT",
            entityId: updated.id,
            action: "UPDATE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Walk-in physically checked out (Purchased: ${existing.durationHours}h, Actual stay: ${actualDurationHours}h, ${existing.visitorCount} guests). Overdue: ${overstayInfo.overdueMinutes}m, Collected extra: ₹${extraOverstay}${isReducedOrWaived ? ` (Waived/Override: ${overrideReason || "staff"})` : ""}${totalSettledDeposit > 0 ? `. Deposit ₹${totalSettledDeposit} marked ${depTargetStatus}.` : ""}`,
          },
        });

        const withAddons = await tx.walkIn.findUnique({
          where: { id: updated.id },
          include: { addonOrders: true, receipts: { orderBy: { issuedAt: "desc" }, take: 1 } },
        });
        return {
          ...updated,
          addonOrders: withAddons?.addonOrders || [],
          receiptNumber: exitReceiptNumber || withAddons?.receipts?.[0]?.receiptNumber || null,
        };
      });

      return NextResponse.json({ success: true, walkIn });
    } catch (err: any) {
      return NextResponse.json(
        { error: getSafeClientError(err, "Failed to check out walk-in session.") },
        { status: err?.message === "Walk-in record not found." ? 404 : 400 }
      );
    }
  }

  return NextResponse.json({ error: "Invalid action." }, { status: 400 });
}
