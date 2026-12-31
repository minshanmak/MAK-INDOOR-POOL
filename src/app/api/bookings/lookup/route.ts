import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getPoolDateTime } from "@/lib/timezone";
import { doesPhoneMatch, normalizeIndianPhone10 } from "@/lib/phone";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawBookingId =
      searchParams.get("bookingId") ||
      searchParams.get("ref") ||
      searchParams.get("id");
    const rawPhone = searchParams.get("phone");

    if (!rawBookingId || !rawPhone) {
      return NextResponse.json(
        {
          error:
            "Both Booking Reference ID and registered Phone Number are required for verification.",
        },
        { status: 400 }
      );
    }

    if (!normalizeIndianPhone10(rawPhone)) {
      return NextResponse.json(
        { error: "Please enter a valid 10-digit phone number." },
        { status: 400 }
      );
    }

    // Normalize booking ID (handles spaces, hyphens, and casing e.g. "MAK 20261124 001" -> "MAK-20261124-001")
    const cleanBookingId = decodeURIComponent(rawBookingId)
      .trim()
      .replace(/[\s_]+/g, "-")
      .toUpperCase();

    const booking = await prisma.booking.findUnique({
      where: { id: cleanBookingId },
      include: {
        payments: {
          orderBy: { createdAt: "desc" },
        },
        receipts: {
          orderBy: { issuedAt: "desc" },
        },
        refunds: true,
      },
    });

    if (!booking) {
      return NextResponse.json(
        { error: "No booking found with this reference ID." },
        { status: 404 }
      );
    }

    if (!doesPhoneMatch(booking.customerPhone, rawPhone)) {
      return NextResponse.json(
        {
          error:
            "Verification failed. The phone number does not match this booking record.",
        },
        { status: 403 }
      );
    }

    // Auto-generate qrToken if missing on legacy records
    let qrToken = booking.qrToken;
    if (!qrToken) {
      qrToken = `MAKPASS-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
      await prisma.booking.update({
        where: { id: booking.id },
        data: { qrToken },
      });
    }

    const settings = await prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
    });

    const bookingDateTime = getPoolDateTime(booking.bookingDate, booking.startTime);
    const hoursUntilBooking = (bookingDateTime.getTime() - Date.now()) / (1000 * 60 * 60);
    const canReschedule =
      booking.status === "CONFIRMED" &&
      booking.checkInStatus === "PENDING" &&
      hoursUntilBooking >= (settings?.rescheduleCutoffHours ?? 6);

    const canCancel =
      booking.status === "CONFIRMED" &&
      booking.checkInStatus === "PENDING" &&
      !booking.cancellationReason?.includes("[REQUESTED BY CUSTOMER]") &&
      hoursUntilBooking >= (settings?.cancellationCutoffHours ?? 12);

    return NextResponse.json({
      booking: {
        id: booking.id,
        type: booking.type,
        status: booking.status,
        bookingDate: booking.bookingDate,
        startTime: booking.startTime,
        endTime: booking.endTime,
        durationHours: booking.durationHours,
        guestCount: booking.guestCount,
        totalAmount: booking.totalAmount,
        advanceRequired: booking.advanceRequired,
        totalPaid: booking.totalPaid,
        balanceAmount: booking.balanceAmount,
        paymentStatus: booking.paymentStatus,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        customerEmail: booking.customerEmail,
        customerPlace: booking.customerPlace,
        qrToken,
        checkInStatus: booking.checkInStatus,
        notes: booking.notes,
        cancellationReason: booking.cancellationReason,
        createdAt: booking.createdAt,
      },
      payments: booking.payments,
      receipts: booking.receipts,
      refunds: booking.refunds,
      policy: {
        canReschedule,
        canCancel,
        hoursUntilBooking: Math.round(hoursUntilBooking * 10) / 10,
        rescheduleCutoffHours: settings?.rescheduleCutoffHours ?? 6,
        cancellationCutoffHours: settings?.cancellationCutoffHours ?? 12,
      },
    });
  } catch (err: any) {
    console.error("Booking lookup error:", err);
    return NextResponse.json(
      { error: "Failed to look up booking." },
      { status: 500 }
    );
  }
}
