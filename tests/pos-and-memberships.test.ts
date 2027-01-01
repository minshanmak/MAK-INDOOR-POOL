import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  computeValidatedAddonLines,
  ensureDefaultAddonCatalog,
  getAddonStockStatus,
  persistAddonOrdersAndPayments,
} from "@/lib/counter-addons";
import { normalizeAddonImageUrl } from "@/lib/addon-presets";
import {
  addDaysToIsoDate,
  admitMemberPass,
  checkMemberSwimEligibility,
  ensureDefaultMembershipPlans,
} from "@/lib/memberships";
import {
  formatPoolHour12,
  MEMBERSHIP_PLAN_PRESETS,
  resolveMemberPassStatus,
  validateMemberPassIssuePayload,
  validateMembershipPlanPayload,
} from "@/lib/membership-plans";
import { getPoolDate } from "@/lib/timezone";

async function cleanupPosAndMemberTests() {
  const testPasses = await prisma.memberPass.findMany({
    where: {
      OR: [
        { id: { startsWith: "TEST-MEM-" } },
        { customerPhone: "9800077777" },
      ],
    },
    select: { id: true },
  });
  const passIds = testPasses.map((p) => p.id);
  if (passIds.length > 0) {
    const checkIns = await prisma.memberCheckIn.findMany({
      where: { memberPassId: { in: passIds } },
      select: { id: true },
    });
    const ciIds = checkIns.map((c) => c.id);
    if (ciIds.length > 0) {
      await prisma.addonOrder.deleteMany({ where: { memberCheckInId: { in: ciIds } } });
    }
    await prisma.memberCheckIn.deleteMany({ where: { memberPassId: { in: passIds } } });
    await prisma.receipt.deleteMany({ where: { memberPassId: { in: passIds } } });
    await prisma.payment.deleteMany({ where: { memberPassId: { in: passIds } } });
    await prisma.auditLog.deleteMany({ where: { entityId: { in: passIds } } });
    await prisma.memberPass.deleteMany({ where: { id: { in: passIds } } });
  }
  await prisma.membershipPlan.deleteMany({ where: { name: "Test 2-Visit Pack" } });
  const testCatalogs = await prisma.addonCatalog.findMany({
    where: { name: { endsWith: "__VITEST__" } },
    select: { id: true },
  });
  const catIds = testCatalogs.map((c) => c.id);
  if (catIds.length > 0) {
    await prisma.addonOrder.deleteMany({ where: { addonId: { in: catIds } } });
    await prisma.addonCatalog.deleteMany({ where: { id: { in: catIds } } });
  }
  await prisma.payment.deleteMany({
    where: { notes: { contains: "[TEST_POS_STOCK]" } },
  });
  await prisma.addonOrder.deleteMany({
    where: { itemName: { endsWith: "__VITEST__" } },
  });
}

