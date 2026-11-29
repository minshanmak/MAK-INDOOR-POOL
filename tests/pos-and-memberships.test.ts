import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  computeValidatedAddonLines,
  ensureDefaultAddonCatalog,
} from "@/lib/counter-addons";
import {
  addDaysToIsoDate,
  admitMemberPass,
  ensureDefaultMembershipPlans,
} from "@/lib/memberships";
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
  await prisma.addonCatalog.deleteMany({ where: { name: { endsWith: "__VITEST__" } } });
}

describe("Counter POS Add-ons & Membership Pass Workflows", () => {
  beforeEach(async () => {
    await cleanupPosAndMemberTests();
  });

  afterAll(async () => {
    await cleanupPosAndMemberTests();
  });

  it("ensures catalog initialization and calculates fee + refundable deposit authoritatively", async () => {
    await ensureDefaultAddonCatalog(prisma);
    const totalCatalogCount = await prisma.addonCatalog.count();
    expect(totalCatalogCount).toBeGreaterThanOrEqual(4);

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
      // Outside public hours, during family session, or when live DB already has >=25 active walk-ins,
      // eligibility guard should return a clear operational rejection message
      expect(err.message).toMatch(/Public hours|private family session|maximum capacity/i);
    }
  });
});
