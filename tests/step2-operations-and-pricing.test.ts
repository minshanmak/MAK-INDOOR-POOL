import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getPoolDate, getPoolHour } from "@/lib/timezone";
import { sweepExpiredConfirmedBookings } from "@/lib/booking-sweep";
import { buildReportsAnalytics } from "@/lib/reports-analytics";
import { POST as adminBookingsPost } from "@/app/api/admin/bookings/route";
import { POST as walkInsPost } from "@/app/api/admin/walkins/route";
import { POST as staffBookingCreatePost } from "@/app/api/bookings/create/route";
import * as sessionLib from "@/lib/session";

const TEST_IDS = {
  sweepCompleted: "MAK-VITEST-SWEEP-CMP",
  sweepNoShow: "MAK-VITEST-SWEEP-NS",
  sweepGrace: "MAK-VITEST-SWEEP-GRC",
  waiveTarget: "MAK-VITEST-WAIVE-01",
};

async function cleanupStep2Records() {
  const ids = Object.values(TEST_IDS);
  await prisma.auditLog.deleteMany({
    where: { entityId: { in: ids } },
  });
  await prisma.scheduledReminder.deleteMany({
    where: { bookingId: { in: ids } },
  });
  await prisma.booking.deleteMany({
    where: {
      OR: [
        { id: { in: ids } },
        { customerPhone: "9800077654" },
      ],
    },
  });
  await prisma.payment.deleteMany({
    where: {
      walkIn: {
        customerPhone: "9800077655",
      },
    },
  });
  await prisma.receipt.deleteMany({
    where: {
      customerPhone: "9800077655",
    },
  });
  await prisma.walkIn.deleteMany({
    where: { customerPhone: "9800077655" },
  });
}

