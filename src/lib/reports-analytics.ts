import {
  formatPoolDate,
  formatSlotTime,
  getPoolDate,
  getPoolTime,
} from "@/lib/timezone";
import { normalizeIndianPhone10 } from "@/lib/phone";

export interface ReportSettingsInput {
  openHour: number;
  publicEndHour: number;
  closeHour: number;
  maxCapacity: number;
}

export function getIstWeekdayIndex(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function normalizePlaceName(rawPlace?: string | null): string {
  const cleaned = String(rawPlace || "")
    .trim()
    .replace(/\s+/g, " ");
  if (!cleaned) return "Unspecified";
  return cleaned
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

function getShiftKey(
  startHour: number,
  publicEndHour: number
): "morning" | "afternoon" | "evening" {
  if (startHour < 12) return "morning";
  if (startHour < publicEndHour) return "afternoon";
  return "evening";
}

function getHourWindowOverlapFraction(
  startDt: Date,
  endDt: Date,
  windowStartMs: number,
  windowEndMs: number
): boolean {
  const s = startDt.getTime();
  const e = Math.max(s + 60000, endDt.getTime());
  return s < windowEndMs && e > windowStartMs;
}

function parseTimeHourFloat(time24: string): number {
  const [h, m] = String(time24 || "0:0").split(":").map(Number);
  return (h || 0) + (m || 0) / 60;
}

export function buildReportsAnalytics(params: {
  bookings: any[];
  payments: any[];
  walkIns: any[];
  refunds: any[];
  expenses: any[];
  memberCheckIns: any[];
  memberPasses: any[];
  addonOrders: any[];
  returnedDeposits?: any[];
  settings: ReportSettingsInput;
  startDate?: string | null;
  endDate?: string | null;
}) {
  const {
    bookings: rawBookings,
    payments,
    walkIns: rawWalkIns,
    refunds,
    expenses,
    memberCheckIns,
    memberPasses,
    addonOrders: rawAddonOrders,
    returnedDeposits: rawReturnedDeposits,
    settings,
    startDate,
    endDate,
  } = params;

  const bookings = rawBookings.filter((b) => !b.isTest);
  const walkIns = rawWalkIns.filter((w) => !w.isTest);
  const addonOrders = (rawAddonOrders || []).filter(
    (a) => !a.booking?.isTest && !a.walkIn?.isTest
  );
  const returnedDeposits = (
    rawReturnedDeposits ??
    addonOrders.filter((a) => a.depositStatus === "REFUNDED")
  ).filter((d) => !d.booking?.isTest && !d.walkIn?.isTest);

  const openHour = settings.openHour ?? 9;
  const publicEndHour = settings.publicEndHour ?? 16;
  const closeHour = settings.closeHour ?? 23;
  const maxCapacity = settings.maxCapacity ?? 25;

  const activeBookings = bookings.filter(
    (b) => b.status !== "CANCELLED" && b.status !== "NO_SHOW"
  );

  // Revenue by method
  const totalRevenue = Math.round(payments.reduce((s, p) => s + p.amount, 0) * 100) / 100;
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
  const memberSwimmers = memberCheckIns.length;
  const totalSwimmers =
    publicSwimmers + familySwimmers + walkInSwimmers + memberSwimmers;

  const publicRevenue = publicBookings.reduce((s, b) => s + b.totalPaid, 0);
  const familyRevenue = familyBookings.reduce((s, b) => s + b.totalPaid, 0);
  const walkInRevenue = walkIns.reduce((s, w) => s + w.collectedAmount, 0);
  const memberPassRevenue = memberPasses.reduce((s, m) => s + (m.amountPaid || 0), 0);
  const addonRevenue = addonOrders.reduce((s, a) => s + (a.feeTotal || 0), 0);
  const overstayRevenue = payments
    .filter((p) => p.category === "OVERSTAY")
    .reduce((s, p) => s + p.amount, 0);

  const outstandingBalanceTotal = bookings
    .filter((b) => b.status !== "CANCELLED")
    .reduce((s, b) => s + (b.balanceAmount || 0), 0);

  const isDateInReportRange = (dtVal?: string | Date | null) => {
    if (!startDate && !endDate) return true;
    if (!dtVal) return false;
    const dt = dtVal instanceof Date ? dtVal : new Date(dtVal);
    if (Number.isNaN(dt.getTime())) return false;
    const dStr = getPoolDate(dt);
    if (startDate && dStr < startDate) return false;
    if (endDate && dStr > endDate) return false;
    return true;
  };

  const processedRefundsInRange = refunds.filter((r) => {
    if (r.status !== "PROCESSED") return false;
    return isDateInReportRange(r.processedAt || r.updatedAt || r.createdAt);
  });

  const refundsApprovedTotal =
    Math.round(
      processedRefundsInRange.reduce((s, r) => s + (r.approvedAmount || 0), 0) * 100
    ) / 100;

  const depositsRefundedTotal =
    Math.round(
      returnedDeposits.reduce((s, d) => s + (d.depositTotal || 0), 0) * 100
    ) / 100;

  const netRevenue = Math.max(
    0,
    Math.round((totalRevenue - refundsApprovedTotal - depositsRefundedTotal) * 100) / 100
  );
  const totalExpenses = Math.round(expenses.reduce((s, e) => s + e.amount, 0) * 100) / 100;
  const netProfit = Math.round((netRevenue - totalExpenses) * 100) / 100;
  const profitMarginPct =
    netRevenue > 0 ? Math.round((netProfit / netRevenue) * 100) : 0;

  const expensesByCategory: Record<string, number> = {};
  for (const exp of expenses) {
    expensesByCategory[exp.category] =
      Math.round(((expensesByCategory[exp.category] || 0) + exp.amount) * 100) / 100;
  }

  const totalBookedGross = activeBookings.reduce((s, b) => s + b.totalAmount, 0);
  const totalCollectedFromBookings = activeBookings.reduce((s, b) => s + b.totalPaid, 0);
  const collectionEfficiency =
    totalBookedGross > 0
      ? Math.min(100, Math.round((totalCollectedFromBookings / totalBookedGross) * 100))
      : 100;

  const avgBookingValue =
    activeBookings.length > 0
      ? Math.round(totalCollectedFromBookings / activeBookings.length)
      : 0;
  const avgSwimmerValue =
    totalSwimmers > 0 ? Math.round(netRevenue / totalSwimmers) : 0;

  // Daily trends & Profit per day
  const dayNamesShort = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dateMap: Record<
    string,
    {
      date: string;
      label: string;
      dayName: string;
      revenue: number;
      refunds: number;
      onlineRevenue: number;
      cashRevenue: number;
      upiRevenue: number;
      expenses: number;
      netProfit: number;
      bookingsCount: number;
      swimmersCount: number;
      familyCount: number;
      publicCount: number;
    }
  > = {};

  const ensureDateRow = (dStr: string, labelDate?: Date) => {
    if (!dateMap[dStr]) {
      const dt = labelDate || new Date(`${dStr}T12:00:00+05:30`);
      dateMap[dStr] = {
        date: dStr,
        label: formatPoolDate(dt),
        dayName: dayNamesShort[getIstWeekdayIndex(dStr)],
        revenue: 0,
        refunds: 0,
        onlineRevenue: 0,
        cashRevenue: 0,
        upiRevenue: 0,
        expenses: 0,
        netProfit: 0,
        bookingsCount: 0,
        swimmersCount: 0,
        familyCount: 0,
        publicCount: 0,
      };
    }
    return dateMap[dStr];
  };

  if (startDate && endDate) {
    const cur = new Date(`${startDate}T12:00:00+05:30`);
    const end = new Date(`${endDate}T12:00:00+05:30`);
    while (cur <= end) {
      ensureDateRow(getPoolDate(cur), new Date(cur.getTime()));
      cur.setDate(cur.getDate() + 1);
    }
  }

  for (const p of payments) {
    const row = ensureDateRow(getPoolDate(p.createdAt), p.createdAt);
    row.revenue += p.amount;
    if (p.method === "GATEWAY") row.onlineRevenue += p.amount;
    if (p.method === "CASH") row.cashRevenue += p.amount;
    if (p.method === "UPI") row.upiRevenue += p.amount;
  }

  for (const r of processedRefundsInRange) {
    const refDt = r.processedAt || r.updatedAt || r.createdAt;
    const row = ensureDateRow(getPoolDate(refDt), refDt);
    row.refunds += r.approvedAmount || 0;
  }

  for (const dep of returnedDeposits) {
    const retDt = dep.returnedAt || dep.updatedAt || dep.createdAt;
    const row = ensureDateRow(getPoolDate(retDt), retDt);
    row.refunds += dep.depositTotal || 0;
  }

  for (const exp of expenses) {
    const row = ensureDateRow(exp.expenseDate);
    row.expenses += exp.amount;
  }

  for (const b of activeBookings) {
    const row = ensureDateRow(b.bookingDate);
    row.bookingsCount += 1;
    row.swimmersCount += b.guestCount;
    if (b.type === "FAMILY") row.familyCount += 1;
    if (b.type === "PUBLIC") row.publicCount += 1;
  }

  for (const w of walkIns) {
    const wDate = w.checkInTime || w.createdAt;
    const row = ensureDateRow(getPoolDate(wDate), wDate);
    row.swimmersCount += w.visitorCount;
  }

  for (const m of memberCheckIns) {
    const row = ensureDateRow(getPoolDate(m.checkInTime), m.checkInTime);
    row.swimmersCount += 1;
  }

  const dailyTrends = Object.values(dateMap)
    .map((d) => ({
      ...d,
      netProfit: Math.round((Math.max(0, d.revenue - d.refunds) - d.expenses) * 100) / 100,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const maxDayRevenue = Math.max(1, ...dailyTrends.map((d) => Math.max(d.revenue, d.expenses)));
  const activeDaysCount = Math.max(1, dailyTrends.length);

  // Hourly Slot Occupancy (covers ALL overlapping hours of multi-hour bookings + walk-ins + members)
  const slotHours = Array.from(
    { length: Math.max(1, closeHour - openHour) },
    (_, i) => openHour + i
  );

  const hourlyDistribution = slotHours.map((h) => {
    const slot = `${String(h).padStart(2, "0")}:00`;
    const nextSlot = `${String(h + 1).padStart(2, "0")}:00`;
    const label = formatSlotTime(slot);
    const isPublicWindow = h < publicEndHour;

    // Bookings that overlap [h:00, h+1:00)
    const overlappingBookings = activeBookings.filter(
      (b) => b.startTime < nextSlot && b.endTime > slot
    );

    const familySlotBookings = overlappingBookings.filter((b) => b.type === "FAMILY");
    const publicSlotBookings = overlappingBookings.filter((b) => b.type === "PUBLIC");

    const onlineFamilySwimmers = familySlotBookings.reduce((s, b) => s + b.guestCount, 0);
    const onlinePublicSwimmers = publicSlotBookings.reduce((s, b) => s + b.guestCount, 0);

    // Proportional booking revenue per covered hour
    const bookingRevenue = overlappingBookings.reduce((s, b) => {
      const dur = Math.max(
        1,
        b.durationHours || parseTimeHourFloat(b.endTime) - parseTimeHourFloat(b.startTime)
      );
      return s + (b.totalPaid || 0) / dur;
    }, 0);

    // Walk-ins overlapping this hour on their respective IST date
    const matchingWalkIns = walkIns.filter((w) => {
      const checkIn = new Date(w.checkInTime);
      const checkOut = new Date(
        w.actualEndTime ||
          w.plannedEndTime ||
          checkIn.getTime() + (w.durationHours || 1) * 3600000
      );
      const dStr = getPoolDate(checkIn);
      const winStart = new Date(`${dStr}T${slot}:00+05:30`).getTime();
      const winEnd = new Date(`${dStr}T${nextSlot}:00+05:30`).getTime();
      return getHourWindowOverlapFraction(checkIn, checkOut, winStart, winEnd);
    });

    const walkInSwimmersSlot = matchingWalkIns.reduce((s, w) => s + w.visitorCount, 0);
    const walkInRevenueSlot = matchingWalkIns.reduce((s, w) => {
      const dur = Math.max(1, w.durationHours || 1);
      return s + (w.collectedAmount || 0) / dur;
    }, 0);

    // Member check-ins overlapping this hour
    const matchingMembers = memberCheckIns.filter((m) => {
      const checkIn = new Date(m.checkInTime);
      const checkOut = new Date(
        m.checkOutTime ||
          m.plannedEndTime ||
          checkIn.getTime() + (m.durationHours || 1) * 3600000
      );
      const dStr = getPoolDate(checkIn);
      const winStart = new Date(`${dStr}T${slot}:00+05:30`).getTime();
      const winEnd = new Date(`${dStr}T${nextSlot}:00+05:30`).getTime();
      return getHourWindowOverlapFraction(checkIn, checkOut, winStart, winEnd);
    });
    const memberSwimmersSlot = matchingMembers.length;

    const swimmers =
      onlinePublicSwimmers + onlineFamilySwimmers + walkInSwimmersSlot + memberSwimmersSlot;
    const revenue = Math.round(bookingRevenue + walkInRevenueSlot);

    // Utilization %:
    // For Public hours: swimmers vs (maxCapacity * activeDaysCount)
    // For Evening Exclusive hours: family booking hours filled vs activeDaysCount
    const utilizationPct = isPublicWindow
      ? Math.min(100, Math.round((swimmers / (maxCapacity * activeDaysCount)) * 100))
      : Math.min(100, Math.round((familySlotBookings.length / activeDaysCount) * 100));

    let period = "Morning (Public)";
    if (h >= 12 && h < publicEndHour) period = "Afternoon (Public)";
    if (h >= publicEndHour) period = "Evening (Exclusive Private)";

    return {
      slot,
      label,
      period,
      isPublicWindow,
      bookingsCount: overlappingBookings.length,
      walkInCount: matchingWalkIns.length,
      memberCount: memberSwimmersSlot,
      swimmers,
      onlinePublicSwimmers,
      onlineFamilySwimmers,
      walkInSwimmers: walkInSwimmersSlot,
      memberSwimmers: memberSwimmersSlot,
      revenue,
      utilizationPct,
      familyCount: familySlotBookings.length,
      publicCount: publicSlotBookings.length,
    };
  });

  const maxSlotSwimmers = Math.max(1, ...hourlyDistribution.map((s) => s.swimmers));

  // Duration Distribution (1h, 2h, 3h, 4+h)
  const durationBuckets = [1, 2, 3, 4].map((hrs) => {
    const matchBooking = (b: any) =>
      hrs === 4 ? (b.durationHours || 1) >= 4 : Math.round(b.durationHours || 1) === hrs;
    const matchWalkIn = (w: any) =>
      hrs === 4 ? (w.durationHours || 1) >= 4 : Math.round(w.durationHours || 1) === hrs;

    const matchingBookings = activeBookings.filter(matchBooking);
    const matchingWalkIns = walkIns.filter(matchWalkIn);
    const count = matchingBookings.length + matchingWalkIns.length;
    const swimmers =
      matchingBookings.reduce((s, b) => s + b.guestCount, 0) +
      matchingWalkIns.reduce((s, w) => s + w.visitorCount, 0);
    const revenue =
      matchingBookings.reduce((s, b) => s + b.totalPaid, 0) +
      matchingWalkIns.reduce((s, w) => s + w.collectedAmount, 0);

    return {
      durationLabel: hrs === 4 ? "4+ Hours" : `${hrs} ${hrs === 1 ? "Hour" : "Hours"}`,
      hours: hrs,
      count,
      bookingsCount: matchingBookings.length,
      walkInCount: matchingWalkIns.length,
      swimmers,
      revenue: Math.round(revenue),
    };
  });

  // Day of Week Trends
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
    const matchingDays = dailyTrends.filter((d) => getIstWeekdayIndex(d.date) === idx);
    const dayBookings = matchingDays.reduce((s, d) => s + d.bookingsCount, 0);
    const daySwimmers = matchingDays.reduce((s, d) => s + d.swimmersCount, 0);
    const dayRevenue = matchingDays.reduce((s, d) => s + d.revenue, 0);
    const dayExpenses = matchingDays.reduce((s, d) => s + d.expenses, 0);

    return {
      dayIndex: idx,
      dayName: name,
      shortName: name.slice(0, 3),
      bookingsCount: dayBookings,
      swimmersCount: daySwimmers,
      revenue: dayRevenue,
      expenses: dayExpenses,
      isWeekend: idx === 0 || idx === 6,
    };
  });
  const maxDayOfWeekRevenue = Math.max(1, ...dayOfWeekTrends.map((d) => d.revenue));

  // POS Product & Rental Breakdown (AddonOrders)
  const posGroupMap: Record<
    string,
    {
      itemName: string;
      category: string;
      ordersCount: number;
      quantitySold: number;
      unitPrice: number;
      feeRevenue: number;
      depositCollected: number;
      depositHeld: number;
      depositRefunded: number;
      depositForfeited: number;
    }
  > = {};

  let posSaleRevenue = 0;
  let posRentalRevenue = 0;
  let posTotalUnitsSold = 0;
  let posDepositsCollected = 0;
  let posDepositsHeld = 0;
  let posDepositsRefundedOrder = 0;
  let posDepositsForfeited = 0;

  for (const a of addonOrders) {
    const itemName = String(a.itemName || "Unnamed Item").trim();
    const category = String(a.category || "RENTAL").toUpperCase();
    const qty = Number(a.quantity || 1);
    const fee = Number(a.feeTotal || 0);
    const dep = Number(a.depositTotal || 0);
    const depStatus = String(a.depositStatus || "NONE").toUpperCase();

    posTotalUnitsSold += qty;
    if (category === "SALE") posSaleRevenue += fee;
    else if (category === "RENTAL") posRentalRevenue += fee;

    posDepositsCollected += dep;
    if (depStatus === "HELD") posDepositsHeld += dep;
    else if (depStatus === "REFUNDED") posDepositsRefundedOrder += dep;
    else if (depStatus === "FORFEITED") posDepositsForfeited += dep;

    const key = `${itemName}__${category}`;
    if (!posGroupMap[key]) {
      posGroupMap[key] = {
        itemName,
        category,
        ordersCount: 0,
        quantitySold: 0,
        unitPrice: Number(a.unitPrice || 0),
        feeRevenue: 0,
        depositCollected: 0,
        depositHeld: 0,
        depositRefunded: 0,
        depositForfeited: 0,
      };
    }
    const g = posGroupMap[key];
    g.ordersCount += 1;
    g.quantitySold += qty;
    g.feeRevenue = Math.round((g.feeRevenue + fee) * 100) / 100;
    g.depositCollected = Math.round((g.depositCollected + dep) * 100) / 100;
    if (depStatus === "HELD") g.depositHeld = Math.round((g.depositHeld + dep) * 100) / 100;
    if (depStatus === "REFUNDED") g.depositRefunded = Math.round((g.depositRefunded + dep) * 100) / 100;
    if (depStatus === "FORFEITED") g.depositForfeited = Math.round((g.depositForfeited + dep) * 100) / 100;
  }

  const posProductBreakdown = Object.values(posGroupMap).sort(
    (a, b) =>
      b.feeRevenue - a.feeRevenue ||
      b.quantitySold - a.quantitySold ||
      a.itemName.localeCompare(b.itemName)
  );

  const posSummary = {
    ordersCount: addonOrders.length,
    totalUnitsSold: posTotalUnitsSold,
    saleRevenue: Math.round(posSaleRevenue * 100) / 100,
    rentalRevenue: Math.round(posRentalRevenue * 100) / 100,
    feeRevenue: Math.round(addonRevenue * 100) / 100,
    depositsCollected: Math.round(posDepositsCollected * 100) / 100,
    depositsHeld: Math.round(posDepositsHeld * 100) / 100,
    depositsRefunded: Math.round(posDepositsRefundedOrder * 100) / 100,
    depositsForfeited: Math.round(posDepositsForfeited * 100) / 100,
  };

  // Complete Session Mix & Channels
  const sessionMix = {
    family: {
      count: familyBookings.length,
      swimmers: familySwimmers,
      revenue: familyRevenue,
      percentage: totalSwimmers > 0 ? Math.round((familySwimmers / totalSwimmers) * 100) : 0,
    },
    public: {
      count: publicBookings.length,
      swimmers: publicSwimmers,
      revenue: publicRevenue,
      percentage: totalSwimmers > 0 ? Math.round((publicSwimmers / totalSwimmers) * 100) : 0,
    },
    walkIn: {
      count: walkIns.length,
      swimmers: walkInSwimmers,
      revenue: walkInRevenue,
      percentage: totalSwimmers > 0 ? Math.round((walkInSwimmers / totalSwimmers) * 100) : 0,
    },
    membership: {
      passesSold: memberPasses.length,
      visits: memberSwimmers,
      revenue: memberPassRevenue,
      percentage: totalSwimmers > 0 ? Math.round((memberSwimmers / totalSwimmers) * 100) : 0,
    },
    addons: {
      ordersCount: addonOrders.length,
      revenue: Math.round(addonRevenue + overstayRevenue),
      addonFeeRevenue: Math.round(addonRevenue),
      saleRevenue: Math.round(posSaleRevenue),
      rentalRevenue: Math.round(posRentalRevenue),
      depositsCollected: Math.round(posDepositsCollected),
      overstayRevenue: Math.round(overstayRevenue),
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
      (bookings.filter((b) => b.status === "CANCELLED").length / totalBookingsCount) * 100
    ),
  };

  // Rich Geographic Place Analytics + Place × Shift/Slot Breakdown
  const placeMap: Record<
    string,
    {
      place: string;
      bookingsCount: number;
      totalAllBookings: number;
      cancellationCount: number;
      swimmersCount: number;
      revenue: number;
      totalBookedValue: number;
      outstandingBalance: number;
      familyCount: number;
      publicCount: number;
      morningCount: number;
      afternoonCount: number;
      eveningCount: number;
      slotCounts: Record<string, number>;
      phoneCounts: Record<string, number>;
    }
  > = {};

  const ensurePlace = (key: string) => {
    if (!placeMap[key]) {
      placeMap[key] = {
        place: key,
        bookingsCount: 0,
        totalAllBookings: 0,
        cancellationCount: 0,
        swimmersCount: 0,
        revenue: 0,
        totalBookedValue: 0,
        outstandingBalance: 0,
        familyCount: 0,
        publicCount: 0,
        morningCount: 0,
        afternoonCount: 0,
        eveningCount: 0,
        slotCounts: {},
        phoneCounts: {},
      };
    }
    return placeMap[key];
  };

  for (const b of bookings) {
    const placeKey = normalizePlaceName(b.customerPlace);
    const entry = ensurePlace(placeKey);
    entry.totalAllBookings += 1;

    if (b.status === "CANCELLED") {
      entry.cancellationCount += 1;
      continue;
    }

    entry.bookingsCount += 1;
    entry.swimmersCount += b.guestCount || 0;
    entry.revenue += b.totalPaid || 0;
    entry.totalBookedValue += b.totalAmount || 0;
    if (b.status === "CONFIRMED") {
      entry.outstandingBalance += b.balanceAmount || 0;
    }
    if (b.type === "FAMILY") entry.familyCount += 1;
    else entry.publicCount += 1;

    const startH = parseInt(String(b.startTime || "9").split(":")[0], 10);
    const shift = getShiftKey(startH, publicEndHour);
    if (shift === "morning") entry.morningCount += 1;
    else if (shift === "afternoon") entry.afternoonCount += 1;
    else entry.eveningCount += 1;

    if (b.startTime) {
      entry.slotCounts[b.startTime] = (entry.slotCounts[b.startTime] || 0) + 1;
    }
    const phoneKey = normalizeIndianPhone10(b.customerPhone) || String(b.customerPhone || "");
    if (phoneKey) {
      entry.phoneCounts[phoneKey] = (entry.phoneCounts[phoneKey] || 0) + 1;
    }
  }

  // Also credit MemberPass origin towns if recorded (doesn't add to bookingCount, captures unique customers + pass revenue)
  for (const mp of memberPasses) {
    if (!mp.customerPlace) continue;
    const placeKey = normalizePlaceName(mp.customerPlace);
    const entry = ensurePlace(placeKey);
    entry.revenue += mp.amountPaid || 0;
    const phoneKey = normalizeIndianPhone10(mp.customerPhone) || String(mp.customerPhone || "");
    if (phoneKey) {
      entry.phoneCounts[phoneKey] = (entry.phoneCounts[phoneKey] || 0) + 1;
    }
  }

  const knownPlacesRaw = Object.values(placeMap).filter((p) => p.place !== "Unspecified");
  const unspecifiedPlaceRow = placeMap["Unspecified"] || null;
  const totalKnownBookings = Math.max(
    1,
    knownPlacesRaw.reduce((s, p) => s + p.bookingsCount, 0)
  );

  const placeDistribution = knownPlacesRaw
    .sort((a, b) => b.revenue - a.revenue || b.bookingsCount - a.bookingsCount)
    .map((p) => {
      const phones = Object.values(p.phoneCounts);
      const uniqueCustomers = phones.length;
      const repeatCustomers = phones.filter((c) => c > 1).length;
      const topSlotEntry = Object.entries(p.slotCounts).sort((a, b) => b[1] - a[1])[0];

      let preferredShift = "Evening";
      if (p.morningCount >= p.afternoonCount && p.morningCount >= p.eveningCount) {
        preferredShift = "Morning";
      } else if (p.afternoonCount >= p.morningCount && p.afternoonCount >= p.eveningCount) {
        preferredShift = "Afternoon";
      }

      return {
        place: p.place,
        bookingsCount: p.bookingsCount,
        swimmersCount: p.swimmersCount,
        revenue: Math.round(p.revenue),
        totalBookedValue: Math.round(p.totalBookedValue),
        outstandingBalance: Math.round(p.outstandingBalance),
        familyCount: p.familyCount,
        publicCount: p.publicCount,
        morningCount: p.morningCount,
        afternoonCount: p.afternoonCount,
        eveningCount: p.eveningCount,
        preferredShift,
        topSlot: topSlotEntry ? formatSlotTime(topSlotEntry[0]) : "—",
        uniqueCustomers,
        repeatCustomers,
        cancellationCount: p.cancellationCount,
        cancellationRate:
          p.totalAllBookings > 0
            ? Math.round((p.cancellationCount / p.totalAllBookings) * 100)
            : 0,
        avgBookingValue:
          p.bookingsCount > 0 ? Math.round(p.revenue / p.bookingsCount) : 0,
        avgGroupSize:
          p.bookingsCount > 0 ? Math.round((p.swimmersCount / p.bookingsCount) * 10) / 10 : 0,
        percentage: Math.round((p.bookingsCount / totalKnownBookings) * 100),
      };
    });

  const placeSlotMatrix = placeDistribution.slice(0, 8).map((p) => ({
    place: p.place,
    morningCount: p.morningCount,
    afternoonCount: p.afternoonCount,
    eveningCount: p.eveningCount,
    topSlot: p.topSlot,
    preferredShift: p.preferredShift,
    bookingsCount: p.bookingsCount,
  }));

  const maxPlaceBookings = Math.max(1, ...placeDistribution.map((p) => p.bookingsCount));
  const topPlace = placeDistribution.length > 0 ? placeDistribution[0] : null;
  const uniquePlacesCount = placeDistribution.length;

  return {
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
      memberSwimmers,
      outstandingBalanceTotal,
      refundsCount: refunds.length,
      refundsApprovedTotal,
      depositsRefundedTotal,
      netRevenue,
      totalExpenses,
      expensesCount: expenses.length,
      netProfit,
      profitMarginPct,
      expensesByCategory,
      collectionEfficiency,
      avgBookingValue,
      avgSwimmerValue,
      walkInsCount: walkIns.length,
      memberPassesCount: memberPasses.length,
      addonOrdersCount: addonOrders.length,
      posFeeRevenue: posSummary.feeRevenue,
      posSaleRevenue: posSummary.saleRevenue,
      posRentalRevenue: posSummary.rentalRevenue,
      posUnitsSold: posSummary.totalUnitsSold,
      topPlace,
      uniquePlacesCount,
      unspecifiedBookingsCount: unspecifiedPlaceRow?.bookingsCount || 0,
    },
    operatingHours: {
      openHour,
      publicEndHour,
      closeHour,
      maxCapacity,
    },
    dailyTrends,
    maxDayRevenue,
    hourlyDistribution,
    maxSlotSwimmers,
    durationBuckets,
    dayOfWeekTrends,
    maxDayOfWeekRevenue,
    sessionMix,
    posSummary,
    posProductBreakdown,
    paymentMethods,
    statusBreakdown,
    placeDistribution,
    placeSlotMatrix,
    maxPlaceBookings,
    topPlace,
    uniquePlacesCount,
  };
}
