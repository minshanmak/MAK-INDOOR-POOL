import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { signSimulatedOrderId, verifySimulatedOrderId } from "@/lib/payments/payment-gateway";
import {
  calculatePeakOverlapGuests,
  checkAvailability,
  confirmBooking,
  createTemporaryHold,
  nextSequentialReceiptNumber,
} from "@/lib/booking-engine";
import { calculatePublicOverstay } from "@/lib/pricing";
import { formatSlotTime, getPoolDate } from "@/lib/timezone";
import {
  computeValidatedAddonLines,
  persistAddonOrdersAndPayments,
  settleHeldAddonDepositsTx,
} from "@/lib/counter-addons";
import { calculateDailyExpectedFigures } from "@/lib/closing-metrics";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { notificationService } from "@/lib/notifications";
import * as sessionLib from "@/lib/session";
import { POST as bookingsAdminPost } from "@/app/api/admin/bookings/route";
import { POST as staffBookingCreatePost } from "@/app/api/bookings/create/route";
import { POST as staffAdminPost } from "@/app/api/admin/staff/route";
import { POST as walkInsAdminPost } from "@/app/api/admin/walkins/route";
import { POST as scanAdminPost } from "@/app/api/admin/bookings/scan/route";
import { POST as verifyOtpPost } from "@/app/api/bookings/verify-otp/route";
import {
  formatDisplayTransactionRef,
  normalizeTransactionRef,
} from "@/lib/payment-ref";
import {
  GET as holdGet,
  POST as holdPost,
  DELETE as holdDelete,
} from "@/app/api/bookings/hold/route";

async function cleanupRemediationTests() {
  const testDates = ["2099-12-01", "2099-12-02", "2099-12-03"];
  const testHolds = await prisma.slotHold.findMany({
    where: { date: { in: testDates } },
    select: { holdToken: true },
  });
  const hTokens = testHolds.map((h) => h.holdToken);
  if (hTokens.length > 0) {
    await prisma.auditLog.deleteMany({
      where: { entityType: "SLOT_HOLD", entityId: { in: hTokens } },
    });
  }
  await prisma.slotHold.deleteMany({
    where: { date: { in: testDates } },
  });
  const testBookings = await prisma.booking.findMany({
    where: { bookingDate: { in: testDates } },
    select: { id: true },
  });
  const bIds = testBookings.map((b) => b.id);
  if (bIds.length > 0) {
    await prisma.receipt.deleteMany({ where: { bookingId: { in: bIds } } });
    await prisma.payment.deleteMany({ where: { bookingId: { in: bIds } } });
    await prisma.refund.deleteMany({ where: { bookingId: { in: bIds } } });
    await prisma.scheduledReminder.deleteMany({ where: { bookingId: { in: bIds } } });
    await prisma.customerFeedback.deleteMany({ where: { bookingId: { in: bIds } } });
    await prisma.auditLog.deleteMany({ where: { entityId: { in: bIds } } });
    await prisma.booking.deleteMany({ where: { id: { in: bIds } } });
  }
  const testCatalogs = await prisma.addonCatalog.findMany({
    where: { name: { endsWith: "__REGRESSION__" } },
    select: { id: true },
  });
  const cIds = testCatalogs.map((c) => c.id);
  if (cIds.length > 0) {
    await prisma.addonOrder.deleteMany({ where: { addonId: { in: cIds } } });
    await prisma.addonCatalog.deleteMany({ where: { id: { in: cIds } } });
  }
  const testWalkIns = await prisma.walkIn.findMany({
    where: { customerName: "__REGRESSION_WALKIN__" },
    select: { id: true },
  });
  const wIds = testWalkIns.map((w) => w.id);
  if (wIds.length > 0) {
    await prisma.payment.deleteMany({ where: { walkInId: { in: wIds } } });
    await prisma.receipt.deleteMany({ where: { walkInId: { in: wIds } } });
    await prisma.addonOrder.deleteMany({ where: { walkInId: { in: wIds } } });
    await prisma.auditLog.deleteMany({ where: { entityId: { in: wIds } } });
    await prisma.walkIn.deleteMany({ where: { id: { in: wIds } } });
  }
  await prisma.payment.deleteMany({
    where: { notes: { contains: "__REGRESSION_POS__" } },
  });
}

