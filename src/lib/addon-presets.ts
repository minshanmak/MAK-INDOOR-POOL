export type AddonCategory = "RENTAL" | "SALE" | "DEPOSIT";
export type AddonStockStatus = "OUT" | "LOW" | "OK" | "UNLIMITED";

export interface AddonCatalogItemDTO {
  id: string;
  name: string;
  sku?: string | null;
  category: AddonCategory;
  unitPrice: number;
  depositAmount: number;
  trackLocker: boolean;
  trackStock: boolean;
  stockQty: number;
  lowStockThreshold: number;
  sortOrder: number;
  isActive: boolean;
}

export const POOL_ADDON_PRESETS = [
  {
    name: "Shampoo Sachet",
    sku: "SL-SHMP",
    category: "SALE" as const,
    unitPrice: 10,
    depositAmount: 0,
    trackLocker: false,
    trackStock: true,
    stockQty: 50,
    lowStockThreshold: 10,
    sortOrder: 15,
  },
  {
    name: "Air Tube Rental",
    sku: "RNT-TUBE",
    category: "RENTAL" as const,
    unitPrice: 50,
    depositAmount: 50,
    trackLocker: false,
    trackStock: true,
    stockQty: 15,
    lowStockThreshold: 3,
    sortOrder: 25,
  },
  {
    name: "Mund / Towel Rental",
    sku: "RNT-MUND",
    category: "RENTAL" as const,
    unitPrice: 40,
    depositAmount: 60,
    trackLocker: false,
    trackStock: true,
    stockQty: 20,
    lowStockThreshold: 5,
    sortOrder: 28,
  },
  {
    name: "Diving Goggles",
    sku: "RNT-DIV",
    category: "RENTAL" as const,
    unitPrice: 70,
    depositAmount: 50,
    trackLocker: false,
    trackStock: true,
    stockQty: 12,
    lowStockThreshold: 3,
    sortOrder: 32,
  },
  {
    name: "Waterproof Phone Pouch",
    sku: "SL-PCH",
    category: "SALE" as const,
    unitPrice: 120,
    depositAmount: 0,
    trackLocker: false,
    trackStock: true,
    stockQty: 15,
    lowStockThreshold: 4,
    sortOrder: 35,
  },
  {
    name: "Locker Wristband Deposit",
    sku: "DEP-BAND",
    category: "DEPOSIT" as const,
    unitPrice: 0,
    depositAmount: 100,
    trackLocker: true,
    trackStock: true,
    stockQty: 30,
    lowStockThreshold: 5,
    sortOrder: 45,
  },
];

export function getAddonStockStatus(item: {
  trackStock?: boolean | null;
  stockQty?: number | null;
  lowStockThreshold?: number | null;
}): AddonStockStatus {
  if (!item.trackStock) return "UNLIMITED";
  const qty = Number(item.stockQty ?? 0);
  const threshold = Math.max(0, Number(item.lowStockThreshold ?? 5));
  if (qty <= 0) return "OUT";
  if (qty <= threshold) return "LOW";
  return "OK";
}
