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

    const [dbCustomers, bookings] = await Promise.all([
      prisma.customer.findMany({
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

    return NextResponse.json({ customers });
  } catch (err: any) {
    console.error("Customers API error", err);
    return NextResponse.json(
      { error: "Failed to fetch customers" },
      { status: 500 }
    );
  }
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
    const { name, phone, email, place, notes } = await req.json();
    if (!name || !String(name).trim() || !phone) {
      return NextResponse.json(
        { error: "Customer name and valid 10-digit phone are required." },
        { status: 400 }
      );
    }

    const normPhone = normalizeIndianPhone10(phone);
    if (!normPhone) {
      return NextResponse.json(
        { error: "Please enter a valid 10-digit Indian phone number." },
        { status: 400 }
      );
    }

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
        name: String(name).trim(),
        phone: normPhone,
        email: typeof email === "string" && email.trim() ? email.trim() : null,
        place: typeof place === "string" && place.trim() ? place.trim() : null,
        notes: typeof notes === "string" && notes.trim() ? notes.trim() : null,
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
      { error: err.message || "Failed to create customer profile." },
      { status: 500 }
    );
  }
}
