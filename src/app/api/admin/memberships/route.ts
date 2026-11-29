import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate } from "@/lib/timezone";
import { normalizeIndianPhone10 } from "@/lib/phone";
import { nextSequentialReceiptNumber } from "@/lib/booking-engine";
import {
  addDaysToIsoDate,
  admitMemberPass,
  ensureDefaultMembershipPlans,
  nextSequentialMemberPassId,
} from "@/lib/memberships";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !hasPermission(user.role, user.permissions, PERMISSIONS.MEMBERSHIPS_MANAGE) &&
    !hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_VIEW)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const todayStr = getPoolDate();
  const soonCutoff = addDaysToIsoDate(todayStr, 5);
  const { searchParams } = new URL(req.url);
  const includeInactivePlans = searchParams.get("allPlans") === "true";

  await ensureDefaultMembershipPlans();

  // Auto-mark date-expired ACTIVE passes accurately
  await prisma.memberPass.updateMany({
    where: {
      status: "ACTIVE",
      expiryDate: { lt: todayStr },
    },
    data: { status: "EXPIRED" },
  });

  const [plans, passes, activeCheckIns] = await Promise.all([
    prisma.membershipPlan.findMany({
      where: includeInactivePlans ? {} : { isActive: true },
      orderBy: [{ price: "asc" }],
    }),
    prisma.memberPass.findMany({
      include: {
        plan: true,
        checkIns: { orderBy: { checkInTime: "desc" }, take: 5 },
        receipts: { orderBy: { issuedAt: "desc" }, take: 1 },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.memberCheckIn.findMany({
      where: { status: "ACTIVE" },
      include: {
        memberPass: { include: { plan: true } },
        addonOrders: true,
      },
      orderBy: { checkInTime: "desc" },
    }),
  ]);

  const activeCount = passes.filter((p) => p.status === "ACTIVE").length;
  const expiringSoonCount = passes.filter(
    (p) =>
      p.status === "ACTIVE" &&
      (p.expiryDate <= soonCutoff ||
        (p.remainingSessions !== null && p.remainingSessions <= 2))
  ).length;

  return NextResponse.json({
    plans,
    passes,
    activeCheckIns,
    stats: {
      activeCount,
      expiringSoonCount,
      inPoolNow: activeCheckIns.length,
      totalPasses: passes.length,
    },
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const { action } = body;

  // 1. Owner-only Plan Management
  if (action === "CREATE_PLAN" || action === "TOGGLE_PLAN") {
    if (!hasPermission(user.role, user.permissions, PERMISSIONS.SETTINGS_MANAGE)) {
      return NextResponse.json(
        { error: "Forbidden: Only Pool Owners can configure membership plans." },
        { status: 403 }
      );
    }

    if (action === "TOGGLE_PLAN") {
      const planId = String(body.planId || "");
      const existing = await prisma.membershipPlan.findUnique({ where: { id: planId } });
      if (!existing) {
        return NextResponse.json({ error: "Plan not found." }, { status: 404 });
      }
      const updated = await prisma.membershipPlan.update({
        where: { id: planId },
        data: { isActive: !existing.isActive },
      });
      return NextResponse.json({ success: true, plan: updated });
    }

    const name = String(body.name || "").trim();
    const planType = body.planType === "SESSION_PACK" ? "SESSION_PACK" : "UNLIMITED_MONTHLY";
    const validityDays = parseInt(String(body.validityDays ?? 30), 10);
    const totalSessions =
      planType === "SESSION_PACK" ? parseInt(String(body.totalSessions ?? 10), 10) : null;
    const sessionDurationHours = parseFloat(String(body.sessionDurationHours ?? 1));
    const price = Number(body.price);

    if (!name || !Number.isInteger(validityDays) || validityDays < 1 || validityDays > 365) {
      return NextResponse.json({ error: "Invalid plan name or validity days." }, { status: 400 });
    }
    if (planType === "SESSION_PACK" && (!Number.isInteger(totalSessions) || (totalSessions || 0) < 1)) {
      return NextResponse.json({ error: "Session pack must have >= 1 session." }, { status: 400 });
    }
    if (!Number.isFinite(price) || price <= 0) {
      return NextResponse.json({ error: "Plan price must be positive." }, { status: 400 });
    }

    const plan = await prisma.membershipPlan.create({
      data: {
        name,
        planType,
        validityDays,
        totalSessions,
        sessionDurationHours: Number.isFinite(sessionDurationHours) && sessionDurationHours > 0 ? sessionDurationHours : 1,
        price,
        allowedHours: "PUBLIC_ONLY",
        isActive: true,
      },
    });
    return NextResponse.json({ success: true, plan });
  }

  // 2. Staff & Owner Member Pass Operations
  if (
    !hasPermission(user.role, user.permissions, PERMISSIONS.MEMBERSHIPS_MANAGE) &&
    !hasPermission(user.role, user.permissions, PERMISSIONS.WALKIN_MANAGE)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (action === "ISSUE_PASS" || action === "RENEW_PASS") {
    if (!hasPermission(user.role, user.permissions, PERMISSIONS.PAYMENTS_CREATE)) {
      return NextResponse.json(
        { error: "Forbidden: Payment collection permission required to issue or renew passes." },
        { status: 403 }
      );
    }

    const paymentMethod = body.paymentMethod === "UPI" ? "UPI" : "CASH";
    const todayStr = getPoolDate();

    if (action === "ISSUE_PASS") {
      const planId = String(body.planId || "");
      const customerName = String(body.customerName || "").trim();
      const rawPhone = String(body.customerPhone || "").trim();
      const norm10 = normalizeIndianPhone10(rawPhone);
      const customerPlace = body.customerPlace ? String(body.customerPlace).trim() : null;

      if (!planId || !customerName || !norm10) {
        return NextResponse.json(
          { error: "Plan, customer name, and valid 10-digit mobile number are required." },
          { status: 400 }
        );
      }

      const plan = await prisma.membershipPlan.findUnique({ where: { id: planId } });
      if (!plan || !plan.isActive) {
        return NextResponse.json({ error: "Selected membership plan is unavailable." }, { status: 404 });
      }

      const startDate = todayStr;
      const expiryDate = addDaysToIsoDate(startDate, Math.max(1, plan.validityDays) - 1);
      const amountPaid = plan.price;

      const { pass, receiptNumber } = await prisma.$transaction(async (tx) => {
        const phoneVariants = [norm10, `+91${norm10}`, `91${norm10}`, rawPhone];
        let customer = await tx.customer.findFirst({ where: { phone: { in: phoneVariants } } });
        if (!customer) {
          customer = await tx.customer.create({
            data: { name: customerName, phone: norm10, place: customerPlace },
          });
        }

        const passId = await nextSequentialMemberPassId(tx, todayStr);
        const qrToken = `MAKMEM-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

        const createdPass = await tx.memberPass.create({
          data: {
            id: passId,
            planId: plan.id,
            customerId: customer.id,
            customerName,
            customerPhone: norm10,
            customerPlace,
            qrToken,
            startDate,
            expiryDate,
            totalSessions: plan.totalSessions,
            remainingSessions: plan.totalSessions,
            amountPaid,
            paymentMethod,
            status: "ACTIVE",
            notes: body.notes ? String(body.notes).trim() : null,
            issuedByUserId: user.userId,
          },
          include: { plan: true },
        });

        await tx.payment.create({
          data: {
            memberPassId: createdPass.id,
            amount: amountPaid,
            method: paymentMethod,
            category: "MEMBERSHIP",
            status: "SUCCESS",
            transactionRef: `MEM-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
            recordedByUserId: user.userId,
            notes: `${plan.name} issued (${startDate} to ${expiryDate})`,
          },
        });

        const recNum = await nextSequentialReceiptNumber(tx, todayStr.replace(/-/g, ""));
        await tx.receipt.create({
          data: {
            receiptNumber: recNum,
            memberPassId: createdPass.id,
            customerName,
            customerPhone: norm10,
            totalAmount: amountPaid,
            paidAmount: amountPaid,
            balanceAmount: 0,
            paymentMethod,
            itemsSummary: JSON.stringify([{ label: plan.name, amount: amountPaid }]),
          },
        });

        await tx.auditLog.create({
          data: {
            entityType: "CUSTOMER",
            entityId: createdPass.id,
            action: "CREATE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Issued ${plan.name} (${createdPass.id}) to ${customerName} (${norm10}). Paid ₹${amountPaid} via ${paymentMethod}. Valid ${startDate}–${expiryDate}.`,
          },
        });

        return { pass: createdPass, receiptNumber: recNum };
      });

      return NextResponse.json({ success: true, pass: { ...pass, receiptNumber } });
    }

    if (action === "RENEW_PASS") {
      const memberPassId = String(body.memberPassId || "");
      const existing = await prisma.memberPass.findUnique({
        where: { id: memberPassId },
        include: { plan: true },
      });
      if (!existing) {
        return NextResponse.json({ error: "Member pass not found." }, { status: 404 });
      }

      const plan = body.planId
        ? await prisma.membershipPlan.findUnique({ where: { id: String(body.planId) } })
        : existing.plan;
      if (!plan) {
        return NextResponse.json({ error: "Membership plan not found." }, { status: 404 });
      }

      const baseStart = existing.expiryDate >= todayStr ? addDaysToIsoDate(existing.expiryDate, 1) : todayStr;
      const newExpiry = addDaysToIsoDate(baseStart, Math.max(1, plan.validityDays) - 1);
      const carrySessions =
        plan.totalSessions !== null
          ? Math.max(0, existing.remainingSessions || 0) + plan.totalSessions
          : null;

      const { updatedPass, receiptNumber } = await prisma.$transaction(async (tx) => {
        const saved = await tx.memberPass.update({
          where: { id: existing.id },
          data: {
            planId: plan.id,
            expiryDate: newExpiry,
            totalSessions: carrySessions,
            remainingSessions: carrySessions,
            amountPaid: existing.amountPaid + plan.price,
            paymentMethod,
            status: "ACTIVE",
          },
          include: { plan: true },
        });

        await tx.payment.create({
          data: {
            memberPassId: saved.id,
            amount: plan.price,
            method: paymentMethod,
            category: "MEMBERSHIP",
            status: "SUCCESS",
            transactionRef: `MEM-REN-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
            recordedByUserId: user.userId,
            notes: `Renewed ${plan.name} until ${newExpiry}`,
          },
        });

        const recNum = await nextSequentialReceiptNumber(tx, todayStr.replace(/-/g, ""));
        await tx.receipt.create({
          data: {
            receiptNumber: recNum,
            memberPassId: saved.id,
            customerName: saved.customerName,
            customerPhone: saved.customerPhone,
            totalAmount: plan.price,
            paidAmount: plan.price,
            balanceAmount: 0,
            paymentMethod,
            itemsSummary: JSON.stringify([{ label: `Renewal: ${plan.name}`, amount: plan.price }]),
          },
        });

        await tx.auditLog.create({
          data: {
            entityType: "CUSTOMER",
            entityId: saved.id,
            action: "UPDATE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Renewed Member Pass ${saved.id} (${saved.customerName}) with ${plan.name}. Paid ₹${plan.price} via ${paymentMethod}. Valid until ${newExpiry}.`,
          },
        });

        return { updatedPass: saved, receiptNumber: recNum };
      });

      return NextResponse.json({ success: true, pass: { ...updatedPass, receiptNumber } });
    }
  }

  if (action === "TOGGLE_SUSPEND") {
    if (user.role !== "POOL_OWNER" && user.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { error: "Forbidden: Only Pool Owners can suspend or reactivate passes." },
        { status: 403 }
      );
    }
    const memberPassId = String(body.memberPassId || "");
    const existing = await prisma.memberPass.findUnique({ where: { id: memberPassId } });
    if (!existing) {
      return NextResponse.json({ error: "Member pass not found." }, { status: 404 });
    }
    const nextStatus = existing.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    const updated = await prisma.memberPass.update({
      where: { id: memberPassId },
      data: { status: nextStatus },
      include: { plan: true },
    });
    return NextResponse.json({ success: true, pass: updated });
  }

  if (action === "CHECK_IN_MEMBER") {
    try {
      const result = await admitMemberPass({
        memberPassId: String(body.memberPassId || ""),
        staffUserId: user.userId,
        userRole: user.role,
        lockerNumber: body.lockerNumber || null,
        addons: body.addons,
        paymentMethod: body.paymentMethod,
      });
      return NextResponse.json({ success: true, ...result });
    } catch (err: any) {
      return NextResponse.json({ error: err.message || "Member check-in failed." }, { status: 400 });
    }
  }

  if (action === "CHECK_OUT_MEMBER") {
    const checkInId = String(body.checkInId || "");
    if (!checkInId) {
      return NextResponse.json({ error: "checkInId is required." }, { status: 400 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.memberCheckIn.findUnique({
        where: { id: checkInId },
        include: { addonOrders: true, memberPass: true },
      });
      if (!existing) throw new Error("Member check-in not found.");
      if (existing.status === "CHECKED_OUT") return existing;

      const now = new Date();
      const held = (existing.addonOrders || []).filter((o) => o.depositStatus === "HELD");
      if (held.length > 0) {
        const depStatus = body.depositAction === "FORFEITED" ? "FORFEITED" : "REFUNDED";
        const depMethod = body.depositRefundMethod === "UPI" ? "UPI" : "CASH";
        await tx.addonOrder.updateMany({
          where: { id: { in: held.map((o) => o.id) } },
          data: {
            depositStatus: depStatus,
            refundMethod: depStatus === "REFUNDED" ? depMethod : null,
            returnedAt: now,
          },
        });
      }

      return tx.memberCheckIn.update({
        where: { id: checkInId },
        data: { status: "CHECKED_OUT", checkOutTime: now },
      });
    });

    return NextResponse.json({ success: true, checkIn: updated });
  }

  return NextResponse.json({ error: "Invalid action." }, { status: 400 });
}
