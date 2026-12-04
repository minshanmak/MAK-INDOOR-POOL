import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate } from "@/lib/timezone";

export const dynamic = "force-dynamic";

function csvCell(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsv(headers: string[], rows: unknown[][]): string {
  return [
    headers.map(csvCell).join(","),
    ...rows.map((row) => row.map(csvCell).join(",")),
  ].join("\r\n");
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasPermission(user.role, user.permissions, PERMISSIONS.SETTINGS_MANAGE)) {
    return NextResponse.json(
      { error: "Forbidden: Only authorized admins can export system backups." },
      { status: 403 }
    );
  }

  const scope = req.nextUrl.searchParams.get("scope") || "settings";
  const todayStr = getPoolDate();

  if (scope === "bookings") {
    const bookings = await prisma.booking.findMany({
      orderBy: [{ bookingDate: "desc" }, { startTime: "asc" }],
      take: 5000,
    });

    const csv = toCsv(
      [
        "BookingID",
        "Type",
        "Status",
        "Date",
        "Start",
        "End",
        "Hours",
        "Guests",
        "CustomerName",
        "Phone",
        "Place",
        "TotalAmount",
        "TotalPaid",
        "BalanceAmount",
        "PaymentStatus",
        "CheckInStatus",
        "CreatedAt",
      ],
      bookings.map((b) => [
        b.id,
        b.type,
        b.status,
        b.bookingDate,
        b.startTime,
        b.endTime,
        b.durationHours,
        b.guestCount,
        b.customerName,
        b.customerPhone,
        b.customerPlace || "",
        b.totalAmount,
        b.totalPaid,
        b.balanceAmount,
        b.paymentStatus,
        b.checkInStatus,
        b.createdAt.toISOString(),
      ])
    );

    await prisma.auditLog.create({
      data: {
        entityType: "SETTING",
        entityId: "singleton_settings",
        action: "EXPORT",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Exported bookings CSV archive (${bookings.length} records).`,
      },
    });

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="mak-bookings-${todayStr}.csv"`,
      },
    });
  }

  if (scope === "expenses") {
    const expenses = await prisma.expense.findMany({
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      take: 5000,
    });

    const csv = toCsv(
      [
        "ExpenseID",
        "Date",
        "Category",
        "Title",
        "Vendor",
        "Amount",
        "PaymentMethod",
        "PaidFromDrawer",
        "ReceiptRef",
        "Notes",
        "CreatedAt",
      ],
      expenses.map((ex) => [
        ex.id,
        ex.expenseDate,
        ex.category,
        ex.title,
        ex.vendor || "",
        ex.amount,
        ex.paymentMethod,
        ex.paidFromDrawer ? "YES" : "NO",
        ex.receiptRef || "",
        ex.notes || "",
        ex.createdAt.toISOString(),
      ])
    );

    await prisma.auditLog.create({
      data: {
        entityType: "SETTING",
        entityId: "singleton_settings",
        action: "EXPORT",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Exported operating expenses CSV archive (${expenses.length} records).`,
      },
    });

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="mak-expenses-${todayStr}.csv"`,
      },
    });
  }

  if (scope === "settings") {
    const [settings, addonCatalog, membershipPlans] = await Promise.all([
      prisma.poolSetting.findUnique({ where: { id: "singleton_settings" } }),
      prisma.addonCatalog.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] }),
      prisma.membershipPlan.findMany({ orderBy: { price: "asc" } }),
    ]);

    const payload = {
      exportedAt: new Date().toISOString(),
      exportedBy: user.email || user.userId,
      settings,
      addonCatalog,
      membershipPlans,
    };

    await prisma.auditLog.create({
      data: {
        entityType: "SETTING",
        entityId: "singleton_settings",
        action: "EXPORT",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Exported full system configuration & catalog JSON backup.`,
      },
    });

    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="mak-settings-backup-${todayStr}.json"`,
      },
    });
  }

  return NextResponse.json(
    { error: "Invalid export scope. Use settings, bookings, or expenses." },
    { status: 400 }
  );
}
