import crypto from "crypto";
import { prisma as defaultPrisma } from "@/lib/prisma";
import { getPoolDate, getPoolDateTime, getPoolTime } from "@/lib/timezone";
import { closeStalePreviousDayWalkIns, isWalkInOverlapping } from "@/lib/walkins";
import { isTimeOverlapping, nextSequentialReceiptNumber, timeToMinutes } from "@/lib/booking-engine";
import {
  computeValidatedAddonLines,
  persistAddonOrdersAndPayments,
} from "@/lib/counter-addons";
import { formatPoolHour12 } from "@/lib/membership-plans";

export const DEFAULT_MEMBERSHIP_PLANS = [
  {
    name: "Monthly Unlimited Pass",
    planType: "UNLIMITED_MONTHLY",
    validityDays: 30,
    totalSessions: null,
    sessionDurationHours: 1.0,
    price: 1500,
    allowedHours: "PUBLIC_ONLY",
  },
  {
    name: "10-Session Swim Pack",
    planType: "SESSION_PACK",
    validityDays: 60,
    totalSessions: 10,
    sessionDurationHours: 1.0,
    price: 1200,
    allowedHours: "PUBLIC_ONLY",
  },
];

export async function ensureDefaultMembershipPlans(db: any = defaultPrisma) {
  const count = await db.membershipPlan.count();
  if (count === 0) {
    await db.membershipPlan.createMany({
      data: DEFAULT_MEMBERSHIP_PLANS,
      skipDuplicates: true,
    });
  }
  return db.membershipPlan.findMany({
    where: { isActive: true },
    orderBy: [{ price: "asc" }],
  });
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T12:00:00+05:30`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return getPoolDate(dt);
}

export async function nextSequentialMemberPassId(db: any, dateStr: string): Promise<string> {
  const ym = dateStr.replace(/-/g, "").slice(0, 6);
  const prefix = `MEM-${ym}`;
  const existing = await db.memberPass.findMany({
    where: { id: { startsWith: `${prefix}-` } },
    select: { id: true },
  });
  let maxSeq = 0;
  for (const row of existing) {
    const num = parseInt(row.id.split("-").pop() || "0", 10);
    if (!Number.isNaN(num) && num > maxSeq) maxSeq = num;
  }
  return `${prefix}-${String(maxSeq + 1).padStart(3, "0")}`;
}

export async function checkMemberSwimEligibility(
  pass: any,
  now: Date = new Date(),
  db: any = defaultPrisma
): Promise<{
  eligible: boolean;
  reason?: string;
  alreadyCheckedIn: boolean;
  activeCheckIn?: any | null;
}> {
  const todayStr = getPoolDate(now);
  const currentTimeStr = getPoolTime(now);
  const currentMin = timeToMinutes(currentTimeStr);

  // Close strictly prior-day open sessions first so unclosed yesterday visits never block today's check-in.
  await closeStalePreviousDayWalkIns(db, now);

  const activeCheckIn = await db.memberCheckIn.findFirst({
    where: { memberPassId: pass.id, status: "ACTIVE" },
  });
  if (activeCheckIn) {
    return {
      eligible: false,
      alreadyCheckedIn: true,
      activeCheckIn,
      reason: "Member is already checked into the pool right now.",
    };
  }

  if (pass.status === "SUSPENDED") {
    return { eligible: false, alreadyCheckedIn: false, reason: "Member pass is suspended." };
  }
  if (pass.startDate && pass.startDate > todayStr) {
    return {
      eligible: false,
      alreadyCheckedIn: false,
      reason: `Member pass is valid starting ${pass.startDate}.`,
    };
  }
  if (pass.status === "EXPIRED" || pass.expiryDate < todayStr) {
    return {
      eligible: false,
      alreadyCheckedIn: false,
      reason: `Member pass expired on ${pass.expiryDate}. Please renew first.`,
    };
  }
  if (
    pass.status === "EXHAUSTED" ||
    (pass.totalSessions !== null &&
      pass.totalSessions !== undefined &&
      (pass.remainingSessions ?? 0) <= 0)
  ) {
    return {
      eligible: false,
      alreadyCheckedIn: false,
      reason: "All sessions on this pass have been used. Please renew.",
    };
  }
  if (pass.status !== "ACTIVE") {
    return {
      eligible: false,
      alreadyCheckedIn: false,
      reason: `Member pass status is ${pass.status} and cannot be admitted.`,
    };
  }

  const settings = await db.poolSetting.findUnique({
    where: { id: "singleton_settings" },
  });
  if (settings?.maintenanceMode) {
    return {
      eligible: false,
      alreadyCheckedIn: false,
      reason: settings.maintenanceMessage || "Pool is temporarily closed for maintenance.",
    };
  }

  const openHour = settings?.openHour ?? 9;
  const publicEndHour = settings?.publicEndHour ?? 16;
  const maxCapacity = settings?.maxCapacity ?? 25;
  const durationHours = pass.plan?.sessionDurationHours || 1;
  const endMinutes = currentMin + Math.round(durationHours * 60);
  const targetEndStr = `${String(Math.floor(endMinutes / 60)).padStart(2, "0")}:${String(
    endMinutes % 60
  ).padStart(2, "0")}`;

  if (publicEndHour <= openHour) {
    return {
      eligible: false,
      alreadyCheckedIn: false,
      reason: "Public swimming hours are currently closed in System Settings.",
    };
  }

  if (currentMin < openHour * 60 || currentMin >= publicEndHour * 60) {
    return {
      eligible: false,
      alreadyCheckedIn: false,
      reason: `Member passes are valid during Public hours (${formatPoolHour12(openHour)} – ${formatPoolHour12(
        publicEndHour
      )}).`,
    };
  }
  if (endMinutes > publicEndHour * 60) {
    return {
      eligible: false,
      alreadyCheckedIn: false,
      reason: `Member session (${durationHours}h) extends past Public swimming cutoff (${formatPoolHour12(
        publicEndHour
      )}).`,
    };
  }

  // Check exclusive family booking & family hold overlap
  const [familyBookings, activeFamilyHolds] = await Promise.all([
    db.booking.findMany({
      where: {
        bookingDate: todayStr,
        type: "FAMILY",
        status: { in: ["CONFIRMED", "HOLD"] },
      },
    }),
    db.slotHold
      ? db.slotHold.findMany({
          where: {
            date: todayStr,
            bookingType: "FAMILY",
            status: "ACTIVE",
            expiresAt: { gt: now },
          },
        })
      : Promise.resolve([]),
  ]);
  const familyConflict = familyBookings.find((fb: any) =>
    isTimeOverlapping(currentTimeStr, targetEndStr, fb.startTime, fb.endTime)
  );
  if (familyConflict) {
    return {
      eligible: false,
      alreadyCheckedIn: false,
      reason: `Pool is exclusively reserved for a private family session (${familyConflict.startTime} – ${familyConflict.endTime}).`,
    };
  }
  const familyHoldConflict = activeFamilyHolds.find((fh: any) =>
    isTimeOverlapping(currentTimeStr, targetEndStr, fh.startTime, fh.endTime)
  );
  if (familyHoldConflict) {
    return {
      eligible: false,
      alreadyCheckedIn: false,
      reason: `Pool is temporarily held for a private family checkout (${familyHoldConflict.startTime} – ${familyHoldConflict.endTime}).`,
    };
  }

  const [activeWalkIns, activeMemberVisits, overlappingPublicBookings, activePublicHolds] =
    await Promise.all([
      db.walkIn.findMany({ where: { status: "ACTIVE" } }),
      db.memberCheckIn.findMany({ where: { status: "ACTIVE" } }),
      db.booking.findMany({
        where: {
          bookingDate: todayStr,
          type: "PUBLIC",
          status: "CONFIRMED",
          checkInStatus: { not: "CHECKED_OUT" },
        },
      }),
      db.slotHold
        ? db.slotHold.findMany({
            where: {
              date: todayStr,
              bookingType: "PUBLIC",
              status: "ACTIVE",
              expiresAt: { gt: now },
            },
          })
        : Promise.resolve([]),
    ]);

  const activeWalkInGuests = activeWalkIns
    .filter((w: any) => isWalkInOverlapping(w, todayStr, currentTimeStr, targetEndStr, now))
    .reduce((s: number, w: any) => s + w.visitorCount, 0);
  const activeMemberCount = activeMemberVisits.filter((m: any) =>
    isWalkInOverlapping(m, todayStr, currentTimeStr, targetEndStr, now)
  ).length;
  const activePublicBookingGuests = overlappingPublicBookings
    .filter(
      (b: any) =>
        b.checkInStatus === "CHECKED_IN" ||
        isTimeOverlapping(currentTimeStr, targetEndStr, b.startTime, b.endTime)
    )
    .reduce((s: number, b: any) => s + b.guestCount, 0);
  const activePublicHoldGuests = activePublicHolds
    .filter((h: any) => isTimeOverlapping(currentTimeStr, targetEndStr, h.startTime, h.endTime))
    .reduce((s: number, h: any) => s + h.guestCount, 0);

  const currentOccupancy =
    activeWalkInGuests + activeMemberCount + activePublicBookingGuests + activePublicHoldGuests;
  if (currentOccupancy + 1 > maxCapacity) {
    return {
      eligible: false,
      alreadyCheckedIn: false,
      reason: `Public pool is at maximum capacity (${currentOccupancy}/${maxCapacity}).`,
    };
  }

  return { eligible: true, alreadyCheckedIn: false };
}

export async function admitMemberPass(params: {
  memberPassId: string;
  staffUserId: string;
  userRole: string;
  lockerNumber?: string | null;
  addons?: unknown;
  paymentMethod?: string;
}) {
  const { memberPassId, staffUserId, userRole, lockerNumber, addons, paymentMethod = "CASH" } =
    params;
  const now = new Date();
  const todayStr = getPoolDate(now);
  const allowedMethod = paymentMethod === "UPI" ? "UPI" : "CASH";
  const computedAddons = await computeValidatedAddonLines(addons);

  return defaultPrisma.$transaction(async (tx) => {
    const pass = await tx.memberPass.findUnique({
      where: { id: memberPassId },
      include: { plan: true },
    });
    if (!pass) {
      throw new Error("Member pass not found.");
    }

    const eligibility = await checkMemberSwimEligibility(pass, now, tx);
    if (!eligibility.eligible) {
      throw new Error(eligibility.reason || "Member pass is not eligible for admission.");
    }

    const durationHours = pass.plan?.sessionDurationHours || 1;
    const plannedEndTime = new Date(now.getTime() + Math.round(durationHours * 60) * 60 * 1000);
    const resolvedLocker = lockerNumber
      ? String(lockerNumber).trim().slice(0, 20)
      : computedAddons.lockerNumber;

    // Atomically decrement remaining sessions for pack passes
    let updatedPass = pass;
    if (pass.totalSessions !== null && pass.totalSessions !== undefined) {
      const dec = await tx.memberPass.updateMany({
        where: {
          id: pass.id,
          status: "ACTIVE",
          remainingSessions: { gt: 0 },
        },
        data: {
          remainingSessions: { decrement: 1 },
        },
      });
      if (dec.count !== 1) {
        throw new Error("No sessions remaining on this pass or concurrent check-in detected.");
      }
      const refreshed = await tx.memberPass.findUnique({
        where: { id: pass.id },
        include: { plan: true },
      });
      if (refreshed && (refreshed.remainingSessions ?? 0) <= 0) {
        updatedPass = await tx.memberPass.update({
          where: { id: pass.id },
          data: { status: "EXHAUSTED" },
          include: { plan: true },
        });
      } else if (refreshed) {
        updatedPass = refreshed;
      }
    }

    const checkIn = await tx.memberCheckIn.create({
      data: {
        memberPassId: pass.id,
        checkInTime: now,
        plannedEndTime,
        durationHours,
        lockerNumber: resolvedLocker || null,
        status: "ACTIVE",
        admittedByUserId: staffUserId,
      },
    });

    if (computedAddons.lines.length > 0) {
      await persistAddonOrdersAndPayments(tx, {
        lines: computedAddons.lines,
        memberCheckInId: checkIn.id,
        memberPassId: pass.id,
        defaultLocker: resolvedLocker,
        paymentMethod: allowedMethod,
        staffUserId,
      });

      const addonTotal = computedAddons.totalFee + computedAddons.totalDeposit;
      if (addonTotal > 0) {
        const recNum = await nextSequentialReceiptNumber(tx, todayStr.replace(/-/g, ""));
        await tx.receipt.create({
          data: {
            receiptNumber: recNum,
            memberPassId: pass.id,
            customerName: pass.customerName,
            customerPhone: pass.customerPhone,
            totalAmount: addonTotal,
            paidAmount: addonTotal,
            balanceAmount: 0,
            paymentMethod: allowedMethod,
            itemsSummary: JSON.stringify(
              computedAddons.lines.map((l) => ({
                label: `${l.itemName} x${l.quantity}`,
                amount: l.feeTotal + l.depositTotal,
              }))
            ),
          },
        });
      }
    }

    await tx.auditLog.create({
      data: {
        entityType: "BOOKING",
        entityId: pass.id,
        action: "UPDATE",
        performedByUserId: staffUserId,
        userRole,
        details: `Member Pass ${pass.id} (${pass.customerName}) checked in for ${durationHours}h.${
          updatedPass.totalSessions !== null
            ? ` Sessions left: ${updatedPass.remainingSessions}/${updatedPass.totalSessions}.`
            : ""
        }${resolvedLocker ? ` Locker #${resolvedLocker}.` : ""}`,
      },
    });

    return { pass: updatedPass, checkIn };
  });
}