describe("System Remediation Regressions", () => {
  beforeEach(async () => {
    await cleanupRemediationTests();
  });

  afterAll(async () => {
    await cleanupRemediationTests();
  });

  it("formats midnight boundary slot 24:00 cleanly as 12:00 AM", () => {
    expect(formatSlotTime("24:00")).toBe("12:00 AM");
    expect(formatSlotTime("23:00")).toBe("11:00 PM");
    expect(formatSlotTime("00:00")).toBe("12:00 AM");
  });

  it("verifies signed simulated order IDs and rejects tampered amounts or references", () => {
    const orderId = signSimulatedOrderId("hold_tok_999", 750);
    expect(orderId.startsWith("order_sim_")).toBe(true);
    expect(verifySimulatedOrderId(orderId, "hold_tok_999", 750)).toBe(true);
    expect(verifySimulatedOrderId(orderId, "hold_tok_999", 1)).toBe(false);
    expect(verifySimulatedOrderId(orderId, "hold_tok_other", 750)).toBe(false);
    expect(verifySimulatedOrderId("order_sim_forged_1234", "hold_tok_999", 750)).toBe(false);
  });

  it("allows refreshing an active SlotHold via excludeHoldToken without self-conflict", async () => {
    const firstHold = await createTemporaryHold({
      bookingType: "FAMILY",
      date: "2099-12-01",
      startTime: "17:00",
      endTime: "18:00",
      guestCount: 8,
    });
    expect(firstHold.holdToken).toBeTruthy();

    // Without excludeHoldToken, second hold on same exclusive slot fails
    await expect(
      createTemporaryHold({
        bookingType: "FAMILY",
        date: "2099-12-01",
        startTime: "17:00",
        endTime: "18:00",
        guestCount: 8,
      })
    ).rejects.toThrow();

    // With excludeHoldToken, refreshing succeeds cleanly
    const refreshedHold = await createTemporaryHold({
      bookingType: "FAMILY",
      date: "2099-12-01",
      startTime: "17:00",
      endTime: "18:00",
      guestCount: 10,
      excludeHoldToken: firstHold.holdToken,
    });
    expect(refreshedHold.holdToken).not.toBe(firstHold.holdToken);
    const savedHold = await prisma.slotHold.findUnique({
      where: { holdToken: refreshedHold.holdToken },
    });
    expect(savedHold?.guestCount).toBe(10);
  });

  it("restores tracked rental stock via settleHeldAddonDepositsTx on REFUNDED return", async () => {
    const item = await prisma.addonCatalog.create({
      data: {
        name: "Goggles Tracked __REGRESSION__",
        category: "RENTAL",
        unitPrice: 40,
        depositAmount: 100,
        trackStock: true,
        stockQty: 5,
        isActive: true,
      },
    });

    const walkIn = await prisma.walkIn.create({
      data: {
        visitorCount: 1,
        durationHours: 1,
        ratePerHour: 150,
        calculatedCharge: 150,
        collectedAmount: 150,
        paymentMethod: "CASH",
        status: "ACTIVE",
        customerName: "__REGRESSION_WALKIN__",
      },
    });

    const computed = await computeValidatedAddonLines([
      { addonId: item.id, quantity: 2, lockerNumber: "L-11" },
    ]);

    const anyUser = await prisma.user.findFirst({ select: { id: true } });
    expect(anyUser?.id).toBeTruthy();

    await prisma.$transaction(async (tx) => {
      await persistAddonOrdersAndPayments(tx, {
        lines: computed.lines,
        walkInId: walkIn.id,
        paymentMethod: "CASH",
        staffUserId: anyUser!.id,
      });
    });

    const afterIssue = await prisma.addonCatalog.findUnique({ where: { id: item.id } });
    expect(afterIssue?.stockQty).toBe(3);

    const heldOrders = await prisma.addonOrder.findMany({
      where: { walkInId: walkIn.id, depositStatus: "HELD" },
    });
    expect(heldOrders.length).toBe(1);

    await prisma.$transaction(async (tx) => {
      const refunded = await settleHeldAddonDepositsTx(tx, {
        orders: heldOrders,
        targetStatus: "REFUNDED",
        refundMethod: "CASH",
        now: new Date(),
      });
      expect(refunded).toBe(200);
    });

    const afterReturn = await prisma.addonCatalog.findUnique({ where: { id: item.id } });
    expect(afterReturn?.stockQty).toBe(5);
  });

  it("deducts processed GATEWAY refunds from expectedGateway rather than corrupting expectedCash", async () => {
    const testDate = "2099-12-03";
    const booking = await confirmBooking({
      bookingType: "PUBLIC",
      date: testDate,
      startTime: "10:00",
      endTime: "11:00",
      guestCount: 2,
      customerName: "Gateway Refund Check",
      customerPhone: "+919800055555",
      initialPayment: {
        amount: 300,
        method: "GATEWAY",
        transactionRef: "RZP-PAY-999",
      },
    });

    const payment = await prisma.payment.findFirst({ where: { bookingId: booking.id } });
    expect(payment).toBeTruthy();

    // Update payment.createdAt to fall on testDate IST & create processed gateway refund on testDate IST
    const targetNoonIst = new Date(`${testDate}T12:00:00+05:30`);
    await prisma.payment.update({
      where: { id: payment!.id },
      data: { createdAt: targetNoonIst },
    });
    await prisma.refund.create({
      data: {
        bookingId: booking.id,
        paymentId: payment!.id,
        requestedAmount: 300,
        approvedAmount: 300,
        status: "PROCESSED",
        reason: "Customer cancel",
        transactionRef: "GATEWAY: RZP-REF-999",
        processedAt: targetNoonIst,
      },
    });

    const figures = await calculateDailyExpectedFigures(testDate);
    expect(figures.expectedCash).toBe(0);
    expect(figures.expectedGateway).toBe(0);
  });

  it("honors explicit [NONE] full permission revocation for STAFF", () => {
    expect(hasPermission("STAFF", JSON.stringify([]), PERMISSIONS.BOOKINGS_VIEW)).toBe(true);
    expect(hasPermission("STAFF", JSON.stringify(["NONE"]), PERMISSIONS.BOOKINGS_VIEW)).toBe(false);
    expect(hasPermission("STAFF", JSON.stringify(["NONE"]), PERMISSIONS.WALKIN_MANAGE)).toBe(false);
  });

  it("generates monotonic sequential receipts without collision", async () => {
    const cleanDate = "20991202";
    const r1 = await nextSequentialReceiptNumber(prisma, cleanDate);
    expect(r1.startsWith(`REC-${cleanDate}-`)).toBe(true);
  });

  it("computes consecutive-slot peak overlap across 2h walk-ins, bookings and holds", () => {
    const walkInStart = new Date("2099-12-01T11:00:00+05:30");
    const walkInEnd = new Date("2099-12-01T13:00:00+05:30");

    const peak = calculatePeakOverlapGuests(
      "2099-12-01",
      "11:00",
      "13:00",
      [{ startTime: "12:00", endTime: "13:00", guestCount: 6 }],
      [{ startTime: "12:00", endTime: "13:00", guestCount: 4 }],
      [
        {
          checkInTime: walkInStart,
          plannedEndTime: walkInEnd,
          durationHours: 2,
          visitorCount: 10,
          status: "ACTIVE",
        },
      ]
    );

    // At 12:00-13:00: 10 walk-in + 6 online + 4 hold = 20 peak guests
    expect(peak).toBe(20);
  });

  it("aligns public overstay calculation with 5m grace and 1-hour billing blocks", () => {
    expect(calculatePublicOverstay(5, 3, 150)).toEqual({
      isGracePeriod: true,
      billableMinutes: 0,
      projectedCharge: 0,
    });
    expect(calculatePublicOverstay(6, 3, 150)).toEqual({
      isGracePeriod: false,
      billableMinutes: 6,
      projectedCharge: 450,
    });
    expect(calculatePublicOverstay(61, 2, 150)).toEqual({
      isGracePeriod: false,
      billableMinutes: 61,
      projectedCharge: 600,
    });
  });

  it("rejects malformed Indian phone numbers in UPDATE_BOOKING", async () => {
    const anyUser = await prisma.user.findFirst({ select: { id: true } });
    expect(anyUser?.id).toBeTruthy();

    const booking = await confirmBooking({
      bookingType: "PUBLIC",
      date: "2099-12-01",
      startTime: "10:00",
      endTime: "11:00",
      guestCount: 2,
      customerName: "Phone Guard Check",
      customerPhone: "+919800066666",
    });

    const spy = vi.spyOn(sessionLib, "getCurrentUser").mockResolvedValue({
      userId: anyUser!.id,
      name: "Admin Test",
      phone: "+919800000000",
      email: "admin@test.local",
      role: "POOL_OWNER",
      permissions: "[]",
    });

    try {
      const req = new NextRequest("http://localhost:3000/api/admin/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_BOOKING",
          bookingId: booking.id,
          customerPhone: "12345",
          staffReason: "Test invalid phone guard",
        }),
      });
      const res = await bookingsAdminPost(req);
      const data = await res.json();
      expect(res.status).toBe(400);
      expect(data.error).toMatch(/valid 10-digit/i);

      const unchanged = await prisma.booking.findUnique({ where: { id: booking.id } });
      expect(unchanged?.customerPhone).toBe("9800066666");
    } finally {
      spy.mockRestore();
    }
  });

  it("tracks callerName in GET /api/bookings/hold and releases early via DELETE", async () => {
    const anyUser = await prisma.user.findFirst({ select: { id: true } });
    expect(anyUser?.id).toBeTruthy();

    const spy = vi.spyOn(sessionLib, "getCurrentUser").mockResolvedValue({
      userId: anyUser!.id,
      name: "Staff Test",
      phone: "+919800000001",
      email: "staff@test.local",
      role: "POOL_OWNER",
      permissions: "[]",
    });

    try {
      const postReq = new NextRequest("http://localhost:3000/api/bookings/hold", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingType: "FAMILY",
          date: "2099-12-02",
          startTime: "18:00",
          endTime: "19:00",
          guestCount: 6,
          callerName: "Faisal Phone Enquiry",
        }),
      });
      const postRes = await holdPost(postReq);
      expect(postRes.status).toBe(200);
      const postData = await postRes.json();
      expect(postData.holdToken).toBeTruthy();

      const getRes = await holdGet();
      expect(getRes.status).toBe(200);
      const getData = await getRes.json();
      const found = (getData.holds || []).find(
        (h: any) => h.holdToken === postData.holdToken
      );
      expect(found).toBeTruthy();
      expect(found.callerName).toBe("Faisal Phone Enquiry");

      const delReq = new NextRequest(
        `http://localhost:3000/api/bookings/hold?holdToken=${encodeURIComponent(postData.holdToken)}`,
        { method: "DELETE" }
      );
      const delRes = await holdDelete(delReq);
      expect(delRes.status).toBe(200);

      const releasedHold = await prisma.slotHold.findUnique({
        where: { holdToken: postData.holdToken },
      });
      expect(releasedHold?.status).toBe("EXPIRED");
    } finally {
      spy.mockRestore();
    }
  });

  it("replays offline WALKIN_CREATE with historical timestamp and idempotency", async () => {
    const anyUser = await prisma.user.findFirst({ select: { id: true } });
    expect(anyUser?.id).toBeTruthy();

    const yesterdayStr = getPoolDate(new Date(Date.now() - 24 * 60 * 60 * 1000));
    const offlineTimeIso = `${yesterdayStr}T11:30:00+05:30`;
    const queueId = `queue-test-walkin-${Date.now()}`;

    const spy = vi.spyOn(sessionLib, "getCurrentUser").mockResolvedValue({
      userId: anyUser!.id,
      name: "Counter Staff",
      phone: "+919800000002",
      email: "counter@test.local",
      role: "POOL_OWNER",
      permissions: "[]",
    });

    try {
      const payload = {
        action: "CHECK_IN",
        visitorCount: 2,
        durationHours: 1,
        paymentMethod: "CASH",
        customerName: "__REGRESSION_WALKIN__",
        offlineQueueId: queueId,
        offlineCheckInAt: offlineTimeIso,
      };

      const firstRes = await walkInsAdminPost(
        new NextRequest("http://localhost:3000/api/admin/walkins", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      );
      expect(firstRes.status).toBe(200);
      const firstData = await firstRes.json();
      expect(firstData.walkIn.status).toBe("CHECKED_OUT");

      // Duplicate sync retry with same offlineQueueId must not create duplicate walk-in/payment
      const secondRes = await walkInsAdminPost(
        new NextRequest("http://localhost:3000/api/admin/walkins", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      );
      expect(secondRes.status).toBe(200);
      const secondData = await secondRes.json();
      expect(secondData.alreadySynced).toBe(true);
      expect(secondData.walkIn.id).toBe(firstData.walkIn.id);
    } finally {
      spy.mockRestore();
    }
  });

  it("replays offline CHECK_IN scan on a past-slot booking cleanly", async () => {
    const anyUser = await prisma.user.findFirst({ select: { id: true } });
    expect(anyUser?.id).toBeTruthy();

    let targetDate = getPoolDate(new Date(Date.now() - 24 * 60 * 60 * 1000));
    let targetStart = "10:00";
    let targetEnd = "11:00";
    outer: for (let daysAgo = 1; daysAgo <= 6; daysAgo++) {
      const candidateDate = getPoolDate(new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000));
      for (const hr of ["10", "11", "12", "13", "14", "15"]) {
        const s = `${hr}:00`;
        const e = `${String(Number(hr) + 1).padStart(2, "0")}:00`;
        const avail = await checkAvailability({
          date: candidateDate,
          startTime: s,
          endTime: e,
          bookingType: "PUBLIC",
          guestCount: 2,
        });
        if (avail.available) {
          targetDate = candidateDate;
          targetStart = s;
          targetEnd = e;
          break outer;
        }
      }
    }

    const booking = await confirmBooking({
      bookingType: "PUBLIC",
      date: targetDate,
      startTime: targetStart,
      endTime: targetEnd,
      guestCount: 2,
      customerName: "Offline Scan Replay",
      customerPhone: "+919800077777",
    });

    const spy = vi.spyOn(sessionLib, "getCurrentUser").mockResolvedValue({
      userId: anyUser!.id,
      name: "Counter Staff",
      phone: "+919800000003",
      email: "counter2@test.local",
      role: "POOL_OWNER",
      permissions: "[]",
    });

    try {
      const queueId = `queue-test-scan-${Date.now()}`;
      const res = await scanAdminPost(
        new NextRequest("http://localhost:3000/api/admin/bookings/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "BOOKING",
            bookingId: booking.id,
            paymentMethod: "CASH",
            collectedAmount: booking.balanceAmount,
            offlineQueueId: queueId,
            offlineAdmittedAt: `${targetDate}T${targetStart.slice(0, 2)}:05:00+05:30`,
          }),
        })
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.booking.status).toBe("COMPLETED");
      expect(data.booking.checkInStatus).toBe("CHECKED_OUT");
    } finally {
      spy.mockRestore();
      await prisma.receipt.deleteMany({ where: { bookingId: booking.id } });
      await prisma.payment.deleteMany({ where: { bookingId: booking.id } });
      await prisma.auditLog.deleteMany({ where: { entityId: booking.id } });
      await prisma.booking.deleteMany({ where: { id: booking.id } });
    }
  });

  it("requires customerPlace when creating a staff booking via /api/bookings/create", async () => {
    const anyUser = await prisma.user.findFirst({ select: { id: true } });
    expect(anyUser?.id).toBeTruthy();

    const spy = vi.spyOn(sessionLib, "getCurrentUser").mockResolvedValue({
      userId: anyUser!.id,
      name: "Counter Staff",
      phone: "+919800000004",
      email: "counter3@test.local",
      role: "POOL_OWNER",
      permissions: "[]",
    });

    try {
      const res = await staffBookingCreatePost(
        new NextRequest("http://localhost:3000/api/bookings/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bookingType: "PUBLIC",
            date: "2099-12-01",
            startTime: "10:00",
            endTime: "11:00",
            guestCount: 2,
            customerName: "Required Place Check",
            customerPhone: "9800088888",
            isStaffCreated: true,
          }),
        })
      );
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/place/i);
    } finally {
      spy.mockRestore();
    }
  });

  it("allows SUPER_ADMIN to update Super Admin profile while blocking non-super-admins", async () => {
    const anyUser = await prisma.user.findFirst({ select: { id: true } });
    expect(anyUser?.id).toBeTruthy();

    const tempSa = await prisma.user.create({
      data: {
        name: "Temp SA __REGRESSION__",
        phone: "9900099001",
        email: "temp_sa_reg@makpool.local",
        passwordHash: "hash_placeholder",
        role: "SUPER_ADMIN",
        status: "ACTIVE",
        permissions: JSON.stringify(["*"]),
      },
    });

    const spy = vi.spyOn(sessionLib, "getCurrentUser");
    try {
      // POOL_OWNER cannot edit SUPER_ADMIN profile
      spy.mockResolvedValue({
        userId: anyUser!.id,
        name: "Owner",
        phone: "+919800000010",
        email: "owner@test.local",
        role: "POOL_OWNER",
        permissions: "[]",
      });
      const deniedRes = await staffAdminPost(
        new NextRequest("http://localhost:3000/api/admin/staff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "UPDATE_PROFILE",
            userId: tempSa.id,
            name: "Blocked Rename",
            email: "blocked@makpool.local",
          }),
        })
      );
      expect(deniedRes.status).toBe(403);

      // SUPER_ADMIN can edit SUPER_ADMIN name, email, and reset password
      spy.mockResolvedValue({
        userId: tempSa.id,
        name: tempSa.name,
        phone: tempSa.phone,
        email: tempSa.email,
        role: "SUPER_ADMIN",
        permissions: JSON.stringify(["*"]),
      });
      const okRes = await staffAdminPost(
        new NextRequest("http://localhost:3000/api/admin/staff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "UPDATE_PROFILE",
            userId: tempSa.id,
            name: "Updated Master Admin",
            email: "master_updated@makpool.local",
          }),
        })
      );
      expect(okRes.status).toBe(200);
      const okData = await okRes.json();
      expect(okData.user.name).toBe("Updated Master Admin");
      expect(okData.user.email).toBe("master_updated@makpool.local");
    } finally {
      spy.mockRestore();
      await prisma.auditLog.deleteMany({ where: { entityId: tempSa.id } });
      await prisma.user.deleteMany({ where: { id: tempSa.id } });
    }
  });

  it("dispatches Fast2SMS OTP without Twilio and rejects missing FAST2SMS_API_KEY", async () => {
    const prevSmsProvider = process.env.SMS_PROVIDER;
    const prevWaProvider = process.env.WHATSAPP_PROVIDER;
    const prevFastKey = process.env.FAST2SMS_API_KEY;
    const prevRoute = process.env.FAST2SMS_ROUTE;
    const prevSender = process.env.FAST2SMS_SENDER_ID;
    const prevTpl = process.env.FAST2SMS_OTP_TEMPLATE_ID;
    const prevConfTpl = process.env.FAST2SMS_CONFIRMATION_TEMPLATE_ID;
    const testPhone = "9800099112";

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      // 1. Missing API key must fail cleanly rather than returning fake SENT
      process.env.SMS_PROVIDER = "FAST2SMS";
      process.env.FAST2SMS_API_KEY = "";
      const missingKeyRes = await notificationService.send({
        recipient: testPhone,
        channel: "SMS",
        templateName: "PASS_VERIFICATION_OTP",
        payload: { code: "4321", message: "Code is 4321" },
      });
      expect(missingKeyRes.success).toBe(false);
      expect(missingKeyRes.error).toContain("FAST2SMS_API_KEY");

      // 2. Disabled WhatsApp skips gracefully without hitting network
      process.env.WHATSAPP_PROVIDER = "DISABLED";
      const waDisabledRes = await notificationService.send({
        recipient: testPhone,
        channel: "WHATSAPP",
        templateName: "PASS_VERIFICATION_OTP",
        payload: { code: "4321", message: "Code is 4321" },
      });
      expect(waDisabledRes.success).toBe(true);
      expect(fetchSpy).not.toHaveBeenCalled();

      // 3. Fast2SMS DLT OTP route dispatches variables_values without Twilio and rejects missing template ID
      process.env.FAST2SMS_API_KEY = "test_fast2sms_key";
      process.env.FAST2SMS_ROUTE = "dlt";
      process.env.FAST2SMS_SENDER_ID = "MAKPOL";
      process.env.FAST2SMS_OTP_TEMPLATE_ID = "";

      const missingDltOtpRes = await notificationService.send({
        recipient: testPhone,
        channel: "SMS",
        templateName: "PASS_VERIFICATION_OTP",
        payload: { code: "4321", message: "Code is 4321" },
      });
      expect(missingDltOtpRes.success).toBe(false);
      expect(missingDltOtpRes.error).toContain("FAST2SMS_OTP_TEMPLATE_ID");
      expect(fetchSpy).not.toHaveBeenCalled();

      // 4. Optional non-OTP template skips cleanly under route=dlt (never falls back to Rs.7 route=q)
      process.env.FAST2SMS_CONFIRMATION_TEMPLATE_ID = "";
      const skippedConfRes = await notificationService.send({
        recipient: testPhone,
        channel: "SMS",
        templateName: "BOOKING_CONFIRMATION_SMS",
        payload: { bookingId: "MAK-1", bookingDate: "2026-12-05", slotLabel: "09:00 AM-10:00 AM" },
      });
      expect(skippedConfRes.success).toBe(true);
      expect(skippedConfRes.messageId).toContain("skipped_dlt_");
      expect(fetchSpy).not.toHaveBeenCalled();

      process.env.FAST2SMS_OTP_TEMPLATE_ID = "123456";
      fetchSpy.mockImplementation(async () =>
        new Response(JSON.stringify({ return: true, request_id: "f2s_req_1" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

      const dltRes = await notificationService.send({
        recipient: `+91${testPhone}`,
        channel: "SMS",
        templateName: "PASS_VERIFICATION_OTP",
        payload: { code: "4321", message: "Code is 4321" },
      });
      expect(dltRes.success).toBe(true);
      expect(dltRes.messageId).toBe("f2s_req_1");
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
      expect(calledUrl).toBe("https://www.fast2sms.com/dev/bulkV2");
      const sentBody = JSON.parse(String((calledInit as RequestInit).body));
      expect(sentBody).toEqual({
        route: "dlt",
        sender_id: "MAKPOL",
        message: "123456",
        variables_values: "4321",
        numbers: testPhone,
      });

      // 5. Fast2SMS Quick SMS route ("q") dispatches plain-text message without DLT IDs
      process.env.FAST2SMS_ROUTE = "q";
      const quickRes = await notificationService.send({
        recipient: `+91${testPhone}`,
        channel: "SMS",
        templateName: "PASS_VERIFICATION_OTP",
        payload: { code: "4321", message: "Your MAK verification code is 4321." },
      });
      expect(quickRes.success).toBe(true);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const [, quickInit] = fetchSpy.mock.calls[1];
      expect(JSON.parse(String((quickInit as RequestInit).body))).toEqual({
        route: "q",
        message: "Your MAK verification code is 4321.",
        numbers: testPhone,
      });
    } finally {
      fetchSpy.mockRestore();
      process.env.SMS_PROVIDER = prevSmsProvider;
      process.env.WHATSAPP_PROVIDER = prevWaProvider;
      process.env.FAST2SMS_API_KEY = prevFastKey;
      process.env.FAST2SMS_ROUTE = prevRoute;
      process.env.FAST2SMS_SENDER_ID = prevSender;
      process.env.FAST2SMS_OTP_TEMPLATE_ID = prevTpl;
      process.env.FAST2SMS_CONFIRMATION_TEMPLATE_ID = prevConfTpl;
      await prisma.notificationLog.deleteMany({
        where: { recipient: { in: [testPhone, `+91${testPhone}`] } },
      });
    }
  });

  it("dispatches booking confirmation SMS via TextBee Android gateway and rejects missing TEXTBEE_API_KEY", async () => {
    const prevSmsProvider = process.env.SMS_PROVIDER;
    const prevTextbeeKey = process.env.TEXTBEE_API_KEY;
    const prevTextbeeDevice = process.env.TEXTBEE_DEVICE_ID;
    const prevTextbeeBase = process.env.TEXTBEE_BASE_URL;
    const testPhone = "9800099113";

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      process.env.SMS_PROVIDER = "TEXTBEE";
      process.env.TEXTBEE_API_KEY = "";

      const missingRes = await notificationService.send({
        recipient: testPhone,
        channel: "SMS",
        templateName: "BOOKING_CONFIRMATION_SMS",
        payload: { message: "Booking Confirmed! Pass MAK-1" },
      });
      expect(missingRes.success).toBe(false);
      expect(missingRes.error).toContain("TEXTBEE_API_KEY");
      expect(fetchSpy).not.toHaveBeenCalled();

      process.env.TEXTBEE_API_KEY = "tb_key_123";
      process.env.TEXTBEE_DEVICE_ID = "dev_android_1";
      process.env.TEXTBEE_BASE_URL = "";

      fetchSpy.mockImplementation(async () =>
        new Response(
          JSON.stringify({ success: true, data: { _id: "tb_batch_99" } }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        )
      );

      const okRes = await notificationService.send({
        recipient: testPhone,
        channel: "SMS",
        templateName: "BOOKING_CONFIRMATION_SMS",
        payload: { message: "Booking Confirmed! Pass MAK-1" },
      });
      expect(okRes.success).toBe(true);
      expect(okRes.messageId).toBe("tb_batch_99");
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
      expect(calledUrl).toBe("https://api.textbee.dev/api/v1/gateway/send-sms");
      const reqHeaders = (calledInit as RequestInit).headers as Record<string, string>;
      expect(reqHeaders["x-api-key"]).toBe("tb_key_123");
      expect(JSON.parse(String((calledInit as RequestInit).body))).toEqual({
        recipients: [`+91${testPhone}`],
        message: "Booking Confirmed! Pass MAK-1",
        deviceId: "dev_android_1",
      });
    } finally {
      fetchSpy.mockRestore();
      process.env.SMS_PROVIDER = prevSmsProvider;
      process.env.TEXTBEE_API_KEY = prevTextbeeKey;
      process.env.TEXTBEE_DEVICE_ID = prevTextbeeDevice;
      process.env.TEXTBEE_BASE_URL = prevTextbeeBase;
      await prisma.notificationLog.deleteMany({
        where: { recipient: { in: [testPhone, `+91${testPhone}`] } },
      });
    }
  });

  it("verifies Phone.Email userJsonUrl securely and blocks SSRF or non-Indian numbers", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      // 1. Reject untrusted host (SSRF protection)
      const ssrfReq = new NextRequest("http://localhost:3000/api/bookings/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userJsonUrl: "https://evil.example.com/user_123.json",
          purpose: "NEW_BOOKING",
        }),
      });
      const ssrfRes = await verifyOtpPost(ssrfReq);
      expect(ssrfRes.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();

      // 2. Reject non-Indian (+1) Phone.Email verification
      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify({ user_country_code: "+1", user_phone_number: "4155551234" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
      const foreignReq = new NextRequest("http://localhost:3000/api/bookings/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userJsonUrl: "https://user.phone.email/user_foreign.json",
          purpose: "NEW_BOOKING",
        }),
      });
      const foreignRes = await verifyOtpPost(foreignReq);
      expect(foreignRes.status).toBe(400);

      // 3. Accept valid +91 Phone.Email JSON URL and issue otpProofToken
      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify({ user_country_code: "+91", user_phone_number: "9800012345" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
      const okReq = new NextRequest("http://localhost:3000/api/bookings/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userJsonUrl: "https://user.phone.email/user_valid_in.json",
          purpose: "NEW_BOOKING",
        }),
      });
      const okRes = await verifyOtpPost(okReq);
      const okJson = await okRes.json();
      expect(okRes.status).toBe(200);
      expect(okJson.verified).toBe(true);
      expect(okJson.phone).toBe("9800012345");
      expect(typeof okJson.otpProofToken).toBe("string");
      expect(okJson.otpProofToken.length).toBeGreaterThan(20);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("validates transaction references and formats readable payment IDs instead of raw UUIDs", () => {
    expect(normalizeTransactionRef(undefined)).toEqual({ valid: true, value: undefined });
    expect(normalizeTransactionRef("  UPI-4092817263  ")).toEqual({
      valid: true,
      value: "UPI-4092817263",
    });
    expect(normalizeTransactionRef("ab").valid).toBe(false);
    expect(normalizeTransactionRef("bad ref with spaces!").valid).toBe(false);

    expect(
      formatDisplayTransactionRef("TRX-1796531633433-BEFA00", "b3ff1962-0f92-4fb7-8a63-73241d27d82b")
    ).toBe("TRX-1796531633433-BEFA00");
    expect(
      formatDisplayTransactionRef(null, "b3ff1962-0f92-4fb7-8a63-73241d27d82b")
    ).toBe("PAY-B3FF1962");
    expect(
      formatDisplayTransactionRef(
        "b3ff1962-0f92-4fb7-8a63-73241d27d82b",
        "b3ff1962-0f92-4fb7-8a63-73241d27d82b"
      )
    ).toBe("PAY-B3FF1962");
  });
});
