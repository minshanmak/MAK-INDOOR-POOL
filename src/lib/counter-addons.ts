import crypto from "crypto";
import { prisma as defaultPrisma } from "@/lib/prisma";
import {
  AddonCategory,
  AddonCatalogItemDTO,
  AddonStockStatus,
  getAddonStockStatus,
  POOL_ADDON_PRESETS,
} from "@/lib/addon-presets";

export {
  getAddonStockStatus,
  POOL_ADDON_PRESETS,
  type AddonCategory,
  type AddonCatalogItemDTO,
  type AddonStockStatus,
};

export const DEFAULT_ADDON_CATALOG = [
  {
    name: "Swimwear Rental",
    sku: "RNT-SWM",
    category: "RENTAL",
    unitPrice: 80,
    depositAmount: 0,
    trackLocker: false,
    trackStock: false,
    stockQty: 0,
    lowStockThreshold: 5,
    sortOrder: 10,
  },
  {
    name: "Swim Cap",
    sku: "SL-CAP",
    category: "SALE",
    unitPrice: 50,
    depositAmount: 0,
    trackLocker: false,
    trackStock: false,
    stockQty: 0,
    lowStockThreshold: 5,
    sortOrder: 20,
  },
  {
    name: "Swimming Goggles",
    sku: "RNT-GOG",
    category: "RENTAL",
    unitPrice: 60,
    depositAmount: 0,
    trackLocker: false,
    trackStock: false,
    stockQty: 0,
    lowStockThreshold: 5,
    sortOrder: 30,
  },
  {
    name: "Locker Key Deposit",
    sku: "DEP-LCK",
    category: "DEPOSIT",
    unitPrice: 0,
    depositAmount: 100,
    trackLocker: true,
    trackStock: false,
    stockQty: 0,
    lowStockThreshold: 5,
    sortOrder: 40,
  },
];

export interface AddonSelectionInput {
  addonId: string;
  quantity: number;
  lockerNumber?: string | null;
}

export interface ComputedAddonLine {
  addonId: string;
  itemName: string;
  category: string;
  quantity: number;
  unitPrice: number;
  feeTotal: number;
  depositTotal: number;
  lockerNumber: string | null;
  trackStock: boolean;
  trackLocker: boolean;
}

/**
 * Lazily seeds starter rental/locker catalog items once when catalog is empty.
 */
export async function ensureDefaultAddonCatalog(db: any = defaultPrisma) {
  const existingCount = await db.addonCatalog.count();
  if (existingCount === 0) {
    await db.addonCatalog.createMany({
      data: DEFAULT_ADDON_CATALOG,
      skipDuplicates: true,
    });
  }
  return db.addonCatalog.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { category: "asc" }, { name: "asc" }],
  });
}

/**
 * Authoritatively validates requested add-ons, stock availability, and locker deposits against AddonCatalog.
 */
export async function computeValidatedAddonLines(
  rawAddons: unknown,
  db: any = defaultPrisma
): Promise<{
  lines: ComputedAddonLine[];
  totalFee: number;
  totalDeposit: number;
  lockerNumber: string | null;
}> {
  if (!Array.isArray(rawAddons) || rawAddons.length === 0) {
    return { lines: [], totalFee: 0, totalDeposit: 0, lockerNumber: null };
  }

  // Merge duplicate addonId lines safely so stock checks sum quantities accurately
  const merged = new Map<string, AddonSelectionInput>();
  for (const entry of rawAddons) {
    if (!entry || typeof entry !== "object") continue;
    const addonId = String((entry as any).addonId || "").trim();
    const quantity = parseInt(String((entry as any).quantity ?? 0), 10);
    if (!addonId || !Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      continue;
    }
    const lockerRaw = (entry as any).lockerNumber;
    const lockerClean = lockerRaw ? String(lockerRaw).trim().slice(0, 20) : null;
    const prev = merged.get(addonId);
    if (prev) {
      prev.quantity = Math.min(50, prev.quantity + quantity);
      if (!prev.lockerNumber && lockerClean) prev.lockerNumber = lockerClean;
    } else {
      merged.set(addonId, { addonId, quantity, lockerNumber: lockerClean });
    }
  }

  const normalizedInputs = Array.from(merged.values());
  if (normalizedInputs.length === 0) {
    return { lines: [], totalFee: 0, totalDeposit: 0, lockerNumber: null };
  }

  const catalogRows = await db.addonCatalog.findMany({
    where: {
      id: { in: normalizedInputs.map((i) => i.addonId) },
      isActive: true,
    },
  });
  const byId = new Map<string, any>(catalogRows.map((r: any) => [r.id, r]));

  const lines: ComputedAddonLine[] = [];
  let totalFee = 0;
  let totalDeposit = 0;
  let lockerNumber: string | null = null;

  for (const req of normalizedInputs) {
    const item = byId.get(req.addonId);
    if (!item) {
      throw new Error("One or more selected add-on items are unavailable.");
    }
    if (item.trackStock) {
      const available = Number(item.stockQty ?? 0);
      if (available <= 0) {
        throw new Error(`'${item.name}' is currently out of stock.`);
      }
      if (available < req.quantity) {
        throw new Error(`Only ${available} unit(s) left in stock for '${item.name}'.`);
      }
    }
    const feeTotal = Math.round(item.unitPrice * req.quantity * 100) / 100;
    const depositTotal = Math.round(item.depositAmount * req.quantity * 100) / 100;
    totalFee += feeTotal;
    totalDeposit += depositTotal;
    if (req.lockerNumber && !lockerNumber) {
      lockerNumber = req.lockerNumber;
    }
    lines.push({
      addonId: item.id,
      itemName: item.name,
      category: item.category,
      quantity: req.quantity,
      unitPrice: item.unitPrice,
      feeTotal,
      depositTotal,
      lockerNumber: req.lockerNumber || null,
      trackStock: Boolean(item.trackStock),
      trackLocker: Boolean(item.trackLocker),
    });
  }

  return {
    lines,
    totalFee: Math.round(totalFee * 100) / 100,
    totalDeposit: Math.round(totalDeposit * 100) / 100,
    lockerNumber,
  };
}

