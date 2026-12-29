import crypto from "crypto";
import { POOL_SETTING_CORE_SELECT, prisma } from "./prisma";
import {
  calculateBookingPrice,
  resolvePricingConfig,
} from "./pricing";
import { getPoolDate, getPoolDateTime, getPoolHour } from "./timezone";
import { notificationService } from "./notifications";
import { closeStalePreviousDayWalkIns, isWalkInOverlapping } from "./walkins";
import {
  isValidIsoDate,
  isValidTimeSlot,
  normalizeIndianPhone10,
} from "./phone";
import { isValidContactEmail } from "./settings-validation";

export interface SlotAvailabilityQuery {
  bookingType: "PUBLIC" | "FAMILY";
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  guestCount: number;
  excludeBookingId?: string;
  excludeHoldToken?: string;
}

export interface AvailabilityResult {
  available: boolean;
  reason?: string;
  isCapacityWarning?: boolean;
  currentGuests?: number;
  maxCapacity?: number;
}

function formatHourLabel(hour24: number): string {
  if (hour24 === 0 || hour24 === 24) return "12:00 AM";
  if (hour24 === 12) return "12:00 PM";
  if (hour24 < 12) return `${hour24}:00 AM`;
  return `${hour24 - 12}:00 PM`;
}

// Convert "HH:mm" to minutes since midnight for robust time comparison
export function timeToMinutes(time: string): number {
  if (!isValidTimeSlot(time, true)) return NaN;
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function isTimeOverlapping(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  const aStart = timeToMinutes(startA);
  const aEnd = timeToMinutes(endA);
  const bStart = timeToMinutes(startB);
  const bEnd = timeToMinutes(endB);
  if (
    Number.isNaN(aStart) ||
    Number.isNaN(aEnd) ||
    Number.isNaN(bStart) ||
    Number.isNaN(bEnd)
  ) {
    return false;
  }
  return aStart < bEnd && aEnd > bStart;
}

/**
 * Validates whether a time slot falls within proper operating hours.
 */
export function validateOperatingHours(
  bookingType: "PUBLIC" | "FAMILY",
  startTime: string,
  endTime: string,
  settings = { openHour: 9, closeHour: 23, publicEndHour: 16 }
): { valid: boolean; error?: string } {
  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);

  if (Number.isNaN(startMin) || Number.isNaN(endMin)) {
    return { valid: false, error: "Invalid time slot format. Expected HH:mm." };
  }

  if (startMin >= endMin) {
    return { valid: false, error: "End time must be after start time." };
  }

  const openHour = settings.openHour ?? 9;
  const closeHour = settings.closeHour ?? 23;
  const publicEndHour = settings.publicEndHour ?? 16;

  const dayOpenMin = openHour * 60;
  const dayCloseMin = closeHour * 60;
  const publicEndMin = publicEndHour * 60;

  if (startMin < dayOpenMin || endMin > dayCloseMin) {
    return {
      valid: false,
      error: `Operating hours are ${formatHourLabel(openHour)} to ${formatHourLabel(closeHour)}.`,
    };
  }

  if (bookingType === "PUBLIC") {
    if (startMin < dayOpenMin || endMin > publicEndMin) {
      return {
        valid: false,
        error: `Public swimming is only available between ${formatHourLabel(openHour)} and ${formatHourLabel(publicEndHour)}.`,
      };
    }
  } else if (bookingType === "FAMILY") {
    if (startMin < dayOpenMin || endMin > dayCloseMin) {
      return {
        valid: false,
        error: `Exclusive family bookings are available between ${formatHourLabel(openHour)} and ${formatHourLabel(closeHour)}.`,
      };
    }
  }

  return { valid: true };
}

/**
 * Computes true peak simultaneous swimmer occupancy across [queryStartMin, queryEndMin]
 * using sweep-line events rather than summing disjoint intervals.
 */
