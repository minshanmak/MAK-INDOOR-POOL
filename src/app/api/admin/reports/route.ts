import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import {
  getPoolDayBounds,
  formatPoolDateTime,
  formatSlotTime,
} from "@/lib/timezone";
import { escapeCsvCell, isValidIsoDate } from "@/lib/phone";
import { buildReportsAnalytics, normalizePlaceName } from "@/lib/reports-analytics";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasPermission(user.role, user.permissions, PERMISSIONS.REPORTS_VIEW)) {
    return NextResponse.json(
      { error: "Forbidden: You lack report viewing permission." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(req.url);
  const startDate = searchParams.get("startDate");
  const endDate = searchParams.get("endDate");
  if (startDate && !isValidIsoDate(startDate)) {
    return NextResponse.json({ error: "Invalid startDate format." }, { status: 400 });
  }
  if (endDate && !isValidIsoDate(endDate)) {
    return NextResponse.json({ error: "Invalid endDate format." }, { status: 400 });
  }
  if (startDate && endDate && startDate > endDate) {
    return NextResponse.json(
      { error: "startDate cannot be after endDate." },
      { status: 400 }
    );
  }
  if (startDate && endDate) {
    const spanDays =
      (new Date(`${endDate}T12:00:00Z`).getTime() -
        new Date(`${startDate}T12:00:00Z`).getTime()) /
      86400000;
    if (spanDays > 366) {
      return NextResponse.json(
        { error: "Report range cannot exceed 366 days." },
        { status: 400 }
      );
    }
  }
  const placeFilterRaw = searchParams.get("place")?.trim();
  const normalizedPlaceFilter =
    placeFilterRaw && placeFilterRaw !== "ALL"
      ? normalizePlaceName(placeFilterRaw)
      : null;
  const exportFormat = searchParams.get("format");

  if (
    (exportFormat === "csv" ||
      exportFormat === "payments-csv" ||
      exportFormat === "addons-csv") &&
    !hasPermission(user.role, user.permissions, PERMISSIONS.REPORTS_EXPORT)
  ) {
    return NextResponse.json(
      { error: "Forbidden: You lack permission to export financial reports." },
      { status: 403 }
    );
  }

  const whereDate: any = {};
  if (startDate) whereDate.gte = startDate;
  if (endDate) whereDate.lte = endDate;

  const paymentDateFilter: any = {};
  if (startDate) {
    const { startOfDay } = getPoolDayBounds(startDate);
    paymentDateFilter.gte = startOfDay;
  }
  if (endDate) {
    const { endOfDay } = getPoolDayBounds(endDate);
    paymentDateFilter.lte = endOfDay;
  }

  const [
    settings,
    allBookings,
    rawAllPayments,
    allWalkIns,
    rawAllRefunds,
    expenses,
    memberCheckIns,
    memberPasses,
    rawAddonOrders,
    rawReturnedDeposits,
  ] = await Promise.all([
    prisma.poolSetting.findUnique({ where: { id: "singleton_settings" } }),
    prisma.booking.findMany({
      where: {
        ...(Object.keys(whereDate).length > 0 ? { bookingDate: whereDate } : {}),
        isTest: false,
      },
      orderBy: { bookingDate: "desc" },
    }),
    prisma.payment.findMany({
      where: {
        status: "SUCCESS",
        ...(Object.keys(paymentDateFilter).length > 0
          ? { createdAt: paymentDateFilter }
          : {}),
      },
      include: {
        booking: { select: { isTest: true } },
        walkIn: { select: { isTest: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.walkIn.findMany({
      where: {
        ...(Object.keys(paymentDateFilter).length > 0
          ? { createdAt: paymentDateFilter }
          : {}),
        isTest: false,
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.refund.findMany({
      where:
        Object.keys(paymentDateFilter).length > 0
          ? {
              OR: [
                { processedAt: paymentDateFilter },
                { processedAt: null, updatedAt: paymentDateFilter },
                { createdAt: paymentDateFilter },
              ],
            }
          : undefined,
      include: {
        booking: { select: { isTest: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.expense.findMany({
      where: Object.keys(whereDate).length > 0 ? { expenseDate: whereDate } : undefined,
      include: { recordedByUser: { select: { name: true } } },
      orderBy: { expenseDate: "desc" },
    }),
    prisma.memberCheckIn.findMany({
      where:
        Object.keys(paymentDateFilter).length > 0
          ? { checkInTime: paymentDateFilter }
          : undefined,
      orderBy: { checkInTime: "desc" },
    }),
    prisma.memberPass.findMany({
      where:
        Object.keys(paymentDateFilter).length > 0
          ? { createdAt: paymentDateFilter }
          : undefined,
      orderBy: { createdAt: "desc" },
    }),
    prisma.addonOrder.findMany({
      where:
        Object.keys(paymentDateFilter).length > 0
          ? { createdAt: paymentDateFilter }
          : undefined,
      include: {
        booking: { select: { isTest: true, customerName: true } },
        walkIn: { select: { isTest: true, customerName: true } },
        memberCheckIn: { select: { memberPassId: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.addonOrder.findMany({
      where: {
        depositStatus: "REFUNDED",
        ...(Object.keys(paymentDateFilter).length > 0
          ? { returnedAt: paymentDateFilter }
          : {}),
      },
      include: {
        booking: { select: { isTest: true } },
        walkIn: { select: { isTest: true } },
      },
    }),
  ]);

  const allPayments = rawAllPayments.filter((p) => !p.booking?.isTest && !p.walkIn?.isTest);
  const allRefunds = rawAllRefunds.filter((r) => !r.booking?.isTest);
  const allAddonOrders = rawAddonOrders.filter((a) => !a.booking?.isTest && !a.walkIn?.isTest);
  const allReturnedDeposits = rawReturnedDeposits.filter(
    (d) => !d.booking?.isTest && !d.walkIn?.isTest
  );

  // Keep full-facility place list available for the Town dropdown even when drilling down
  const unfilteredAnalytics = buildReportsAnalytics({
    bookings: allBookings,
    payments: allPayments,
    walkIns: allWalkIns,
    refunds: allRefunds,
    expenses,
    memberCheckIns,
    memberPasses,
    addonOrders: allAddonOrders,
    returnedDeposits: allReturnedDeposits,
    settings: {
      openHour: settings?.openHour ?? 9,
      publicEndHour: settings?.publicEndHour ?? 16,
      closeHour: settings?.closeHour ?? 23,
      maxCapacity: settings?.maxCapacity ?? 25,
    },
    startDate,
    endDate,
  });

  // Apply optional Place filter across bookings/payments/refunds when drilling into a town
  const bookings = normalizedPlaceFilter
    ? allBookings.filter(
        (b) => normalizePlaceName(b.customerPlace) === normalizedPlaceFilter
      )
    : allBookings;

  const filteredBookingIds = new Set(bookings.map((b) => b.id));
  const payments = normalizedPlaceFilter
    ? allPayments.filter((p) => p.bookingId && filteredBookingIds.has(p.bookingId))
    : allPayments;
  const refunds = normalizedPlaceFilter
    ? allRefunds.filter((r) => filteredBookingIds.has(r.bookingId))
    : allRefunds;
  const walkIns = normalizedPlaceFilter ? [] : allWalkIns;
  const addonOrders = normalizedPlaceFilter
    ? allAddonOrders.filter((a) => a.bookingId && filteredBookingIds.has(a.bookingId))
    : allAddonOrders;
  const returnedDeposits = normalizedPlaceFilter
    ? allReturnedDeposits.filter((d) => d.bookingId && filteredBookingIds.has(d.bookingId))
    : allReturnedDeposits;

  if (exportFormat === "csv") {
    const headers =
      "Booking ID,Date,Start Time,End Time,Duration (Hrs),Type,Status,Guests,Total (INR),Paid (INR),Balance (INR),Payment Status,Customer Name,Phone,Place\n";
    const rows = bookings
      .map((b) =>
        [
          b.id,
          b.bookingDate,
          formatSlotTime(b.startTime),
          formatSlotTime(b.endTime),
          b.durationHours,
          b.type,
          b.status,
          b.guestCount,
          b.totalAmount,
          b.totalPaid,
          b.balanceAmount,
          b.paymentStatus,
          b.customerName,
          b.customerPhone,
          b.customerPlace || "Unspecified",
        ]
          .map(escapeCsvCell)
          .join(",")
      )
      .join("\n");

    return new NextResponse(headers + rows, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="mak-pool-bookings-report-${Date.now()}.csv"`,
      },
    });
  }

  if (exportFormat === "payments-csv") {
    const headers =
      "Payment ID,Booking/WalkIn ID,Timestamp (IST),Method,Category,Amount (INR),Status,Reference\n";
    const rows = payments
      .map((p) =>
        [
          p.id,
          p.bookingId || p.walkInId || p.memberPassId || "N/A",
          formatPoolDateTime(p.createdAt),
          p.method,
          p.category,
          p.amount,
          p.status,
          p.transactionRef || "",
        ]
          .map(escapeCsvCell)
          .join(",")
      )
      .join("\n");

    return new NextResponse(headers + rows, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="mak-payments-ledger-${Date.now()}.csv"`,
      },
    });
  }

  if (exportFormat === "addons-csv") {
    const headers =
      "Order ID,Timestamp (IST),Item Name,Category,Qty,Unit Price (INR),Fee Total (INR),Deposit Total (INR),Deposit Status,Refund Method,Payment Method,Locker,Session\n";
    const rows = addonOrders
      .map((a) =>
        [
          a.id,
          formatPoolDateTime(a.createdAt),
          a.itemName,
          a.category,
          a.quantity,
          a.unitPrice,
          a.feeTotal,
          a.depositTotal,
          a.depositStatus,
          a.refundMethod || "",
          a.paymentMethod,
          a.lockerNumber || "",
          a.bookingId ||
            (a.walkInId ? `Walk-in ${a.walkIn?.customerName || a.walkInId.slice(0, 8)}` : "") ||
            (a.memberCheckIn?.memberPassId ? `Member ${a.memberCheckIn.memberPassId}` : "Counter POS"),
        ]
          .map(escapeCsvCell)
          .join(",")
      )
      .join("\n");

    return new NextResponse(headers + rows, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="mak-pos-sales-report-${Date.now()}.csv"`,
      },
    });
  }

  const analytics = normalizedPlaceFilter
    ? buildReportsAnalytics({
        bookings,
        payments,
        walkIns,
        refunds,
        expenses: [],
        memberCheckIns: [],
        memberPasses: memberPasses.filter(
          (m) => normalizePlaceName(m.customerPlace) === normalizedPlaceFilter
        ),
        addonOrders,
        returnedDeposits,
        settings: {
          openHour: settings?.openHour ?? 9,
          publicEndHour: settings?.publicEndHour ?? 16,
          closeHour: settings?.closeHour ?? 23,
          maxCapacity: settings?.maxCapacity ?? 25,
        },
        startDate,
        endDate,
      })
    : unfilteredAnalytics;

  return NextResponse.json({
    ...analytics,
    availablePlaces: unfilteredAnalytics.placeDistribution.map((p) => p.place),
    activePlaceFilter: normalizedPlaceFilter,
    bookings,
    payments: payments.slice(0, 150),
    walkIns: walkIns.slice(0, 150),
    refunds,
    expenses: expenses.slice(0, 150),
    addonOrders: addonOrders.slice(0, 150),
  });
}