/**
 * Persists AddonOrder records, decrements tracked inventory atomically,
 * and inserts categorized Payment rows inside an active Prisma transaction.
 */
export async function persistAddonOrdersAndPayments(
  tx: any,
  params: {
    lines: ComputedAddonLine[];
    walkInId?: string | null;
    bookingId?: string | null;
    memberCheckInId?: string | null;
    memberPassId?: string | null;
    defaultLocker?: string | null;
    paymentMethod: string;
    staffUserId: string;
    saleLabel?: string | null;
  }
) {
  const {
    lines,
    walkInId = null,
    bookingId = null,
    memberCheckInId = null,
    memberPassId = null,
    defaultLocker = null,
    paymentMethod,
    staffUserId,
    saleLabel = null,
  } = params;

  if (lines.length === 0) return { addonFeeTotal: 0, depositTotal: 0 };

  let addonFeeTotal = 0;
  let depositTotal = 0;

  for (const line of lines) {
    if (line.trackStock) {
      const updated = await tx.addonCatalog.updateMany({
        where: {
          id: line.addonId,
          trackStock: true,
          stockQty: { gte: line.quantity },
        },
        data: { stockQty: { decrement: line.quantity } },
      });
      if (updated.count === 0) {
        throw new Error(`Insufficient stock remaining for '${line.itemName}'.`);
      }
    }

    addonFeeTotal += line.feeTotal;
    depositTotal += line.depositTotal;
    await tx.addonOrder.create({
      data: {
        addonId: line.addonId,
        walkInId,
        bookingId,
        memberCheckInId,
        itemName: line.itemName,
        category: line.category,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        feeTotal: line.feeTotal,
        depositTotal: line.depositTotal,
        lockerNumber: line.lockerNumber || defaultLocker || null,
        depositStatus: line.depositTotal > 0 ? "HELD" : "NONE",
        paymentMethod,
        staffUserId,
      },
    });
  }

  addonFeeTotal = Math.round(addonFeeTotal * 100) / 100;
  depositTotal = Math.round(depositTotal * 100) / 100;

  const prefixLabel = saleLabel ? `[${saleLabel}] ` : "";

  if (addonFeeTotal > 0) {
    await tx.payment.create({
      data: {
        walkInId,
        bookingId,
        memberPassId,
        amount: addonFeeTotal,
        method: paymentMethod,
        category: "ADDON",
        status: "SUCCESS",
        transactionRef: `ADDON-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
        recordedByUserId: staffUserId,
        notes: `${prefixLabel}${lines.filter((l) => l.feeTotal > 0).map((l) => `${l.itemName} x${l.quantity}`).join(", ")}`,
      },
    });
  }

  if (depositTotal > 0) {
    await tx.payment.create({
      data: {
        walkInId,
        bookingId,
        memberPassId,
        amount: depositTotal,
        method: paymentMethod,
        category: "DEPOSIT",
        status: "SUCCESS",
        transactionRef: `DEP-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
        recordedByUserId: staffUserId,
        notes: `${prefixLabel}Refundable deposit${defaultLocker ? ` (Locker ${defaultLocker})` : ""}`,
      },
    });
  }

  return { addonFeeTotal, depositTotal };
}

/**
 * Settles HELD add-on deposits as REFUNDED or FORFEITED inside an active transaction,
 * restoring tracked RENTAL/DEPOSIT catalog inventory when returned intact.
 */
export async function settleHeldAddonDepositsTx(
  tx: any,
  params: {
    orders: Array<{
      id: string;
      addonId?: string | null;
      category?: string | null;
      quantity?: number | null;
      depositTotal?: number | null;
      depositStatus?: string | null;
    }>;
    targetStatus: "REFUNDED" | "FORFEITED";
    refundMethod?: "CASH" | "UPI";
    now?: Date;
  }
): Promise<number> {
  const { orders, targetStatus, refundMethod = "CASH", now = new Date() } = params;
  const held = orders.filter((o) => o.depositStatus === "HELD");
  if (held.length === 0) return 0;

  await tx.addonOrder.updateMany({
    where: { id: { in: held.map((o) => o.id) } },
    data: {
      depositStatus: targetStatus,
      refundMethod: targetStatus === "REFUNDED" ? refundMethod : null,
      returnedAt: now,
    },
  });

  if (targetStatus === "REFUNDED") {
    const returnByAddonId = new Map<string, number>();
    for (const o of held) {
      if (o.addonId && (o.category === "RENTAL" || o.category === "DEPOSIT")) {
        returnByAddonId.set(
          o.addonId,
          (returnByAddonId.get(o.addonId) || 0) + (o.quantity || 1)
        );
      }
    }
    if (returnByAddonId.size > 0) {
      const trackedAddons = await tx.addonCatalog.findMany({
        where: { id: { in: Array.from(returnByAddonId.keys()) }, trackStock: true },
        select: { id: true },
      });
      for (const item of trackedAddons) {
        const qty = returnByAddonId.get(item.id) || 0;
        if (qty > 0) {
          await tx.addonCatalog.update({
            where: { id: item.id },
            data: { stockQty: { increment: qty } },
          });
        }
      }
    }
  }

  return Math.round(held.reduce((s, o) => s + (o.depositTotal || 0), 0) * 100) / 100;
}
