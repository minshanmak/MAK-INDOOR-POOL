import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { normalizeIndianPhone10 } from "@/lib/phone";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_VIEW)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const search = searchParams.get("search") || "";
    const rawPage = Number(searchParams.get("page") || "1");
    const rawLimit = Number(searchParams.get("limit") || "50");
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const limit =
      Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(200, Math.floor(rawLimit)) : 50;

    const [dbCustomers, bookings] = await Promise.all([
      prisma.customer.findMany({
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          place: true,
          notes: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.booking.findMany({
        select: {
          customerName: true,
          customerPhone: true,
          customerEmail: true,
          customerPlace: true,
          bookingDate: true,
          totalAmount: true,
          totalPaid: true,
          status: true,
        },
        orderBy: { bookingDate: "desc" },
      }),
    ]);

    const customerMap = new Map<string, any>();

    for (const c of dbCustomers) {
      const key = normalizeIndianPhone10(c.phone) || c.phone;
      customerMap.set(key, {
        id: c.id,
        name: c.name,
        phone: key,
        email: c.email || null,
        place: c.place || null,
        notes: c.notes || null,
        totalBookings: 0,
        cancelledBookings: 0,
        totalSpent: 0,
        lastBooking: null as string | null,
      });
    }

    for (const b of bookings) {
      const key = normalizeIndianPhone10(b.customerPhone) || b.customerPhone || "N/A";
      if (!customerMap.has(key)) {
        customerMap.set(key, {
          id: null,
          name: b.customerName,
          phone: key,
          email: b.customerEmail || null,
          place: b.customerPlace || null,
          notes: null,
          totalBookings: 0,
          cancelledBookings: 0,
          totalSpent: 0,
          lastBooking: b.bookingDate,
        });
      }
      const existing = customerMap.get(key);
      if (!existing.place && b.customerPlace) existing.place = b.customerPlace;
      if (!existing.email && b.customerEmail) existing.email = b.customerEmail;

      if (b.status === "CANCELLED") {
        existing.cancelledBookings += 1;
      } else {
        existing.totalBookings += 1;
        existing.totalSpent += b.totalAmount;
        if (!existing.lastBooking || b.bookingDate > existing.lastBooking) {
          existing.lastBooking = b.bookingDate;
        }
      }
    }

    let customers = Array.from(customerMap.values());

    if (search.trim()) {
      const q = search.toLowerCase();
      customers = customers.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          (c.place && c.place.toLowerCase().includes(q))
      );
    }

    const total = customers.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;
    const pagedCustomers = customers.slice(start, start + limit);

    return NextResponse.json({
      customers: pagedCustomers,
      total,
      page: safePage,
      limit,
      totalPages,
    });
  } catch (err: any) {
    console.error("Customers API error", err);
    return NextResponse.json(
      { error: "Failed to fetch customers" },
      { status: 500 }
    );
  }
}

function parseAndValidateCustomerInput(body: any):
  | {
      ok: true;
      data: {
        name: string;
        phone: string;
        email: string | null;
        place: string | null;
        notes: string | null;
      };
    }
  | { ok: false; error: string } {
  const { name, phone, email, place, notes } = body || {};
  if (!name || !String(name).trim() || !phone) {
    return {
      ok: false,
      error: "Customer name and valid 10-digit phone are required.",
    };
  }
  const normPhone = normalizeIndianPhone10(phone);
  if (!normPhone) {
    return {
      ok: false,
      error: "Please enter a valid 10-digit Indian phone number.",
    };
  }
  return {
    ok: true,
    data: {
      name: String(name).trim(),
      phone: normPhone,
      email: typeof email === "string" && email.trim() ? email.trim() : null,
      place: typeof place === "string" && place.trim() ? place.trim() : null,
      notes: typeof notes === "string" && notes.trim() ? notes.trim() : null,
    },
  };
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_CREATE)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const parsed = parseAndValidateCustomerInput(await req.json());
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const { name, phone: normPhone, email, place, notes } = parsed.data;

    const existing = await prisma.customer.findFirst({
      where: {
        phone: { in: [normPhone, `+91${normPhone}`, `91${normPhone}`] },
      },
    });
    if (existing) {
      return NextResponse.json(
        { error: "A customer profile with this mobile number already exists." },
        { status: 409 }
      );
    }

    const created = await prisma.customer.create({
      data: {
        name,
        phone: normPhone,
        email,
        place,
        notes,
      },
    });

    await prisma.auditLog.create({
      data: {
        entityType: "CUSTOMER",
        entityId: created.id,
        action: "CREATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Created customer CRM profile for ${created.name} (${normPhone})`,
      },
    });

    return NextResponse.json({ success: true, customer: created });
  } catch (err: any) {
    console.error("Create customer error:", err);
    return NextResponse.json(
      { error: "Failed to create customer profile." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_EDIT)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await req.json();
    const parsed = parseAndValidateCustomerInput(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const { name, phone: normPhone, email, place, notes } = parsed.data;

    let target = null;
    if (typeof body?.id === "string" && body.id.trim()) {
      target = await prisma.customer.findUnique({ where: { id: body.id.trim() } });
      if (!target) {
        return NextResponse.json({ error: "Customer profile not found." }, { status: 404 });
      }
    } else if (typeof body?.originalPhone === "string" && body.originalPhone.trim()) {
      const origNorm = normalizeIndianPhone10(body.originalPhone) || body.originalPhone.trim();
      target = await prisma.customer.findFirst({
        where: {
          phone: { in: [origNorm, `+91${origNorm}`, `91${origNorm}`] },
        },
      });
    }

    const conflict = await prisma.customer.findFirst({
      where: {
        phone: { in: [normPhone, `+91${normPhone}`, `91${normPhone}`] },
        ...(target ? { id: { not: target.id } } : {}),
      },
    });
    if (conflict) {
      return NextResponse.json(
        { error: "Another customer profile already uses this mobile number." },
        { status: 409 }
      );
    }

    const saved = target
      ? await prisma.customer.update({
          where: { id: target.id },
          data: {
            name,
            phone: normPhone,
            email,
            place,
            notes,
          },
        })
      : await prisma.customer.create({
          data: {
            name,
            phone: normPhone,
            email,
            place,
            notes,
          },
        });

    await prisma.auditLog.create({
      data: {
        entityType: "CUSTOMER",
        entityId: saved.id,
        action: target ? "UPDATE" : "CREATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `${target ? "Updated" : "Created"} customer CRM profile for ${saved.name} (${normPhone})`,
      },
    });

    return NextResponse.json({ success: true, customer: saved });
  } catch (err: any) {
    console.error("Update customer error:", err);
    return NextResponse.json(
      { error: "Failed to update customer profile." },
      { status: 500 }
    );
  }
}
