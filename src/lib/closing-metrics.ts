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
  totalGuests: number;
  bookingsCount: number;
  walkInsCount: number;
  memberVisitsCount: number;
}

/**
 * Computes net expected drawer collections (gross payments minus processed cash/UPI
 * refunds and returned locker/equipment deposits) and guest counts for an IST date.
 */
export async function calculateDailyExpectedFigures(
  date: string
): Promise<DailyExpectedFigures> {
  const { startOfDay, endOfDay } = getPoolDayBounds(date);

  const [payments, processedRefunds, returnedDeposits, bookings, walkIns, memberCheckInsCount] =
    await Promise.all([
      prisma.payment.findMany({
        where: {
          createdAt: { gte: startOfDay, lte: endOfDay },
          status: "SUCCESS",
        },
      }),
      prisma.refund.findMany({
        where: {
          status: "PROCESSED",
          updatedAt: { gte: startOfDay, lte: endOfDay },
        },
        include: { payment: { select: { method: true } } },
      }),
      prisma.addonOrder.findMany({
        where: {
          depositStatus: "REFUNDED",
          returnedAt: { gte: startOfDay, lte: endOfDay },
        },
        select: { depositTotal: true, refundMethod: true, paymentMethod: true },
      }),
      prisma.booking.findMany({
        where: { bookingDate: date, status: { not: "CANCELLED" } },
      }),
      prisma.walkIn.findMany({
        where: { createdAt: { gte: startOfDay, lte: endOfDay } },
      }),
      prisma.memberCheckIn.count({
        where: { checkInTime: { gte: startOfDay, lte: endOfDay } },
      }),
    ]);

  const detectRefundChannel = (r: {
    transactionRef?: string | null;
    payment?: { method: string } | null;
  }) => {
    const refUpper = (r.transactionRef || "").toUpperCase();
    if (refUpper.includes("UPI")) return "UPI";
    if (refUpper.includes("CASH")) return "CASH";
    return r.payment?.method || "CASH";
  };

  const cashRefunds = processedRefunds
    .filter((r) => detectRefundChannel(r) === "CASH")
    .reduce((s, r) => s + r.approvedAmount, 0);
  const upiRefunds = processedRefunds
    .filter((r) => detectRefundChannel(r) === "UPI")
    .reduce((s, r) => s + r.approvedAmount, 0);

  const cashDepositRefunds = returnedDeposits
    .filter((d) => (d.refundMethod || d.paymentMethod || "CASH").toUpperCase() === "CASH")
    .reduce((s, d) => s + d.depositTotal, 0);
  const upiDepositRefunds = returnedDeposits
    .filter((d) => (d.refundMethod || d.paymentMethod || "").toUpperCase() === "UPI")
    .reduce((s, d) => s + d.depositTotal, 0);

  const grossCash = payments
    .filter((p) => p.method === "CASH")
    .reduce((s, p) => s + p.amount, 0);
  const grossUpi = payments
    .filter((p) => p.method === "UPI")
    .reduce((s, p) => s + p.amount, 0);
  const grossGateway = payments
    .filter((p) => p.method === "GATEWAY")
    .reduce((s, p) => s + p.amount, 0);

  const expectedCash = Math.round((grossCash - cashRefunds - cashDepositRefunds) * 100) / 100;
  const expectedUpi = Math.round((grossUpi - upiRefunds - upiDepositRefunds) * 100) / 100;
  const expectedGateway = Math.round(grossGateway * 100) / 100;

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
    totalGuests,
    bookingsCount: bookings.length,
    walkInsCount: walkIns.length,
    memberVisitsCount: memberCheckInsCount,
  };
}
