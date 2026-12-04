import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate } from "@/lib/timezone";
import { isValidIsoDate } from "@/lib/phone";
import { calculateDailyExpectedFigures } from "@/lib/closing-metrics";

export const dynamic = "force-dynamic";

// GET: Current day collection totals vs submitted closing records
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !hasPermission(user.role, user.permissions, PERMISSIONS.CLOSING_SUBMIT) &&
    !hasPermission(user.role, user.permissions, PERMISSIONS.REPORTS_VIEW)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const requestedDate = searchParams.get("date") || getPoolDate();
  if (!isValidIsoDate(requestedDate)) {
    return NextResponse.json({ error: "Invalid date format." }, { status: 400 });
  }

  const daily = await calculateDailyExpectedFigures(requestedDate);

  const canReviewClosing = hasPermission(
    user.role,
    user.permissions,
    PERMISSIONS.CLOSING_REVIEW
  );

  const closingRecord = await prisma.endOfDayClosing.findUnique({
    where: { date: requestedDate },
    include: { closedByUser: { select: { name: true } } },
  });

  const isBlindCountPending = !canReviewClosing && !closingRecord;

  const recentClosings = await prisma.endOfDayClosing.findMany({
    orderBy: { date: "desc" },
    take: 14,
    include: { closedByUser: { select: { name: true } } },
  });

  return NextResponse.json({
    date: requestedDate,
    isBlindCountPending,
    expectedCollections: isBlindCountPending
      ? null
      : {
          cash: daily.expectedCash,
          upi: daily.expectedUpi,
          gateway: daily.expectedGateway,
          total: daily.totalExpected,
          cashRefunds: daily.cashRefunds,
          upiRefunds: daily.upiRefunds,
          cashDepositRefunds: daily.cashDepositRefunds,
          upiDepositRefunds: daily.upiDepositRefunds,
          cashExpenses: daily.cashExpenses,
          upiExpenses: daily.upiExpenses,
          totalDayExpenses: daily.totalDayExpenses,
        },
    totalGuests: daily.totalGuests,
    bookingsCount: daily.bookingsCount,
    walkInsCount: daily.walkInsCount,
    memberVisitsCount: daily.memberVisitsCount,
    closingRecord,
    recentClosings,
  });
}

// POST: Submit daily closing or Owner Review action
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }
  const { action, date, actualCash, actualUpi, notes, varianceReason } = body;

  const targetDate = date || getPoolDate();
  if (!isValidIsoDate(targetDate)) {
    return NextResponse.json({ error: "Invalid date format." }, { status: 400 });
  }

  // Owner-only action: Finalize / Sign-off closing record
  if (action === "REVIEW_CLOSING") {
    if (!hasPermission(user.role, user.permissions, PERMISSIONS.CLOSING_REVIEW)) {
      return NextResponse.json(
        { error: "Forbidden: Only the Pool Owner can verify and lock End-of-Day closings." },
        { status: 403 }
      );
    }

    const existing = await prisma.endOfDayClosing.findUnique({
      where: { date: targetDate },
    });
    if (!existing) {
      return NextResponse.json(
        { error: `No closing submission found for ${targetDate}.` },
        { status: 404 }
      );
    }

    const reviewed = await prisma.$transaction(async (tx) => {
      const saved = await tx.endOfDayClosing.update({
        where: { date: targetDate },
        data: { status: "REVIEWED" },
      });

      await tx.auditLog.create({
        data: {
          entityType: "CLOSING",
          entityId: saved.id,
          action: "APPROVE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `Owner reviewed and locked End-of-Day closing for ${targetDate}. Cash variance: ₹${saved.cashVariance}, UPI variance: ₹${saved.upiVariance}`,
        },
      });
      return saved;
    });

    return NextResponse.json({ success: true, closing: reviewed });
  }

  if (!hasPermission(user.role, user.permissions, PERMISSIONS.CLOSING_SUBMIT)) {
    return NextResponse.json(
      { error: "Forbidden: You cannot submit closing reconciliation." },
      { status: 403 }
    );
  }

  const existingClosing = await prisma.endOfDayClosing.findUnique({
    where: { date: targetDate },
  });
  if (
    existingClosing?.status === "REVIEWED" &&
    user.role !== "POOL_OWNER" &&
    user.role !== "SUPER_ADMIN"
  ) {
    return NextResponse.json(
      {
        error:
          "This day's closing has already been reviewed and locked by the Owner and cannot be overwritten by staff.",
      },
      { status: 409 }
    );
  }

  const actCash = Number(actualCash);
  const actUpi = Number(actualUpi);
  if (
    actualCash === undefined ||
    actualCash === "" ||
    actualUpi === undefined ||
    actualUpi === "" ||
    !Number.isFinite(actCash) ||
    !Number.isFinite(actUpi) ||
    actCash < 0 ||
    actUpi < 0
  ) {
    return NextResponse.json(
      { error: "Actual Cash and UPI counts must be valid non-negative amounts." },
      { status: 400 }
    );
  }

  const daily = await calculateDailyExpectedFigures(targetDate);
  const cashVariance = Math.round((actCash - daily.expectedCash) * 100) / 100;
  const upiVariance = Math.round((actUpi - daily.expectedUpi) * 100) / 100;

  if (
    (cashVariance !== 0 || upiVariance !== 0) &&
    (!varianceReason || !String(varianceReason).trim())
  ) {
    return NextResponse.json(
      {
        error:
          "A discrepancy note/reason is required whenever actual collection does not match expected.",
      },
      { status: 400 }
    );
  }

  const closing = await prisma.$transaction(async (tx) => {
    const saved = await tx.endOfDayClosing.upsert({
      where: { date: targetDate },
      create: {
        date: targetDate,
        expectedCash: daily.expectedCash,
        actualCash: actCash,
        cashVariance,
        expectedUpi: daily.expectedUpi,
        actualUpi: actUpi,
        upiVariance,
        expectedGateway: daily.expectedGateway,
        actualGateway: daily.expectedGateway,
        totalCollections: Math.round((actCash + actUpi + daily.expectedGateway) * 100) / 100,
        totalGuests: daily.totalGuests,
        closedByUserId: user.userId,
        status: "SUBMITTED",
        notes: notes ? String(notes).trim() : null,
        varianceReason: varianceReason ? String(varianceReason).trim() : null,
      },
      update: {
        expectedCash: daily.expectedCash,
        actualCash: actCash,
        cashVariance,
        expectedUpi: daily.expectedUpi,
        actualUpi: actUpi,
        upiVariance,
        expectedGateway: daily.expectedGateway,
        actualGateway: daily.expectedGateway,
        totalCollections: Math.round((actCash + actUpi + daily.expectedGateway) * 100) / 100,
        totalGuests: daily.totalGuests,
        closedByUserId: user.userId,
        status: "SUBMITTED",
        notes: notes ? String(notes).trim() : null,
        varianceReason: varianceReason ? String(varianceReason).trim() : null,
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "CLOSING",
        entityId: saved.id,
        action: existingClosing ? "UPDATE" : "CREATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Daily Closing submitted for ${targetDate}. Guests: ${daily.totalGuests}. Actual Cash: ₹${actCash} (Var: ₹${cashVariance}), Actual UPI: ₹${actUpi} (Var: ₹${upiVariance})`,
      },
    });

    return saved;
  });

  return NextResponse.json({ success: true, closing });
}
