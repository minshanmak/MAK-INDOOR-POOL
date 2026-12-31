import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import {
  computeValidatedAddonLines,
  ensureDefaultAddonCatalog,
  getAddonStockStatus,
  persistAddonOrdersAndPayments,
  settleHeldAddonDepositsTx,
} from "@/lib/counter-addons";
import { normalizeAddonImageUrl } from "@/lib/addon-presets";
import { nextSequentialReceiptNumber } from "@/lib/booking-engine";
import { getPoolDate } from "@/lib/timezone";
import { getSafeClientError } from "@/lib/api-error";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const canReadAddons =
    hasPermission(user.role, user.permissions, PERMISSIONS.SETTINGS_MANAGE) ||
    hasPermission(user.role, user.permissions, PERMISSIONS.WALKIN_MANAGE) ||
    hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_VIEW);
  if (!canReadAddons) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const includeInactive = searchParams.get("all") === "true";
  const walkInId = searchParams.get("walkInId");
  const bookingId = searchParams.get("bookingId");
  const memberCheckInId = searchParams.get("memberCheckInId");

  await ensureDefaultAddonCatalog();

  const sessionWhere = walkInId
    ? { walkInId }
    : bookingId
      ? { bookingId }
      : memberCheckInId
        ? { memberCheckInId }
        : null;

  const [items, heldDeposits, sessionOrders] = await Promise.all([
    prisma.addonCatalog.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { category: "asc" }, { name: "asc" }],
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
    sessionWhere
      ? prisma.addonOrder.findMany({
        where: sessionWhere,
        orderBy: { createdAt: "desc" },
      })
      : Promise.resolve([]),
  ]);

  const lowStockCount = items.filter((it) => {
    const status = getAddonStockStatus(it);
    return it.isActive && (status === "LOW" || status === "OUT");
  }).length;

  return NextResponse.json({ items, heldDeposits, sessionOrders, lowStockCount });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const { action } = body;

  // 1. Owner-only catalog & stock management
  if (
    action === "CREATE_ITEM" ||
    action === "UPDATE_ITEM" ||
    action === "TOGGLE_ITEM" ||
    action === "ADJUST_STOCK" ||
    action === "DELETE_ITEM"
  ) {
    if (!hasPermission(user.role, user.permissions, PERMISSIONS.SETTINGS_MANAGE)) {
      return NextResponse.json(
        { error: "Forbidden: Only authorized managers can edit counter add-on catalog items." },
        { status: 403 }
      );
    }

    if (action === "CREATE_ITEM") {
      const name = String(body.name || "").trim();
      const sku = body.sku ? String(body.sku).trim().toUpperCase().slice(0, 24) : null;
      const category = ["RENTAL", "SALE", "DEPOSIT"].includes(body.category)
        ? body.category
        : "RENTAL";
      const unitPrice = Number(body.unitPrice ?? 0);
      const depositAmount = Number(body.depositAmount ?? 0);
      const trackLocker = Boolean(body.trackLocker);
      const trackStock = Boolean(body.trackStock);
      const stockQty = Math.max(0, Math.floor(Number(body.stockQty ?? 0) || 0));
      const lowStockThreshold = Math.max(
        0,
        Math.floor(Number(body.lowStockThreshold ?? 5) || 0)
      );
      const sortOrder = Math.floor(Number(body.sortOrder ?? 50) || 50);
      const imageCheck = normalizeAddonImageUrl(body.imageUrl);
      if (!imageCheck.valid) {
        return NextResponse.json({ error: imageCheck.error }, { status: 400 });
      }

      if (!name || name.length > 60) {
        return NextResponse.json({ error: "Valid item name (1–60 chars) is required." }, { status: 400 });
      }
      if (
        !Number.isFinite(unitPrice) ||
        unitPrice < 0 ||
        !Number.isFinite(depositAmount) ||
        depositAmount < 0
      ) {
        return NextResponse.json(
          { error: "Prices and deposits cannot be negative." },
          { status: 400 }
        );
      }

      const duplicate = await prisma.addonCatalog.findFirst({
        where: { name: { equals: name, mode: "insensitive" } },
      });
      if (duplicate) {
        return NextResponse.json(
          { error: `An item named '${duplicate.name}' already exists.` },
          { status: 409 }
        );
      }

      const item = await prisma.$transaction(async (tx) => {
        const created = await tx.addonCatalog.create({
          data: {
            name,
            sku,
            category,
            imageUrl: imageCheck.value,
            unitPrice,
            depositAmount,
            trackLocker,
            trackStock,
            stockQty: trackStock ? stockQty : 0,
            lowStockThreshold,
            sortOrder,
            isActive: true,
          },
        });
        await tx.auditLog.create({
          data: {
            entityType: "SETTING",
            entityId: created.id,
            action: "CREATE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Added counter add-on '${name}' (${category}, Fee ₹${unitPrice}, Dep ₹${depositAmount}${trackStock ? `, Stock ${stockQty}` : ""}).`,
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

    const existing = await prisma.addonCatalog.findUnique({ where: { id: itemId } });
    if (!existing) {
      return NextResponse.json({ error: "Catalog item not found." }, { status: 404 });
    }

    if (action === "TOGGLE_ITEM") {
      const updated = await prisma.addonCatalog.update({
        where: { id: itemId },
        data: { isActive: !existing.isActive },
      });
      return NextResponse.json({ success: true, item: updated });
    }

    if (action === "ADJUST_STOCK") {
      const hasDelta = body.delta !== undefined && body.delta !== null;
      const hasAbsolute = body.stockQty !== undefined && body.stockQty !== null;
      if (!hasDelta && !hasAbsolute) {
        return NextResponse.json({ error: "Provide delta or stockQty." }, { status: 400 });
      }
      const nextStock = hasAbsolute
        ? Math.max(0, Math.floor(Number(body.stockQty) || 0))
        : Math.max(0, existing.stockQty + Math.floor(Number(body.delta) || 0));

      const updated = await prisma.$transaction(async (tx) => {
        const saved = await tx.addonCatalog.update({
          where: { id: itemId },
          data: {
            trackStock: true,
            stockQty: nextStock,
          },
        });
        await tx.auditLog.create({
          data: {
            entityType: "SETTING",
            entityId: itemId,
            action: "UPDATE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Adjusted stock for '${existing.name}': ${existing.stockQty} -> ${nextStock}${body.reason ? ` (${String(body.reason).trim()})` : ""}.`,
          },
        });
        return saved;
      });
      return NextResponse.json({ success: true, item: updated });
    }

    if (action === "DELETE_ITEM") {
      const heldCount = await prisma.addonOrder.count({
        where: { addonId: itemId, depositStatus: "HELD" },
      });
      if (heldCount > 0) {
        return NextResponse.json(
          {
            error: `Cannot delete '${existing.name}' because ${heldCount} active session(s) still hold a deposit on it. Return or settle the deposit first, or disable it instead.`,
          },
          { status: 400 }
        );
      }

      await prisma.$transaction(async (tx) => {
        await tx.addonOrder.updateMany({
          where: { addonId: itemId },
          data: { addonId: null },
        });
        await tx.addonCatalog.delete({ where: { id: itemId } });
        await tx.auditLog.create({
          data: {
            entityType: "SETTING",
            entityId: itemId,
            action: "DELETE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Deleted counter catalog item '${existing.name}' (past order snapshots preserved).`,
          },
        });
      });
      return NextResponse.json({ success: true });
    }

    if (action === "UPDATE_ITEM") {
      const unitPrice = Number(body.unitPrice ?? existing.unitPrice);
      const depositAmount = Number(body.depositAmount ?? existing.depositAmount);
      if (
        !Number.isFinite(unitPrice) ||
        unitPrice < 0 ||
        !Number.isFinite(depositAmount) ||
        depositAmount < 0
      ) {
        return NextResponse.json({ error: "Invalid price or deposit amount." }, { status: 400 });
      }
      if (body.name !== undefined && !String(body.name).trim()) {
        return NextResponse.json({ error: "Item name cannot be empty." }, { status: 400 });
      }
      const nextName = body.name !== undefined ? String(body.name).trim() : existing.name;
      if (!nextName || nextName.length > 60) {
        return NextResponse.json({ error: "Valid item name (1–60 chars) is required." }, { status: 400 });
      }
      const dupName = await prisma.addonCatalog.findFirst({
        where: { id: { not: itemId }, name: { equals: nextName, mode: "insensitive" } },
      });
      if (dupName) {
        return NextResponse.json(
          { error: `Another catalog item named '${dupName.name}' already exists.` },
          { status: 409 }
        );
      }
      const nextSku =
        body.sku !== undefined
          ? body.sku
            ? String(body.sku).trim().toUpperCase().slice(0, 24)
            : null
          : existing.sku;
      const trackStock =
        body.trackStock !== undefined ? Boolean(body.trackStock) : existing.trackStock;
      const stockQty =
        body.stockQty !== undefined
          ? Math.max(0, Math.floor(Number(body.stockQty) || 0))
          : existing.stockQty;
      const lowStockThreshold =
        body.lowStockThreshold !== undefined
          ? Math.max(0, Math.floor(Number(body.lowStockThreshold) || 0))
          : existing.lowStockThreshold;
      const sortOrder =
        body.sortOrder !== undefined
          ? Math.floor(Number(body.sortOrder) || 0)
          : existing.sortOrder;

      let nextImageUrl = existing.imageUrl ?? null;
      if (body.imageUrl !== undefined) {
        const imageCheck = normalizeAddonImageUrl(body.imageUrl);
        if (!imageCheck.valid) {
          return NextResponse.json({ error: imageCheck.error }, { status: 400 });
        }
        nextImageUrl = imageCheck.value;
      }

      const updated = await prisma.addonCatalog.update({
        where: { id: itemId },
        data: {
          name: nextName,
          sku: nextSku,
          imageUrl: nextImageUrl,
          ...(body.category && ["RENTAL", "SALE", "DEPOSIT"].includes(body.category)
            ? { category: body.category }
            : {}),
          unitPrice,
          depositAmount,
          ...(body.trackLocker !== undefined ? { trackLocker: Boolean(body.trackLocker) } : {}),
          trackStock,
          stockQty: trackStock ? stockQty : existing.stockQty,
          lowStockThreshold,
          sortOrder,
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
    const {
      walkInId,
      bookingId,
      memberCheckInId,
      standaloneSale = false,
      customerName,
      addons,
      paymentMethod = "CASH",
      lockerNumber,
    } = body;

    if (!walkInId && !bookingId && !memberCheckInId && !standaloneSale) {
      return NextResponse.json(
        { error: "Select a swimmer session or enable Standalone Counter Sale." },
        { status: 400 }
      );
    }

    const allowedMethod = paymentMethod === "UPI" ? "UPI" : "CASH";
    const cleanCustomerName = customerName
      ? String(customerName).trim().slice(0, 60)
      : "Counter Walk-up Sale";

    try {
      const result = await prisma.$transaction(async (tx) => {
        let resolvedMemberPassId: string | null = null;
        let slipCustomerName = cleanCustomerName;
        let slipPhone = "Counter";
        const resolvedLocker = lockerNumber ? String(lockerNumber).trim().slice(0, 20) : null;

        if (walkInId) {
          const w = await tx.walkIn.findUnique({ where: { id: String(walkInId) } });
          if (!w || w.status !== "ACTIVE") {
            throw new Error("Referenced walk-in session is not active.");
          }
          slipCustomerName = w.customerName || `Walk-in (${w.visitorCount} Guests)`;
          slipPhone = w.customerPhone || "Counter";
          if (resolvedLocker && !w.lockerNumber) {
            await tx.walkIn.update({
              where: { id: w.id },
              data: { lockerNumber: resolvedLocker },
            });
          }
        } else if (bookingId) {
          const b = await tx.booking.findUnique({ where: { id: String(bookingId) } });
          if (!b || b.status === "CANCELLED") {
            throw new Error("Referenced booking is invalid or cancelled.");
          }
          slipCustomerName = b.customerName;
          slipPhone = b.customerPhone;
          if (resolvedLocker && !b.lockerNumber) {
            await tx.booking.update({
              where: { id: b.id },
              data: { lockerNumber: resolvedLocker },
            });
          }
        } else if (memberCheckInId) {
          const mc = await tx.memberCheckIn.findUnique({
            where: { id: String(memberCheckInId) },
            include: { memberPass: true },
          });
          if (!mc || mc.status !== "ACTIVE") {
            throw new Error("Referenced member visit is not active.");
          }
          resolvedMemberPassId = mc.memberPassId;
          slipCustomerName = mc.memberPass?.customerName || "Member";
          slipPhone = mc.memberPass?.customerPhone || "Member";
          if (resolvedLocker && !mc.lockerNumber) {
            await tx.memberCheckIn.update({
              where: { id: mc.id },
              data: { lockerNumber: resolvedLocker },
            });
          }
        }

        const computed = await computeValidatedAddonLines(addons, tx);
        if (computed.lines.length === 0) {
          throw new Error("Select at least one add-on item.");
        }

        const finalLocker = resolvedLocker || computed.lockerNumber || null;

        const totals = await persistAddonOrdersAndPayments(tx, {
          lines: computed.lines,
          walkInId: walkInId || null,
          bookingId: bookingId || null,
          memberCheckInId: memberCheckInId || null,
          memberPassId: resolvedMemberPassId,
          defaultLocker: finalLocker,
          paymentMethod: allowedMethod,
          staffUserId: user.userId,
          saleLabel:
            !walkInId && !bookingId && !memberCheckInId
              ? `POS: ${cleanCustomerName}`
              : null,
        });

        const totalPosAmount = Math.round((totals.addonFeeTotal + totals.depositTotal) * 100) / 100;
        let receiptNumber: string | null = null;
        if (totalPosAmount > 0) {
          const cleanDate = getPoolDate(new Date()).replace(/-/g, "");
          receiptNumber = await nextSequentialReceiptNumber(tx, cleanDate);
          await tx.receipt.create({
            data: {
              receiptNumber,
              walkInId: walkInId || null,
              bookingId: bookingId || null,
              memberPassId: resolvedMemberPassId,
              customerName: slipCustomerName,
              customerPhone: slipPhone,
              totalAmount: totalPosAmount,
              paidAmount: totalPosAmount,
              balanceAmount: 0,
              paymentMethod: allowedMethod,
              itemsSummary: JSON.stringify(
                computed.lines.map((l) => ({
                  label: `${l.itemName} x${l.quantity}${l.depositTotal > 0 ? " (incl. dep.)" : ""}`,
                  amount: l.feeTotal + l.depositTotal,
                }))
              ),
            },
          });
        }

        await tx.auditLog.create({
          data: {
            entityType: "PAYMENT",
            entityId: walkInId || bookingId || memberCheckInId || "STANDALONE_POS",
            action: "CREATE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Counter POS (${walkInId || bookingId || memberCheckInId ? "Session" : cleanCustomerName}) via ${allowedMethod}: Fees ₹${totals.addonFeeTotal}, Held Deposit ₹${totals.depositTotal}.`,
          },
        });

        return {
          ...totals,
          receiptNumber,
          lines: computed.lines,
          lockerNumber: finalLocker,
        };
      });

      return NextResponse.json({ success: true, ...result });
    } catch (err: any) {
      return NextResponse.json(
        { error: getSafeClientError(err, "Failed to charge add-ons.") },
        { status: 400 }
      );
    }
  }

  if (action === "RETURN_DEPOSIT" || action === "FORFEIT_DEPOSIT") {
    const orderId = String(body.orderId || "");
    const refundMethod = body.refundMethod === "UPI" ? "UPI" : "CASH";
    if (!orderId) {
      return NextResponse.json({ error: "orderId is required." }, { status: 400 });
    }

    const order = await prisma.addonOrder.findUnique({
      where: { id: orderId },
      include: { addon: { select: { id: true, trackStock: true } } },
    });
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
      await settleHeldAddonDepositsTx(tx, {
        orders: [order],
        targetStatus: action === "RETURN_DEPOSIT" ? "REFUNDED" : "FORFEITED",
        refundMethod,
        now: new Date(),
      });
      const saved = await tx.addonOrder.findUnique({ where: { id: orderId } });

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
