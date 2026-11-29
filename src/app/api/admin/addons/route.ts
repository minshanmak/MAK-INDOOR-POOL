import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import {
  computeValidatedAddonLines,
  ensureDefaultAddonCatalog,
  persistAddonOrdersAndPayments,
} from "@/lib/counter-addons";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const includeInactive = searchParams.get("all") === "true";

  // Seed starter items once if empty
  await ensureDefaultAddonCatalog();

  const [items, heldDeposits] = await Promise.all([
    prisma.addonCatalog.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    }),
    prisma.addonOrder.findMany({
      where: { depositStatus: "HELD" },
      include: {
        walkIn: { select: { id: true, customerName: true, status: true } },
        booking: { select: { id: true, customerName: true } },
        memberCheckIn: {
          select: { id: true, memberPass: { select: { id: true, customerName: true } } },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return NextResponse.json({ items, heldDeposits });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const { action } = body;

  // 1. Owner-only catalog management
  if (action === "CREATE_ITEM" || action === "UPDATE_ITEM" || action === "TOGGLE_ITEM") {
    if (!hasPermission(user.role, user.permissions, PERMISSIONS.SETTINGS_MANAGE)) {
      return NextResponse.json(
        { error: "Forbidden: Only Pool Owners can edit counter add-on catalog items." },
        { status: 403 }
      );
    }

    if (action === "CREATE_ITEM") {
      const name = String(body.name || "").trim();
      const category = ["RENTAL", "SALE", "DEPOSIT"].includes(body.category)
        ? body.category
        : "RENTAL";
      const unitPrice = Number(body.unitPrice ?? 0);
      const depositAmount = Number(body.depositAmount ?? 0);
      const trackLocker = Boolean(body.trackLocker);

      if (!name || name.length > 60) {
        return NextResponse.json({ error: "Valid item name is required." }, { status: 400 });
      }
      if (!Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isFinite(depositAmount) || depositAmount < 0) {
        return NextResponse.json({ error: "Prices and deposits cannot be negative." }, { status: 400 });
      }

      const item = await prisma.$transaction(async (tx) => {
        const created = await tx.addonCatalog.create({
          data: { name, category, unitPrice, depositAmount, trackLocker, isActive: true },
        });
        await tx.auditLog.create({
          data: {
            entityType: "SETTING",
            entityId: created.id,
            action: "CREATE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Added counter add-on '${name}' (${category}, Fee ₹${unitPrice}, Deposit ₹${depositAmount}).`,
          },
        });
        return created;
      });
      return NextResponse.json({ success: true, item });
    }

    const itemId = String(body.itemId || "");
    if (!itemId) {
      return NextResponse.json({ error: "itemId is required." }, { status: 400 });
    }

    if (action === "TOGGLE_ITEM") {
      const existing = await prisma.addonCatalog.findUnique({ where: { id: itemId } });
      if (!existing) {
        return NextResponse.json({ error: "Catalog item not found." }, { status: 404 });
      }
      const updated = await prisma.addonCatalog.update({
        where: { id: itemId },
        data: { isActive: !existing.isActive },
      });
      return NextResponse.json({ success: true, item: updated });
    }

    if (action === "UPDATE_ITEM") {
      const unitPrice = Number(body.unitPrice ?? 0);
      const depositAmount = Number(body.depositAmount ?? 0);
      if (!Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isFinite(depositAmount) || depositAmount < 0) {
        return NextResponse.json({ error: "Invalid price or deposit amount." }, { status: 400 });
      }
      const updated = await prisma.addonCatalog.update({
        where: { id: itemId },
        data: {
          ...(body.name ? { name: String(body.name).trim() } : {}),
          ...(body.category && ["RENTAL", "SALE", "DEPOSIT"].includes(body.category)
            ? { category: body.category }
            : {}),
          unitPrice,
          depositAmount,
          ...(body.trackLocker !== undefined ? { trackLocker: Boolean(body.trackLocker) } : {}),
        },
      });
      return NextResponse.json({ success: true, item: updated });
    }
  }

  // 2. Counter charge or deposit settlement (requires walk-in + payments permission)
  if (
    !hasPermission(user.role, user.permissions, PERMISSIONS.WALKIN_MANAGE) ||
    !hasPermission(user.role, user.permissions, PERMISSIONS.PAYMENTS_CREATE)
  ) {
    return NextResponse.json(
      { error: "Forbidden: Counter add-on & payment permissions required." },
      { status: 403 }
    );
  }

  if (action === "ADD_CHARGE") {
    const { walkInId, bookingId, memberCheckInId, addons, paymentMethod = "CASH", lockerNumber } = body;
    if (!walkInId && !bookingId && !memberCheckInId) {
      return NextResponse.json(
        { error: "A target walkInId, bookingId, or memberCheckInId is required." },
        { status: 400 }
      );
    }

    const allowedMethod = paymentMethod === "UPI" ? "UPI" : "CASH";
    try {
      const computed = await computeValidatedAddonLines(addons);
      if (computed.lines.length === 0) {
        return NextResponse.json({ error: "Select at least one add-on item." }, { status: 400 });
      }

      const result = await prisma.$transaction(async (tx) => {
        const totals = await persistAddonOrdersAndPayments(tx, {
          lines: computed.lines,
          walkInId: walkInId || null,
          bookingId: bookingId || null,
          memberCheckInId: memberCheckInId || null,
          defaultLocker: lockerNumber || computed.lockerNumber || null,
          paymentMethod: allowedMethod,
          staffUserId: user.userId,
        });

        await tx.auditLog.create({
          data: {
            entityType: "PAYMENT",
            entityId: walkInId || bookingId || memberCheckInId,
            action: "CREATE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Counter add-ons charged via ${allowedMethod}: Fees ₹${totals.addonFeeTotal}, Held Deposit ₹${totals.depositTotal}.`,
          },
        });
        return totals;
      });

      return NextResponse.json({ success: true, ...result });
    } catch (err: any) {
      return NextResponse.json({ error: err.message || "Failed to charge add-ons." }, { status: 400 });
    }
  }

  if (action === "RETURN_DEPOSIT" || action === "FORFEIT_DEPOSIT") {
    const orderId = String(body.orderId || "");
    const refundMethod = body.refundMethod === "UPI" ? "UPI" : "CASH";
    if (!orderId) {
      return NextResponse.json({ error: "orderId is required." }, { status: 400 });
    }

    const order = await prisma.addonOrder.findUnique({ where: { id: orderId } });
    if (!order) {
      return NextResponse.json({ error: "Addon deposit record not found." }, { status: 404 });
    }
    if (order.depositStatus !== "HELD") {
      return NextResponse.json(
        { error: `Deposit is already marked ${order.depositStatus}.` },
        { status: 400 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.addonOrder.update({
        where: { id: orderId },
        data: {
          depositStatus: action === "RETURN_DEPOSIT" ? "REFUNDED" : "FORFEITED",
          refundMethod: action === "RETURN_DEPOSIT" ? refundMethod : null,
          returnedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "PAYMENT",
          entityId: order.walkInId || order.bookingId || order.memberCheckInId || order.id,
          action: "UPDATE",
          performedByUserId: user.userId,
          userRole: user.role,
          details:
            action === "RETURN_DEPOSIT"
              ? `Returned ₹${order.depositTotal} deposit (${order.itemName}${order.lockerNumber ? `, Locker ${order.lockerNumber}` : ""}) via ${refundMethod}.`
              : `Forfeited ₹${order.depositTotal} deposit (${order.itemName}${order.lockerNumber ? `, Locker ${order.lockerNumber}` : ""}).`,
        },
      });

      return saved;
    });

    return NextResponse.json({ success: true, order: updated });
  }

  return NextResponse.json({ error: "Invalid action." }, { status: 400 });
}
