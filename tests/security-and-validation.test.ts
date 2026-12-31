import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  escapeCsvCell,
  maskPhoneNumber,
  normalizeIndianPhone10,
  sanitizeIndianPhoneInput,
} from "@/lib/phone";
import { getSafeClientError } from "@/lib/api-error";
import { createSessionToken, verifySessionToken } from "@/lib/jwt";

const mockGetCurrentUser = vi.fn();

vi.mock("@/lib/session", () => ({
  getCurrentUser: () => mockGetCurrentUser(),
}));

import { GET as getSettings } from "@/app/api/admin/settings/route";
import { GET as getAddons } from "@/app/api/admin/addons/route";
import { GET as getMetrics } from "@/app/api/admin/metrics/route";
import { GET as getNotifications } from "@/app/api/admin/notifications/route";
import { GET as getCustomers } from "@/app/api/admin/customers/route";
import { POST as postStaff } from "@/app/api/admin/staff/route";
import { POST as postLogin } from "@/app/api/auth/login/route";

describe("Security & Validation Controls (Step 1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Strict Indian Phone Validation & Masking", () => {
    it("accepts 10-digit, 11-digit (0-prefixed), and 12-digit (91-prefixed) numbers only", () => {
      expect(normalizeIndianPhone10("9876543210")).toBe("9876543210");
      expect(normalizeIndianPhone10("09876543210")).toBe("9876543210");
      expect(normalizeIndianPhone10("+91 98765 43210")).toBe("9876543210");
      expect(normalizeIndianPhone10("919876543210")).toBe("9876543210");

      // Rejects non-matching lengths/prefixes instead of silently slicing(-10)
      expect(normalizeIndianPhone10("987654321")).toBeNull();
      expect(normalizeIndianPhone10("19876543210")).toBeNull();
      expect(normalizeIndianPhone10("929876543210")).toBeNull();
      expect(normalizeIndianPhone10("9198765432109")).toBeNull();
    });

    it("sanitizes interactive phone input cleanly with prefix-aware limits", () => {
      expect(sanitizeIndianPhoneInput("+91 98765-43210")).toBe("919876543210");
      expect(sanitizeIndianPhoneInput("919876543210999")).toBe("919876543210");
      expect(sanitizeIndianPhoneInput("09876543210999")).toBe("09876543210");
      expect(sanitizeIndianPhoneInput("9876543210999")).toBe("9876543210");
    });

    it("masks phone numbers while preserving confirmation digits", () => {
      expect(maskPhoneNumber("9876543210")).toBe("98****3210");
      expect(maskPhoneNumber("+91 98765 43210")).toBe("98****3210");
      expect(maskPhoneNumber("1234")).toBe("••••1234");
      expect(maskPhoneNumber("")).toBe("—");
    });
  });

  describe("CSV Formula Injection & Safe API Errors", () => {
    it("neutralizes dangerous formula prefixes in CSV cells", () => {
      expect(escapeCsvCell("=CMD('calc')")).toBe("\"'=CMD('calc')\"");
      expect(escapeCsvCell("+SUM(A1:A2)")).toBe("\"'+SUM(A1:A2)\"");
      expect(escapeCsvCell("-100+200")).toBe("\"'-100+200\"");
      expect(escapeCsvCell("@HYPERLINK")).toBe("\"'@HYPERLINK\"");
      expect(escapeCsvCell("Moonniyur")).toBe("\"Moonniyur\"");
    });

    it("strips internal Prisma, network, and multiline details from client error messages", () => {
      expect(
        getSafeClientError(
          new Error("Invalid `prisma.poolSetting.findUnique()` invocation: getaddrinfo ENOTFOUND db.neon.tech"),
          "Failed to load data."
        )
      ).toBe("Failed to load data.");

      expect(
        getSafeClientError(
          Object.assign(new Error("Unique constraint failed"), { code: "P2002" }),
          "Duplicate record."
        )
      ).toBe("Duplicate record.");

      expect(
        getSafeClientError(
          new Error("Selected slot capacity is full."),
          "Failed to reserve slot."
        )
      ).toBe("Selected slot capacity is full.");
    });
  });

  describe("JWT tokenVersion & Admin RBAC Permission Gates", () => {
    it("embeds and verifies tokenVersion inside session JWT tokens", async () => {
      const token = await createSessionToken({
        userId: "u-1",
        name: "Owner",
        phone: "9876543210",
        email: "owner@test.com",
        role: "POOL_OWNER",
        permissions: "[]",
        tokenVersion: 4,
      });
      const verified = await verifySessionToken(token);
      expect(verified?.tokenVersion).toBe(4);
    });

    it("blocks unauthorized or unpermitted staff on sensitive admin GET endpoints", async () => {
      mockGetCurrentUser.mockResolvedValue({
        userId: "staff-none",
        name: "Limited Staff",
        email: "staff@makpool.com",
        role: "STAFF",
        permissions: JSON.stringify(["NONE"]),
      });

      const settingsRes = await getSettings();
      expect(settingsRes.status).toBe(403);

      const addonsRes = await getAddons(new NextRequest("http://localhost:3000/api/admin/addons"));
      expect(addonsRes.status).toBe(403);

      const metricsRes = await getMetrics();
      expect(metricsRes.status).toBe(403);

      const notifRes = await getNotifications();
      expect(notifRes.status).toBe(403);
    });

    it("returns paginated envelope on GET /api/admin/customers", async () => {
      mockGetCurrentUser.mockResolvedValue({
        userId: "owner-1",
        name: "Owner",
        email: "owner@makpool.com",
        role: "POOL_OWNER",
        permissions: null,
      });

      const res = await getCustomers(
        new NextRequest("http://localhost:3000/api/admin/customers?page=1&limit=10")
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(Array.isArray(data.customers)).toBe(true);
      expect(typeof data.total).toBe("number");
      expect(data.page).toBe(1);
      expect(data.limit).toBe(10);
      expect(typeof data.totalPages).toBe("number");
    });

    it("enforces minimum 10-character password on staff CREATE and RESET_PASSWORD", async () => {
      mockGetCurrentUser.mockResolvedValue({
        userId: "owner-1",
        name: "Owner",
        email: "owner@makpool.com",
        role: "POOL_OWNER",
        permissions: null,
      });

      const createShort = await postStaff(
        new NextRequest("http://localhost:3000/api/admin/staff", {
          method: "POST",
          body: JSON.stringify({
            action: "CREATE",
            name: "New Staff",
            phone: "9876543211",
            password: "short9",
            role: "STAFF",
          }),
        })
      );
      expect(createShort.status).toBe(400);
      const createData = await createShort.json();
      expect(createData.error).toMatch(/at least 10/i);

      const resetShort = await postStaff(
        new NextRequest("http://localhost:3000/api/admin/staff", {
          method: "POST",
          body: JSON.stringify({
            action: "RESET_PASSWORD",
            userId: "some-id",
            password: "short9",
          }),
        })
      );
      expect(resetShort.status).toBe(400);
      const resetData = await resetShort.json();
      expect(resetData.error).toMatch(/min 10/i);
    });

    it("returns uniform 401 errors and rate-limits repeated failed logins per IP", async () => {
      const testIp = "203.0.113.77";
      let saw429 = false;

      for (let i = 0; i < 17; i++) {
        const res = await postLogin(
          new NextRequest("http://localhost:3000/api/auth/login", {
            method: "POST",
            headers: { "x-forwarded-for": testIp },
            body: JSON.stringify({
              identifier: "nonexistent-user@example.com",
              password: "wrong-password-123",
            }),
          })
        );
        const body = await res.json();
        if (res.status === 429) {
          saw429 = true;
          break;
        }
        expect(res.status).toBe(401);
        expect(body.error).toBe("Invalid credentials or account unavailable.");
      }

      expect(saw429).toBe(true);
    });
  });
});
