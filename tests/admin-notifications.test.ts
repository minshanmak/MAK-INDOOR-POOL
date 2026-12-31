import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { GET as getNotifications } from "@/app/api/admin/notifications/route";

const mockGetCurrentUser = vi.fn();

vi.mock("@/lib/session", () => ({
  getCurrentUser: () => mockGetCurrentUser(),
}));

async function cleanupTestAddons() {
  await prisma.addonCatalog.deleteMany({
    where: { name: { endsWith: "__NOTIF_VITEST__" } },
  });
}

describe("Admin Notifications — Counter Add-on Stock Alerts", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await cleanupTestAddons();
    mockGetCurrentUser.mockResolvedValue({
      userId: "admin-test",
      name: "Test Admin",
      email: "admin@makindoorpool.com",
      role: "POOL_OWNER",
      permissions: null,
    });
  });

  afterAll(async () => {
    await cleanupTestAddons();
  });

  it("emits URGENT alert for out-of-stock and IMPORTANT alert for low-stock active tracked add-ons, while ignoring healthy, unlimited, and inactive items", async () => {
    const outItem = await prisma.addonCatalog.create({
      data: {
        name: "Goggles Out__NOTIF_VITEST__",
        sku: "GOG-OUT",
        category: "GEAR",
        unitPrice: 120,
        trackStock: true,
        stockQty: 0,
        lowStockThreshold: 5,
        isActive: true,
      },
    });

    const lowItem = await prisma.addonCatalog.create({
      data: {
        name: "Swim Cap Low__NOTIF_VITEST__",
        sku: "CAP-LOW",
        category: "GEAR",
        unitPrice: 80,
        trackStock: true,
        stockQty: 3,
        lowStockThreshold: 5,
        isActive: true,
      },
    });

    const okItem = await prisma.addonCatalog.create({
      data: {
        name: "Water Bottle OK__NOTIF_VITEST__",
        category: "BEVERAGE",
        unitPrice: 20,
        trackStock: true,
        stockQty: 12,
        lowStockThreshold: 5,
        isActive: true,
      },
    });

    const unlimitedItem = await prisma.addonCatalog.create({
      data: {
        name: "Locker Unlimited__NOTIF_VITEST__",
        category: "LOCKER",
        unitPrice: 50,
        trackStock: false,
        stockQty: 0,
        lowStockThreshold: 5,
        isActive: true,
      },
    });

    const inactiveItem = await prisma.addonCatalog.create({
      data: {
        name: "Old Tube Inactive__NOTIF_VITEST__",
        category: "GEAR",
        unitPrice: 100,
        trackStock: true,
        stockQty: 0,
        lowStockThreshold: 5,
        isActive: false,
      },
    });

    const res = await getNotifications();
    expect(res.status).toBe(200);
    const data = await res.json();
    const list: Array<{
      id: string;
      category: string;
      priority: string;
      title: string;
      message: string;
      time: string;
      actionUrl: string;
      actionLabel: string;
    }> = data.notifications;

    const outNotif = list.find((n) => n.id === `addon-out-of-stock-${outItem.id}-0`);
    expect(outNotif).toBeDefined();
    expect(outNotif).toMatchObject({
      category: "OPERATIONS",
      priority: "URGENT",
      title: "Out of Stock: Goggles Out__NOTIF_VITEST__",
      time: "0 left",
      actionUrl: "/admin/settings?section=addons",
      actionLabel: "Restock Add-ons",
    });
    expect(outNotif?.message).toContain("SKU: GOG-OUT");

    const lowNotif = list.find((n) => n.id === `addon-low-stock-${lowItem.id}-3`);
    expect(lowNotif).toBeDefined();
    expect(lowNotif).toMatchObject({
      category: "OPERATIONS",
      priority: "IMPORTANT",
      title: "Low Stock: Swim Cap Low__NOTIF_VITEST__",
      time: "3 left",
      actionUrl: "/admin/settings?section=addons",
      actionLabel: "Manage Stock",
    });
    expect(lowNotif?.message).toContain("only 3 left");
    expect(lowNotif?.message).toContain("alert threshold: 5");

    expect(list.some((n) => n.id.includes(okItem.id))).toBe(false);
    expect(list.some((n) => n.id.includes(unlimitedItem.id))).toBe(false);
    expect(list.some((n) => n.id.includes(inactiveItem.id))).toBe(false);
  });
});