export function calculatePeakOverlapGuests(
  queryDate: string,
  queryStartTime: string,
  queryEndTime: string,
  publicBookings: Array<{ startTime: string; endTime: string; guestCount: number }>,
  publicHolds: Array<{ startTime: string; endTime: string; guestCount: number }>,
  activeWalkIns: Array<{
    checkInTime: Date | string;
    plannedEndTime?: Date | string | null;
    durationHours?: number | null;
    visitorCount: number;
    status?: string;
  }>,
  activeMemberCheckIns: Array<{
    checkInTime: Date | string;
    plannedEndTime?: Date | string | null;
    durationHours?: number | null;
    status?: string;
  }> = []
): number {
  const qStart = timeToMinutes(queryStartTime);
  const qEnd = timeToMinutes(queryEndTime);
  if (Number.isNaN(qStart) || Number.isNaN(qEnd) || qStart >= qEnd) return 0;

  const events: Array<{ minute: number; delta: number }> = [];

  const pushInterval = (startMin: number, endMin: number, count: number) => {
    const cs = Math.max(qStart, startMin);
    const ce = Math.min(qEnd, endMin);
    if (cs < ce && count > 0) {
      events.push({ minute: cs, delta: count });
      events.push({ minute: ce, delta: -count });
    }
  };

  for (const b of publicBookings) {
    const bs = timeToMinutes(b.startTime);
    const be = timeToMinutes(b.endTime);
    if (!Number.isNaN(bs) && !Number.isNaN(be)) {
      pushInterval(bs, be, b.guestCount);
    }
  }

  for (const h of publicHolds) {
    const hs = timeToMinutes(h.startTime);
    const he = timeToMinutes(h.endTime);
    if (!Number.isNaN(hs) && !Number.isNaN(he)) {
      pushInterval(hs, he, h.guestCount);
    }
  }

  const now = new Date();
  const todayStr = getPoolDate(now);

  if (activeWalkIns.length > 0 || activeMemberCheckIns.length > 0) {
    const dayStartMs = getPoolDateTime(queryDate, "00:00").getTime();
    for (const w of activeWalkIns) {
      if (w.status && w.status !== "ACTIVE") continue;
      const wStartMs = new Date(w.checkInTime).getTime();
      const durationHours = Number(w.durationHours) || 1;
      const plannedEndMs = w.plannedEndTime
        ? new Date(w.plannedEndTime).getTime()
        : wStartMs + durationHours * 60 * 60 * 1000;
      const wEndMs =
        getPoolDate(new Date(wStartMs)) === todayStr && queryDate === todayStr && now.getTime() > plannedEndMs
          ? now.getTime()
          : plannedEndMs;
      const wStartMin = Math.floor((wStartMs - dayStartMs) / 60000);
      const wEndMin = Math.ceil((wEndMs - dayStartMs) / 60000);
      pushInterval(wStartMin, wEndMin, w.visitorCount);
    }

    for (const m of activeMemberCheckIns) {
      if (m.status && m.status !== "ACTIVE") continue;
      const mStartMs = new Date(m.checkInTime).getTime();
      const durationHours = Number(m.durationHours) || 1;
      const plannedEndMs = m.plannedEndTime
        ? new Date(m.plannedEndTime).getTime()
        : mStartMs + durationHours * 60 * 60 * 1000;
      const mEndMs =
        getPoolDate(new Date(mStartMs)) === todayStr && queryDate === todayStr && now.getTime() > plannedEndMs
          ? now.getTime()
          : plannedEndMs;
      const mStartMin = Math.floor((mStartMs - dayStartMs) / 60000);
      const mEndMin = Math.ceil((mEndMs - dayStartMs) / 60000);
      pushInterval(mStartMin, mEndMin, 1);
    }
  }

  if (events.length === 0) return 0;

  // Process departures (-delta) before arrivals (+delta) at identical minute boundaries
  events.sort((a, b) => a.minute - b.minute || a.delta - b.delta);

  let running = 0;
  let peak = 0;
  for (const ev of events) {
    running += ev.delta;
    if (running > peak) {
      peak = running;
    }
  }
  return peak;
}

/**
 * Queries real-time slot availability respecting holds, confirmed bookings, and capacity.
 */
