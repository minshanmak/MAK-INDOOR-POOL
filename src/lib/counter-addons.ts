import crypto from "crypto";
import { prisma as defaultPrisma } from "@/lib/prisma";

export const DEFAULT_ADDON_CATALOG = [
  {
    name: "Swimwear Rental",
    category: "RENTAL",
    unitPrice: 80,
    depositAmount: 0,
    trackLocker: false,
  },
  {
    name: "Swim Cap",
    category: "SALE",
    unitPrice: 50,
    depositAmount: 0,
    trackLocker: false,
  },
  {
    name: "Swimming Goggles",
    category: "RENTAL",
    unitPrice: 60,
    depositAmount: 0,
    trackLocker: false,
  },
  {
    name: "Locker Key Deposit",
    category: "DEPOSIT",
    unitPrice: 0,
    depositAmount: 100,
    trackLocker: true,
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
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });
}

/**
 * Authoritatively validates requested add-ons & locker deposits against AddonCatalog.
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

  const normalizedInputs: AddonSelectionInput[] = [];
  for (const entry of rawAddons) {
    if (!entry || typeof entry !== "object") continue;
    const addonId = String((entry as any).addonId || "").trim();
    const quantity = parseInt(String((entry as any).quantity ?? 0), 10);
    if (!addonId || !Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      continue;
    }
    const lockerRaw = (entry as any).lockerNumber;
    normalizedInputs.push({
      addonId,
      quantity,
      lockerNumber: lockerRaw ? String(lockerRaw).trim().slice(0, 20) : null,
    });
  }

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
 * Persists AddonOrder records and categorized Payment rows inside an active Prisma transaction.
 */
export async function persistAddonOrdersAndPayments(
  tx: any,
  params: {
    lines: ComputedAddonLine[];
    walkInId?: string | null;
    bookingId?: string | null;
    memberCheckInId?: string | null;
    defaultLocker?: string | null;
    paymentMethod: string;
    staffUserId: string;
  }
) {
  const {
    lines,
    walkInId = null,
    bookingId = null,
    memberCheckInId = null,
    defaultLocker = null,
    paymentMethod,
    staffUserId,
  } = params;

  if (lines.length === 0) return { addonFeeTotal: 0, depositTotal: 0 };

  let addonFeeTotal = 0;
  let depositTotal = 0;

  for (const line of lines) {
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

  if (addonFeeTotal > 0) {
    await tx.payment.create({
      data: {
        walkInId,
        bookingId,
        amount: addonFeeTotal,
        method: paymentMethod,
        category: "ADDON",
        status: "SUCCESS",
        transactionRef: `ADDON-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
        recordedByUserId: staffUserId,
        notes: lines.filter((l) => l.feeTotal > 0).map((l) => `${l.itemName} x${l.quantity}`).join(", "),
      },
    });
  }

  if (depositTotal > 0) {
    await tx.payment.create({
      data: {
        walkInId,
        bookingId,
        amount: depositTotal,
        method: paymentMethod,
        category: "DEPOSIT",
        status: "SUCCESS",
        transactionRef: `DEP-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
        recordedByUserId: staffUserId,
        notes: `Refundable deposit${defaultLocker ? ` (Locker ${defaultLocker})` : ""}`,
      },
    });
  }

  return { addonFeeTotal, depositTotal };
}
