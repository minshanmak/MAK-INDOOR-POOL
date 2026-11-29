import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate, getPoolTime } from "@/lib/timezone";
import { nextSequentialReceiptNumber, timeToMinutes } from "@/lib/booking-engine";
import { doesPhoneMatch, normalizeIndianPhone10 } from "@/lib/phone";
import { admitMemberPass, checkMemberSwimEligibility } from "@/lib/memberships";
import {
  computeValidatedAddonLines,
  persistAddonOrdersAndPayments,
} from "@/lib/counter-addons";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_VIEW)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  let rawCode = searchParams.get("code")?.trim() || "";

  if (!rawCode) {
    return NextResponse.json(
      { error: "Scan code or booking ID is required." },
      { status: 400 }
    );
  }

  if (rawCode.includes("http://") || rawCode.includes("https://")) {
    try {
      const parsedUrl = new URL(rawCode);
      rawCode =
        parsedUrl.searchParams.get("code") ||
        parsedUrl.searchParams.get("ref") ||
        rawCode;
    } catch {
      // Keep rawCode
    }
  }

  const cleanCode = rawCode.trim();
  const normPhone10 = normalizeIndianPhone10(cleanCode);
  const cleanUpper = cleanCode.replace(/[\s_]+/g, "-").toUpperCase();

  let booking = null;

  // 1. Exact QR token or exact Booking ID match
  booking = await prisma.booking.findFirst({
    where: {
      OR: [{ qrToken: cleanCode }, { id: cleanCode }, { id: cleanUpper }],
    },
    include: {
      customer: true,
      payments: { orderBy: { createdAt: "desc" } },
    },
  });

  // 2. If 10-digit phone lookup, find latest booking for that subscriber
  if (!booking && normPhone10) {
    const candidates = await prisma.booking.findMany({
      where: {
        customerPhone: { endsWith: normPhone10 },
      },
      orderBy: [{ bookingDate: "desc" }, { startTime: "desc" }],
      include: {
        customer: true,
        payments: { orderBy: { createdAt: "desc" } },
      },
      take: 10,
    });
    booking =
      candidates.find((b) => doesPhoneMatch(b.customerPhone, normPhone10)) || null;
  }

  // 3. Partial booking ID suffix (minimum 6 characters so short digits can't collide)
  if (!booking && cleanUpper.length >= 6) {
    booking = await prisma.booking.findFirst({
      where: { id: { endsWith: cleanUpper } },
      orderBy: [{ bookingDate: "desc" }, { startTime: "desc" }],
      include: {
        customer: true,
        payments: { orderBy: { createdAt: "desc" } },
      },
    });
  }

  if (!booking) {
    // Fallback: Check Member Passes by qrToken, pass ID, or mobile phone
    let memberPass = await prisma.memberPass.findFirst({
      where: {
        OR: [{ qrToken: cleanCode }, { id: cleanCode }, { id: cleanUpper }],
      },
      include: { plan: true },
    });
    if (!memberPass && normPhone10) {
      const mCandidates = await prisma.memberPass.findMany({
        where: { customerPhone: { endsWith: normPhone10 } },
        orderBy: { createdAt: "desc" },
        include: { plan: true },
        take: 10,
      });
      memberPass = mCandidates.find((m) => doesPhoneMatch(m.customerPhone, normPhone10)) || null;
    }

    if (memberPass) {
      const eligibility = await checkMemberSwimEligibility(memberPass, new Date());
      return NextResponse.json({
        kind: "MEMBER_PASS",
        valid: eligibility.eligible,
        alreadyAdmitted: eligibility.alreadyCheckedIn,
        timingStatus: eligibility.eligible ? "ON_TIME" : "DIFFERENT_DATE",
        timingMessage: eligibility.reason || `Valid Member Pass (${memberPass.plan?.name})`,
        memberPass,
      });
    }

    return NextResponse.json(
      { error: "Invalid Pass: No booking or member pass found matching this code." },
      { status: 404 }
    );
  }

  const now = new Date();
  const todayStr = getPoolDate(now);
  const currentTimeStr = getPoolTime(now);
  const currentMinutes = timeToMinutes(currentTimeStr);
  const startMinutes = timeToMinutes(booking.startTime);
  const endMinutes = timeToMinutes(booking.endTime);

  const isToday = booking.bookingDate === todayStr;

  let timingStatus: "ON_TIME" | "EARLY" | "LATE" | "DIFFERENT_DATE" = "ON_TIME";
  let timingMessage = "Scheduled for today";

  if (!isToday) {
    timingStatus = "DIFFERENT_DATE";
    timingMessage = `Pass is for ${booking.bookingDate} (Not today)`;
  } else if (currentMinutes < startMinutes - 45) {
    timingStatus = "EARLY";
    timingMessage = `Arrived early. Slot starts at ${booking.startTime}`;
  } else if (currentMinutes > endMinutes + 30) {
    timingStatus = "LATE";
    timingMessage = `Slot ended at ${booking.endTime}`;
  } else {
    timingStatus = "ON_TIME";
    timingMessage = `Session Active (${booking.startTime} – ${booking.endTime})`;
  }

  return NextResponse.json({
    kind: "BOOKING",
    valid: booking.status !== "CANCELLED",
    booking: {
      id: booking.id,
      qrToken: booking.qrToken,
      type: booking.type,
      status: booking.status,
      checkInStatus: booking.checkInStatus,
      admittedAt: booking.admittedAt,
      bookingDate: booking.bookingDate,
      startTime: booking.startTime,
      endTime: booking.endTime,
      durationHours: booking.durationHours,
      guestCount: booking.guestCount,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      customerPlace: booking.customerPlace,
      totalAmount: booking.totalAmount,
      totalPaid: booking.totalPaid,
      balanceAmount: booking.balanceAmount,
      paymentStatus: booking.paymentStatus,
    },
    isToday,
    timingStatus,
    timingMessage,
    alreadyAdmitted: booking.checkInStatus === "CHECKED_IN",
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !hasPermission(user.role, user.permissions, PERMISSIONS.WALKIN_MANAGE) &&
    !hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_EDIT)
  ) {
    return NextResponse.json(
      { error: "Forbidden: Admission permission required" },
      { status: 403 }
    );
  }

  const body = await req.json();
  const {
    kind = "BOOKING",
    bookingId,
    memberPassId,
    paymentMethod = "CASH",
    collectedAmount = 0,
    addons,
    lockerNumber,
  } = body;

  if (kind === "MEMBER_PASS" && memberPassId) {
    try {
      const result = await admitMemberPass({
        memberPassId: String(memberPassId),
        staffUserId: user.userId,
        userRole: user.role,
        lockerNumber: lockerNumber || null,
        addons,
        paymentMethod,
      });
      return NextResponse.json({
        success: true,
        kind: "MEMBER_PASS",
        message: `${result.pass.customerName} admitted via Member Pass!`,
        memberPass: result.pass,
        checkIn: result.checkIn,
      });
    } catch (err: any) {
      return NextResponse.json(
        { error: err.message || "Failed to admit member pass." },
        { status: 400 }
      );
    }
  }

  if (!bookingId) {
    return NextResponse.json({ error: "bookingId is required." }, { status: 400 });
  }

  const collected = Number(collectedAmount || 0);
  if (!Number.isFinite(collected) || collected < 0) {
    return NextResponse.json(
      { error: "Collected amount cannot be negative." },
      { status: 400 }
    );
  }

  const computedAddons = await computeValidatedAddonLines(addons);
  const totalCounterCollect = collected + computedAddons.totalFee + computedAddons.totalDeposit;

  if (
    totalCounterCollect > 0 &&
    !hasPermission(user.role, user.permissions, PERMISSIONS.PAYMENTS_CREATE)
  ) {
    return NextResponse.json(
      { error: "Forbidden: You lack permission to collect counter balance payments." },
      { status: 403 }
    );
  }

  const allowedMethod =
    paymentMethod === "UPI" || paymentMethod === "GATEWAY" ? paymentMethod : "CASH";
  const todayStr = getPoolDate(new Date());
  const resolvedLocker = lockerNumber
    ? String(lockerNumber).trim().slice(0, 20)
    : computedAddons.lockerNumber;

  try {
    const updatedBooking = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
      });

      if (!booking) {
        throw new Error("Booking not found.");
      }
      if (booking.status === "CANCELLED") {
        throw new Error("Cannot admit: Booking has been cancelled.");
      }
      if (booking.bookingDate !== todayStr) {
        const isPast = booking.bookingDate < todayStr;
        throw new Error(
          `Cannot admit: Pass is for ${booking.bookingDate} (${isPast ? "Past Date" : "Future Date"}), not today (${todayStr}). Please reschedule or update the session date to today first.`
        );
      }
      if (booking.checkInStatus === "CHECKED_IN") {
        const admittedStr = booking.admittedAt
          ? `${getPoolTime(booking.admittedAt)} IST`
          : "earlier";
        throw new Error(`Customer was already admitted at ${admittedStr}.`);
      }
      if (collected > booking.balanceAmount + 0.01) {
        throw new Error(
          `Collected amount (₹${collected}) exceeds pending balance (₹${booking.balanceAmount}).`
        );
      }

      const admittedAt = new Date();
      const newTotalPaid = Math.round((booking.totalPaid + collected) * 100) / 100;
      const newBalance = Math.max(
        0,
        Math.round((booking.totalAmount - newTotalPaid) * 100) / 100
      );
      const newPaymentStatus =
        newBalance <= 0.01 ? "PAID" : newTotalPaid > 0 ? "PARTIAL" : "UNPAID";

      // Atomic conditional check-in prevents duplicate admission under parallel scans
      const claimed = await tx.booking.updateMany({
        where: {
          id: booking.id,
          checkInStatus: "PENDING",
          status: { not: "CANCELLED" },
        },
        data: {
          checkInStatus: "CHECKED_IN",
          admittedAt,
          admittedByUserId: user.userId,
          totalPaid: newTotalPaid,
          balanceAmount: newBalance,
          paymentStatus: newPaymentStatus,
          ...(resolvedLocker ? { lockerNumber: resolvedLocker } : {}),
        },
      });

      if (claimed.count !== 1) {
        throw new Error("Pass was already admitted or modified concurrently.");
      }

      if (collected > 0) {
        const trxRef = `ADM-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
        await tx.payment.create({
          data: {
            bookingId: booking.id,
            amount: collected,
            method: allowedMethod,
            category: "SWIM",
            status: "SUCCESS",
            transactionRef: trxRef,
            recordedByUserId: user.userId,
          },
        });
      }

      if (computedAddons.lines.length > 0) {
        await persistAddonOrdersAndPayments(tx, {
          lines: computedAddons.lines,
          bookingId: booking.id,
          defaultLocker: resolvedLocker,
          paymentMethod: allowedMethod,
          staffUserId: user.userId,
        });
      }

      if (totalCounterCollect > 0) {
        const cleanDate = booking.bookingDate.replace(/-/g, "");
        const receiptNumber = await nextSequentialReceiptNumber(tx, cleanDate);
        await tx.receipt.create({
          data: {
            receiptNumber,
            bookingId: booking.id,
            customerName: booking.customerName,
            customerPhone: booking.customerPhone,
            totalAmount: booking.totalAmount + computedAddons.totalFee + computedAddons.totalDeposit,
            paidAmount: newTotalPaid + computedAddons.totalFee + computedAddons.totalDeposit,
            balanceAmount: newBalance,
            paymentMethod: allowedMethod,
            itemsSummary: JSON.stringify([
              ...(collected > 0 ? [{ label: "Booking Balance", amount: collected }] : []),
              ...computedAddons.lines.map((l) => ({
                label: `${l.itemName} x${l.quantity}`,
                amount: l.feeTotal + l.depositTotal,
              })),
            ]),
          },
        });
      }

      const updated = await tx.booking.findUnique({ where: { id: booking.id } });

      await tx.auditLog.create({
        data: {
          entityType: "BOOKING",
          entityId: booking.id,
          action: "UPDATE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `Booking ${booking.id} admitted for ${booking.guestCount} guests.${
            collected > 0 ? ` Collected balance ₹${collected} via ${allowedMethod}.` : ""
          }`,
        },
      });

      return updated!;
    });

    return NextResponse.json({
      success: true,
      message: `${updatedBooking.customerName} (${updatedBooking.guestCount} Guests) admitted successfully!`,
      booking: updatedBooking,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to admit booking." },
      { status: 400 }
    );
  }
}