export async function checkAvailability(
  query: SlotAvailabilityQuery,
  db: any = prisma
): Promise<AvailabilityResult> {
  if (!isValidIsoDate(query.date)) {
    return { available: false, reason: "Invalid booking date format." };
  }

  if (!Number.isInteger(query.guestCount) || query.guestCount < 1) {
    return { available: false, reason: "Guest count must be at least 1 swimmer." };
  }

  const settings = await db.poolSetting.findUnique({
    where: { id: "singleton_settings" },
    select: POOL_SETTING_CORE_SELECT,
  });

  if (settings?.maintenanceMode) {
    return {
      available: false,
      reason:
        settings.maintenanceMessage ||
        "Pool is temporarily closed for scheduled maintenance.",
    };
  }

  const hoursValidation = validateOperatingHours(
    query.bookingType,
    query.startTime,
    query.endTime,
    settings || undefined
  );
  if (!hoursValidation.valid) {
    return { available: false, reason: hoursValidation.error };
  }

  const now = new Date();

  // Clean up any holds that have reached expiration
  await db.slotHold.updateMany({
    where: {
      status: "ACTIVE",
      expiresAt: { lte: now },
    },
    data: { status: "EXPIRED" },
  });

  // 1. FAMILY BOOKINGS: Must be 100% exclusive.
  if (query.bookingType === "FAMILY") {
    const maxCap = settings?.maxCapacity || 25;
    if (query.guestCount > maxCap) {
      return {
        available: false,
        reason: `Guest count (${query.guestCount}) exceeds pool maximum capacity limit of ${maxCap} swimmers.`,
      };
    }

    const confirmedBookings = await db.booking.findMany({
      where: {
        bookingDate: query.date,
        type: "FAMILY",
        status: { in: ["CONFIRMED", "HOLD"] },
        ...(query.excludeBookingId ? { id: { not: query.excludeBookingId } } : {}),
      },
    });

    for (const b of confirmedBookings) {
      if (isTimeOverlapping(query.startTime, query.endTime, b.startTime, b.endTime)) {
        return {
          available: false,
          reason: `Exclusive family slot is already reserved between ${b.startTime} and ${b.endTime}.`,
        };
      }
    }

    const activeHolds = await db.slotHold.findMany({
      where: {
        date: query.date,
        bookingType: "FAMILY",
        status: "ACTIVE",
        expiresAt: { gt: now },
        ...(query.excludeHoldToken ? { holdToken: { not: query.excludeHoldToken } } : {}),
      },
    });

    for (const hold of activeHolds) {
      if (isTimeOverlapping(query.startTime, query.endTime, hold.startTime, hold.endTime)) {
        return {
          available: false,
          reason:
            "This family slot is currently held for an online checkout in progress. Please try another slot or check back shortly.",
        };
      }
    }

    const publicBookings = await db.booking.findMany({
      where: {
        bookingDate: query.date,
        type: "PUBLIC",
        status: { in: ["CONFIRMED", "HOLD"] },
        ...(query.excludeBookingId ? { id: { not: query.excludeBookingId } } : {}),
      },
    });

    for (const pb of publicBookings) {
      if (isTimeOverlapping(query.startTime, query.endTime, pb.startTime, pb.endTime)) {
        return {
          available: false,
          reason: `Cannot book exclusive family session because public swimmers are already booked for this slot (${pb.startTime} – ${pb.endTime}).`,
        };
      }
    }

    const activePublicHolds = await db.slotHold.findMany({
      where: {
        date: query.date,
        bookingType: "PUBLIC",
        status: "ACTIVE",
        expiresAt: { gt: now },
        ...(query.excludeHoldToken ? { holdToken: { not: query.excludeHoldToken } } : {}),
      },
    });

    for (const hold of activePublicHolds) {
      if (isTimeOverlapping(query.startTime, query.endTime, hold.startTime, hold.endTime)) {
        return {
          available: false,
          reason:
            "Cannot book exclusive family session because public swimming checkout is currently in progress for this slot.",
        };
      }
    }

    const todayStr = getPoolDate(now);
    if (query.date === todayStr) {
      await closeStalePreviousDayWalkIns(db, now);
      const activeWalkIns = await db.walkIn.findMany({
        where: { status: "ACTIVE" },
      });
      const overlappingWalkIn = activeWalkIns.find((w: any) =>
        isWalkInOverlapping(w, query.date, query.startTime, query.endTime, now)
      );
      if (overlappingWalkIn) {
        return {
          available: false,
          reason:
            "Cannot book exclusive family session because public walk-in swimmers are currently in the pool during this time slot.",
        };
      }

      if (db.memberCheckIn) {
        const activeMembers = await db.memberCheckIn.findMany({
          where: { status: "ACTIVE" },
        });
        const overlappingMember = activeMembers.find((m: any) =>
          isWalkInOverlapping(m, query.date, query.startTime, query.endTime, now)
        );
        if (overlappingMember) {
          return {
            available: false,
            reason:
              "Cannot book exclusive family session because active member pass swimmers are checked into the pool during this time slot.",
          };
        }
      }
    }

    return { available: true };
  }

  // 2. PUBLIC SWIMMING: Must NEVER overlap an exclusive Family booking or exceed capacity.
  const confirmedFamilyBookings = await db.booking.findMany({
    where: {
      bookingDate: query.date,
      type: "FAMILY",
      status: { in: ["CONFIRMED", "HOLD"] },
      ...(query.excludeBookingId ? { id: { not: query.excludeBookingId } } : {}),
    },
  });

  for (const fb of confirmedFamilyBookings) {
    if (isTimeOverlapping(query.startTime, query.endTime, fb.startTime, fb.endTime)) {
      return {
        available: false,
        reason: `This slot is exclusively reserved for a private family booking (${fb.startTime} – ${fb.endTime}). Public swimming is not permitted during private family sessions.`,
      };
    }
  }

  const activeFamilyHolds = await db.slotHold.findMany({
    where: {
      date: query.date,
      bookingType: "FAMILY",
      status: "ACTIVE",
      expiresAt: { gt: now },
      ...(query.excludeHoldToken ? { holdToken: { not: query.excludeHoldToken } } : {}),
    },
  });

  for (const hold of activeFamilyHolds) {
    if (isTimeOverlapping(query.startTime, query.endTime, hold.startTime, hold.endTime)) {
      return {
        available: false,
        reason:
          "This slot is currently held for a private family checkout in progress. Public swimming is not permitted during private family sessions.",
      };
    }
  }

  const maxCap = settings?.maxCapacity || 25;
  const publicBookings = await db.booking.findMany({
    where: {
      bookingDate: query.date,
      type: "PUBLIC",
      status: { in: ["CONFIRMED", "HOLD"] },
      ...(query.excludeBookingId ? { id: { not: query.excludeBookingId } } : {}),
    },
  });

  const activePublicHolds = await db.slotHold.findMany({
    where: {
      date: query.date,
      bookingType: "PUBLIC",
      status: "ACTIVE",
      expiresAt: { gt: now },
      ...(query.excludeHoldToken ? { holdToken: { not: query.excludeHoldToken } } : {}),
    },
  });

  const todayStr = getPoolDate(now);
  let activeWalkIns: any[] = [];
  let activeMemberCheckIns: any[] = [];
  if (query.date === todayStr) {
    await closeStalePreviousDayWalkIns(db, now);
    activeWalkIns = await db.walkIn.findMany({
      where: { status: "ACTIVE" },
    });
    if (db.memberCheckIn) {
      activeMemberCheckIns = await db.memberCheckIn.findMany({
        where: { status: "ACTIVE" },
      });
    }
  }

  const peakOverlapGuests = calculatePeakOverlapGuests(
    query.date,
    query.startTime,
    query.endTime,
    publicBookings,
    activePublicHolds,
    activeWalkIns,
    activeMemberCheckIns
  );

  if (peakOverlapGuests + query.guestCount > maxCap) {
    return {
      available: false,
      reason: `Slot exceeds pool capacity limit. Only ${Math.max(0, maxCap - peakOverlapGuests)} spots left.`,
      isCapacityWarning: true,
      currentGuests: peakOverlapGuests,
      maxCapacity: maxCap,
    };
  }

  return {
    available: true,
    currentGuests: peakOverlapGuests,
    maxCapacity: maxCap,
  };
}

