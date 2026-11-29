import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate } from "@/lib/timezone";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.PAYMENTS_VIEW)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const today = getPoolDate();
    const currentYearMonth = today.substring(0, 7);

    const [payments, bookings, refunds] = await Promise.all([
      prisma.payment.findMany({
        where: { status: "SUCCESS" },
        include: {
          booking: {
            select: {
              id: true,
              customerName: true,
              customerPhone: true,
              bookingDate: true,
              status: true,
              totalAmount: true,
              totalPaid: true,
            },
          },
          walkIn: {
            select: {
              id: true,
              customerName: true,
              customerPhone: true,
              visitorCount: true,
              createdAt: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 250,
      }),
      prisma.booking.findMany({
        select: {
          id: true,
          customerName: true,
          customerPhone: true,
          bookingDate: true,
          status: true,
          totalAmount: true,
          totalPaid: true,
          balanceAmount: true,
          isStaffCreated: true,
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      prisma.refund.findMany({
        orderBy: { createdAt: "desc" },
      }),
    ]);

    let todayCollection = 0;
    let monthlyRevenue = 0;
    let outstanding = 0;
    let refundsMtd = 0;

    for (const p of payments) {
      const pIstDate = getPoolDate(p.createdAt);
      if (pIstDate === today) {
        todayCollection += p.amount;
      }
      if (pIstDate.startsWith(currentYearMonth)) {
        monthlyRevenue += p.amount;
      }
    }

    for (const r of refunds) {
      if (r.status === "PROCESSED" || r.status === "APPROVED") {
        const rIstDate = getPoolDate(r.updatedAt);
        if (rIstDate.startsWith(currentYearMonth)) {
          refundsMtd += r.approvedAmount;
        }
      }
    }

    for (const b of bookings) {
      if (b.status === "CONFIRMED" && b.balanceAmount > 0) {
        outstanding += b.balanceAmount;
      }
    }

    // Unified payment transactions ledger (bookings + walk-ins + pending receivables)
    const transactions: any[] = [];
    const seenBookingsWithPayments = new Set<string>();

    for (const p of payments) {
      const istDate = getPoolDate(p.createdAt);
      if (p.booking) {
        seenBookingsWithPayments.add(p.booking.id);
        transactions.push({
          id: p.id,
          bookingId: p.booking.id,
          customer: p.booking.customerName,
          phone: p.booking.customerPhone,
          amount: p.amount,
          method: p.method,
          status:
            p.booking.status === "CANCELLED"
              ? "Refunded"
              : p.booking.totalPaid >= p.booking.totalAmount
              ? "Paid"
              : "Partial",
          date: istDate,
          type: "BOOKING",
          ref: p.transactionRef || p.id,
        });
      } else if (p.walkIn) {
        transactions.push({
          id: p.id,
          bookingId: `WALKIN-${p.walkIn.id.slice(0, 8).toUpperCase()}`,
          customer:
            p.walkIn.customerName || `Walk-In (${p.walkIn.visitorCount} Guests)`,
          phone: p.walkIn.customerPhone || "-",
          amount: p.amount,
          method: p.method,
          status: "Paid",
          date: istDate,
          type: "WALKIN",
          ref: p.transactionRef || p.id,
        });
      }
    }

    // Also list confirmed unpaid bookings so staff can collect pending balances
    for (const b of bookings) {
      if (!seenBookingsWithPayments.has(b.id) && b.status !== "CANCELLED") {
        transactions.push({
          id: `UNPAID-${b.id}`,
          bookingId: b.id,
          customer: b.customerName,
          phone: b.customerPhone,
          amount: b.totalAmount,
          method: b.isStaffCreated ? "COUNTER" : "ONLINE",
          status: "Pending",
          date: b.bookingDate,
          type: "BOOKING",
          ref: "-",
        });
      }
    }

    return NextResponse.json({
      metrics: {
        todayCollection: Math.round(todayCollection * 100) / 100,
        monthlyRevenue: Math.round(monthlyRevenue * 100) / 100,
        outstanding: Math.round(outstanding * 100) / 100,
        refundsMtd: Math.round(refundsMtd * 100) / 100,
      },
      transactions,
    });
  } catch (err: any) {
    console.error("Payments API error", err);
    return NextResponse.json(
      { error: "Failed to fetch payments data" },
      { status: 500 }
    );
  }
}
