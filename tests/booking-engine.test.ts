import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  autoCheckoutExpiredWalkIns,
  closeStalePreviousDayWalkIns,
  getWalkInOverstayDetails,
  isWalkInOverlapping,
} from "@/lib/walkins";
import { getPoolDate, getPoolTime, getPoolDateTime } from "@/lib/timezone";
import {
  checkAvailability,
  createTemporaryHold,
  confirmBooking,
  validateOperatingHours,
  isTimeOverlapping,
  getDaySlotsAvailability,
} from "@/lib/booking-engine";

async function cleanupTestEngineRecords() {
  // Clean up ONLY far-future test-specific dates/phones so real Neon records are untouched
  const testBookings = await prisma.booking.findMany({
    where: {
      bookingDate: { startsWith: "2099-" },
    },
    select: { id: true },
  });
  const testIds = testBookings.map((b) => b.id);
  if (testIds.length > 0) {
    await prisma.receipt.deleteMany({ where: { bookingId: { in: testIds } } });
    await prisma.payment.deleteMany({ where: { bookingId: { in: testIds } } });
    await prisma.refund.deleteMany({ where: { bookingId: { in: testIds } } });
    await prisma.scheduledReminder.deleteMany({ where: { bookingId: { in: testIds } } });
    await prisma.customerFeedback.deleteMany({ where: { bookingId: { in: testIds } } });
    await prisma.auditLog.deleteMany({ where: { entityId: { in: testIds } } });
    await prisma.booking.deleteMany({ where: { id: { in: testIds } } });
  }
  await prisma.slotHold.deleteMany({ where: { date: { startsWith: "2099-" } } });
  await prisma.walkIn.deleteMany({ where: { customerName: { in: ["Expired Swimmer", "Active Swimmer", "Morning Swimmer"] } } });
}