export interface SlotStatusInfo {
  slot: string;
  status: "AVAILABLE" | "BOOKED" | "HELD" | "PAST";
  reason?: string;
  remainingCapacity?: number;
}

/**
 * Returns the availability status of all dynamic slots on a given date for PUBLIC or FAMILY.
 */
export async function getDaySlotsAvailability(
  date: string,
  bookingType: "PUBLIC" | "FAMILY",
  db: any = prisma
): Promise<Record<string, SlotStatusInfo>> {
  if (!isValidIsoDate(date)) {
    return {};
  }

  const settings = await db.poolSetting.findUnique({
    where: { id: "singleton_settings" },
    select: POOL_SETTING_CORE_SELECT,
  });
  const openHour = settings?.openHour ?? 9;
  const closeHour = settings?.closeHour ?? 23;
  const publicEndHour = settings?.publicEndHour ?? 16;
  const maxCap = settings?.maxCapacity || 25;

  const lastStartHour =
    bookingType === "PUBLIC" ? publicEndHour - 1 : closeHour - 1;
  const slots: string[] = [];
  for (let h = openHour; h <= lastStartHour; h++) {
    slots.push(`${String(h).padStart(2, "0")}:00`);
  }

  const now = new Date();
  const todayStr = getPoolDate(now);
  const currentISTHour = getPoolHour(now);

  await db.slotHold.updateMany({
    where: {
      status: "ACTIVE",
      expiresAt: { lte: now },
    },
    data: { status: "EXPIRED" },
  });

  if (date === todayStr) {
    await closeStalePreviousDayWalkIns(db, now);
  }

  const [bookings, holds, activeWalkIns, activeMemberCheckIns] = await Promise.all([
    db.booking.findMany({
      where: {
        bookingDate: date,
        status: { in: ["CONFIRMED", "HOLD"] },
      },
    }),
    db.slotHold.findMany({
      where: {
        date,
        status: "ACTIVE",
        expiresAt: { gt: now },
      },
    }),
    date === todayStr
      ? db.walkIn.findMany({ where: { status: "ACTIVE" } })
      : Promise.resolve([]),
    date === todayStr && db.memberCheckIn
      ? db.memberCheckIn.findMany({ where: { status: "ACTIVE" } })
      : Promise.resolve([]),
  ]);

  const result: Record<string, SlotStatusInfo> = {};

  for (const slot of slots) {
    const [h, m] = slot.split(":").map(Number);
    const endMinutes = h * 60 + (m || 0) + 60;
    const endH = Math.floor(endMinutes / 60);
    const endM = endMinutes % 60;
    const slotEnd =
      String(endH).padStart(2, "0") + ":" + String(endM).padStart(2, "0");

    if (date < todayStr || (date === todayStr && h <= currentISTHour)) {
      result[slot] = {
        slot,
        status: "PAST",
        reason: "Slot time has already passed.",
      };
      continue;
    }

    if (settings?.maintenanceMode) {
      result[slot] = {
        slot,
        status: "BOOKED",
        reason: settings.maintenanceMessage || "Under maintenance.",
      };
      continue;
    }

    if (bookingType === "FAMILY") {
      const bookedFamily = bookings.find(
        (b: any) =>
          b.type === "FAMILY" && isTimeOverlapping(slot, slotEnd, b.startTime, b.endTime)
      );
      if (bookedFamily) {
        result[slot] = {
          slot,
          status: "BOOKED",
          reason:
            "Exclusive family slot is reserved (" +
            bookedFamily.startTime +
            " – " +
            bookedFamily.endTime +
            ").",
        };
        continue;
      }

      const heldFamily = holds.find(
        (hold: any) =>
          hold.bookingType === "FAMILY" &&
          isTimeOverlapping(slot, slotEnd, hold.startTime, hold.endTime)
      );
      if (heldFamily) {
        result[slot] = {
          slot,
          status: "HELD",
          reason: "Checkout in progress for this family slot.",
        };
        continue;
      }

      const bookedPublic = bookings.find(
        (b: any) =>
          b.type === "PUBLIC" && isTimeOverlapping(slot, slotEnd, b.startTime, b.endTime)
      );
      if (bookedPublic) {
        result[slot] = {
          slot,
          status: "BOOKED",
          reason: "Public swimming visitors already booked for this slot.",
        };
        continue;
      }

      const heldPublic = holds.find(
        (hold: any) =>
          hold.bookingType === "PUBLIC" &&
          isTimeOverlapping(slot, slotEnd, hold.startTime, hold.endTime)
      );
      if (heldPublic) {
        result[slot] = {
          slot,
          status: "HELD",
          reason: "Public swimming checkout in progress.",
        };
        continue;
      }

      if (
        date === todayStr &&
        (activeWalkIns.some((w: any) => isWalkInOverlapping(w, date, slot, slotEnd, now)) ||
          activeMemberCheckIns.some((m: any) => isWalkInOverlapping(m, date, slot, slotEnd, now)))
      ) {
        result[slot] = {
          slot,
          status: "BOOKED",
          reason: "Public walk-in or member swimmers currently in the pool.",
        };
        continue;
      }

      result[slot] = { slot, status: "AVAILABLE" };
    } else {
      const bookedFamily = bookings.find(
        (b: any) =>
          b.type === "FAMILY" && isTimeOverlapping(slot, slotEnd, b.startTime, b.endTime)
      );
      if (bookedFamily) {
        result[slot] = {
          slot,
          status: "BOOKED",
          reason:
            "Exclusively reserved for private family session (" +
            bookedFamily.startTime +
            " – " +
            bookedFamily.endTime +
            ").",
        };
        continue;
      }

      const heldFamily = holds.find(
        (hold: any) =>
          hold.bookingType === "FAMILY" &&
          isTimeOverlapping(slot, slotEnd, hold.startTime, hold.endTime)
      );
      if (heldFamily) {
        result[slot] = {
          slot,
          status: "HELD",
          reason: "Private family checkout in progress.",
        };
        continue;
      }

      let overlapGuests = 0;
      for (const b of bookings as any[]) {
        if (b.type === "PUBLIC" && isTimeOverlapping(slot, slotEnd, b.startTime, b.endTime)) {
          overlapGuests += b.guestCount;
        }
      }
      for (const hold of holds as any[]) {
        if (
          hold.bookingType === "PUBLIC" &&
          isTimeOverlapping(slot, slotEnd, hold.startTime, hold.endTime)
        ) {
          overlapGuests += hold.guestCount;
        }
      }
      if (date === todayStr) {
        const overlappingWalkInGuests = activeWalkIns
          .filter((w: any) => isWalkInOverlapping(w, date, slot, slotEnd, now))
          .reduce((sum: number, w: any) => sum + w.visitorCount, 0);
        const overlappingMemberGuests = activeMemberCheckIns.filter((m: any) =>
          isWalkInOverlapping(m, date, slot, slotEnd, now)
        ).length;
        overlapGuests += overlappingWalkInGuests + overlappingMemberGuests;
      }

      if (overlapGuests >= maxCap) {
        result[slot] = {
          slot,
          status: "BOOKED",
          reason: "Slot capacity full (" + overlapGuests + "/" + maxCap + " booked).",
          remainingCapacity: 0,
        };
      } else {
        result[slot] = {
          slot,
          status: "AVAILABLE",
          remainingCapacity: maxCap - overlapGuests,
        };
      }
    }
  }

  return result;
}