describe("Step 2 — Operations Automation, Balances, Reports & Modal Guards", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await cleanupStep2Records();
  });

  afterAll(async () => {
    await cleanupStep2Records();
  });

  it("auto-marks past CONFIRMED bookings as COMPLETED or NO_SHOW after slot end + 60m grace while sparing active grace window", async () => {
    // Anchor at 2026-12-30T15:30:00+05:30
    const now = new Date("2026-12-30T15:30:00+05:30");

    // 1) Admitted guest whose slot ended 90m ago (14:00) -> past 60m grace -> COMPLETED
    await prisma.booking.create({
      data: {
        id: TEST_IDS.sweepCompleted,
        type: "PUBLIC",
        status: "CONFIRMED",
        checkInStatus: "CHECKED_IN",
        bookingDate: "2026-12-30",
        startTime: "13:00",
        endTime: "14:00",
        durationHours: 1,
        guestCount: 2,
        basePrice: 300,
        totalAmount: 300,
        totalPaid: 300,
        balanceAmount: 0,
        paymentStatus: "PAID",
        customerName: "Sweep Completed Test",
        customerPhone: "9800077651",
        isTest: true,
      },
    });

    // 2) Pending guest whose slot ended yesterday -> past 60m grace -> NO_SHOW
    await prisma.booking.create({
      data: {
        id: TEST_IDS.sweepNoShow,
        type: "FAMILY",
        status: "CONFIRMED",
        checkInStatus: "PENDING",
        bookingDate: "2026-12-29",
        startTime: "18:00",
        endTime: "19:00",
        durationHours: 1,
        guestCount: 6,
        basePrice: 1500,
        totalAmount: 1500,
        totalPaid: 750,
        balanceAmount: 750,
        paymentStatus: "PARTIAL",
        customerName: "Sweep NoShow Test",
        customerPhone: "9800077652",
        isTest: true,
      },
    });

    // 3) Pending guest whose slot ended 30m ago (15:00) -> still within 60m grace -> remains CONFIRMED
    await prisma.booking.create({
      data: {
        id: TEST_IDS.sweepGrace,
        type: "PUBLIC",
        status: "CONFIRMED",
        checkInStatus: "PENDING",
        bookingDate: "2026-12-30",
        startTime: "14:00",
        endTime: "15:00",
        durationHours: 1,
        guestCount: 1,
        basePrice: 150,
        totalAmount: 150,
        totalPaid: 150,
        balanceAmount: 0,
        paymentStatus: "PAID",
        customerName: "Sweep Grace Test",
        customerPhone: "9800077653",
        isTest: true,
      },
    });

    await sweepExpiredConfirmedBookings(now);

    const [cmp, ns, grc] = await Promise.all([
      prisma.booking.findUnique({ where: { id: TEST_IDS.sweepCompleted } }),
      prisma.booking.findUnique({ where: { id: TEST_IDS.sweepNoShow } }),
      prisma.booking.findUnique({ where: { id: TEST_IDS.sweepGrace } }),
    ]);

    expect(cmp?.status).toBe("COMPLETED");
    expect(cmp?.checkInStatus).toBe("CHECKED_OUT");
    expect(ns?.status).toBe("NO_SHOW");
    expect(grc?.status).toBe("CONFIRMED");
  });

  it("allows staff to waive/write off pending balance only with mandatory reason and logs audit entry", async () => {
    const staffUser = await prisma.user.findFirst({ select: { id: true } });
    expect(staffUser?.id).toBeTruthy();

    await prisma.booking.create({
      data: {
        id: TEST_IDS.waiveTarget,
        type: "FAMILY",
        status: "NO_SHOW",
        checkInStatus: "PENDING",
        bookingDate: "2026-12-20",
        startTime: "19:00",
        endTime: "20:00",
        durationHours: 1,
        guestCount: 10,
        basePrice: 1500,
        totalAmount: 1500,
        totalPaid: 750,
        balanceAmount: 750,
        paymentStatus: "PARTIAL",
        customerName: "Waive Test Guest",
        customerPhone: "9800077650",
        isTest: true,
      },
    });

    vi.spyOn(sessionLib, "getCurrentUser").mockResolvedValue({
      userId: staffUser!.id,
      name: "Counter Staff",
      phone: "9800000003",
      email: "staff@test.local",
      role: "STAFF",
      permissions: JSON.stringify(["payments:create", "bookings:edit"]),
    });

    const badRes = await adminBookingsPost(
      new NextRequest("http://localhost:3000/api/admin/bookings", {
        method: "POST",
        body: JSON.stringify({
          action: "WAIVE_BALANCE",
          bookingId: TEST_IDS.waiveTarget,
          amount: 750,
          reason: "x",
        }),
      })
    );
    expect(badRes.status).toBe(400);

    const okRes = await adminBookingsPost(
      new NextRequest("http://localhost:3000/api/admin/bookings", {
        method: "POST",
        body: JSON.stringify({
          action: "WAIVE_BALANCE",
          bookingId: TEST_IDS.waiveTarget,
          amount: 750,
          reason: "Customer never turned up; bad debt write-off",
        }),
      })
    );
    expect(okRes.status).toBe(200);
    const json = await okRes.json();
    expect(json.booking.balanceAmount).toBe(0);
    expect(json.booking.balanceWaivedAmount).toBe(750);

    const audit = await prisma.auditLog.findFirst({
      where: { entityId: TEST_IDS.waiveTarget, action: "WAIVE_BALANCE" },
    });
    expect(audit?.details).toMatch(/Waived\/wrote off ₹750/i);
  });

  it("excludes isTest bookings and walk-ins from reports analytics and computes Net = Gross - Refunds - Expenses", () => {
    const result = buildReportsAnalytics({
      settings: { openHour: 9, publicEndHour: 16, closeHour: 23, maxCapacity: 25 },
      startDate: "2026-12-30",
      endDate: "2026-12-30",
      bookings: [
        {
          id: "REAL-1",
          bookingDate: "2026-12-30",
          startTime: "16:00",
          endTime: "17:00",
          durationHours: 1,
          type: "FAMILY",
          status: "CONFIRMED",
          guestCount: 8,
          totalAmount: 1500,
          totalPaid: 1500,
          balanceAmount: 0,
          customerPhone: "9811111111",
          isTest: false,
        },
        {
          id: "TEST-1",
          bookingDate: "2026-12-30",
          startTime: "18:00",
          endTime: "19:00",
          durationHours: 1,
          type: "FAMILY",
          status: "CONFIRMED",
          guestCount: 10,
          totalAmount: 1500,
          totalPaid: 1500,
          balanceAmount: 0,
          customerPhone: "9999999999",
          isTest: true,
        },
      ],
      walkIns: [
        { id: "WI-TEST", visitorCount: 4, collectedAmount: 600, checkInTime: new Date("2026-12-30T10:00:00+05:30"), isTest: true },
      ],
      payments: [{ amount: 1500, method: "CASH", category: "SWIM", createdAt: new Date("2026-12-30T12:00:00+05:30") }],
      refunds: [{ approvedAmount: 200, status: "PROCESSED", processedAt: new Date("2026-12-30T13:00:00+05:30") }],
      expenses: [{ expenseDate: "2026-12-30", category: "OTHER", amount: 300 }],
      memberCheckIns: [],
      memberPasses: [],
      addonOrders: [],
    });

    expect(result.summary.familyBookingsCount).toBe(1);
    expect(result.summary.totalSwimmers).toBe(8);
    expect(result.summary.totalRevenue).toBe(1500);
    expect(result.summary.refundsApprovedTotal).toBe(200);
    expect(result.summary.totalExpenses).toBe(300);
    expect(result.summary.netProfit).toBe(1000);
  });

  it("enforces family advance unless Pay-later / override reason provided on staff booking create", async () => {
    const anyUser = await prisma.user.findFirst({ select: { id: true } });
    expect(anyUser?.id).toBeTruthy();

    vi.spyOn(sessionLib, "getCurrentUser").mockResolvedValue({
      userId: anyUser!.id,
      name: "Counter Staff",
      phone: "9800000003",
      email: "staff@test.local",
      role: "STAFF",
      permissions: JSON.stringify(["bookings:create", "bookings:edit", "payments:create"]),
    });

    // Future date far ahead -> below advance without reason should reject 400
    const res = await staffBookingCreatePost(
      new NextRequest("http://localhost:3000/api/bookings/create", {
        method: "POST",
        body: JSON.stringify({
          bookingType: "FAMILY",
          date: "2099-12-05",
          startTime: "18:00",
          endTime: "19:00",
          guestCount: 8,
          customerName: "Advance Guard Test",
          customerPhone: "9800077654",
          customerPlace: "Moonniyur",
          isStaffCreated: true,
          initialAmount: 0,
        }),
      })
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/advance/i);
  });

  it("caps staff walk-in discounts at 20% and restricts >20% or ₹0 free entries to Pool Owners", async () => {
    const anyUser = await prisma.user.findFirst({ select: { id: true } });
    expect(anyUser?.id).toBeTruthy();
    const settings = await prisma.poolSetting.findUnique({ where: { id: "singleton_settings" } });
    const pubEnd = settings?.publicEndHour ?? 16;
    const targetMorningIst = new Date(`${getPoolDate()}T10:00:00+05:30`);
    if (getPoolHour(new Date()) >= pubEnd) {
      // Pin time inside public hours cleanly so walk-in cutoff check does not fire during evening runs
      vi.useFakeTimers();
      vi.setSystemTime(targetMorningIst);
    }

    try {
      vi.spyOn(sessionLib, "getCurrentUser").mockResolvedValue({
        userId: anyUser!.id,
        name: "Duty Staff",
        phone: "9800000003",
        email: "staff@test.local",
        role: "STAFF",
        permissions: JSON.stringify(["walkin:manage", "payments:create"]),
      });

      const baseCharge = (settings?.defaultPublicRate ?? 150) * 2;
      // Staff attempting 50% off -> 403 Forbidden
      const overCapRes = await walkInsPost(
        new NextRequest("http://localhost:3000/api/admin/walkins", {
          method: "POST",
          body: JSON.stringify({
            action: "CHECK_IN",
            visitorCount: 2,
            durationHours: 1,
            collectedAmount: Math.round(baseCharge * 0.5),
            overrideReason: "Friend discount",
            paymentMethod: "CASH",
            customerPhone: "9800077655",
          }),
        })
      );
      expect(overCapRes.status).toBe(403);

      // Staff attempting 0 entry -> 403 Forbidden
      const freeStaffRes = await walkInsPost(
        new NextRequest("http://localhost:3000/api/admin/walkins", {
          method: "POST",
          body: JSON.stringify({
            action: "CHECK_IN",
            visitorCount: 2,
            durationHours: 1,
            collectedAmount: 0,
            overrideReason: "Complimentary pass",
            paymentMethod: "CASH",
            customerPhone: "9800077655",
          }),
        })
      );
      expect(freeStaffRes.status).toBe(403);

      // Staff with 20% off + reason -> 200 OK
      const validStaffDiscount = await walkInsPost(
        new NextRequest("http://localhost:3000/api/admin/walkins", {
          method: "POST",
          body: JSON.stringify({
            action: "CHECK_IN",
            visitorCount: 2,
            durationHours: 1,
            collectedAmount: Math.round(baseCharge * 0.8),
            overrideReason: "20% student discount",
            paymentMethod: "CASH",
            customerPhone: "9800077655",
          }),
        })
      );
      expect(validStaffDiscount.status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });
});
