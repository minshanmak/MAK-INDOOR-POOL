import { prisma } from "@/lib/prisma";
import { getPoolDayBounds } from "@/lib/timezone";

export interface DailyExpectedFigures {
  expectedCash: number;
  expectedUpi: number;
  expectedGateway: number;
  totalExpected: number;
  grossCash: number;
  grossUpi: number;
  cashRefunds: number;
  upiRefunds: number;
  cashDepositRefunds: number;
  upiDepositRefunds: number;
  cashExpenses: number;
  upiExpenses: number;
  totalDayExpenses: number;
  totalGuests: number;
  bookingsCount: number;
  walkInsCount: number;
  memberVisitsCount: number;
}

/**
 * Computes net expected drawer collections (gross payments minus processed cash/UPI
 * refunds, returned locker/equipment deposits, and cash/UPI expenses paid out of drawer)
 * and guest counts for an IST date.
 */
export async function calculateDailyExpectedFigures(
  date: string
): Promise<DailyExpectedFigures> {
  const { startOfDay, endOfDay } = getPoolDayBounds(date);

  const [
    rawPayments,
    rawProcessedRefunds,
    returnedDeposits,
    dayExpenses,
    bookings,
    walkIns,
    memberCheckInsCount,
  ] = await Promise.all([
    prisma.payment.findMany({
      where: {
        createdAt: { gte: startOfDay, lte: endOfDay },
        status: "SUCCESS",
      },
      include: {
        booking: { select: { isTest: true } },
        walkIn: { select: { isTest: true } },
      },
    }),
    prisma.refund.findMany({
      where: {
        status: "PROCESSED",
        OR: [
          { processedAt: { gte: startOfDay, lte: endOfDay } },
          { processedAt: null, updatedAt: { gte: startOfDay, lte: endOfDay } },
        ],
      },
      include: {
        payment: { select: { method: true } },
        booking: { select: { isTest: true } },
      },
    }),
    prisma.addonOrder.findMany({
      where: {
        depositStatus: "REFUNDED",
        returnedAt: { gte: startOfDay, lte: endOfDay },
      },
      select: { depositTotal: true, refundMethod: true, paymentMethod: true },
    }),
    prisma.expense.findMany({
      where: { expenseDate: date },
      select: { amount: true, paymentMethod: true, paidFromDrawer: true },
    }),
    prisma.booking.findMany({
      where: { bookingDate: date, status: { in: ["CONFIRMED", "COMPLETED"] }, isTest: false },
    }),
    prisma.walkIn.findMany({
      where: { createdAt: { gte: startOfDay, lte: endOfDay }, isTest: false },
    }),
    prisma.memberCheckIn.count({
      where: { checkInTime: { gte: startOfDay, lte: endOfDay } },
    }),
  ]);

  const payments = rawPayments.filter((p) => !p.booking?.isTest && !p.walkIn?.isTest);
  const processedRefunds = rawProcessedRefunds.filter((r) => !r.booking?.isTest);

  const detectRefundChannel = (r: {
    transactionRef?: string | null;
    payment?: { method: string } | null;
  }) => {
    const refUpper = (r.transactionRef || "").toUpperCase();
    if (refUpper.startsWith("UPI:") || refUpper.includes("UPI")) return "UPI";
    if (refUpper.startsWith("CASH:") || refUpper.includes("CASH")) return "CASH";
    if (refUpper.startsWith("GATEWAY:") || refUpper.includes("GATEWAY") || refUpper.includes("RZP")) {
      return "GATEWAY";
    }
    if (r.payment?.method === "GATEWAY") return "GATEWAY";
    if (r.payment?.method === "UPI") return "UPI";
    return "CASH";
  };

  const cashRefunds = processedRefunds
    .filter((r) => detectRefundChannel(r) === "CASH")
    .reduce((s, r) => s + r.approvedAmount, 0);
  const upiRefunds = processedRefunds
    .filter((r) => detectRefundChannel(r) === "UPI")
    .reduce((s, r) => s + r.approvedAmount, 0);
  const gatewayRefunds = processedRefunds
    .filter((r) => detectRefundChannel(r) === "GATEWAY")
    .reduce((s, r) => s + r.approvedAmount, 0);

  const cashDepositRefunds = returnedDeposits
    .filter((d) => (d.refundMethod || d.paymentMethod || "CASH").toUpperCase() === "CASH")
    .reduce((s, d) => s + d.depositTotal, 0);
  const upiDepositRefunds = returnedDeposits
    .filter((d) => (d.refundMethod || d.paymentMethod || "").toUpperCase() === "UPI")
    .reduce((s, d) => s + d.depositTotal, 0);

  const cashExpenses = dayExpenses
    .filter((e) => e.paidFromDrawer && e.paymentMethod === "CASH")
    .reduce((s, e) => s + e.amount, 0);
  const upiExpenses = dayExpenses
    .filter((e) => e.paidFromDrawer && e.paymentMethod === "UPI")
    .reduce((s, e) => s + e.amount, 0);
  const totalDayExpenses = dayExpenses.reduce((s, e) => s + e.amount, 0);

  const grossCash = payments
    .filter((p) => p.method === "CASH")
    .reduce((s, p) => s + p.amount, 0);
  const grossUpi = payments
    .filter((p) => p.method === "UPI")
    .reduce((s, p) => s + p.amount, 0);
  const grossGateway = payments
    .filter((p) => p.method === "GATEWAY")
    .reduce((s, p) => s + p.amount, 0);

  const expectedCash =
    Math.round((grossCash - cashRefunds - cashDepositRefunds - cashExpenses) * 100) / 100;
  const expectedUpi =
    Math.round((grossUpi - upiRefunds - upiDepositRefunds - upiExpenses) * 100) / 100;
  const expectedGateway = Math.round((grossGateway - gatewayRefunds) * 100) / 100;

  const totalGuests =
    bookings.reduce((s, b) => s + b.guestCount, 0) +
    walkIns.reduce((s, w) => s + w.visitorCount, 0) +
    memberCheckInsCount;

  return {
    expectedCash,
    expectedUpi,
    expectedGateway,
    totalExpected: Math.round((expectedCash + expectedUpi + expectedGateway) * 100) / 100,
    grossCash,
    grossUpi,
    cashRefunds: Math.round((cashRefunds + cashDepositRefunds) * 100) / 100,
    upiRefunds: Math.round((upiRefunds + upiDepositRefunds) * 100) / 100,
    cashDepositRefunds,
    upiDepositRefunds,
    cashExpenses: Math.round(cashExpenses * 100) / 100,
    upiExpenses: Math.round(upiExpenses * 100) / 100,
    totalDayExpenses: Math.round(totalDayExpenses * 100) / 100,
    totalGuests,
    bookingsCount: bookings.length,
    walkInsCount: walkIns.length,
    memberVisitsCount: memberCheckInsCount,
  };
}