/**
 * Creates a safe, expiring temporary slot hold atomically inside a transaction.
 */
export async function createTemporaryHold(
  query: SlotAvailabilityQuery
): Promise<{ holdToken: string; expiresAt: Date; holdTtlMinutes: number }> {
  return prisma.$transaction(
    async (tx) => {
      if (query.excludeHoldToken) {
        await tx.slotHold.updateMany({
          where: {
            holdToken: query.excludeHoldToken,
            status: "ACTIVE",
          },
          data: { status: "EXPIRED" },
        });
      }

      const availability = await checkAvailability(query, tx);
      if (!availability.available) {
        throw new Error(availability.reason || "Slot is not available.");
      }

      const settings = await tx.poolSetting.findUnique({
        where: { id: "singleton_settings" },
      });
      const ttlMinutes = settings?.holdTtlMinutes || 15;
      const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);
      const holdToken = `HOLD-${Date.now()}-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

      await tx.slotHold.create({
        data: {
          bookingType: query.bookingType,
          date: query.date,
          startTime: query.startTime,
          endTime: query.endTime,
          guestCount: query.guestCount,
          holdToken,
          expiresAt,
          status: "ACTIVE",
        },
      });

      return { holdToken, expiresAt, holdTtlMinutes: ttlMinutes };
    },
    { isolationLevel: "Serializable", maxWait: 10000, timeout: 15000 }
  );
}

/**
 * Generates collision-safe sequential booking ID e.g. MAK-20261029-001.
 */
export async function nextSequentialBookingId(
  db: any,
  dateStr: string
): Promise<string> {
  const cleanDate = dateStr.replace(/-/g, "");
  const prefix = `MAK-${cleanDate}`;
  const existing = await db.booking.findMany({
    where: { id: { startsWith: `${prefix}-` } },
    select: { id: true },
  });

  let maxSeq = 0;
  for (const row of existing) {
    const parts = row.id.split("-");
    const num = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(num) && num > maxSeq) {
      maxSeq = num;
    }
  }
  return `${prefix}-${String(maxSeq + 1).padStart(3, "0")}`;
}

export async function generateBookingId(dateStr: string): Promise<string> {
  return nextSequentialBookingId(prisma, dateStr);
}

/**
 * Generates collision-safe sequential receipt number e.g. REC-20261029-0001.
 */
export async function nextSequentialReceiptNumber(
  db: any,
  cleanDate: string
): Promise<string> {
  const prefix = `REC-${cleanDate}-`;
  const existing = await db.receipt.findMany({
    where: { receiptNumber: { startsWith: prefix } },
    select: { receiptNumber: true },
  });

  let maxSeq = 0;
  for (const row of existing) {
    const parts = row.receiptNumber.split("-");
    const num = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(num) && num > maxSeq) {
      maxSeq = num;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
}

export interface ConfirmBookingInput {
  holdToken?: string;
  bookingType: "PUBLIC" | "FAMILY";
  date: string;
  startTime: string;
  endTime: string;
  guestCount: number;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerPlace?: string;
  notes?: string;
  isStaffCreated?: boolean;
  createdByUserId?: string;
  initialPayment?: {
    amount: number;
    method: "CASH" | "UPI" | "GATEWAY";
    transactionRef?: string;
    gatewayPaymentId?: string;
    gatewayOrderId?: string;
    idempotencyKey?: string;
  };
}

/**
 * Core transactional booking confirmation logic. Can participate inside an outer
 * payment verification transaction so hold conversion, booking creation, payment,
 * receipt, and audit log commit atomically.
 */
export async function confirmBookingInTx(
  tx: any,
  input: ConfirmBookingInput
) {
  if (!isValidIsoDate(input.date)) {
    throw new Error("Invalid booking date format.");
  }
  if (!Number.isInteger(input.guestCount) || input.guestCount < 1) {
    throw new Error("Guest count must be at least 1 swimmer.");
  }
  const cleanName = input.customerName?.trim() || "";
  if (cleanName.length < 2 || cleanName.length > 80 || !input.customerPhone?.trim()) {
    throw new Error("Customer name (2–80 chars) and phone number are required.");
  }
  const cleanEmail = input.customerEmail?.trim() || "";
  if (cleanEmail && !isValidContactEmail(cleanEmail)) {
    throw new Error("Customer email address is invalid.");
  }

  const now = new Date();
  const settings = await tx.poolSetting.findUnique({
    where: { id: "singleton_settings" },
  });

  if (settings?.maintenanceMode) {
    throw new Error(
      settings.maintenanceMessage ||
        "Pool is temporarily closed for scheduled maintenance."
    );
  }

  const hoursValidation = validateOperatingHours(
    input.bookingType,
    input.startTime,
    input.endTime,
    settings || undefined
  );
  if (!hoursValidation.valid) {
    throw new Error(hoursValidation.error || "Invalid booking time window.");
  }

  if (input.holdToken) {
    const hold = await tx.slotHold.findUnique({
      where: { holdToken: input.holdToken },
    });
    if (!hold) {
      throw new Error("Invalid checkout hold session.");
    }
    if (hold.status !== "ACTIVE" || hold.expiresAt <= now) {
      throw new Error("Hold session has expired. Please select a slot again.");
    }
    // Bind hold strictly to exact slot, type, and guest count
    if (
      hold.bookingType !== input.bookingType ||
      hold.date !== input.date ||
      hold.startTime !== input.startTime ||
      hold.endTime !== input.endTime ||
      hold.guestCount !== input.guestCount
    ) {
      throw new Error(
        "Booking details do not match your held checkout session. Please re-select the slot."
      );
    }

    // Atomic conditional claim prevents two requests from converting the same hold
    const claimed = await tx.slotHold.updateMany({
      where: {
        holdToken: input.holdToken,
        status: "ACTIVE",
        expiresAt: { gt: now },
      },
      data: { status: "CONVERTED" },
    });
    if (claimed.count !== 1) {
      throw new Error(
        "Hold session has expired or already been used. Please select a slot again."
      );
    }
  } else {
    const availability = await checkAvailability(
      {
        bookingType: input.bookingType,
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
        guestCount: input.guestCount,
      },
      tx
    );
    if (!availability.available) {
      throw new Error(availability.reason || "Slot is no longer available.");
    }
  }

  const pricingConfig = resolvePricingConfig(settings);

  const startMin = timeToMinutes(input.startTime);
  const endMin = timeToMinutes(input.endTime);
  const durationHours = (endMin - startMin) / 60;

  const priceCalc = calculateBookingPrice(
    input.bookingType,
    durationHours,
    input.guestCount,
    pricingConfig
  );

  // Validate initial payment amount safely
  let paidSoFar = 0;
  let paymentStatus = "UNPAID";
  if (input.initialPayment !== undefined) {
    const rawPay = Number(input.initialPayment.amount);
    if (!Number.isFinite(rawPay) || rawPay < 0) {
      throw new Error("Invalid payment amount.");
    }
    if (rawPay > priceCalc.totalPrice + 0.01) {
      throw new Error("Payment amount cannot exceed total booking amount.");
    }
    if (rawPay > 0) {
      paidSoFar = Math.round(rawPay * 100) / 100;
      paymentStatus =
        paidSoFar >= priceCalc.totalPrice - 0.01 ? "PAID" : "PARTIAL";
    }
  }

  const balanceAmount = Math.max(
    0,
    Math.round((priceCalc.totalPrice - paidSoFar) * 100) / 100
  );

  // Deduplicate Customer profile across +91 / raw 10-digit formats
  const rawPhone = input.customerPhone.trim();
  const norm10 = normalizeIndianPhone10(rawPhone);
  const phoneVariants = norm10
    ? [norm10, `+91${norm10}`, `91${norm10}`, rawPhone]
    : [rawPhone];

  let customer = await tx.customer.findFirst({
    where: { phone: { in: phoneVariants } },
  });
  if (!customer) {
    customer = await tx.customer.create({
      data: {
        name: input.customerName.trim(),
        phone: norm10 || rawPhone,
        email: input.customerEmail?.trim() || null,
        place: input.customerPlace?.trim() || null,
      },
    });
  }

  const cleanDate = input.date.replace(/-/g, "");
  const bookingId = await nextSequentialBookingId(tx, input.date);
  const qrToken = `MAKPASS-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

  const booking = await tx.booking.create({
    data: {
      id: bookingId,
      type: input.bookingType,
      status: "CONFIRMED",
      bookingDate: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      durationHours,
      guestCount: input.guestCount,
      basePrice: priceCalc.basePrice,
      extraGuestPrice: priceCalc.extraGuestPrice,
      totalAmount: priceCalc.totalPrice,
      advanceRequired: priceCalc.advanceRequired,
      totalPaid: paidSoFar,
      balanceAmount,
      paymentStatus,
      customerId: customer.id,
      customerName: input.customerName.trim(),
      customerPhone: norm10 || rawPhone,
      customerEmail: input.customerEmail?.trim() || null,
      customerPlace: input.customerPlace?.trim() || null,
      notes: input.notes?.trim() || null,
      qrToken,
      checkInStatus: "PENDING",
      isStaffCreated: !!input.isStaffCreated,
      createdByUserId: input.createdByUserId || null,
    },
  });

  if (paidSoFar > 0 && input.initialPayment) {
    const trxRef =
      input.initialPayment.transactionRef ||
      `TRX-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    await tx.payment.create({
      data: {
        bookingId: booking.id,
        amount: paidSoFar,
        method: input.initialPayment.method,
        status: "SUCCESS",
        transactionRef: trxRef,
        gatewayPaymentId: input.initialPayment.gatewayPaymentId || null,
        gatewayOrderId: input.initialPayment.gatewayOrderId || null,
        idempotencyKey: input.initialPayment.idempotencyKey || null,
        recordedByUserId: input.createdByUserId || null,
      },
    });

    const receiptNumber = await nextSequentialReceiptNumber(tx, cleanDate);
    await tx.receipt.create({
      data: {
        receiptNumber,
        bookingId: booking.id,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        totalAmount: priceCalc.totalPrice,
        paidAmount: paidSoFar,
        balanceAmount,
        paymentMethod: input.initialPayment.method,
      },
    });
  }

  await tx.auditLog.create({
    data: {
      entityType: "BOOKING",
      entityId: booking.id,
      action: "CREATE",
      performedByUserId: input.createdByUserId || null,
      userRole: input.isStaffCreated ? "STAFF" : "CUSTOMER",
      details: `Confirmed ${input.bookingType} booking for ${booking.customerName} on ${input.date} (${input.startTime}-${input.endTime}). Total: ₹${priceCalc.totalPrice}, Paid: ₹${paidSoFar}, Balance: ₹${balanceAmount}`,
    },
  });

  return booking;
}

export async function dispatchBookingNotifications(bookingId: string) {
  try {
    await notificationService.scheduleBookingReminders(bookingId);
    await notificationService.sendBookingConfirmation(bookingId);
  } catch (remErr) {
    console.error("Failed to schedule booking reminders or send confirmation:", remErr);
  }
}

/**
 * Confirms a booking atomically inside a Serializable transaction with retry on contention.
 */
export async function confirmBooking(input: ConfirmBookingInput) {
  let lastErr: any;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await prisma.$transaction(
        async (tx) => confirmBookingInTx(tx, input),
        { isolationLevel: "Serializable", maxWait: 10000, timeout: 15000 }
      );
      await dispatchBookingNotifications(result.id);
      return result;
    } catch (err: any) {
      lastErr = err;
      const code = err?.code;
      if (attempt === 0 && (code === "P2034" || code === "P2002")) {
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}