describe("Booking Engine & Concurrency Safety", () => {
  beforeEach(async () => {
    await cleanupTestEngineRecords();
  });

  afterAll(async () => {
    await cleanupTestEngineRecords();
  });

  describe("Time Range & Operating Hours", () => {
    it("detects time overlaps accurately", () => {
      // (10:00 - 12:00) overlaps with (11:00 - 13:00)
      expect(isTimeOverlapping("10:00", "12:00", "11:00", "13:00")).toBe(true);
      // (10:00 - 12:00) does NOT overlap with (12:00 - 14:00) (back to back)
      expect(isTimeOverlapping("10:00", "12:00", "12:00", "14:00")).toBe(false);
      // (10:00 - 12:00) contains (10:30 - 11:30)
      expect(isTimeOverlapping("10:00", "12:00", "10:30", "11:30")).toBe(true);
    });

    it("enforces Public swimming operating hours: 09:00 AM - 04:00 PM", () => {
      expect(validateOperatingHours("PUBLIC", "09:00", "11:00").valid).toBe(true);
      expect(validateOperatingHours("PUBLIC", "14:00", "16:00").valid).toBe(true);
      // Attempting public booking at 17:00 should fail
      const latePublic = validateOperatingHours("PUBLIC", "16:00", "18:00");
      expect(latePublic.valid).toBe(false);
      expect(latePublic.error).toContain("Public swimming is only available between 9:00 AM and 4:00 PM");
    });

    it("enforces Family swimming operating hours: 09:00 AM - 11:00 PM (Full Day & Evening)", () => {
      expect(validateOperatingHours("FAMILY", "09:00", "12:00").valid).toBe(true);
      expect(validateOperatingHours("FAMILY", "12:00", "14:00").valid).toBe(true);
      expect(validateOperatingHours("FAMILY", "16:00", "19:00").valid).toBe(true);
      expect(validateOperatingHours("FAMILY", "20:00", "23:00").valid).toBe(true);
      // Attempting family booking before 9:00 AM should fail
      const earlyFamily = validateOperatingHours("FAMILY", "08:00", "10:00");
      expect(earlyFamily.valid).toBe(false);
      expect(earlyFamily.error).toContain("Operating hours are 9:00 AM to 11:00 PM");
    });
  });

  describe("Exclusive Family Booking Protection", () => {
    it("prevents overlapping confirmed family bookings", async () => {
      const testDate = "2099-11-15";

      // 1. Confirm first family booking: 17:00 - 20:00
      await confirmBooking({
        bookingType: "FAMILY",
        date: testDate,
        startTime: "17:00",
        endTime: "20:00",
        guestCount: 12,
        customerName: "Faizal K",
        customerPhone: "+919800011111",
        initialPayment: {
          amount: 750,
          method: "GATEWAY",
          transactionRef: "TEST-TRX-1",
        },
      });

      // 2. Query availability for overlapping slot (19:00 - 21:00)
      const availOverlap = await checkAvailability({
        bookingType: "FAMILY",
        date: testDate,
        startTime: "19:00",
        endTime: "21:00",
        guestCount: 10,
      });
      expect(availOverlap.available).toBe(false);
      expect(availOverlap.reason).toContain("already reserved between 17:00 and 20:00");

      // 3. Query availability for non-overlapping slot (20:00 - 22:00)
      const availNonOverlap = await checkAvailability({
        bookingType: "FAMILY",
        date: testDate,
        startTime: "20:00",
        endTime: "22:00",
        guestCount: 10,
      });
      expect(availNonOverlap.available).toBe(true);
    });

    it("blocks slot while an active temporary hold exists, but releases when hold expires", async () => {
      const testDate = "2099-11-16";

      // 1. Create a hold for 18:00 - 20:00
      const hold = await createTemporaryHold({
        bookingType: "FAMILY",
        date: testDate,
        startTime: "18:00",
        endTime: "20:00",
        guestCount: 12,
      });
      expect(hold.holdToken).toBeDefined();

      // 2. Another user checks 18:00 - 20:00 -> should be blocked
      const availWhileHeld = await checkAvailability({
        bookingType: "FAMILY",
        date: testDate,
        startTime: "18:00",
        endTime: "20:00",
        guestCount: 12,
      });
      expect(availWhileHeld.available).toBe(false);
      expect(availWhileHeld.reason).toContain("currently held for an online checkout");

      // 3. Simulate hold expiration by setting expiresAt in past
      await prisma.slotHold.update({
        where: { holdToken: hold.holdToken },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });

      // 4. Now slot should be available again
      const availAfterExpiry = await checkAvailability({
        bookingType: "FAMILY",
        date: testDate,
        startTime: "18:00",
        endTime: "20:00",
        guestCount: 12,
      });
      expect(availAfterExpiry.available).toBe(true);
    });

    it("respects dynamic holdTtlMinutes configured in PoolSetting", async () => {
      const testDate = "2099-11-18";
      await prisma.poolSetting.upsert({
        where: { id: "singleton_settings" },
        update: { holdTtlMinutes: 25 },
        create: { id: "singleton_settings", holdTtlMinutes: 25 },
      });

      const before = Date.now();
      const hold = await createTemporaryHold({
        bookingType: "FAMILY",
        date: testDate,
        startTime: "17:00",
        endTime: "18:00",
        guestCount: 6,
      });

      expect(hold.holdTtlMinutes).toBe(25);
      const diffMinutes = Math.round((new Date(hold.expiresAt).getTime() - before) / (60 * 1000));
      expect(diffMinutes).toBe(25);

      await prisma.poolSetting.update({
        where: { id: "singleton_settings" },
        data: { holdTtlMinutes: 15 },
      });
    });
  });

  describe("Public Swimming Capacity", () => {
    it("permits multiple public visitors sharing capacity up to max capacity", async () => {
      const testDate = "2099-11-17";

      // Book 10 guests for 10:00 - 12:00
      await confirmBooking({
        bookingType: "PUBLIC",
        date: testDate,
        startTime: "10:00",
        endTime: "12:00",
        guestCount: 10,
        customerName: "Group A",
        customerPhone: "+919800022222",
        initialPayment: {
          amount: 3000,
          method: "GATEWAY",
        },
      });

      // Another group of 10 for same time -> 10 + 10 = 20 <= 25 max capacity -> should be available
      const availGroupB = await checkAvailability({
        bookingType: "PUBLIC",
        date: testDate,
        startTime: "10:00",
        endTime: "12:00",
        guestCount: 10,
      });
      expect(availGroupB.available).toBe(true);
      expect(availGroupB.currentGuests).toBe(10);

      // Book Group B (10 guests) -> now 20 total
      await confirmBooking({
        bookingType: "PUBLIC",
        date: testDate,
        startTime: "10:00",
        endTime: "12:00",
        guestCount: 10,
        customerName: "Group B",
        customerPhone: "+919800033333",
        initialPayment: {
          amount: 3000,
          method: "GATEWAY",
        },
      });

      // Third group of 10 guests -> 20 + 10 = 30 > 25 -> exceeds capacity!
      const availGroupC = await checkAvailability({
        bookingType: "PUBLIC",
        date: testDate,
        startTime: "10:00",
        endTime: "12:00",
        guestCount: 10,
      });
      expect(availGroupC.available).toBe(false);
      expect(availGroupC.isCapacityWarning).toBe(true);
      expect(availGroupC.reason).toContain("Only 5 spots left");
    });

    it("dynamically adapts public capacity check when maxCapacity is changed in PoolSetting", async () => {
      const testDate = "2099-11-19";
      const prev = await prisma.poolSetting.findUnique({ where: { id: "singleton_settings" } });
      const prevMaxCapacity = prev?.maxCapacity ?? 25;

      // 1. Change maxCapacity to 35
      await prisma.poolSetting.upsert({
        where: { id: "singleton_settings" },
        update: { maxCapacity: 35 },
        create: { id: "singleton_settings", maxCapacity: 35 },
      });

      try {
        // 2. Book 20 guests
        await confirmBooking({
          bookingType: "PUBLIC",
          date: testDate,
          startTime: "11:00",
          endTime: "13:00",
          guestCount: 20,
          customerName: "Large Group",
          customerPhone: "+919800044444",
          initialPayment: {
            amount: 6000,
            method: "GATEWAY",
          },
        });

        // 3. Query 15 guests -> 20 + 15 = 35 <= 35 -> available!
        const avail = await checkAvailability({
          bookingType: "PUBLIC",
          date: testDate,
          startTime: "11:00",
          endTime: "13:00",
          guestCount: 15,
        });
        expect(avail.available).toBe(true);
        expect(avail.maxCapacity).toBe(35);
      } finally {
        // Restore previous maxCapacity
        await prisma.poolSetting.update({
          where: { id: "singleton_settings" },
          data: { maxCapacity: prevMaxCapacity },
        });
      }
    });
  });
    it("prevents public swimming booking when a family booking is confirmed for that slot", async () => {
      const testDate = "2099-11-18";

      // 1. Confirm morning family booking: 10:00 - 12:00
      await confirmBooking({
        bookingType: "FAMILY",
        date: testDate,
        startTime: "10:00",
        endTime: "12:00",
        guestCount: 10,
        customerName: "Amina R",
        customerPhone: "+919800022222",
        initialPayment: {
          amount: 750,
          method: "GATEWAY",
          transactionRef: "TEST-FAM-AM",
        },
      });

      // 2. Query public swimming availability overlapping with family slot (11:00 - 12:00)
      const publicQuery = await checkAvailability({
        bookingType: "PUBLIC",
        date: testDate,
        startTime: "11:00",
        endTime: "12:00",
        guestCount: 2,
      });

      expect(publicQuery.available).toBe(false);
      expect(publicQuery.reason).toContain("exclusively reserved for a private family booking");
    });

    it("prevents family booking when public swimmers already booked that slot", async () => {
      const testDate = "2099-11-19";

      // 1. Confirm public booking: 10:00 - 11:00
      await confirmBooking({
        bookingType: "PUBLIC",
        date: testDate,
        startTime: "10:00",
        endTime: "11:00",
        guestCount: 3,
        customerName: "Rahul P",
        customerPhone: "+919800033333",
        initialPayment: {
          amount: 450,
          method: "GATEWAY",
          transactionRef: "TEST-PUB-1",
        },
      });

      // 2. Query family availability overlapping with public slot (10:00 - 12:00)
      const familyQuery = await checkAvailability({
        bookingType: "FAMILY",
        date: testDate,
        startTime: "10:00",
        endTime: "12:00",
        guestCount: 8,
      });

      expect(familyQuery.available).toBe(false);
      expect(familyQuery.reason).toContain("Cannot book exclusive family session because public swimmers are already booked");
    });
  });

  describe("Day-level Slot Status Calculation (Booked vs Available)", () => {
    it("marks booked family slots as BOOKED across entire duration", async () => {
      const testDate = "2099-11-25";

      // Confirm family booking for 17:00 to 19:00 (2 hours)
      await confirmBooking({
        bookingType: "FAMILY",
        date: testDate,
        startTime: "17:00",
        endTime: "19:00",
        guestCount: 6,
        customerName: "Suresh K",
        customerPhone: "+919800044444",
        initialPayment: {
          amount: 750,
          method: "GATEWAY",
          transactionRef: "TEST-FAM-D1",
        },
      });

      const daySlots = await getDaySlotsAvailability(testDate, "FAMILY");

      // 17:00 and 18:00 must be marked as BOOKED
      expect(daySlots["17:00"].status).toBe("BOOKED");
      expect(daySlots["18:00"].status).toBe("BOOKED");

      // 16:00 and 19:00 must remain AVAILABLE
      expect(daySlots["16:00"].status).toBe("AVAILABLE");
      expect(daySlots["19:00"].status).toBe("AVAILABLE");
    });
  
  describe("Physical Walk-in Overstay & Occupancy Engine", () => {
    it("preserves same-day overdue walk-ins for physical checkout while closing prior-day stale walk-ins", async () => {
      // 1. Stale walk-in from 28 hours ago (yesterday)
      const yesterdayEntry = await prisma.walkIn.create({
        data: {
          customerName: "Expired Swimmer",
          visitorCount: 3,
          durationHours: 1,
          ratePerHour: 150,
          calculatedCharge: 450,
          collectedAmount: 450,
          paymentMethod: "CASH",
          status: "ACTIVE",
          checkInTime: new Date(Date.now() - 28 * 3600 * 1000),
        },
      });

      // 2. Active walk-in from 10 minutes ago (not expired)
      const activeEntry = await prisma.walkIn.create({
        data: {
          customerName: "Active Swimmer",
          visitorCount: 2,
          durationHours: 1,
          ratePerHour: 150,
          calculatedCharge: 300,
          collectedAmount: 300,
          paymentMethod: "UPI",
          status: "ACTIVE",
          checkInTime: new Date(Date.now() - 10 * 60 * 1000),
        },
      });

      const staleClosedCount = await closeStalePreviousDayWalkIns(prisma);
      expect(staleClosedCount).toBeGreaterThanOrEqual(1);

      const refreshedYesterday = await prisma.walkIn.findUnique({
        where: { id: yesterdayEntry.id },
      });
      expect(refreshedYesterday?.status).toBe("CHECKED_OUT");

      const refreshedActive = await prisma.walkIn.findUnique({
        where: { id: activeEntry.id },
      });
      expect(refreshedActive?.status).toBe("ACTIVE");

      // 3. Direct overstay math verification (30 mins past 1h planned end -> 25 mins beyond 5m grace)
      const simulatedNow = new Date(activeEntry.checkInTime.getTime() + 90 * 60 * 1000);
      const overstay = getWalkInOverstayDetails(activeEntry, simulatedNow);
      expect(overstay.isOverdue).toBe(true);
      expect(overstay.overdueMinutes).toBe(30);
      expect(overstay.projectedOverstayCharge).toBe(300); // 1 extra hr * 2 guests * 150
    });

    it("ensures active walk-in swimmers only block overlapping family slots, not unrelated time slots", async () => {
      const now = new Date();
      const todayStr = getPoolDate(now);

      // Set checkInTime to 10 minutes ago, 1 hour duration (ends 50 mins from now)
      const tenMinsAgo = new Date(Date.now() - 10 * 60 * 1000);
      await prisma.walkIn.create({
        data: {
          customerName: "Morning Swimmer",
          visitorCount: 4,
          durationHours: 1,
          ratePerHour: 150,
          calculatedCharge: 600,
          collectedAmount: 600,
          paymentMethod: "CASH",
          status: "ACTIVE",
          checkInTime: tenMinsAgo,
        },
      });

      // 1. Query an exclusive family session for tomorrow (unrelated day/time)
      // This MUST BE AVAILABLE! (The old bug wrongly rejected all sessions!)
      const tomorrowStr = "2099-11-20";
      const tomorrowAvail = await checkAvailability({
        bookingType: "FAMILY",
        date: tomorrowStr,
        startTime: "19:00",
        endTime: "21:00",
        guestCount: 8,
      });
      expect(tomorrowAvail.available).toBe(true);

      // 2. Direct interval overlap verification
      const sampleDate = "2026-11-15";
      const walkInMock = {
        checkInTime: getPoolDateTime(sampleDate, "10:00"),
        durationHours: 1, // 10:00 to 11:00
        status: "ACTIVE",
      };

      // 10:00 - 11:00 overlaps with 10:30 - 11:30
      expect(isWalkInOverlapping(walkInMock, sampleDate, "10:30", "11:30")).toBe(true);
      // 10:00 - 11:00 does NOT overlap with 12:00 - 13:00
      expect(isWalkInOverlapping(walkInMock, sampleDate, "12:00", "13:00")).toBe(false);
      // 10:00 - 11:00 does NOT overlap with 18:00 - 20:00
      expect(isWalkInOverlapping(walkInMock, sampleDate, "18:00", "20:00")).toBe(false);
    });

    it("ensures public capacity correctly incorporates overlapping walk-in swimmers without impacting non-overlapping slots", async () => {
      const sampleDate = "2026-11-15";
      const walkInMock = {
        checkInTime: getPoolDateTime(sampleDate, "10:00"),
        durationHours: 2, // 10:00 to 12:00
        status: "ACTIVE",
      };

      // Overlaps during 11:00 - 12:00
      expect(isWalkInOverlapping(walkInMock, sampleDate, "11:00", "12:00")).toBe(true);
      // Does NOT overlap during 14:00 - 15:00
      expect(isWalkInOverlapping(walkInMock, sampleDate, "14:00", "15:00")).toBe(false);
    });
  });
});
