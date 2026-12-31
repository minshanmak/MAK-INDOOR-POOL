import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import * as sessionLib from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { GET as getMetrics } from "@/app/api/admin/metrics/route";
import { GET as getNotifications } from "@/app/api/admin/notifications/route";
import { GET as getPayments } from "@/app/api/admin/payments/route";

describe("Step 4 — Water Safety Overdue, Notifications Timing & Payments Ledger", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("shows Overdue (never Normal) on water safety metrics when today has no reading", async () => {
    const owner = await prisma.user.findFirst({ select: { id: true } });
    vi.spyOn(sessionLib, "getCurrentUser").mockResolvedValue({
      userId: owner?.id || "owner-1",
      name: "Owner",
      phone: "9800000001",
      email: "owner@mak.local",
      role: "POOL_OWNER",
      permissions: "[]",
    });

    // Pin time cleanly to a future IST date where no today water reading exists
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2099-06-15T11:00:00+05:30"));
    try {
      const res = await getMetrics();
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.metrics.maintenanceStatus.chlorine.ok).toBe(false);
      expect(data.metrics.maintenanceStatus.ph.ok).toBe(false);
      expect(data.metrics.maintenanceStatus.chlorine.text).toMatch(/Overdue/i);
      expect(data.metrics.maintenanceStatus.chlorine.text).not.toMatch(/Normal/i);
    } finally {
      vi.useRealTimers();
    }
  });

  it("only emits Daily Register Closing Pending notification after closing time", async () => {
    const owner = await prisma.user.findFirst({ select: { id: true } });
    const settings = await prisma.poolSetting.findUnique({ where: { id: "singleton_settings" } });
    const closeHour = settings?.closeHour ?? 23;

    vi.spyOn(sessionLib, "getCurrentUser").mockResolvedValue({
      userId: owner?.id || "owner-1",
      name: "Owner",
      phone: "9800000001",
      email: "owner@mak.local",
      role: "POOL_OWNER",
      permissions: "[]",
    });

    // Before closing hour -> closing reminder must NOT appear
    vi.useFakeTimers();
    try {
      const beforeCloseHour = Math.max(0, closeHour - 1);
      vi.setSystemTime(
        new Date(`2099-06-15T${String(beforeCloseHour).padStart(2, "0")}:15:00+05:30`)
      );
      const beforeRes = await getNotifications();
      expect(beforeRes.status).toBe(200);
      const beforeJson = await beforeRes.json();
      const beforeClosingAlert = (beforeJson.notifications || []).find((n: any) =>
        String(n.id).startsWith("closing-pending-")
      );
      expect(beforeClosingAlert).toBeUndefined();

      // At/after closing hour -> closing reminder MUST appear
      vi.setSystemTime(
        new Date(`2099-06-15T${String(Math.min(23, closeHour)).padStart(2, "0")}:05:00+05:30`)
      );
      const afterRes = await getNotifications();
      expect(afterRes.status).toBe(200);
      const afterJson = await afterRes.json();
      const afterClosingAlert = (afterJson.notifications || []).find((n: any) =>
        String(n.id).startsWith("closing-pending-")
      );
      expect(afterClosingAlert).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("filters out simulated TEST- transactions from GET /api/admin/payments", async () => {
    const owner = await prisma.user.findFirst({ select: { id: true } });
    vi.spyOn(sessionLib, "getCurrentUser").mockResolvedValue({
      userId: owner?.id || "owner-1",
      name: "Owner",
      phone: "9800000001",
      email: "owner@mak.local",
      role: "POOL_OWNER",
      permissions: "[]",
    });

    const res = await getPayments(new NextRequest("http://localhost:3000/api/admin/payments"));
    expect(res.status).toBe(200);
    const data = await res.json();
    const txs: any[] = data.transactions || [];
    const testLeak = txs.find((t) => /^(TEST[-_]|MOCK[-_]|SIM[-_])/i.test(String(t.ref || "")));
    expect(testLeak).toBeUndefined();
  });
});
