import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate, getPoolTime } from "@/lib/timezone";
import { isTimeOverlapping, timeToMinutes } from "@/lib/booking-engine";
import {
  closeStalePreviousDayWalkIns,
  getWalkInOverstayDetails,
  isWalkInOverlapping,
} from "@/lib/walkins";
import {
  computeValidatedAddonLines,
  persistAddonOrdersAndPayments,
} from "@/lib/counter-addons";
import { nextSequentialReceiptNumber } from "@/lib/booking-engine";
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

  const whereClause: any = {};
  if (status && status !== "all") {
    whereClause.status = status;
  }

  const [walkIns, activeCount, activeMemberCount, settings] = await Promise.all([
    prisma.walkIn.findMany({
      where: whereClause,
      include: {
        addonOrders: true,
        receipts: { orderBy: { issuedAt: "desc" }, take: 1 },
      },
      orderBy: { createdAt: "desc" },
      take: 60,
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
  ]);

  const maxCapacity = settings?.maxCapacity || 25;
  const defaultRate = settings?.defaultPublicRate || 150;

  const now = new Date();
  const todayStr = getPoolDate(now);
  const currentTimeStr = getPoolTime(now);

  const activeBookings = await prisma.booking.findMany({
    where: {
      bookingDate: todayStr,
      status: "CONFIRMED",
      checkInStatus: { not: "CHECKED_OUT" },
    },
    include: {
      customer: true,
    },
  });

  const currentFamilyBooking = activeBookings.find(
    (b) => b.type === "FAMILY" && b.startTime <= currentTimeStr && currentTimeStr < b.endTime
  );

  const currentOnlinePublicGuests = activeBookings
    .filter(
      (b) => b.type === "PUBLIC" && b.startTime <= currentTimeStr && currentTimeStr < b.endTime
    )
    .reduce((sum, b) => sum + b.guestCount, 0);

  const activeWalkInVisitors = activeCount._sum.visitorCount || 0;

  let isFamilySessionActive = false;
  let activeFamilyDetails = null;
  let currentActiveVisitors = 0;
  let remainingSpots = 0;

  if (currentFamilyBooking) {
    isFamilySessionActive = true;
    activeFamilyDetails = {
      customerName:
        currentFamilyBooking.customerName || currentFamilyBooking.customer?.name || "Private Family",
      customerPhone: currentFamilyBooking.customerPhone || null,
      guestCount: currentFamilyBooking.guestCount,
      startTime: currentFamilyBooking.startTime,
      endTime: currentFamilyBooking.endTime,
    };
    currentActiveVisitors = currentFamilyBooking.guestCount;
    remainingSpots = 0;
  } else {
    currentActiveVisitors = activeWalkInVisitors + currentOnlinePublicGuests + activeMemberCount;
    remainingSpots = Math.max(0, maxCapacity - currentActiveVisitors);
  }

  const enrichedWalkIns = walkIns.map((w) => {
    const overstay = getWalkInOverstayDetails(w, now);
    const heldDepositAmount = (w.addonOrders || [])
      .filter((o: any) => o.depositStatus === "HELD")
      .reduce((s: number, o: any) => s + (o.depositTotal || 0), 0);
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
      receiptNumber: w.receipts?.[0]?.receiptNumber || null,
      targetCheckoutTime: overstay.targetEndTime.toISOString(),
    };
  });

  return NextResponse.json({
    walkIns: enrichedWalkIns,
    currentActiveVisitors,
    activeWalkInVisitors,
    activeMemberVisitors: activeMemberCount,
    onlinePublicVisitors: currentOnlinePublicGuests,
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
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { todayStr, startTime, endTime, additionalGuests, excludeWalkInId, settings, now } =
    params;

  const startMinutes = timeToMinutes(startTime);
  const endMinutes = timeToMinutes(endTime);
  const openHour = settings?.openHour ?? 9;
  const publicEndHour = settings?.publicEndHour ?? 16;
  const maxCapacity = settings?.maxCapacity ?? 25;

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

  const activeFamilyBookings = await prisma.booking.findMany({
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

  const activeFamilyHolds = await prisma.slotHold.findMany({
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

  await closeStalePreviousDayWalkIns(prisma, now);

  const [activeWalkIns, activeMemberCheckIns] = await Promise.all([
    prisma.walkIn.findMany({
      where: {
        status: "ACTIVE",
        ...(excludeWalkInId ? { id: { not: excludeWalkInId } } : {}),
      },
    }),
    prisma.memberCheckIn.findMany({
      where: { status: "ACTIVE" },
    }),
  ]);
  const overlappingActiveWalkIns =
    activeWalkIns
      .filter((w) => isWalkInOverlapping(w, todayStr, startTime, endTime, now))
      .reduce((sum, w) => sum + w.visitorCount, 0) +
    activeMemberCheckIns.filter((m) =>
      isWalkInOverlapping(m, todayStr, startTime, endTime, now)
    ).length;

  const overlappingPublicBookings = await prisma.booking.findMany({
    where: {
      bookingDate: todayStr,
      type: "PUBLIC",
      status: "CONFIRMED",
      checkInStatus: { not: "CHECKED_OUT" },
    },
  });
  const overlappingPublicGuests = overlappingPublicBookings
    .filter((b) => isTimeOverlapping(startTime, endTime, b.startTime, b.endTime))
    .reduce((sum, b) => sum + b.guestCount, 0);

  const activePublicHolds = await prisma.slotHold.findMany({
    where: {
      date: todayStr,
      bookingType: "PUBLIC",
      status: "ACTIVE",
      expiresAt: { gt: now },
    },
  });
  const overlappingPublicHoldGuests = activePublicHolds
    .filter((h) => isTimeOverlapping(startTime, endTime, h.startTime, h.endTime))
    .reduce((sum, h) => sum + h.guestCount, 0);

  const currentTotalOccupancy =
    overlappingActiveWalkIns + overlappingPublicGuests + overlappingPublicHoldGuests;

  if (currentTotalOccupancy + additionalGuests > maxCapacity) {
    const remainingSpots = Math.max(0, maxCapacity - currentTotalOccupancy);
    return {
      ok: false,
      error: `Capacity limit reached: Pool has ${currentTotalOccupancy}/${maxCapacity} swimmers (${overlappingActiveWalkIns} walk-ins + ${overlappingPublicGuests} bookings${overlappingPublicHoldGuests > 0 ? ` + ${overlappingPublicHoldGuests} checkouts` : ""}). Only ${remainingSpots} spot(s) left.`,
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

    const settings = await prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
    });

    if (settings?.maintenanceMode) {
      return NextResponse.json(
        {
          error:
            settings.maintenanceMessage || "Pool is temporarily closed for maintenance.",
        },
        { status: 400 }
      );
    }

    const rate =
      ratePerHour !== undefined && ratePerHour !== null
        ? Number(ratePerHour)
        : settings?.defaultPublicRate || 150;
    if (!Number.isFinite(rate) || rate <= 0) {
      return NextResponse.json({ error: "Invalid hourly rate." }, { status: 400 });
    }

    const calculatedCharge = Math.round(count * duration * rate * 100) / 100;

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

    const computedAddons = await computeValidatedAddonLines(addons);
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

    const now = new Date();
    const todayStr = getPoolDate(now);
    const currentTimeStr = getPoolTime(now);
    const startMinutes = timeToMinutes(currentTimeStr);
    const endMinutes = startMinutes + Math.round(duration * 60);
    const targetEndTime = `${String(Math.floor(endMinutes / 60)).padStart(2, "0")}:${String(endMinutes % 60).padStart(2, "0")}`;

    const check = await checkPublicWalkInWindowAndCapacity({
      todayStr,
      startTime: currentTimeStr,
      endTime: targetEndTime,
      additionalGuests: count,
      settings,
      now,
    });
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }

    const cleanPhone = customerPhone ? normalizeIndianPhone10(customerPhone) || customerPhone.trim() : null;
    const resolvedLocker = lockerNumber
      ? String(lockerNumber).trim().slice(0, 20)
      : computedAddons.lockerNumber;
    const plannedEndTime = new Date(now.getTime() + Math.round(duration * 60) * 60 * 1000);

    const { entry, receiptNumber } = await prisma.$transaction(async (tx) => {
      const created = await tx.walkIn.create({
        data: {
          visitorCount: count,
          checkInTime: now,
          plannedEndTime,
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
          status: "ACTIVE",
          customerName: customerName?.trim() || null,
          customerPhone: cleanPhone,
          staffUserId: user.userId,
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
            transactionRef: `WALKIN-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
            recordedByUserId: user.userId,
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
          details: `Walk-in ${action} created for ${count} visitor(s) (${duration}h). Pool ₹${collectedSwim}${computedAddons.totalFee > 0 ? ` + Add-ons ₹${computedAddons.totalFee}` : ""}${computedAddons.totalDeposit > 0 ? ` + Deposit ₹${computedAddons.totalDeposit}` : ""} via ${allowedPayMethod}.${resolvedLocker ? ` Locker #${resolvedLocker}.` : ""}${overrideReason ? ` (Override: ${overrideReason})` : ""}`,
        },
      });

      const withAddons = await tx.walkIn.findUnique({
        where: { id: created.id },
        include: { addonOrders: true },
      });
      return { entry: withAddons!, receiptNumber: recNum };
    });

    return NextResponse.json({ success: true, walkIn: { ...entry, receiptNumber } });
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

    const extraCollected = Math.max(0, Number(collectedAmount) || 0);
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
    const settings = await prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
    });

    const newEndDt = new Date(
      existing.checkInTime.getTime() + newDuration * 60 * 60 * 1000
    );
    const checkInTimeStr = getPoolTime(existing.checkInTime);
    const newEndTimeStr = getPoolTime(newEndDt);

    const check = await checkPublicWalkInWindowAndCapacity({
      todayStr,
      startTime: checkInTimeStr,
      endTime: newEndTimeStr,
      additionalGuests: existing.visitorCount,
      excludeWalkInId: existing.id,
      settings,
      now,
    });
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }

    const updated = await prisma.$transaction(async (tx) => {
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
      }

      await tx.auditLog.create({
        data: {
          entityType: "PAYMENT",
          entityId: existing.id,
          action: "UPDATE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `Extended walk-in session (${existing.visitorCount} guests) to ${newDuration}h total. Collected additional ₹${extraCollected} via ${allowedPayMethod}.`,
        },
      });

      return saved;
    });

    return NextResponse.json({ success: true, walkIn: updated });
  }

  if (action === "CHECK_OUT") {
    if (!walkInId) {
      return NextResponse.json(
        { error: "walkInId is required for check out." },
        { status: 400 }
      );
    }

    const extraOverstay = Math.max(0, Number(overstayCollected ?? 0) || 0);
    if (!Number.isFinite(extraOverstay) || extraOverstay < 0) {
      return NextResponse.json({ error: "Invalid overstay payment amount." }, { status: 400 });
    }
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

    const walkIn = await prisma.$transaction(async (tx) => {
      const existing = await tx.walkIn.findUnique({
        where: { id: walkInId },
        include: { addonOrders: true },
      });
      if (!existing) throw new Error("Walk-in record not found.");
      if (existing.status === "CHECKED_OUT") {
        return existing;
      }

      const checkOutTime = new Date();
      const overstayInfo = getWalkInOverstayDetails(existing, checkOutTime);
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
        totalSettledDeposit = heldOrders.reduce((s, o) => s + (o.depositTotal || 0), 0);
        await tx.addonOrder.updateMany({
          where: { id: { in: heldOrders.map((o) => o.id) } },
          data: {
            depositStatus: depTargetStatus,
            refundMethod: depTargetStatus === "REFUNDED" ? depRefundMethod : null,
            returnedAt: checkOutTime,
          },
        });
      }

      const updated = await tx.walkIn.update({
        where: { id: walkInId },
        data: {
          status: "CHECKED_OUT",
          checkOutTime,
          durationHours: actualDurationHours,
          overstayMinutes: overstayInfo.overdueMinutes,
          overstayCharge: overstayInfo.projectedOverstayCharge,
          overstaySettledAmount: extraOverstay,
          overstayWaivedReason: waiveOverstay && overrideReason ? String(overrideReason).trim() : null,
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
            paymentMethod: overstayPayMethod,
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
          details: `Walk-in physically checked out (${actualDurationHours}h, ${existing.visitorCount} guests). Overdue: ${overstayInfo.overdueMinutes}m, Collected extra: ₹${extraOverstay}${waiveOverstay ? ` (Waived: ${overrideReason || "staff"})` : ""}${totalSettledDeposit > 0 ? `. Deposit ₹${totalSettledDeposit} marked ${depTargetStatus}.` : ""}`,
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
  }

  return NextResponse.json({ error: "Invalid action." }, { status: 400 });
}
