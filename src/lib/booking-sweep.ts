import { prisma } from "@/lib/prisma";
import { getPoolDate, getPoolDateTime, getPoolDayBounds } from "@/lib/timezone";

export const BOOKING_AUTO_SWEEP_GRACE_MINUTES = 60;

/**
 * Computes the UTC millisecond timestamp for the end of a booked IST slot.
 * Supports "24:00" as end of the IST calendar day.
 */
export function computeBookingSlotEndMs(bookingDate: string, endTime: string): number {
  const [hStr, mStr] = String(endTime || "00:00").split(":");
  const h = Number(hStr);
  const m = Number(mStr || 0);
  if (h === 24 && m === 0) {
    const { startOfDay } = getPoolDayBounds(bookingDate);
    return startOfDay.getTime() + 24 * 60 * 60 * 1000;
  }
  const normalizedTime = `${String(Number.isFinite(h) ? h : 0).padStart(2, "0")}:${String(
    Number.isFinite(m) ? m : 0
  ).padStart(2, "0")}`;
  return getPoolDateTime(bookingDate, normalizedTime).getTime();
}

export interface BookingSweepResult {
  scanned: number;
  completedCount: number;
  noShowCount: number;
}

/**
 * Auto-marks expired CONFIRMED bookings once (slot end + 60 minutes grace) has elapsed:
 * - Checked-in / checked-out guests -> COMPLETED
 * - Guests never admitted (PENDING) -> NO_SHOW
 */
export async function sweepExpiredConfirmedBookings(
  now: Date = new Date()
): Promise<BookingSweepResult> {
  const todayStr = getPoolDate(now);
  const candidates = await prisma.booking.findMany({
    where: {
      status: "CONFIRMED",
      bookingDate: { lte: todayStr },
    },
    select: {
      id: true,
      bookingDate: true,
      endTime: true,
      checkInStatus: true,
    },
    take: 200,
    orderBy: [{ bookingDate: "asc" }, { startTime: "asc" }],
  });

  const graceMs = BOOKING_AUTO_SWEEP_GRACE_MINUTES * 60 * 1000;
  const nowMs = now.getTime();
  let completedCount = 0;
  let noShowCount = 0;

  for (const b of candidates) {
    const endMs = computeBookingSlotEndMs(b.bookingDate, b.endTime);
    if (!Number.isFinite(endMs) || nowMs < endMs + graceMs) {
      continue;
    }

    const wasAdmitted =
      b.checkInStatus === "CHECKED_IN" || b.checkInStatus === "CHECKED_OUT";
    const targetStatus = wasAdmitted ? "COMPLETED" : "NO_SHOW";
    const targetCheckInStatus = wasAdmitted ? "CHECKED_OUT" : b.checkInStatus;

    const updatedCount = await prisma.$transaction(async (tx) => {
      const res = await tx.booking.updateMany({
        where: { id: b.id, status: "CONFIRMED" },
        data: {
          status: targetStatus,
          checkInStatus: targetCheckInStatus,
        },
      });
      if (res.count === 0) return 0;

      await tx.scheduledReminder.updateMany({
        where: {
          bookingId: b.id,
          status: { in: ["SCHEDULED", "PROCESSING"] },
        },
        data: { status: "CANCELLED" },
      });

      await tx.auditLog.create({
        data: {
          entityType: "BOOKING",
          entityId: b.id,
          action: "UPDATE",
          performedByUserId: null,
          userRole: "SYSTEM",
          details: `Auto-marked ${targetStatus} after slot end (${b.bookingDate} ${b.endTime}) + ${BOOKING_AUTO_SWEEP_GRACE_MINUTES}m grace period.`,
        },
      });

      return res.count;
    });

    if (updatedCount > 0) {
      if (targetStatus === "COMPLETED") completedCount++;
      else noShowCount++;
    }
  }

  return {
    scanned: candidates.length,
    completedCount,
    noShowCount,
  };
}

let lastAutoSweepMs = 0;
let inFlightSweep: Promise<BookingSweepResult> | null = null;

/**
 * Throttled status sweep so Dashboard, Live Ops, and Bookings always reflect
 * the exact same auto-reconciled statuses even between cron invocations.
 */
export async function maybeSweepExpiredConfirmedBookings(
  now: Date = new Date()
): Promise<BookingSweepResult | null> {
  if (inFlightSweep) {
    return inFlightSweep;
  }
  const nowMs = now.getTime();
  if (nowMs - lastAutoSweepMs < 60_000) {
    return null;
  }

  inFlightSweep = sweepExpiredConfirmedBookings(now)
    .then((result) => {
      lastAutoSweepMs = Date.now();
      return result;
    })
    .catch((err) => {
      console.error("Background booking sweep error:", err);
      return { scanned: 0, completedCount: 0, noShowCount: 0 };
    })
    .finally(() => {
      inFlightSweep = null;
    });

  return inFlightSweep;
}
