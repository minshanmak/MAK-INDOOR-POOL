import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { POOL_SETTING_CORE_SELECT, prisma } from "@/lib/prisma";
import {
  getPoolDate,
  getPoolTime,
  getPoolHour,
  getPoolDayBounds,
  formatPoolDate,
  formatSlotTime,
} from "@/lib/timezone";
import { calculateDailyExpectedFigures } from "@/lib/closing-metrics";
import {
  closeStalePreviousDayWalkIns,
  getWalkInOverstayDetails,
  getWalkInRemainingMinutes,
} from "@/lib/walkins";
import {
  calculatePublicOverstay,
  calculatePrivateOverstay,
  resolvePricingConfig,
} from "@/lib/pricing";
import { maybeSweepExpiredConfirmedBookings } from "@/lib/booking-sweep";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const canViewMetrics =
    hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_VIEW) ||
    hasPermission(user.role, user.permissions, PERMISSIONS.WALKIN_MANAGE) ||
    hasPermission(user.role, user.permissions, PERMISSIONS.REPORTS_VIEW) ||
    hasPermission(user.role, user.permissions, PERMISSIONS.MAINTENANCE_VIEW);
  if (!canViewMetrics) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const canViewFinance =
    hasPermission(user.role, user.permissions, PERMISSIONS.PAYMENTS_VIEW) ||
    hasPermission(user.role, user.permissions, PERMISSIONS.REPORTS_VIEW);

  const now = new Date();
  await maybeSweepExpiredConfirmedBookings(now);
  const todayStr = getPoolDate(now);
  const currentTimeStr = getPoolTime(now);
  const currentHour = getPoolHour(now);
  const { startOfDay: todayStart, endOfDay: todayEnd } = getPoolDayBounds(todayStr);

  // 1. Settings & Dynamic Operating Hours
  const settings = await prisma.poolSetting.findUnique({
    where: { id: "singleton_settings" },
    select: POOL_SETTING_CORE_SELECT,
  });
  const openHour = settings?.openHour ?? 9;
  const closeHour = settings?.closeHour ?? 23;
  const publicEndHour = settings?.publicEndHour ?? 16;
  const maxCapacity = settings?.maxCapacity ?? 25;
  const holdTtlMinutes = settings?.holdTtlMinutes ?? 15;
  const familyIncludedGuests = settings?.familyBaseGuests ?? 12;
  const familyExtraRate = settings?.familyExtraRate ?? 100;
  const bufferMinutes = 15;

  const formatHour12 = (h: number) => {
    const period = h >= 12 ? "PM" : "AM";
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    return `${hour12}:00 ${period}`;
  };

  const operatingHours = {
    openHour,
    closeHour,
    publicEndHour,
    hoursLabel: `${formatHour12(openHour)} – ${formatHour12(closeHour)}`,
    publicHoursLabel: `${formatHour12(openHour)} – ${formatHour12(publicEndHour)}`,
    familyHoursLabel: `${formatHour12(publicEndHour)} – ${formatHour12(closeHour)}`,
  };

  let currentMode: "PUBLIC" | "PRIVATE" | "CLOSED" = "CLOSED";
  let modeChangeInfo = `Opens at ${formatHour12(openHour)}`;

  if (currentHour >= openHour && currentHour < publicEndHour) {
    currentMode = "PUBLIC";
    modeChangeInfo = `Private sessions begin at ${formatHour12(publicEndHour)}`;
  } else if (currentHour >= publicEndHour && currentHour < closeHour) {
    currentMode = "PRIVATE";
    modeChangeInfo = `Pool closes at ${formatHour12(closeHour)}`;
  } else {
    currentMode = "CLOSED";
    modeChangeInfo =
      currentHour >= closeHour
        ? `Opens tomorrow at ${formatHour12(openHour)}`
        : `Opens at ${formatHour12(openHour)}`;
  }

  const preTurnoverStart = `${String(Math.max(0, publicEndHour - 1)).padStart(2, "0")}:45`;
  const publicEndStr = `${String(publicEndHour).padStart(2, "0")}:00`;
  let turnoverWarning = {
    active:
      currentMode === "PUBLIC" &&
      currentTimeStr >= preTurnoverStart &&
      currentTimeStr < publicEndStr,
    message: `Public swimming ends at ${formatHour12(publicEndHour)}. Please clear the pool now for 15-minute filtration & sanitization turnover.`,
  };

  // 2. Yesterday's Bounds (strictly in IST)
  const todayMiddayObj = new Date(`${todayStr}T12:00:00+05:30`);
  const yesterdayStr = getPoolDate(new Date(todayMiddayObj.getTime() - 86400000));
  const { startOfDay: yesterdayStart, endOfDay: yesterdayEnd } =
    getPoolDayBounds(yesterdayStr);

  // 3. Month Bounds & Previous Month Bounds (strictly in IST)
  const [yearStr, monthStr] = todayStr.split("-");
  const monthStart = new Date(`${yearStr}-${monthStr}-01T00:00:00+05:30`);
  const prevMonthDate = new Date(monthStart.getTime() - 86400000);
  const [prevYear, prevMonth] = getPoolDate(prevMonthDate).split("-");
  const prevMonthStart = new Date(`${prevYear}-${prevMonth}-01T00:00:00+05:30`);
  const prevMonthEnd = new Date(monthStart.getTime() - 1);

  // 4. Today's Active Bookings & Holds (exclude cancelled and test records)
  const [allTodayBookings, todayActiveHolds] = await Promise.all([
    prisma.booking.findMany({
      where: { bookingDate: todayStr, isTest: false },
      include: {
        addonOrders: true,
        payments: {
          where: { status: "SUCCESS" },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
      orderBy: { startTime: "asc" },
    }),
    prisma.slotHold.findMany({
      where: { date: todayStr, status: "ACTIVE", expiresAt: { gt: now } },
    }),
  ]);
  const todayBookings = allTodayBookings.filter(
    (b) => b.status !== "CANCELLED" && b.status !== "NO_SHOW"
  );

  // Detect any live Private Family session (including daytime private slots between openHour and publicEndHour)
  const activePrivateBooking = todayBookings.find(
    (b) =>
      b.type === "FAMILY" &&
      b.status === "CONFIRMED" &&
      b.checkInStatus !== "CHECKED_OUT" &&
      (b.checkInStatus === "CHECKED_IN" ||
        (currentTimeStr >= b.startTime && currentTimeStr < b.endTime))
  );

  if (activePrivateBooking) {
    currentMode = "PRIVATE";
    modeChangeInfo =
      currentHour < publicEndHour
        ? `Exclusive daytime family session active until ${formatSlotTime(activePrivateBooking.endTime)}`
        : `Exclusive family session active until ${formatSlotTime(activePrivateBooking.endTime)}`;
    turnoverWarning = {
      ...turnoverWarning,
      active: false,
    };
  }

  const yesterdayBookingsCount = await prisma.booking.count({
    where: { bookingDate: yesterdayStr, status: { not: "CANCELLED" }, isTest: false },
  });
  const bookingsDiff = todayBookings.length - yesterdayBookingsCount;
  const bookingsTrendText =
    bookingsDiff > 0
      ? `↑ +${bookingsDiff} vs yesterday`
      : bookingsDiff < 0
      ? `↓ ${bookingsDiff} vs yesterday`
      : `Same as yesterday`;

  // 5. Today's Net Collections & Comparison (matches daily closing drawer expectations)
  const [todayExpected, yesterdayExpected] = await Promise.all([
    calculateDailyExpectedFigures(todayStr),
    calculateDailyExpectedFigures(yesterdayStr),
  ]);

  const todayCollections = {
    cash: todayExpected.expectedCash,
    upi: todayExpected.expectedUpi,
    gateway: todayExpected.expectedGateway,
    total: todayExpected.totalExpected,
    netCash: todayExpected.expectedCash,
    netUpi: todayExpected.expectedUpi,
    grossCash: todayExpected.grossCash,
    grossUpi: todayExpected.grossUpi,
    cashRefunds: Math.round((todayExpected.cashRefunds + todayExpected.cashExpenses) * 100) / 100,
    upiRefunds: Math.round((todayExpected.upiRefunds + todayExpected.upiExpenses) * 100) / 100,
    cashDepositRefunds: todayExpected.cashDepositRefunds,
    upiDepositRefunds: todayExpected.upiDepositRefunds,
    cashExpenses: todayExpected.cashExpenses,
    upiExpenses: todayExpected.upiExpenses,
  };

  const yesterdayTotal = yesterdayExpected.totalExpected;
  let collectionsTrendText = "No previous collections";
  if (yesterdayTotal > 0) {
    const pct = Math.round(
      ((todayCollections.total - yesterdayTotal) / yesterdayTotal) * 100
    );
    collectionsTrendText = `${pct >= 0 ? "↑ +" : "↓ "}${pct}% vs yesterday`;
  } else if (todayCollections.total > 0) {
    collectionsTrendText = `↑ +100% vs yesterday`;
  }

  // 6. Monthly Revenue & 14-day Trend Payments
  const fourteenDaysAgoStr = getPoolDate(
    new Date(todayMiddayObj.getTime() - 13 * 86400000)
  );
  const { startOfDay: fourteenDaysStart } = getPoolDayBounds(fourteenDaysAgoStr);

  const [rawMonthlyPayments, rawTrendPayments, rawPrevMonthlyPayments] = await Promise.all([
    prisma.payment.findMany({
      where: {
        createdAt: { gte: monthStart },
        status: "SUCCESS",
      },
      include: { booking: true, walkIn: true },
    }),
    prisma.payment.findMany({
      where: {
        createdAt: { gte: fourteenDaysStart, lte: todayEnd },
        status: "SUCCESS",
      },
      include: { booking: true, walkIn: true },
    }),
    prisma.payment.findMany({
      where: {
        createdAt: { gte: prevMonthStart, lte: prevMonthEnd },
        status: "SUCCESS",
      },
      include: {
        booking: { select: { isTest: true } },
        walkIn: { select: { isTest: true } },
      },
    }),
  ]);

  const monthlyPayments = rawMonthlyPayments.filter((p) => !p.booking?.isTest && !p.walkIn?.isTest);
  const trendPayments = rawTrendPayments.filter((p) => !p.booking?.isTest && !p.walkIn?.isTest);
  const prevMonthlyPayments = rawPrevMonthlyPayments.filter((p) => !p.booking?.isTest && !p.walkIn?.isTest);

  const monthlyRevenue = monthlyPayments.reduce((s, p) => s + p.amount, 0);
  const prevMonthlyRevenue = prevMonthlyPayments.reduce((s, p) => s + p.amount, 0);
  let monthlyTrendText = "No previous revenue";
  if (prevMonthlyRevenue > 0) {
    const pct = Math.round(
      ((monthlyRevenue - prevMonthlyRevenue) / prevMonthlyRevenue) * 100
    );
    monthlyTrendText = `${pct >= 0 ? "↑ +" : "↓ "}${pct}% vs last month`;
  } else if (monthlyRevenue > 0) {
    monthlyTrendText = `↑ +100% vs last month`;
  }

  // 7. Outstanding Balances — split Upcoming vs Overdue / No-Show
  const openBalanceBookings = await prisma.booking.findMany({
    where: {
      isTest: false,
      balanceAmount: { gt: 0 },
      status: { in: ["CONFIRMED", "NO_SHOW"] },
    },
    orderBy: [{ bookingDate: "asc" }, { startTime: "asc" }],
  });

  const isBalanceOverdueOrNoShow = (b: {
    status: string;
    bookingDate: string;
    endTime: string;
  }) =>
    b.status === "NO_SHOW" ||
    b.bookingDate < todayStr ||
    (b.bookingDate === todayStr && b.endTime <= currentTimeStr);

  const upcomingBalanceBookings = openBalanceBookings.filter((b) => !isBalanceOverdueOrNoShow(b));
  const overdueBalanceBookings = openBalanceBookings.filter((b) => isBalanceOverdueOrNoShow(b));

  const upcomingOutstanding =
    Math.round(upcomingBalanceBookings.reduce((s, b) => s + b.balanceAmount, 0) * 100) / 100;
  const overdueOutstanding =
    Math.round(overdueBalanceBookings.reduce((s, b) => s + b.balanceAmount, 0) * 100) / 100;
  const totalOutstanding = Math.round((upcomingOutstanding + overdueOutstanding) * 100) / 100;
  const outstandingBookingsCount = openBalanceBookings.length;

  // 8. Live Pool Occupancy (exclude CHECKED_OUT; preserve today's physical walk-ins & active members)
  await closeStalePreviousDayWalkIns(prisma, now);
  const [activeWalkIns, activeMemberCheckIns] = await Promise.all([
    prisma.walkIn.findMany({
      where: { status: "ACTIVE", isTest: false },
      include: { addonOrders: true },
    }),
    prisma.memberCheckIn.findMany({
      where: { status: "ACTIVE" },
      include: {
        memberPass: { include: { plan: true } },
        addonOrders: true,
      },
    }),
  ]);
  const activeWalkInGuests = activeWalkIns.reduce((s, w) => s + w.visitorCount, 0);
  const activeMemberGuests = activeMemberCheckIns.length;

  const ongoingBookings = todayBookings.filter(
    (b) =>
      b.status === "CONFIRMED" &&
      b.checkInStatus !== "CHECKED_OUT" &&
      (b.checkInStatus === "CHECKED_IN" ||
        (currentTimeStr >= b.startTime && currentTimeStr < b.endTime))
  );
  const ongoingBookingGuests = ongoingBookings.reduce((s, b) => s + b.guestCount, 0);
  const ongoingPublicGuests = ongoingBookings
    .filter((b) => b.type === "PUBLIC")
    .reduce((s, b) => s + b.guestCount, 0);

  const currentPublicSwimmers = activeWalkInGuests + ongoingPublicGuests + activeMemberGuests;
  const currentTotalSwimmers = activeWalkInGuests + ongoingBookingGuests + activeMemberGuests;
  const occupancyPercentage = Math.min(
    100,
    Math.round((currentTotalSwimmers / maxCapacity) * 100)
  );

  const normalEnd = Math.max(1, Math.floor(maxCapacity * 0.76));
  const hardCapStart = Math.max(normalEnd + 1, Math.floor(maxCapacity * 0.92) + 1);

  const segmentedGaugeCells = Array.from({ length: maxCapacity }, (_, i) => {
    const isOccupied = i < currentPublicSwimmers;
    const spotNum = i + 1;
    let colorTier: "sky" | "amber" | "red" = "sky";
    if (spotNum >= hardCapStart) colorTier = "red";
    else if (spotNum > normalEnd) colorTier = "amber";

    return {
      index: spotNum,
      isOccupied,
      colorTier,
    };
  });

  // 9. Dynamic Slots Availability Check (accurately distinguishes partial Public vs Booked)
  const formatHourLabel12 = (h: number) => {
    const period = h >= 12 ? "PM" : "AM";
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(hour12).padStart(2, "0")}:00 ${period}`;
  };

  const allSlotStatuses: any[] = [];
  const confirmedPublicBookings = todayBookings.filter(
    (b) => b.type === "PUBLIC" && (b.status === "CONFIRMED" || b.status === "COMPLETED")
  );
  const confirmedFamilyBookings = todayBookings.filter(
    (b) => b.type === "FAMILY" && (b.status === "CONFIRMED" || b.status === "COMPLETED")
  );

  for (let h = openHour; h < closeHour; h++) {
    const start = `${String(h).padStart(2, "0")}:00`;
    const end = `${String(h + 1).padStart(2, "0")}:00`;
    const label = `${formatHourLabel12(h)} – ${formatHourLabel12(h + 1)}`;

    const bookedFamily = confirmedFamilyBookings.find(
      (b) => b.checkInStatus !== "CHECKED_OUT" && start < b.endTime && end > b.startTime
    );
    const heldFamily = todayActiveHolds.find(
      (h) => h.bookingType === "FAMILY" && start < h.endTime && end > h.startTime
    );
    const matchingPublic = confirmedPublicBookings.filter(
      (b) => b.checkInStatus !== "CHECKED_OUT" && start < b.endTime && end > b.startTime
    );
    const bookedPublic = matchingPublic[0];
    const bookedGuests = matchingPublic.reduce((sum, b) => sum + b.guestCount, 0);
    const heldPublicGuests = todayActiveHolds
      .filter(
        (h) => h.bookingType === "PUBLIC" && start < h.endTime && end > h.startTime
      )
      .reduce((sum, h) => sum + h.guestCount, 0);

    const isOngoing = currentTimeStr >= start && currentTimeStr < end;
    const walkInGuests = isOngoing ? activeWalkInGuests + activeMemberGuests : 0;
    const totalSwimmers = bookedGuests + heldPublicGuests + walkInGuests;
    const remainingSpots = Math.max(0, maxCapacity - totalSwimmers);

    let status = "Available";
    const customerName =
      bookedFamily?.customerName || (bookedPublic ? bookedPublic.customerName : undefined);
    const guestCount =
      bookedFamily?.guestCount || (totalSwimmers > 0 ? totalSwimmers : undefined);
    const bookingId = bookedFamily?.id || bookedPublic?.id;
    const bookingType = bookedFamily || heldFamily ? "FAMILY" : bookedPublic ? "PUBLIC" : undefined;
    const customerPhone = bookedFamily?.customerPhone || bookedPublic?.customerPhone;

    if (bookedFamily || heldFamily) {
      status = "Booked";
    } else if (remainingSpots <= 0) {
      status = "Booked";
    } else if (currentTimeStr >= end) {
      status = "Past";
    } else if (bookedGuests > 0) {
      // Shared public pool still has open capacity
      status = "Available";
    }

    allSlotStatuses.push({
      start,
      end,
      label,
      status,
      customerName,
      customerPhone,
      bookingId,
      bookingType,
      guestCount,
      bookedGuests,
      remainingSpots,
      maxCapacity,
      date: todayStr,
    });
  }

  // 10. Maintenance & Water Status (Honest real DB values ONLY — zero fake defaults)
  const todayWaterReadings = await prisma.waterReading.findMany({
    where: { date: todayStr },
    orderBy: { createdAt: "desc" },
  });
  const latestWaterReading = todayWaterReadings[0] || null;
  const lastRecordedWaterReading =
    latestWaterReading ||
    (await prisma.waterReading.findFirst({
      orderBy: { createdAt: "desc" },
    }));
  const lastWaterLoggedLabel = lastRecordedWaterReading
    ? `${formatPoolDate(lastRecordedWaterReading.date)} ${lastRecordedWaterReading.time}`
    : null;

  const todayChecklists = await prisma.maintenanceChecklist.findMany({
    where: { date: todayStr },
    orderBy: { createdAt: "desc" },
  });
  const latestChecklist = todayChecklists[0] || null;

  const isMorningLogDue = currentHour >= openHour && todayWaterReadings.length === 0;
  const isAfternoonLogDue =
    currentHour >= Math.max(openHour + 4, publicEndHour - 1) &&
    todayWaterReadings.length < 2;
  const waterLogDue = isMorningLogDue || isAfternoonLogDue;

  let outOfRangeAlert = null;
  if (latestWaterReading) {
    const { chlorinePpm, phLevel } = latestWaterReading;
    const chlorineOutOfRange = chlorinePpm < 1.5 || chlorinePpm > 3.0;
    const phOutOfRange = phLevel < 7.2 || phLevel > 7.6;

    if (chlorineOutOfRange || phOutOfRange) {
      outOfRangeAlert = {
        message: `Water test out of safe range: ${
          chlorineOutOfRange ? `Chlorine ${chlorinePpm} ppm (Safe: 1.5–3.0). ` : ""
        }${phOutOfRange ? `pH ${phLevel} (Safe: 7.2–7.6).` : ""}`,
        chlorinePpm,
        phLevel,
      };
    }
  }

  const chlorineOk = latestWaterReading
    ? latestWaterReading.chlorinePpm >= 1.5 && latestWaterReading.chlorinePpm <= 3.0
    : false;
  const phOk = latestWaterReading
    ? latestWaterReading.phLevel >= 7.2 && latestWaterReading.phLevel <= 7.6
    : false;

  const maintenanceStatus = {
    dailyCleaning: {
      completed: Boolean(latestChecklist?.poolCleaned),
      text: latestChecklist
        ? latestChecklist.poolCleaned
          ? `Done (${latestChecklist.shift})`
          : `Pending (${latestChecklist.shift})`
        : "Not logged today",
    },
    chlorine: {
      value: latestWaterReading ? `${latestWaterReading.chlorinePpm} ppm` : "Overdue",
      text: latestWaterReading
        ? `${chlorineOk ? "Normal" : "Alert"} (${latestWaterReading.chlorinePpm} ppm · ${latestWaterReading.time})`
        : lastWaterLoggedLabel
        ? `Overdue — last logged ${lastWaterLoggedLabel}`
        : "Overdue — never logged",
      ok: Boolean(latestWaterReading && chlorineOk),
    },
    ph: {
      value: latestWaterReading ? `${latestWaterReading.phLevel}` : "Overdue",
      text: latestWaterReading
        ? `${phOk ? "Normal" : "Alert"} (${latestWaterReading.phLevel} · ${latestWaterReading.time})`
        : lastWaterLoggedLabel
        ? `Overdue — last logged ${lastWaterLoggedLabel}`
        : "Overdue — never logged",
      ok: Boolean(latestWaterReading && phOk),
    },
    filterPump: {
      status: latestChecklist ? (latestChecklist.filtersChecked ? "OK" : "Attention") : "Pending",
      ok: Boolean(latestChecklist?.filtersChecked),
    },
    safetyEquipment: {
      status: latestChecklist
        ? latestChecklist.safetyGearChecked
          ? "OK"
          : "Attention"
        : "Pending",
      ok: Boolean(latestChecklist?.safetyGearChecked),
    },
  };

  // 11. Continuous Last 14 Days Revenue Bars in IST (no dropped even days)
  const dayRevMap: Record<string, { publicRevenue: number; familyRevenue: number }> = {};
  for (const p of trendPayments) {
    const pIstDate = getPoolDate(p.createdAt);
    if (!dayRevMap[pIstDate]) {
      dayRevMap[pIstDate] = { publicRevenue: 0, familyRevenue: 0 };
    }
    if (p.booking?.type === "FAMILY") {
      dayRevMap[pIstDate].familyRevenue += p.amount;
    } else {
      dayRevMap[pIstDate].publicRevenue += p.amount;
    }
  }

  const revenueBars = Array.from({ length: 14 }, (_, idx) => {
    const dObj = new Date(todayMiddayObj.getTime() - (13 - idx) * 86400000);
    const iso = getPoolDate(dObj);
    const dayNum = parseInt(iso.split("-")[2], 10);
    const pub = dayRevMap[iso]?.publicRevenue || 0;
    const fam = dayRevMap[iso]?.familyRevenue || 0;
    return {
      day: dayNum,
      date: iso,
      dateLabel: formatPoolDate(dObj),
      publicRevenue: pub,
      familyRevenue: fam,
      total: pub + fam,
    };
  });

  // 12. Bookings by Type breakdown
  const publicBookings = todayBookings.filter((b) => b.type === "PUBLIC");
  const familyBookings = todayBookings.filter((b) => b.type === "FAMILY");
  const totalBookingsCount = todayBookings.length;
  const publicPercentage =
    totalBookingsCount > 0
      ? Math.round((publicBookings.length / totalBookingsCount) * 100)
      : 0;
  const familyPercentage = totalBookingsCount > 0 ? 100 - publicPercentage : 0;

  // 13. Recent Activity Feed
  const [rawRecentPayments, recentWalkIns, recentAuditLogs] = await Promise.all([
    prisma.payment.findMany({
      take: 8,
      orderBy: { createdAt: "desc" },
      include: { booking: true, walkIn: true },
    }),
    prisma.walkIn.findMany({
      where: { isTest: false },
      take: 3,
      orderBy: { createdAt: "desc" },
    }),
    prisma.auditLog.findMany({
      take: 5,
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const recentPayments = rawRecentPayments
    .filter((p) => !p.booking?.isTest && !p.walkIn?.isTest)
    .slice(0, 4);

  const formattedActivities: any[] = [];
  for (const p of recentPayments) {
    const idDisplay = p.bookingId || (p.walkInId ? "Walk-in" : "POS");
    formattedActivities.push({
      id: `pay-${p.id}`,
      type: "PAYMENT",
      title: `Payment received – ${idDisplay}`,
      subtitle: `₹${p.amount.toLocaleString("en-IN")}`,
      amount: `₹${p.amount.toLocaleString("en-IN")}`,
      createdAt: p.createdAt,
    });
  }
  for (const b of todayBookings.slice(0, 3)) {
    formattedActivities.push({
      id: `book-${b.id}`,
      type: "BOOKING",
      title: `New booking – ${b.id} (${b.type === "FAMILY" ? "Family" : "Public"})`,
      subtitle: `${b.guestCount} guests`,
      createdAt: b.createdAt,
    });
  }
  for (const w of recentWalkIns.slice(0, 2)) {
    formattedActivities.push({
      id: `walkin-${w.id}`,
      type: "WALKIN",
      title: `Walk-in check-in – ${w.visitorCount} guests`,
      subtitle: `₹${w.collectedAmount.toLocaleString("en-IN")}`,
      createdAt: w.createdAt,
    });
  }
  for (const a of recentAuditLogs) {
    if (
      a.action === "APPROVE" ||
      a.action === "REJECT" ||
      a.details.includes("reschedule") ||
      a.details.includes("cancel")
    ) {
      formattedActivities.push({
        id: `audit-${a.id}`,
        type: a.details.includes("cancel") ? "CANCELLATION" : "RESCHEDULE",
        title: a.details.slice(0, 48),
        subtitle: a.action,
        createdAt: a.createdAt,
      });
    }
  }
  formattedActivities.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  // 14. Pending Cancellations & Refunds
  const [pendingCancellations, pendingRefunds] = await Promise.all([
    prisma.booking.findMany({
      where: {
        status: "CONFIRMED",
        cancellationReason: { not: null },
      },
    }),
    prisma.refund.findMany({
      where: { status: "PENDING" },
    }),
  ]);

  // 15. Active Sessions with Urgency Sorting (Walk-ins, Member Passes & Bookings)
  const activeSessions: any[] = [];
  for (const w of activeWalkIns) {
    const overstayInfo = getWalkInOverstayDetails(w, now);
    const heldDepositAmount = (w.addonOrders || [])
      .filter((o: any) => o.depositStatus === "HELD")
      .reduce((s: number, o: any) => s + (o.depositTotal || 0), 0);

    let urgency: "OVERDUE" | "EXPIRING_SOON" | "ACTIVE" = "ACTIVE";
    if (overstayInfo.isOverdue) urgency = "OVERDUE";
    else if (overstayInfo.isExpiringSoon || overstayInfo.isGracePeriod) urgency = "EXPIRING_SOON";

    activeSessions.push({
      sessionId: `walkin-${w.id}`,
      id: w.id,
      customerName: w.customerName || `Walk-in (${w.visitorCount} Guests)`,
      customerPhone: w.customerPhone || "Counter visitor",
      guests: w.visitorCount,
      visitorCount: w.visitorCount,
      sessionType: "PUBLIC",
      source: "WALKIN",
      startTime: w.checkInTime.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Kolkata",
      }),
      plannedEndTime: overstayInfo.targetEndTime.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Kolkata",
      }),
      plannedEndTimeIso: overstayInfo.targetEndTime.toISOString(),
      durationHours: w.durationHours,
      ratePerHour: w.ratePerHour,
      checkInTime: w.checkInTime.toISOString(),
      paymentMethod: w.paymentMethod,
      totalAmount: w.collectedAmount,
      totalPaid: w.collectedAmount,
      collectedAmount: w.collectedAmount,
      balanceAmount: 0,
      paymentStatus: "PAID",
      remainingMinutes: overstayInfo.remainingMinutes,
      isOverdue: overstayInfo.isOverdue,
      isGracePeriod: overstayInfo.isGracePeriod,
      overdueMinutes: overstayInfo.overdueMinutes,
      projectedOverstayCharge: overstayInfo.projectedOverstayCharge,
      lockerNumber: w.lockerNumber || null,
      heldDepositAmount,
      addonOrders: w.addonOrders || [],
      urgency,
      canExtend: true,
    });
  }

  for (const m of activeMemberCheckIns) {
    const { remainingMinutes, targetEndTime } = getWalkInRemainingMinutes(
      { checkInTime: m.checkInTime, plannedEndTime: m.plannedEndTime, durationHours: m.durationHours },
      now
    );
    const overdueMinutes = Math.max(0, Math.floor((now.getTime() - targetEndTime.getTime()) / 60000));
    const isOverdue = overdueMinutes > 5;
    let urgency: "OVERDUE" | "EXPIRING_SOON" | "ACTIVE" = "ACTIVE";
    if (isOverdue) urgency = "OVERDUE";
    else if (remainingMinutes <= 10) urgency = "EXPIRING_SOON";

    activeSessions.push({
      sessionId: `member-${m.id}`,
      id: m.id,
      memberPassId: m.memberPassId,
      customerName: m.memberPass?.customerName || "Member Swimmer",
      customerPhone: m.memberPass?.customerPhone || "",
      guests: 1,
      sessionType: "PUBLIC",
      source: "MEMBER",
      startTime: m.checkInTime.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Kolkata",
      }),
      plannedEndTime: targetEndTime.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Kolkata",
      }),
      durationHours: m.durationHours,
      paymentMethod: "MEMBERSHIP",
      totalAmount: 0,
      totalPaid: 0,
      balanceAmount: 0,
      paymentStatus: "PAID",
      remainingMinutes,
      isOverdue,
      overdueMinutes,
      projectedOverstayCharge: 0,
      lockerNumber: m.lockerNumber || null,
      heldDepositAmount: (m.addonOrders || [])
        .filter((o: any) => o.depositStatus === "HELD")
        .reduce((s: number, o: any) => s + (o.depositTotal || 0), 0),
      addonOrders: m.addonOrders || [],
      urgency,
      canExtend: false,
    });
  }

  for (const b of ongoingBookings) {
    const plannedEnd = new Date(`${todayStr}T${b.endTime}:00+05:30`);
    const remainingMinutes = Math.round((plannedEnd.getTime() - now.getTime()) / 60000);
    const overdueMinutes = Math.max(
      0,
      Math.round((now.getTime() - plannedEnd.getTime()) / 60000)
    );

    const pricingCfg = resolvePricingConfig(settings);
    const isPublic = b.type === "PUBLIC";
    let isOverdue = false;
    let projectedCharge = 0;

    if (isPublic) {
      const overstay = calculatePublicOverstay(
        overdueMinutes,
        b.guestCount,
        pricingCfg.defaultPublicRate
      );
      isOverdue = overdueMinutes > 5;
      projectedCharge = overstay.projectedCharge;
    } else {
      const overstay = calculatePrivateOverstay(overdueMinutes, b.guestCount, pricingCfg);
      isOverdue = overdueMinutes > 0;
      projectedCharge = overstay.projectedCharge;
    }

    const isGracePeriod = isPublic
      ? overdueMinutes > 0 && overdueMinutes <= 5
      : false;
    let urgency: "OVERDUE" | "EXPIRING_SOON" | "ACTIVE" = "ACTIVE";
    if (isOverdue) urgency = "OVERDUE";
    else if (isGracePeriod || remainingMinutes <= 10) urgency = "EXPIRING_SOON";

    activeSessions.push({
      sessionId: `booking-${b.id}`,
      id: b.id,
      customerName: b.customerName,
      customerPhone: b.customerPhone,
      guests: b.guestCount,
      sessionType: b.type,
      source: "ONLINE",
      startTime: b.startTime,
      plannedEndTime: b.endTime,
      plannedEndTimeIso: plannedEnd.toISOString(),
      durationHours: b.durationHours,
      paymentMethod: b.payments?.[0]?.method || (b.isStaffCreated ? "CASH" : "GATEWAY"),
      totalAmount: b.totalAmount,
      totalPaid: b.totalPaid,
      balanceAmount: b.balanceAmount,
      paymentStatus: b.balanceAmount > 0 ? "BALANCE_DUE" : "PAID",
      remainingMinutes: Math.max(0, remainingMinutes),
      isOverdue,
      isGracePeriod,
      overdueMinutes,
      projectedOverstayCharge: projectedCharge,
      lockerNumber: b.lockerNumber || null,
      heldDepositAmount: (b.addonOrders || [])
        .filter((o: any) => o.depositStatus === "HELD")
        .reduce((s: number, o: any) => s + (o.depositTotal || 0), 0),
      addonOrders: b.addonOrders || [],
      urgency,
      canExtend: true,
    });
  }

  activeSessions.sort((a, b) => {
    const urgencyOrder = { OVERDUE: 0, EXPIRING_SOON: 1, ACTIVE: 2 };
    if (
      urgencyOrder[a.urgency as keyof typeof urgencyOrder] !==
      urgencyOrder[b.urgency as keyof typeof urgencyOrder]
    ) {
      return (
        urgencyOrder[a.urgency as keyof typeof urgencyOrder] -
        urgencyOrder[b.urgency as keyof typeof urgencyOrder]
      );
    }
    if (a.urgency === "OVERDUE") {
      return b.overdueMinutes - a.overdueMinutes;
    }
    return a.remainingMinutes - b.remainingMinutes;
  });

  // 16. Private Mode Status (using live settings pricing; activePrivateBooking resolved above)
  const upcomingPrivateBookings = todayBookings.filter(
    (b) =>
      b.type === "FAMILY" && b.status === "CONFIRMED" && b.startTime >= currentTimeStr
  );
  const nextPrivateBooking = upcomingPrivateBookings[0] || null;

  let privateModeData = null;
  if (activePrivateBooking) {
    const guests = activePrivateBooking.guestCount;
    const extraGuests = Math.max(0, guests - familyIncludedGuests);
    const extraBillingAmount =
      extraGuests * familyExtraRate * activePrivateBooking.durationHours;

    let bufferConflict = false;
    let bufferConflictMessage = "";
    if (nextPrivateBooking && nextPrivateBooking.id !== activePrivateBooking.id) {
      const [nextH, nextM] = nextPrivateBooking.startTime.split(":").map(Number);
      const bufferStartMinutes = nextH * 60 + nextM - bufferMinutes;
      const [curH, curM] = currentTimeStr.split(":").map(Number);
      const curMinutes = curH * 60 + curM;

      if (curMinutes >= bufferStartMinutes) {
        bufferConflict = true;
        bufferConflictMessage = `Session has overrun into the 15-minute turnover buffer for next booking (${nextPrivateBooking.customerName} at ${nextPrivateBooking.startTime}). Block next admission until resolved.`;
      }
    }

    privateModeData = {
      bookingId: activePrivateBooking.id,
      customerName: activePrivateBooking.customerName,
      customerPhone: activePrivateBooking.customerPhone,
      guestCount: guests,
      includedCount: familyIncludedGuests,
      extraGuests,
      extraGuestRate: familyExtraRate,
      extraBillingAmount,
      totalAmount: activePrivateBooking.totalAmount,
      totalPaid: activePrivateBooking.totalPaid,
      balanceDue: activePrivateBooking.balanceAmount,
      startTime: activePrivateBooking.startTime,
      endTime: activePrivateBooking.endTime,
      bufferMinutes,
      bufferConflict,
      bufferConflictMessage,
      nextBooking:
        nextPrivateBooking && nextPrivateBooking.id !== activePrivateBooking.id
          ? {
              id: nextPrivateBooking.id,
              customerName: nextPrivateBooking.customerName,
              startTime: nextPrivateBooking.startTime,
              guestCount: nextPrivateBooking.guestCount,
            }
          : null,
    };
  }

  // 17. Pending Balances List (split Upcoming vs Overdue/No-Show across active & past balances)
  const pendingBalancesList = openBalanceBookings.map((b) => ({
    id: b.id,
    customerName: b.customerName,
    customerPhone: b.customerPhone,
    guestCount: b.guestCount,
    bookingDate: b.bookingDate,
    startTime: b.startTime,
    endTime: b.endTime,
    slotTime: `${b.startTime} – ${b.endTime}`,
    totalAmount: b.totalAmount,
    advancePaid: b.totalPaid,
    balanceDue: b.balanceAmount,
    status: b.status,
    checkInStatus: b.checkInStatus,
    bucket: isBalanceOverdueOrNoShow(b) ? "OVERDUE_NO_SHOW" : "UPCOMING",
  }));

  // 18. Hourly Occupancy Timeline Data
  const totalTimelineSlots = Math.max(1, closeHour - openHour);
  const timelineHours = Array.from(
    { length: totalTimelineSlots },
    (_, i) => openHour + i
  );
  const hourlyOccupancy = timelineHours.map((h) => {
    const hourStr = `${String(h).padStart(2, "0")}:00`;
    const nextHourStr = `${String(h + 1).padStart(2, "0")}:00`;
    const bookingSwimmers = todayBookings
      .filter(
        (b) =>
          (b.status === "CONFIRMED" || b.status === "COMPLETED") &&
          b.startTime < nextHourStr &&
          b.endTime > hourStr
      )
      .reduce((sum, b) => sum + b.guestCount, 0);
    const counterSwimmers =
      h === currentHour ? activeWalkInGuests + activeMemberGuests : 0;
    const swimmers = bookingSwimmers + counterSwimmers;

    return {
      hour: h,
      label: `${h % 12 === 0 ? 12 : h % 12} ${h >= 12 ? "PM" : "AM"}`,
      swimmers,
      maxCapacity,
      pct: Math.min(100, Math.round((swimmers / maxCapacity) * 100)),
    };
  });

  return NextResponse.json({
    currentMode,
    modeChangeInfo,
    currentTimeStr,
    todayStr,
    maintenanceMode: Boolean(settings?.maintenanceMode),
    maintenanceMessage: settings?.maintenanceMessage || null,
    turnoverWarning,
    waterLogDue,
    outOfRangeAlert,
    metrics: {
      todayBookingsCount: todayBookings.length,
      bookingsTrendText,
      todayCollections: canViewFinance
        ? todayCollections
        : { cash: 0, upi: 0, gateway: 0, total: 0, grossCash: 0, grossUpi: 0, cashRefunds: 0, upiRefunds: 0 },
      collectionsTrendText: canViewFinance ? collectionsTrendText : "Restricted",
      monthlyRevenue: canViewFinance ? monthlyRevenue : 0,
      monthlyTrendText: canViewFinance ? monthlyTrendText : "Restricted",
      totalOutstanding: canViewFinance ? totalOutstanding : 0,
      upcomingOutstanding: canViewFinance ? upcomingOutstanding : 0,
      upcomingBalancesCount: upcomingBalanceBookings.length,
      overdueOutstanding: canViewFinance ? overdueOutstanding : 0,
      overdueBalancesCount: overdueBalanceBookings.length,
      outstandingBookingsCount,
      liveOccupancy: {
        current: currentTotalSwimmers,
        onlineBookingsGuests: ongoingBookingGuests,
        walkInGuests: activeWalkInGuests,
        maxCapacity,
        percentage: occupancyPercentage,
        isFamilySessionActive: ongoingBookings.some((b) => b.type === "FAMILY"),
      },
      operatingHours,
      defaultPublicRate: settings?.defaultPublicRate ?? 150,
      slotStatuses: allSlotStatuses,
      familySlotStatuses: allSlotStatuses,
      publicSlotStatuses: allSlotStatuses,
      maintenanceStatus,
      revenueBars: canViewFinance ? revenueBars : [],
      bookingsByType: {
        publicCount: publicBookings.length,
        familyCount: familyBookings.length,
        totalCount: totalBookingsCount,
        publicPercentage,
        familyPercentage,
      },
      recentActivities: (canViewFinance
        ? formattedActivities
        : formattedActivities.filter((a) => a.type !== "PAYMENT")
      ).slice(0, 5),
      pendingCancellationsCount: pendingCancellations.length,
      pendingRefundsCount: canViewFinance ? pendingRefunds.length : 0,
      publicGauge: {
        currentSwimmers: currentPublicSwimmers,
        maxCapacity,
        spotsRemaining: Math.max(0, maxCapacity - currentPublicSwimmers),
        cells: segmentedGaugeCells,
        onlineBookingsCount: ongoingPublicGuests,
        walkInsCount: activeWalkInGuests,
        memberSwimmersCount: activeMemberGuests,
        todayCash: canViewFinance ? todayCollections.cash : 0,
        todayUpi: canViewFinance ? todayCollections.upi : 0,
        todayTotal: canViewFinance ? todayCollections.total : 0,
        grossCash: canViewFinance ? todayCollections.grossCash : 0,
        grossUpi: canViewFinance ? todayCollections.grossUpi : 0,
        cashOutflows: canViewFinance ? todayCollections.cashRefunds : 0,
        upiOutflows: canViewFinance ? todayCollections.upiRefunds : 0,
      },
      privateModeStatus: privateModeData,
      waterSafety: {
        latestReading: latestWaterReading,
        lastRecordedReading: lastRecordedWaterReading,
        lastLoggedLabel: lastWaterLoggedLabel,
        todayReadingsCount: todayWaterReadings.length,
        isLogDue: waterLogDue,
        outOfRangeAlert,
      },
      holdTtlMinutes,
    },
    holdTtlMinutes,
    activeHoldsCount: todayActiveHolds.length,
    slotStatuses: allSlotStatuses,
    activeSessions,
    pendingBalancesList,
    timelineData: {
      hourlyOccupancy,
      todayBookings,
      bufferMinutes,
    },
    todayBookings,
    pendingCancellations,
  });
}
