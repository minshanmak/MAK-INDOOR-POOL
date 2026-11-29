import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import {
  getPoolDayBounds,
  getPoolDate,
  formatPoolDate,
  formatPoolDateTime,
  formatSlotTime,
} from "@/lib/timezone";
import { escapeCsvCell } from "@/lib/phone";

export const dynamic = "force-dynamic";

function getIstWeekdayIndex(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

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
  const exportFormat = searchParams.get("format");

  if (
    (exportFormat === "csv" || exportFormat === "payments-csv") &&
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

  const [bookings, payments, walkIns, refunds] = await Promise.all([
    prisma.booking.findMany({
      where: Object.keys(whereDate).length > 0 ? { bookingDate: whereDate } : undefined,
      orderBy: { bookingDate: "desc" },
    }),
    prisma.payment.findMany({
      where: {
        status: "SUCCESS",
        ...(Object.keys(paymentDateFilter).length > 0
          ? { createdAt: paymentDateFilter }
          : {}),
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.walkIn.findMany({
      where:
        Object.keys(paymentDateFilter).length > 0
          ? { createdAt: paymentDateFilter }
          : undefined,
      orderBy: { createdAt: "desc" },
    }),
    prisma.refund.findMany({
      where:
        Object.keys(paymentDateFilter).length > 0
          ? { createdAt: paymentDateFilter }
          : undefined,
      orderBy: { createdAt: "desc" },
    }),
  ]);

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
      "Payment ID,Booking/WalkIn ID,Timestamp (IST),Method,Amount (INR),Status,Reference\n";
    const rows = payments
      .map((p) =>
        [
          p.id,
          p.bookingId || p.walkInId || "N/A",
          formatPoolDateTime(p.createdAt),
          p.method,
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

  // Exclude cancelled bookings from swimmer attendance & realized session stats
  const activeBookings = bookings.filter((b) => b.status !== "CANCELLED");

  const totalRevenue = payments.reduce((s, p) => s + p.amount, 0);
  const cashRevenue = payments
    .filter((p) => p.method === "CASH")
    .reduce((s, p) => s + p.amount, 0);
  const upiRevenue = payments
    .filter((p) => p.method === "UPI")
    .reduce((s, p) => s + p.amount, 0);
  const gatewayRevenue = payments
    .filter((p) => p.method === "GATEWAY")
    .reduce((s, p) => s + p.amount, 0);

  const publicBookings = activeBookings.filter((b) => b.type === "PUBLIC");
  const familyBookings = activeBookings.filter((b) => b.type === "FAMILY");

  const publicSwimmers = publicBookings.reduce((s, b) => s + b.guestCount, 0);
  const familySwimmers = familyBookings.reduce((s, b) => s + b.guestCount, 0);
  const walkInSwimmers = walkIns.reduce((s, w) => s + w.visitorCount, 0);
  const totalSwimmers = publicSwimmers + familySwimmers + walkInSwimmers;

  const publicRevenue = publicBookings.reduce((s, b) => s + b.totalPaid, 0);
  const familyRevenue = familyBookings.reduce((s, b) => s + b.totalPaid, 0);
  const walkInRevenue = walkIns.reduce((s, w) => s + w.collectedAmount, 0);

  const outstandingBalanceTotal = activeBookings
    .filter((b) => b.status === "CONFIRMED")
    .reduce((s, b) => s + b.balanceAmount, 0);

  const refundsApprovedTotal = refunds
    .filter((r) => r.status === "APPROVED" || r.status === "PROCESSED")
    .reduce((s, r) => s + r.approvedAmount, 0);

  const netRevenue = Math.max(0, totalRevenue - refundsApprovedTotal);

  const totalBookedGross = activeBookings.reduce((s, b) => s + b.totalAmount, 0);
  const totalCollectedFromBookings = activeBookings.reduce((s, b) => s + b.totalPaid, 0);
  const collectionEfficiency =
    totalBookedGross > 0
      ? Math.min(
          100,
          Math.round((totalCollectedFromBookings / totalBookedGross) * 100)
        )
      : 100;

  const avgBookingValue =
    activeBookings.length > 0 ? Math.round(netRevenue / activeBookings.length) : 0;
  const avgSwimmerValue =
    totalSwimmers > 0 ? Math.round(netRevenue / totalSwimmers) : 0;

  const dateMap: Record<
    string,
    {
      date: string;
      label: string;
      dayName: string;
      revenue: number;
      onlineRevenue: number;
      cashRevenue: number;
      upiRevenue: number;
      bookingsCount: number;
      swimmersCount: number;
      familyCount: number;
      publicCount: number;
    }
  > = {};

  const dayNamesShort = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  if (startDate && endDate) {
    const cur = new Date(`${startDate}T00:00:00+05:30`);
    const end = new Date(`${endDate}T00:00:00+05:30`);
    while (cur <= end) {
      const dStr = getPoolDate(cur);
      dateMap[dStr] = {
        date: dStr,
        label: formatPoolDate(cur),
        dayName: dayNamesShort[getIstWeekdayIndex(dStr)],
        revenue: 0,
        onlineRevenue: 0,
        cashRevenue: 0,
        upiRevenue: 0,
        bookingsCount: 0,
        swimmersCount: 0,
        familyCount: 0,
        publicCount: 0,
      };
      cur.setDate(cur.getDate() + 1);
    }
  }

  for (const p of payments) {
    const dStr = getPoolDate(p.createdAt);
    if (!dateMap[dStr]) {
      dateMap[dStr] = {
        date: dStr,
        label: formatPoolDate(p.createdAt),
        dayName: dayNamesShort[getIstWeekdayIndex(dStr)],
        revenue: 0,
        onlineRevenue: 0,
        cashRevenue: 0,
        upiRevenue: 0,
        bookingsCount: 0,
        swimmersCount: 0,
        familyCount: 0,
        publicCount: 0,
      };
    }
    dateMap[dStr].revenue += p.amount;
    if (p.method === "GATEWAY") dateMap[dStr].onlineRevenue += p.amount;
    if (p.method === "CASH") dateMap[dStr].cashRevenue += p.amount;
    if (p.method === "UPI") dateMap[dStr].upiRevenue += p.amount;
  }

  for (const b of activeBookings) {
    const dStr = b.bookingDate;
    if (!dateMap[dStr]) {
      dateMap[dStr] = {
        date: dStr,
        label: formatPoolDate(`${dStr}T12:00:00+05:30`),
        dayName: dayNamesShort[getIstWeekdayIndex(dStr)],
        revenue: 0,
        onlineRevenue: 0,
        cashRevenue: 0,
        upiRevenue: 0,
        bookingsCount: 0,
        swimmersCount: 0,
        familyCount: 0,
        publicCount: 0,
      };
    }
    dateMap[dStr].bookingsCount += 1;
    dateMap[dStr].swimmersCount += b.guestCount;
    if (b.type === "FAMILY") dateMap[dStr].familyCount += 1;
    if (b.type === "PUBLIC") dateMap[dStr].publicCount += 1;
  }

  for (const w of walkIns) {
    const dStr = getPoolDate(w.createdAt);
    if (dateMap[dStr]) {
      dateMap[dStr].swimmersCount += w.visitorCount;
    }
  }

  const dailyTrends = Object.values(dateMap).sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  const maxDayRevenue = Math.max(1, ...dailyTrends.map((d) => d.revenue));

  const slotHours = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];
  const hourlyDistribution = slotHours.map((h) => {
    const slot = `${String(h).padStart(2, "0")}:00`;
    const label = formatSlotTime(slot);

    const slotBookings = activeBookings.filter((b) => b.startTime === slot);
    const bookingsCount = slotBookings.length;
    const swimmers = slotBookings.reduce((s, b) => s + b.guestCount, 0);
    const revenue = slotBookings.reduce((s, b) => s + b.totalPaid, 0);
    const familyCount = slotBookings.filter((b) => b.type === "FAMILY").length;
    const publicCount = slotBookings.filter((b) => b.type === "PUBLIC").length;

    let period = "Morning (9 AM – 12 PM)";
    if (h >= 12 && h < 16) period = "Afternoon (12 PM – 4 PM)";
    if (h >= 16) period = "Evening Exclusive (4 PM – 11 PM)";

    return {
      slot,
      label,
      period,
      bookingsCount,
      swimmers,
      revenue,
      familyCount,
      publicCount,
    };
  });

  const maxSlotSwimmers = Math.max(
    1,
    ...hourlyDistribution.map((s) => s.swimmers)
  );

  const dayNamesFull = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  const dayOfWeekTrends = dayNamesFull.map((name, idx) => {
    const matchingDays = dailyTrends.filter(
      (d) => getIstWeekdayIndex(d.date) === idx
    );

    const dayBookings = matchingDays.reduce((s, d) => s + d.bookingsCount, 0);
    const daySwimmers = matchingDays.reduce((s, d) => s + d.swimmersCount, 0);
    const dayRevenue = matchingDays.reduce((s, d) => s + d.revenue, 0);

    return {
      dayIndex: idx,
      dayName: name,
      shortName: name.slice(0, 3),
      bookingsCount: dayBookings,
      swimmersCount: daySwimmers,
      revenue: dayRevenue,
      isWeekend: idx === 0 || idx === 6,
    };
  });

  const maxDayOfWeekRevenue = Math.max(
    1,
    ...dayOfWeekTrends.map((d) => d.revenue)
  );

  const sessionMix = {
    family: {
      count: familyBookings.length,
      swimmers: familySwimmers,
      revenue: familyRevenue,
      percentage:
        totalSwimmers > 0 ? Math.round((familySwimmers / totalSwimmers) * 100) : 0,
    },
    public: {
      count: publicBookings.length,
      swimmers: publicSwimmers,
      revenue: publicRevenue,
      percentage:
        totalSwimmers > 0 ? Math.round((publicSwimmers / totalSwimmers) * 100) : 0,
    },
    walkIn: {
      count: walkIns.length,
      swimmers: walkInSwimmers,
      revenue: walkInRevenue,
      percentage:
        totalSwimmers > 0 ? Math.round((walkInSwimmers / totalSwimmers) * 100) : 0,
    },
  };

  const paymentMethods = {
    gateway: {
      amount: gatewayRevenue,
      count: payments.filter((p) => p.method === "GATEWAY").length,
      percentage: Math.round((gatewayRevenue / Math.max(1, totalRevenue)) * 100),
    },
    upi: {
      amount: upiRevenue,
      count: payments.filter((p) => p.method === "UPI").length,
      percentage: Math.round((upiRevenue / Math.max(1, totalRevenue)) * 100),
    },
    cash: {
      amount: cashRevenue,
      count: payments.filter((p) => p.method === "CASH").length,
      percentage: Math.round((cashRevenue / Math.max(1, totalRevenue)) * 100),
    },
  };

  const totalBookingsCount = bookings.length || 1;
  const statusBreakdown = {
    confirmed: bookings.filter((b) => b.status === "CONFIRMED").length,
    completed: bookings.filter((b) => b.status === "COMPLETED").length,
    cancelled: bookings.filter((b) => b.status === "CANCELLED").length,
    noShow: bookings.filter((b) => b.status === "NO_SHOW").length,
    cancellationRate: Math.round(
      (bookings.filter((b) => b.status === "CANCELLED").length /
        totalBookingsCount) *
        100
    ),
  };

  const placeMap: Record<
    string,
    {
      place: string;
      bookingsCount: number;
      swimmersCount: number;
      revenue: number;
      familyCount: number;
      publicCount: number;
    }
  > = {};

  for (const b of activeBookings) {
    const rawPlace = (b as any).customerPlace?.trim();
    const placeKey = rawPlace
      ? rawPlace.charAt(0).toUpperCase() + rawPlace.slice(1).toLowerCase()
      : "Unspecified";

    if (!placeMap[placeKey]) {
      placeMap[placeKey] = {
        place: placeKey,
        bookingsCount: 0,
        swimmersCount: 0,
        revenue: 0,
        familyCount: 0,
        publicCount: 0,
      };
    }

    placeMap[placeKey].bookingsCount += 1;
    placeMap[placeKey].swimmersCount += b.guestCount;
    placeMap[placeKey].revenue += b.totalPaid;
    if (b.type === "FAMILY") {
      placeMap[placeKey].familyCount += 1;
    } else {
      placeMap[placeKey].publicCount += 1;
    }
  }

  const placeDistribution = Object.values(placeMap)
    .sort((a, b) => b.bookingsCount - a.bookingsCount)
    .map((p) => ({
      ...p,
      percentage:
        activeBookings.length > 0
          ? Math.round((p.bookingsCount / activeBookings.length) * 100)
          : 0,
      avgBookingValue:
        p.bookingsCount > 0 ? Math.round(p.revenue / p.bookingsCount) : 0,
    }));

  const maxPlaceBookings = Math.max(
    1,
    ...placeDistribution.map((p) => p.bookingsCount)
  );
  const topPlace = placeDistribution.length > 0 ? placeDistribution[0] : null;
  const uniquePlacesCount = Object.keys(placeMap).filter(
    (k) => k !== "Unspecified"
  ).length;

  return NextResponse.json({
    summary: {
      totalRevenue,
      cashRevenue,
      upiRevenue,
      gatewayRevenue,
      publicBookingsCount: publicBookings.length,
      familyBookingsCount: familyBookings.length,
      totalSwimmers,
      publicSwimmers,
      familySwimmers,
      walkInSwimmers,
      outstandingBalanceTotal,
      refundsCount: refunds.length,
      refundsApprovedTotal,
      netRevenue,
      collectionEfficiency,
      avgBookingValue,
      avgSwimmerValue,
      walkInsCount: walkIns.length,
      topPlace,
      uniquePlacesCount,
    },
    dailyTrends,
    maxDayRevenue,
    hourlyDistribution,
    maxSlotSwimmers,
    dayOfWeekTrends,
    maxDayOfWeekRevenue,
    sessionMix,
    paymentMethods,
    statusBreakdown,
    placeDistribution,
    maxPlaceBookings,
    topPlace,
    uniquePlacesCount,
    bookings,
    payments: payments.slice(0, 50),
    walkIns: walkIns.slice(0, 50),
    refunds,
  });
}