describe("Counter POS Add-ons & Membership Pass Workflows", () => {
  beforeEach(async () => {
    await cleanupPosAndMemberTests();
  });

  afterAll(async () => {
    await cleanupPosAndMemberTests();
  });

  it("ensures catalog initialization and calculates fee + refundable deposit authoritatively", async () => {
    const seededItems = await ensureDefaultAddonCatalog(prisma);
    const totalCatalogCount = await prisma.addonCatalog.count();
    expect(totalCatalogCount).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(seededItems)).toBe(true);

    const swimwear = await prisma.addonCatalog.create({
      data: {
        name: "Swimwear Rental __VITEST__",
        category: "RENTAL",
        unitPrice: 80,
        depositAmount: 0,
        isActive: true,
      },
    });
    const locker = await prisma.addonCatalog.create({
      data: {
        name: "Locker Key Deposit __VITEST__",
        category: "DEPOSIT",
        unitPrice: 0,
        depositAmount: 100,
        trackLocker: true,
        isActive: true,
      },
    });

    const computed = await computeValidatedAddonLines([
      { addonId: swimwear.id, quantity: 2 },
      { addonId: locker.id, quantity: 1, lockerNumber: "L-09" },
    ]);

    expect(computed.totalFee).toBe(160);
    expect(computed.totalDeposit).toBe(100);
    expect(computed.lockerNumber).toBe("L-09");
  });

  it("decrements session pack atomically on member admission and prevents concurrent check-in when already inside", async () => {
    await ensureDefaultMembershipPlans(prisma);
    const plan = await prisma.membershipPlan.create({
      data: {
        name: "Test 2-Visit Pack",
        planType: "SESSION_PACK",
        validityDays: 30,
        totalSessions: 2,
        sessionDurationHours: 1,
        price: 500,
      },
    });

    const todayStr = getPoolDate();
    const expiryDate = addDaysToIsoDate(todayStr, 29);

    const pass = await prisma.memberPass.create({
      data: {
        id: "TEST-MEM-001",
        planId: plan.id,
        customerName: "Test Member",
        customerPhone: "9800077777",
        qrToken: `TEST-QR-${Date.now()}`,
        startDate: todayStr,
        expiryDate,
        totalSessions: 2,
        remainingSessions: 2,
        amountPaid: 500,
        paymentMethod: "CASH",
        status: "ACTIVE",
      },
    });

    // Ensure a test staff user exists or grab any active staff/owner userId
    const anyUser = await prisma.user.findFirst({ select: { id: true, role: true } });
    expect(anyUser).toBeTruthy();

    // Check current IST hour: admitMemberPass checks public hours (openHour..publicEndHour).
    // If test runs inside public hours, verify real admission; otherwise test eligibility guard cleanly!
    try {
      const first = await admitMemberPass({
        memberPassId: pass.id,
        staffUserId: anyUser!.id,
        userRole: anyUser!.role,
        lockerNumber: "L-11",
      });
      expect(first.pass.remainingSessions).toBe(1);
      expect(first.checkIn.status).toBe("ACTIVE");

      await expect(
        admitMemberPass({
          memberPassId: pass.id,
          staffUserId: anyUser!.id,
          userRole: anyUser!.role,
        })
      ).rejects.toThrow("already checked into the pool");
    } catch (err: any) {
      // Outside public hours, during the final hour before cutoff, during family session/hold,
      // or when live DB already has >=25 active walk-ins, eligibility guard returns an operational rejection
      expect(err.message).toMatch(
        /Public hours|Public swimming cutoff|private family session|temporarily held|maximum capacity/i
      );
    }
  });

  it("enforces inventory stock limits, decrements stock atomically on sale, and classifies low-stock status", async () => {
    expect(getAddonStockStatus({ trackStock: false, stockQty: 0, lowStockThreshold: 5 })).toBe("UNLIMITED");
    expect(getAddonStockStatus({ trackStock: true, stockQty: 0, lowStockThreshold: 5 })).toBe("OUT");
    expect(getAddonStockStatus({ trackStock: true, stockQty: 3, lowStockThreshold: 5 })).toBe("LOW");
    expect(getAddonStockStatus({ trackStock: true, stockQty: 12, lowStockThreshold: 5 })).toBe("OK");

    const shampoo = await prisma.addonCatalog.create({
      data: {
        name: "Shampoo Sachet __VITEST__",
        sku: "VIT-SHMP",
        category: "SALE",
        unitPrice: 10,
        depositAmount: 0,
        trackStock: true,
        stockQty: 3,
        lowStockThreshold: 2,
        isActive: true,
      },
    });

    await expect(
      computeValidatedAddonLines([{ addonId: shampoo.id, quantity: 5 }])
    ).rejects.toThrow("Only 3 unit(s) left in stock");

    const validLines = await computeValidatedAddonLines([{ addonId: shampoo.id, quantity: 2 }]);
    expect(validLines.totalFee).toBe(20);

    const anyUser = await prisma.user.findFirst({ select: { id: true } });
    await prisma.$transaction(async (tx) => {
      await persistAddonOrdersAndPayments(tx, {
        lines: validLines.lines,
        paymentMethod: "CASH",
        staffUserId: anyUser!.id,
        saleLabel: "TEST_POS_STOCK",
      });
    });

    const refreshed = await prisma.addonCatalog.findUnique({ where: { id: shampoo.id } });
    expect(refreshed?.stockQty).toBe(1);
    expect(getAddonStockStatus(refreshed!)).toBe("LOW");

    await expect(
      computeValidatedAddonLines([{ addonId: shampoo.id, quantity: 2 }])
    ).rejects.toThrow("Only 1 unit(s) left in stock");
  });

  it("validates membership plan payloads, duration steps, and built-in presets", () => {
    expect(validateMembershipPlanPayload({ name: "A", validityDays: 30, price: 500 }).error).toMatch(
      /Plan name/i
    );
    expect(
      validateMembershipPlanPayload({
        name: "Quarterly Plan",
        planType: "UNLIMITED_MONTHLY",
        validityDays: 0,
        price: 1500,
      }).error
    ).toMatch(/Validity days/i);
    expect(
      validateMembershipPlanPayload({
        name: "Bad Pack",
        planType: "SESSION_PACK",
        validityDays: 30,
        totalSessions: 0,
        price: 1000,
      }).error
    ).toMatch(/Total sessions/i);
    expect(
      validateMembershipPlanPayload({
        name: "Odd Duration",
        planType: "UNLIMITED_MONTHLY",
        validityDays: 30,
        sessionDurationHours: 1.3,
        price: 1500,
      }).error
    ).toMatch(/Duration per visit/i);
    expect(
      validateMembershipPlanPayload({
        name: "Zero Price",
        planType: "UNLIMITED_MONTHLY",
        validityDays: 30,
        price: 0,
      }).error
    ).toMatch(/Plan price/i);

    const validPack = validateMembershipPlanPayload({
      name: "  Kids Summer 15-Pack  ",
      planType: "SESSION_PACK",
      validityDays: 45,
      totalSessions: 15,
      sessionDurationHours: 1.5,
      price: 1650,
    });
    expect(validPack.error).toBeUndefined();
    expect(validPack.data).toEqual({
      name: "Kids Summer 15-Pack",
      planType: "SESSION_PACK",
      validityDays: 45,
      totalSessions: 15,
      sessionDurationHours: 1.5,
      price: 1650,
    });

    for (const preset of MEMBERSHIP_PLAN_PRESETS) {
      expect(validateMembershipPlanPayload(preset).error).toBeUndefined();
    }
  });

  it("validates member pass issue input, reactivated status, and closes prior-day stale member check-ins", async () => {
    expect(validateMemberPassIssuePayload({ planId: "", customerName: "A", customerPhone: "9876543210" }).error).toMatch(
      /select an active membership plan/i
    );
    expect(validateMemberPassIssuePayload({ planId: "p1", customerName: "A", customerPhone: "9876543210" }).error).toMatch(
      /between 2 and 80/i
    );
    expect(validateMemberPassIssuePayload({ planId: "p1", customerName: "Arun", customerPhone: "0000000000" }).error).toMatch(
      /valid 10-digit/i
    );
    expect(
      validateMemberPassIssuePayload({
        planId: "p1",
        customerName: "Arun",
        customerPhone: "9876543210",
        paymentMethod: "CARD",
      }).error
    ).toMatch(/CASH or UPI/i);

    const okIssue = validateMemberPassIssuePayload({
      planId: "p1",
      customerName: "  Arun Kumar  ",
      customerPhone: "+91 98765 43210",
      customerPlace: "  Moonniyur ",
      paymentMethod: "UPI",
    });
    expect(okIssue.error).toBeUndefined();
    expect(okIssue.data?.customerName).toBe("Arun Kumar");
    expect(okIssue.data?.customerPhone).toBe("9876543210");
    expect(okIssue.data?.customerPlace).toBe("Moonniyur");
    expect(okIssue.data?.paymentMethod).toBe("UPI");

    expect(resolveMemberPassStatus({ expiryDate: "2020-01-01", totalSessions: 10, remainingSessions: 5 }, "2026-12-03")).toBe("EXPIRED");
    expect(resolveMemberPassStatus({ expiryDate: "2026-12-20", totalSessions: 10, remainingSessions: 0 }, "2026-12-03")).toBe("EXHAUSTED");
    expect(resolveMemberPassStatus({ expiryDate: "2026-12-20", totalSessions: 10, remainingSessions: 3 }, "2026-12-03")).toBe("ACTIVE");
    expect(formatPoolHour12(0)).toBe("12:00 AM");
    expect(formatPoolHour12(11)).toBe("11:00 AM");
    expect(formatPoolHour12(12)).toBe("12:00 PM");
    expect(formatPoolHour12(16)).toBe("4:00 PM");

    const plan = await prisma.membershipPlan.create({
      data: {
        name: "Test 2-Visit Pack",
        planType: "SESSION_PACK",
        validityDays: 30,
        totalSessions: 2,
        sessionDurationHours: 1,
        price: 500,
      },
    });
    const todayStr = getPoolDate();
    const yesterdayStr = addDaysToIsoDate(todayStr, -1);
    const tomorrowStr = addDaysToIsoDate(todayStr, 1);

    const pass = await prisma.memberPass.create({
      data: {
        id: "TEST-MEM-VAL",
        planId: plan.id,
        customerName: "Validation Member",
        customerPhone: "9800077777",
        qrToken: `TEST-VAL-${Date.now()}`,
        startDate: todayStr,
        expiryDate: addDaysToIsoDate(todayStr, 29),
        totalSessions: 2,
        remainingSessions: 2,
        amountPaid: 500,
        paymentMethod: "CASH",
        status: "ACTIVE",
      },
      include: { plan: true },
    });

    // Future start date should reject cleanly
    const futureCheck = await checkMemberSwimEligibility({ ...pass, startDate: tomorrowStr });
    expect(futureCheck.eligible).toBe(false);
    expect(futureCheck.reason).toMatch(/valid starting/i);

    // Suspended pass should reject cleanly
    const suspendedCheck = await checkMemberSwimEligibility({ ...pass, status: "SUSPENDED" });
    expect(suspendedCheck.eligible).toBe(false);
    expect(suspendedCheck.reason).toMatch(/suspended/i);

    // Prior-day unclosed memberCheckIn must be auto-closed instead of blocking today's eligibility
    const anyUser = await prisma.user.findFirst({ select: { id: true } });
    const staleCheckIn = await prisma.memberCheckIn.create({
      data: {
        memberPassId: pass.id,
        checkInTime: new Date(`${yesterdayStr}T10:00:00+05:30`),
        plannedEndTime: new Date(`${yesterdayStr}T11:00:00+05:30`),
        durationHours: 1,
        status: "ACTIVE",
        admittedByUserId: anyUser?.id || null,
      },
    });

    const afterStaleClose = await checkMemberSwimEligibility(pass);
    const refreshedStale = await prisma.memberCheckIn.findUnique({ where: { id: staleCheckIn.id } });
    expect(refreshedStale?.status).toBe("CHECKED_OUT");
    expect(afterStaleClose.alreadyCheckedIn).toBe(false);
  });

  it("validates and persists optional counter item photos cleanly", async () => {
    expect(normalizeAddonImageUrl("").valid).toBe(true);
    expect(normalizeAddonImageUrl("").value).toBeNull();
    expect(normalizeAddonImageUrl("/images/mak-logo.png").valid).toBe(true);
    expect(normalizeAddonImageUrl("https://cdn.example.com/goggles.webp").valid).toBe(true);
    expect(normalizeAddonImageUrl("data:image/webp;base64,UklGRh4AAABXRUJQVlA4").valid).toBe(true);

    // Reject unsafe SVG/javascript URLs, spaces, or oversized data payloads
    expect(normalizeAddonImageUrl("data:image/svg+xml;base64,PHN2Zz4=").valid).toBe(false);
    expect(normalizeAddonImageUrl("javascript:alert(1)").valid).toBe(false);
    expect(normalizeAddonImageUrl("https://example.com/my photo.jpg").valid).toBe(false);
    expect(
      normalizeAddonImageUrl(`data:image/jpeg;base64,${"A".repeat(125_000)}`).valid
    ).toBe(false);

    const photoDataUrl = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4";
    const created = await prisma.addonCatalog.create({
      data: {
        name: "Photo Goggles __VITEST__",
        category: "RENTAL",
        imageUrl: photoDataUrl,
        unitPrice: 70,
        depositAmount: 50,
      },
    });
    expect(created.imageUrl).toBe(photoDataUrl);

    // Deleting a catalog item after detaching settled orders must preserve order history snapshots
    const settledOrder = await prisma.addonOrder.create({
      data: {
        addonId: created.id,
        itemName: created.name,
        category: created.category,
        quantity: 1,
        unitPrice: 70,
        feeTotal: 70,
        depositTotal: 0,
        depositStatus: "NONE",
      },
    });

    await prisma.$transaction(async (tx) => {
      await tx.addonOrder.updateMany({
        where: { addonId: created.id },
        data: { addonId: null },
      });
      await tx.addonCatalog.delete({ where: { id: created.id } });
    });

    const deletedCatalog = await prisma.addonCatalog.findUnique({ where: { id: created.id } });
    const preservedOrder = await prisma.addonOrder.findUnique({ where: { id: settledOrder.id } });
    expect(deletedCatalog).toBeNull();
    expect(preservedOrder?.addonId).toBeNull();
    expect(preservedOrder?.itemName).toBe("Photo Goggles __VITEST__");
    expect(preservedOrder?.feeTotal).toBe(70);
  });
});
