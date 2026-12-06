import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate, getPoolDayBounds } from "@/lib/timezone";
import { formatDisplayTransactionRef, isUuidLikeRef } from "@/lib/payment-ref";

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
    const { startOfDay: todayStart, endOfDay: todayEnd } = getPoolDayBounds(today);
    const monthStart = new Date(`${currentYearMonth}-01T00:00:00+05:30`);

    const [
      todayAgg,
      monthAgg,
      outstandingAgg,
      monthRefunds,
      payments,
      bookings,
    ] = await Promise.all([
      prisma.payment.aggregate({
        where: {
          status: "SUCCESS",
          createdAt: { gte: todayStart, lte: todayEnd },
        },
        _sum: { amount: true },
      }),
      prisma.payment.aggregate({
        where: {
          status: "SUCCESS",
          createdAt: { gte: monthStart, lte: todayEnd },
        },
        _sum: { amount: true },
      }),
      prisma.booking.aggregate({
        where: {
          status: "CONFIRMED",
          balanceAmount: { gt: 0 },
        },
        _sum: { balanceAmount: true },
      }),
      prisma.refund.findMany({
        where: {
          status: { in: ["PROCESSED", "APPROVED"] },
          OR: [
            { processedAt: { gte: monthStart, lte: todayEnd } },
            { processedAt: null, updatedAt: { gte: monthStart, lte: todayEnd } },
          ],
        },
        select: { approvedAmount: true },
      }),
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
              refunds: {
                where: { status: { in: ["APPROVED", "PROCESSED"] } },
                select: { id: true, status: true, approvedAmount: true },
              },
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
          memberPass: {
            select: {
              id: true,
              customerName: true,
              customerPhone: true,
              amountPaid: true,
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
    ]);

    const todayCollection = todayAgg._sum.amount || 0;
    const monthlyRevenue = monthAgg._sum.amount || 0;
    const outstanding = outstandingAgg._sum.balanceAmount || 0;
    const refundsMtd = monthRefunds.reduce((s, r) => s + r.approvedAmount, 0);

    // Unified payment transactions ledger (bookings + walk-ins + memberships + counter POS + pending receivables)
    const transactions: any[] = [];
    const seenBookingsWithPayments = new Set<string>();

    for (const p of payments) {
      const istDate = getPoolDate(p.createdAt);
      const displayRef = formatDisplayTransactionRef(p.transactionRef, p.id);
      const refValidated = Boolean(p.transactionRef && !isUuidLikeRef(p.transactionRef));
      if (p.booking) {
        seenBookingsWithPayments.add(p.booking.id);
        const hasApprovedRefund = (p.booking.refunds || []).length > 0;
        transactions.push({
          id: p.id,
          bookingId: p.booking.id,
          customer: p.booking.customerName,
          phone: p.booking.customerPhone,
          amount: p.amount,
          method: p.method,
          status:
            p.booking.status === "CANCELLED"
              ? hasApprovedRefund
                ? "Refunded"
                : "Cancelled"
              : p.booking.totalPaid >= p.booking.totalAmount
              ? "Paid"
              : "Partial",
          date: istDate,
          type: "BOOKING",
          ref: displayRef,
          refValidated,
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
          ref: displayRef,
          refValidated,
        });
      } else if (p.memberPass) {
        transactions.push({
          id: p.id,
          bookingId: p.memberPass.id,
          customer: p.memberPass.customerName,
          phone: p.memberPass.customerPhone || "-",
          amount: p.amount,
          method: p.method,
          status: "Paid",
          date: istDate,
          type: "MEMBERSHIP",
          ref: displayRef,
          refValidated,
        });
      } else {
        const addonSummary =
          p.notes || (p.category === "POS" ? "Counter POS Sale" : "Counter Sale");
        transactions.push({
          id: p.id,
          bookingId: `POS-${p.id.slice(0, 8).toUpperCase()}`,
          customer: addonSummary,
          phone: "-",
          amount: p.amount,
          method: p.method,
          status: "Paid",
          date: istDate,
          type: "POS",
          ref: displayRef,
          refValidated,
        });
      }
    }

    // Also list confirmed unpaid bookings so staff can collect pending balances
    for (const b of bookings) {
      if (!seenBookingsWithPayments.has(b.id) && b.status === "CONFIRMED") {
        transactions.push({
          id: `UNPAID-${b.id}`,
          bookingId: b.id,
          customer: b.customerName,
          phone: b.customerPhone,
          amount: b.totalAmount,
          method: b.isStaffCreated ? "COUNTER" : "GATEWAY",
          status: "Pending",
          date: b.bookingDate,
          type: "BOOKING",
          ref: "-",
          refValidated: false,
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
