import { prisma as defaultPrisma } from "@/lib/prisma";
import { getPoolDate, getPoolDateTime } from "@/lib/timezone";
import { calculatePublicOverstay } from "@/lib/pricing";

/**
 * Checks whether an active walk-in or member swim session overlaps with a target date & time interval.
 * Uses exact millisecond timestamps in Indian Standard Time (Asia/Kolkata).
 * If a swimmer has stayed past planned duration without physical check-out on today's date,
 * current pool occupancy extends through `now` so concurrent slots reflect physical swimmers.
 */
export function isWalkInOverlapping(
  walkIn: {
    checkInTime: Date | string;
    plannedEndTime?: Date | string | null;
    durationHours?: number | null;
    status?: string;
  },
  targetDate: string,
  targetStartTime: string,
  targetEndTime: string,
  now: Date = new Date()
): boolean {
  if (walkIn.status && walkIn.status !== "ACTIVE") {
    return false;
  }

  const wStartMs = new Date(walkIn.checkInTime).getTime();
  const durationHours = Number(walkIn.durationHours) || 1;
  const plannedEndMs = walkIn.plannedEndTime
    ? new Date(walkIn.plannedEndTime).getTime()
    : wStartMs + durationHours * 60 * 60 * 1000;

  const checkInDateStr = getPoolDate(new Date(wStartMs));
  const todayStr = getPoolDate(now);
  // Only extend live occupancy to `now` if the unclosed walk-in started today
  const wEndMs =
    checkInDateStr === todayStr && targetDate === todayStr && now.getTime() > plannedEndMs
      ? now.getTime()
      : plannedEndMs;

  try {
    const targetStartMs = getPoolDateTime(targetDate, targetStartTime).getTime();
    const targetEndMs = getPoolDateTime(targetDate, targetEndTime).getTime();

    return Math.max(wStartMs, targetStartMs) < Math.min(wEndMs, targetEndMs);
  } catch {
    return false;
  }
}

/**
 * Calculates remaining active minutes for a walk-in or member visit.
 */
export function getWalkInRemainingMinutes(
  walkIn: {
    checkInTime: Date | string;
    plannedEndTime?: Date | string | null;
    durationHours?: number | null;
  },
  now: Date = new Date()
): { remainingMinutes: number; isExpired: boolean; targetEndTime: Date } {
  const checkInMs = new Date(walkIn.checkInTime).getTime();
  const durationHours = Number(walkIn.durationHours) || 1;
  const targetEndMs = walkIn.plannedEndTime
    ? new Date(walkIn.plannedEndTime).getTime()
    : checkInMs + durationHours * 60 * 60 * 1000;
  const targetEndTime = new Date(targetEndMs);
  const diffMs = targetEndMs - now.getTime();

  return {
    remainingMinutes: Math.max(0, Math.ceil(diffMs / (60 * 1000))),
    isExpired: diffMs <= 0,
    targetEndTime,
  };
}

/**
 * Computes physical overstay minutes and projected fee after the 5-minute grace period.
 */
export function getWalkInOverstayDetails(
  walkIn: {
    checkInTime: Date | string;
    plannedEndTime?: Date | string | null;
    durationHours?: number | null;
    visitorCount: number;
    ratePerHour?: number | null;
    status?: string;
  },
  now: Date = new Date()
) {
  const { remainingMinutes, isExpired, targetEndTime } = getWalkInRemainingMinutes(walkIn, now);
  const elapsedPastEnd = Math.max(0, Math.floor((now.getTime() - targetEndTime.getTime()) / 60000));
  const overstay = calculatePublicOverstay(
    elapsedPastEnd,
    walkIn.visitorCount || 1,
    walkIn.ratePerHour || 150
  );

  const isOverdue = walkIn.status === "ACTIVE" && elapsedPastEnd > 5;
  const isGracePeriod = walkIn.status === "ACTIVE" && isExpired && elapsedPastEnd <= 5;
  const isExpiringSoon = walkIn.status === "ACTIVE" && !isExpired && remainingMinutes <= 10;

  return {
    remainingMinutes,
    isExpired,
    isGracePeriod,
    isOverdue,
    isExpiringSoon,
    overdueMinutes: elapsedPastEnd,
    billableMinutes: overstay.billableMinutes,
    projectedOverstayCharge: overstay.projectedCharge,
    targetEndTime,
  };
}

/**
 * Closes ONLY stale ACTIVE walk-ins and member check-ins left open from strictly prior IST dates
 * (so next-day occupancy starts clean without silently closing today's swimmers before physical exit).
 */
export async function closeStalePreviousDayWalkIns(
  db: any = defaultPrisma,
  now: Date = new Date()
): Promise<number> {
  const todayStr = getPoolDate(now);
  const activeWalkIns = await db.walkIn.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, checkInTime: true, plannedEndTime: true, durationHours: true },
  });

  const staleWalkInIds: string[] = [];
  for (const w of activeWalkIns) {
    if (getPoolDate(w.checkInTime) < todayStr) {
      staleWalkInIds.push(w.id);
    }
  }

  if (staleWalkInIds.length > 0) {
    await db.walkIn.updateMany({
      where: { id: { in: staleWalkInIds } },
      data: {
        status: "CHECKED_OUT",
        checkOutTime: now,
      },
    });
  }

  // Also close stale active member check-ins from prior IST dates if model exists on tx/db
  if (db.memberCheckIn) {
    const activeMemberCheckIns = await db.memberCheckIn.findMany({
      where: { status: "ACTIVE" },
      select: { id: true, checkInTime: true },
    });
    const staleMemberIds = activeMemberCheckIns
      .filter((m: any) => getPoolDate(m.checkInTime) < todayStr)
      .map((m: any) => m.id);
    if (staleMemberIds.length > 0) {
      await db.memberCheckIn.updateMany({
        where: { id: { in: staleMemberIds } },
        data: { status: "CHECKED_OUT", checkOutTime: now },
      });
    }
  }

  return staleWalkInIds.length;
}

/**
 * Legacy name preserved for compatibility — now delegates to `closeStalePreviousDayWalkIns`
 * so same-day active walk-in swimmers remain tracked until physical check-out and overstay settlement.
 */
export async function autoCheckoutExpiredWalkIns(db: any = defaultPrisma): Promise<number> {
  return closeStalePreviousDayWalkIns(db);
}
