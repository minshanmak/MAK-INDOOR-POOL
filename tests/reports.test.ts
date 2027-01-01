import { describe, it, expect } from "vitest";
import { buildReportsAnalytics, normalizePlaceName } from "@/lib/reports-analytics";

describe("Reports Analytics Engine", () => {
  const defaultSettings = {
    openHour: 9,
    publicEndHour: 16,
    closeHour: 23,
    maxCapacity: 25,
  };

  it("distributes multi-hour bookings across every covered hour and includes walk-ins & members", () => {
    const result = buildReportsAnalytics({
      settings: defaultSettings,
      startDate: "2026-11-30",
      endDate: "2026-11-30",
      bookings: [
        {
          id: "BK-1",
          bookingDate: "2026-11-30",
          startTime: "18:00",
          endTime: "21:00",
          durationHours: 3,
          type: "FAMILY",
          status: "CONFIRMED",
          guestCount: 15,
          totalAmount: 5400,
          totalPaid: 3000,
          balanceAmount: 2400,
          customerPhone: "9800000001",
          customerPlace: "Moonniyur",
        },
      ],
      walkIns: [
        {
          id: "WI-1",
          visitorCount: 5,
          durationHours: 1,
          collectedAmount: 750,
          checkInTime: new Date("2026-11-30T10:15:00+05:30"),
          plannedEndTime: new Date("2026-11-30T11:15:00+05:30"),
        },
      ],
      memberCheckIns: [
        {
          id: "MEM-IN-1",
          durationHours: 1,
          checkInTime: new Date("2026-11-30T10:30:00+05:30"),
          plannedEndTime: new Date("2026-11-30T11:30:00+05:30"),
        },
      ],
      payments: [
        { amount: 3000, method: "GATEWAY", category: "SWIM", createdAt: new Date("2026-11-30T12:00:00+05:30") },
        { amount: 750, method: "CASH", category: "SWIM", createdAt: new Date("2026-11-30T10:15:00+05:30") },
      ],
      refunds: [],
      expenses: [
        { expenseDate: "2026-11-30", category: "ELECTRICITY", amount: 1200 },
      ],
      memberPasses: [],
      addonOrders: [],
    });

    // Hours 18:00, 19:00, and 20:00 must each show 15 swimmers & ₹1000 proportional revenue
    const slot18 = result.hourlyDistribution.find((s) => s.slot === "18:00");
    const slot19 = result.hourlyDistribution.find((s) => s.slot === "19:00");
    const slot20 = result.hourlyDistribution.find((s) => s.slot === "20:00");
    expect(slot18?.swimmers).toBe(15);
    expect(slot19?.swimmers).toBe(15);
    expect(slot20?.swimmers).toBe(15);
    expect(slot19?.revenue).toBe(1000);
    expect(slot19?.utilizationPct).toBe(100);

    // 10:00 AM window should include 5 walk-ins + 1 member = 6 swimmers
    const slot10 = result.hourlyDistribution.find((s) => s.slot === "10:00");
    expect(slot10?.walkInSwimmers).toBe(5);
    expect(slot10?.memberSwimmers).toBe(1);
    expect(slot10?.swimmers).toBe(6);
    expect(slot10?.utilizationPct).toBe(24); // 6 / 25

    // P&L summary
    expect(result.summary.netRevenue).toBe(3750);
    expect(result.summary.totalExpenses).toBe(1200);
    expect(result.summary.netProfit).toBe(2550);
    expect(result.summary.totalSwimmers).toBe(21); // 15 + 5 + 1
  });

  it("normalizes places, counts repeat customers, tracks cancellations, and maps place-slot shifts", () => {
    expect(normalizePlaceName("  tirurangadi   road ")).toBe("Tirurangadi Road");
    expect(normalizePlaceName("")).toBe("Unspecified");

    const result = buildReportsAnalytics({
      settings: defaultSettings,
      bookings: [
        {
          id: "B1",
          bookingDate: "2026-11-30",
          startTime: "19:00",
          endTime: "20:00",
          durationHours: 1,
          type: "FAMILY",
          status: "CONFIRMED",
          guestCount: 12,
          totalAmount: 1500,
          totalPaid: 750,
          balanceAmount: 750,
          customerPhone: "9800011111",
          customerPlace: "  moonniyur ",
        },
        {
          id: "B2",
          bookingDate: "2026-11-30",
          startTime: "19:00",
          endTime: "21:00",
          durationHours: 2,
          type: "FAMILY",
          status: "CONFIRMED",
          guestCount: 14,
          totalAmount: 3400,
          totalPaid: 3400,
          balanceAmount: 0,
          customerPhone: "+91 9800011111",
          customerPlace: "MOONNIYUR",
        },
        {
          id: "B3",
          bookingDate: "2026-11-30",
          startTime: "10:00",
          endTime: "11:00",
          durationHours: 1,
          type: "PUBLIC",
          status: "CANCELLED",
          guestCount: 4,
          totalAmount: 600,
          totalPaid: 0,
          balanceAmount: 0,
          customerPhone: "9800022222",
          customerPlace: "Chelari",
        },
        {
          id: "B4",
          bookingDate: "2026-11-30",
          startTime: "10:00",
          endTime: "11:00",
          durationHours: 1,
          type: "PUBLIC",
          status: "CONFIRMED",
          guestCount: 3,
          totalAmount: 450,
          totalPaid: 450,
          balanceAmount: 0,
          customerPhone: "9800033333",
          customerPlace: "",
        },
      ],
      walkIns: [],
      memberCheckIns: [],
      payments: [],
      refunds: [],
      expenses: [],
      memberPasses: [],
      addonOrders: [],
    });

    // Unspecified should be excluded from topPlace and placeDistribution
    expect(result.summary.unspecifiedBookingsCount).toBe(1);
    expect(result.topPlace?.place).toBe("Moonniyur");
    expect(result.topPlace?.bookingsCount).toBe(2);
    expect(result.topPlace?.uniqueCustomers).toBe(1);
    expect(result.topPlace?.repeatCustomers).toBe(1);
    expect(result.topPlace?.preferredShift).toBe("Evening");
    expect(result.topPlace?.topSlot).toBe("07:00 PM");
    expect(result.topPlace?.revenue).toBe(4150);

    const chelari = result.placeDistribution.find((p) => p.place === "Chelari");
    expect(chelari?.cancellationCount).toBe(1);
    expect(chelari?.cancellationRate).toBe(100);
  });

  it("summarizes POS products/rentals, excludes NO_SHOW from swimmers, and deducts returned deposits", () => {
    const result = buildReportsAnalytics({
      settings: defaultSettings,
      startDate: "2026-12-31",
      endDate: "2026-12-31",
      bookings: [
        {
          id: "NS-1",
          bookingDate: "2026-12-31",
          startTime: "16:00",
          endTime: "17:00",
          durationHours: 1,
          type: "FAMILY",
          status: "NO_SHOW",
          guestCount: 10,
          totalAmount: 1500,
          totalPaid: 750,
          balanceAmount: 750,
          customerPhone: "9800044444",
          customerPlace: "Moonniyur",
        },
      ],
      walkIns: [],
      memberCheckIns: [],
      memberPasses: [],
      payments: [
        { amount: 750, method: "GATEWAY", category: "SWIM", createdAt: new Date("2026-12-31T10:00:00+05:30") },
        { amount: 250, method: "CASH", category: "ADDON", createdAt: new Date("2026-12-31T11:00:00+05:30") },
        { amount: 100, method: "CASH", category: "DEPOSIT", createdAt: new Date("2026-12-31T11:00:00+05:30") },
        { amount: 150, method: "UPI", category: "OVERSTAY", createdAt: new Date("2026-12-31T12:00:00+05:30") },
      ],
      refunds: [],
      expenses: [],
      addonOrders: [
        {
          id: "AO-1",
          itemName: "Swim Cap",
          category: "SALE",
          quantity: 2,
          unitPrice: 50,
          feeTotal: 100,
          depositTotal: 0,
          depositStatus: "NONE",
          createdAt: new Date("2026-12-31T11:00:00+05:30"),
        },
        {
          id: "AO-2",
          itemName: "Swim Cap",
          category: "SALE",
          quantity: 1,
          unitPrice: 50,
          feeTotal: 50,
          depositTotal: 0,
          depositStatus: "NONE",
          createdAt: new Date("2026-12-31T11:30:00+05:30"),
        },
        {
          id: "AO-3",
          itemName: "Swimwear Rental",
          category: "RENTAL",
          quantity: 1,
          unitPrice: 100,
          feeTotal: 100,
          depositTotal: 0,
          depositStatus: "NONE",
          createdAt: new Date("2026-12-31T12:00:00+05:30"),
        },
        {
          id: "AO-4",
          itemName: "Locker Key Deposit",
          category: "DEPOSIT",
          quantity: 1,
          unitPrice: 0,
          feeTotal: 0,
          depositTotal: 100,
          depositStatus: "REFUNDED",
          returnedAt: new Date("2026-12-31T13:00:00+05:30"),
          createdAt: new Date("2026-12-31T11:00:00+05:30"),
        },
      ],
    });

    // NO_SHOW excluded from swimmers & active booked sessions, counted in statusBreakdown & pending balance
    expect(result.summary.totalSwimmers).toBe(0);
    expect(result.summary.familyBookingsCount).toBe(0);
    expect(result.statusBreakdown.noShow).toBe(1);
    expect(result.summary.outstandingBalanceTotal).toBe(750);

    // POS breakdown aggregates Swim Cap x3 = ₹150 and keeps Overstay separate
    expect(result.posSummary.totalUnitsSold).toBe(5);
    expect(result.posSummary.saleRevenue).toBe(150);
    expect(result.posSummary.rentalRevenue).toBe(100);
    expect(result.posSummary.feeRevenue).toBe(250);
    expect(result.posSummary.depositsCollected).toBe(100);
    expect(result.posSummary.depositsRefunded).toBe(100);
    expect(result.sessionMix.addons.addonFeeRevenue).toBe(250);
    expect(result.sessionMix.addons.overstayRevenue).toBe(150);

    const swimCap = result.posProductBreakdown.find((p) => p.itemName === "Swim Cap");
    expect(swimCap?.quantitySold).toBe(3);
    expect(swimCap?.feeRevenue).toBe(150);

    // Gross 1250 - 100 returned deposit = Net 1150
    expect(result.summary.totalRevenue).toBe(1250);
    expect(result.summary.depositsRefundedTotal).toBe(100);
    expect(result.summary.netRevenue).toBe(1150);
    expect(result.summary.netProfit).toBe(1150);
  });
});
