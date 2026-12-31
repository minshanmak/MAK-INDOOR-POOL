import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate } from "@/lib/timezone";
import { getSafeClientError } from "@/lib/api-error";
import { nextSequentialReceiptNumber } from "@/lib/booking-engine";
import { closeStalePreviousDayWalkIns } from "@/lib/walkins";
import { settleHeldAddonDepositsTx } from "@/lib/counter-addons";
import {
  addDaysToIsoDate,
  admitMemberPass,
  ensureDefaultMembershipPlans,
  nextSequentialMemberPassId,
} from "@/lib/memberships";
import {
  resolveMemberPassStatus,
  validateMemberPassIssuePayload,
  validateMembershipPlanPayload,
} from "@/lib/membership-plans";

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
  await closeStalePreviousDayWalkIns(prisma);

  // Auto-mark date-expired or session-exhausted ACTIVE passes accurately
  await Promise.all([
    prisma.memberPass.updateMany({
      where: {
        status: "ACTIVE",
        expiryDate: { lt: todayStr },
      },
      data: { status: "EXPIRED" },
    }),
    prisma.memberPass.updateMany({
      where: {
        status: "ACTIVE",
        totalSessions: { not: null },
        remainingSessions: { lte: 0 },
      },
      data: { status: "EXHAUSTED" },
    }),
  ]);

  const [plans, passes, activeCheckIns] = await Promise.all([
    prisma.membershipPlan.findMany({
      where: includeInactivePlans ? {} : { isActive: true },
      include: { _count: { select: { passes: true } } },
      orderBy: [{ isActive: "desc" }, { price: "asc" }],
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
  if (action === "CREATE_PLAN" || action === "UPDATE_PLAN" || action === "TOGGLE_PLAN") {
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
        include: { _count: { select: { passes: true } } },
      });
      await prisma.auditLog.create({
        data: {
          entityType: "SETTING",
          entityId: updated.id,
          action: "UPDATE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `${updated.isActive ? "Activated" : "Disabled"} membership plan "${updated.name}".`,
        },
      });
      return NextResponse.json({ success: true, plan: updated });
    }

    const validation = validateMembershipPlanPayload(body);
    if (!validation.data) {
      return NextResponse.json({ error: validation.error || "Invalid plan data." }, { status: 400 });
    }
    const validated = validation.data;

    if (action === "UPDATE_PLAN") {
      const planId = String(body.planId || "").trim();
      if (!planId) {
        return NextResponse.json({ error: "Plan ID is required for update." }, { status: 400 });
      }
      const existing = await prisma.membershipPlan.findUnique({ where: { id: planId } });
      if (!existing) {
        return NextResponse.json({ error: "Membership plan not found." }, { status: 404 });
      }
      const duplicate = await prisma.membershipPlan.findFirst({
        where: {
          id: { not: planId },
          name: { equals: validated.name, mode: "insensitive" },
        },
      });
      if (duplicate) {
        return NextResponse.json(
          { error: `A plan named "${duplicate.name}" already exists.` },
          { status: 409 }
        );
      }

      const updated = await prisma.membershipPlan.update({
        where: { id: planId },
        data: {
          name: validated.name,
          planType: validated.planType,
          validityDays: validated.validityDays,
          totalSessions: validated.totalSessions,
          sessionDurationHours: validated.sessionDurationHours,
          price: validated.price,
          isActive: typeof body.isActive === "boolean" ? body.isActive : existing.isActive,
        },
        include: { _count: { select: { passes: true } } },
      });
      await prisma.auditLog.create({
        data: {
          entityType: "SETTING",
          entityId: updated.id,
          action: "UPDATE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `Updated membership plan "${updated.name}" (₹${updated.price}, ${updated.validityDays}d, ${
            updated.totalSessions ? `${updated.totalSessions} visits` : "Unlimited"
          }, ${updated.sessionDurationHours}h/visit).`,
        },
      });
      return NextResponse.json({ success: true, plan: updated });
    }

    const duplicate = await prisma.membershipPlan.findFirst({
      where: { name: { equals: validated.name, mode: "insensitive" } },
    });
    if (duplicate) {
      return NextResponse.json(
        { error: `A plan named "${duplicate.name}" already exists.` },
        { status: 409 }
      );
    }

    const plan = await prisma.membershipPlan.create({
      data: {
        name: validated.name,
        planType: validated.planType,
        validityDays: validated.validityDays,
        totalSessions: validated.totalSessions,
        sessionDurationHours: validated.sessionDurationHours,
        price: validated.price,
        allowedHours: "PUBLIC_ONLY",
        isActive: true,
      },
      include: { _count: { select: { passes: true } } },
    });
    await prisma.auditLog.create({
      data: {
        entityType: "SETTING",
        entityId: plan.id,
        action: "CREATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Created membership plan "${plan.name}" (₹${plan.price}, ${plan.validityDays}d, ${
          plan.totalSessions ? `${plan.totalSessions} visits` : "Unlimited"
        }, ${plan.sessionDurationHours}h/visit).`,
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

    const todayStr = getPoolDate();

    if (action === "ISSUE_PASS") {
      const validation = validateMemberPassIssuePayload(body);
      if (!validation.data) {
        return NextResponse.json(
          { error: validation.error || "Invalid member pass details." },
          { status: 400 }
        );
      }
      const { planId, customerName, customerPhone: norm10, customerPlace, notes, paymentMethod } =
        validation.data;
      const rawPhone = String(body.customerPhone || "").trim();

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
            notes,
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
      const rawMethod = body.paymentMethod === undefined ? "CASH" : String(body.paymentMethod).trim();
      if (rawMethod !== "CASH" && rawMethod !== "UPI") {
        return NextResponse.json({ error: "Payment method must be CASH or UPI." }, { status: 400 });
      }
      const paymentMethod = rawMethod;
      const memberPassId = String(body.memberPassId || "").trim();
      if (!memberPassId) {
        return NextResponse.json({ error: "Member pass ID is required." }, { status: 400 });
      }
      const existing = await prisma.memberPass.findUnique({
        where: { id: memberPassId },
        include: { plan: true },
      });
      if (!existing) {
        return NextResponse.json({ error: "Member pass not found." }, { status: 404 });
      }
      if (existing.status === "SUSPENDED") {
        return NextResponse.json(
          { error: "This member pass is suspended. An owner must reactivate it before renewal." },
          { status: 400 }
        );
      }

      const plan = body.planId
        ? await prisma.membershipPlan.findUnique({ where: { id: String(body.planId) } })
        : existing.plan;
      if (!plan) {
        return NextResponse.json({ error: "Membership plan not found." }, { status: 404 });
      }
      if (!plan.isActive) {
        return NextResponse.json(
          { error: "Selected membership plan is disabled. Please choose an active plan." },
          { status: 400 }
        );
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
    const memberPassId = String(body.memberPassId || "").trim();
    const existing = await prisma.memberPass.findUnique({ where: { id: memberPassId } });
    if (!existing) {
      return NextResponse.json({ error: "Member pass not found." }, { status: 404 });
    }

    const todayStr = getPoolDate();
    if (existing.status !== "SUSPENDED" && (existing.status === "EXPIRED" || existing.status === "EXHAUSTED")) {
      return NextResponse.json(
        { error: "Expired or exhausted passes cannot be suspended — renew instead." },
        { status: 400 }
      );
    }

    const nextStatus =
      existing.status === "SUSPENDED"
        ? resolveMemberPassStatus(existing, todayStr)
        : "SUSPENDED";

    const updated = await prisma.memberPass.update({
      where: { id: memberPassId },
      data: { status: nextStatus },
      include: { plan: true },
    });

    await prisma.auditLog.create({
      data: {
        entityType: "CUSTOMER",
        entityId: updated.id,
        action: "UPDATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `${
          nextStatus === "SUSPENDED" ? "Suspended" : `Reactivated (${nextStatus})`
        } Member Pass ${updated.id} (${updated.customerName}).`,
      },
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
      return NextResponse.json(
        { error: getSafeClientError(err, "Member check-in failed.") },
        { status: 400 }
      );
    }
  }

  if (action === "CHECK_OUT_MEMBER") {
    const checkInId = String(body.checkInId || "").trim();
    if (!checkInId) {
      return NextResponse.json({ error: "checkInId is required." }, { status: 400 });
    }

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.memberCheckIn.findUnique({
          where: { id: checkInId },
          include: { addonOrders: true, memberPass: true },
        });
        if (!existing) throw new Error("NOT_FOUND:Member check-in not found.");
        if (existing.status === "CHECKED_OUT") return existing;

        const now = new Date();
        const held = (existing.addonOrders || []).filter((o) => o.depositStatus === "HELD");
        if (held.length > 0) {
          const depStatus = body.depositAction === "FORFEITED" ? "FORFEITED" : "REFUNDED";
          const depMethod = body.depositRefundMethod === "UPI" ? "UPI" : "CASH";
          await settleHeldAddonDepositsTx(tx, {
            orders: held,
            targetStatus: depStatus,
            refundMethod: depMethod,
            now,
          });
        }

        const saved = await tx.memberCheckIn.update({
          where: { id: checkInId },
          data: { status: "CHECKED_OUT", checkOutTime: now },
        });

        await tx.auditLog.create({
          data: {
            entityType: "BOOKING",
            entityId: existing.memberPassId,
            action: "UPDATE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Checked out Member Pass ${existing.memberPassId} (${
              existing.memberPass?.customerName || "Member"
            }).`,
          },
        });

        return saved;
      });

      return NextResponse.json({ success: true, checkIn: updated });
    } catch (err: any) {
      const rawMsg = typeof err?.message === "string" ? err.message : "";
      if (rawMsg.startsWith("NOT_FOUND:")) {
        return NextResponse.json({ error: rawMsg.replace("NOT_FOUND:", "") }, { status: 404 });
      }
      return NextResponse.json(
        { error: getSafeClientError(err, "Member check-out failed.") },
        { status: 400 }
      );
    }
  }

  return NextResponse.json({ error: "Invalid action." }, { status: 400 });
}
