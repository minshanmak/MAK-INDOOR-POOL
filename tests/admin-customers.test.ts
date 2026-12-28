import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { GET, PATCH, POST } from "@/app/api/admin/customers/route";

const mockGetCurrentUser = vi.fn();

vi.mock("@/lib/session", () => ({
  getCurrentUser: () => mockGetCurrentUser(),
}));

const TEST_PHONES = ["9800088801", "9800088802", "9800088803"];

async function cleanupCustomerTests() {
  const customers = await prisma.customer.findMany({
    where: { phone: { in: TEST_PHONES } },
    select: { id: true },
  });
  const ids = customers.map((c) => c.id);
  if (ids.length > 0) {
    await prisma.auditLog.deleteMany({
      where: { entityType: "CUSTOMER", entityId: { in: ids } },
    });
    await prisma.customer.deleteMany({ where: { id: { in: ids } } });
  }
}

describe("Admin Customers API — Place & Edit Profile", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await cleanupCustomerTests();
    const existingUser = await prisma.user.findFirst({
      select: { id: true, name: true, email: true, role: true },
    });
    mockGetCurrentUser.mockResolvedValue({
      userId: existingUser?.id || "admin-test",
      name: existingUser?.name || "Test Admin",
      email: existingUser?.email || "admin@makindoorpool.com",
      role: "POOL_OWNER",
      permissions: null,
    });
  });

  afterAll(async () => {
    await cleanupCustomerTests();
  });

  it("creates, updates by id, rejects duplicate phone conflicts, and supports creating a profile via PATCH for booking-only customers", async () => {
    const createRes = await POST(
      new NextRequest("http://localhost:3000/api/admin/customers", {
        method: "POST",
        body: JSON.stringify({
          name: "Ameen Test",
          phone: "9800088801",
          place: "Moonniyur",
          email: "ameen@example.com",
        }),
      })
    );
    expect(createRes.status).toBe(200);
    const created = await createRes.json();
    const customerId = created.customer.id as string;

    const patchRes = await PATCH(
      new NextRequest("http://localhost:3000/api/admin/customers", {
        method: "PATCH",
        body: JSON.stringify({
          id: customerId,
          name: "Ameen Updated",
          phone: "9800088801",
          place: "Salamath Nagar",
          email: "ameen.updated@example.com",
          notes: "VIP family swimmer",
        }),
      })
    );
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json();
    expect(patched.customer).toMatchObject({
      id: customerId,
      name: "Ameen Updated",
      place: "Salamath Nagar",
      email: "ameen.updated@example.com",
      notes: "VIP family swimmer",
    });

    // Create second customer and verify duplicate phone conflict on PATCH
    const secondRes = await POST(
      new NextRequest("http://localhost:3000/api/admin/customers", {
        method: "POST",
        body: JSON.stringify({
          name: "Second Customer",
          phone: "9800088802",
          place: "Ottapeedika",
        }),
      })
    );
    expect(secondRes.status).toBe(200);
    const second = await secondRes.json();

    const conflictRes = await PATCH(
      new NextRequest("http://localhost:3000/api/admin/customers", {
        method: "PATCH",
        body: JSON.stringify({
          id: second.customer.id,
          name: "Second Customer",
          phone: "9800088801",
        }),
      })
    );
    expect(conflictRes.status).toBe(409);

    // Booking-only customer (id: null) edited via PATCH creates a Customer row cleanly
    const upsertRes = await PATCH(
      new NextRequest("http://localhost:3000/api/admin/customers", {
        method: "PATCH",
        body: JSON.stringify({
          id: null,
          originalPhone: "9800088803",
          name: "Walkin Guest",
          phone: "9800088803",
          place: "Kalathingalpara",
        }),
      })
    );
    expect(upsertRes.status).toBe(200);
    const upserted = await upsertRes.json();
    expect(upserted.customer.place).toBe("Kalathingalpara");

    const listRes = await GET(
      new NextRequest("http://localhost:3000/api/admin/customers?search=Salamath")
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.customers.some((c: any) => c.id === customerId && c.place === "Salamath Nagar")).toBe(
      true
    );
  });
});
