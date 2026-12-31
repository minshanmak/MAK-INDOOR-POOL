import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getPoolDateTime } from "@/lib/timezone";
import { doesPhoneMatch } from "@/lib/phone";

export async function POST(req: NextRequest) {
  try {
    const { bookingId, phone, reason } = await req.json();

    if (!bookingId || !phone || !reason || !String(reason).trim()) {
      return NextResponse.json(
        {
          error:
            "Booking ID, registered phone number, and cancellation reason are required.",
        },
        { status: 400 }
      );
    }

    const booking = await prisma.booking.findUnique({
      where: { id: String(bookingId).trim() },
    });

    if (!booking) {
      return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    }

    if (booking.status === "CANCELLED") {
      return NextResponse.json(
        { error: "Booking is already cancelled." },
        { status: 400 }
      );
    }

    if (booking.status !== "CONFIRMED") {
      return NextResponse.json(
        { error: `Cannot cancel a booking with status ${booking.status}.` },
        { status: 400 }
      );
    }

    if (booking.checkInStatus !== "PENDING") {
      return NextResponse.json(
        { error: "Cannot request cancellation after session check-in." },
        { status: 400 }
      );
    }

    if (!doesPhoneMatch(booking.customerPhone, phone)) {
      return NextResponse.json(
        { error: "Authorization failed for this booking." },
        { status: 403 }
      );
    }

    if (booking.cancellationReason?.includes("[REQUESTED BY CUSTOMER]")) {
      return NextResponse.json(
        {
          error:
            "A cancellation request has already been submitted for this booking and is pending management review.",
        },
        { status: 409 }
      );
    }

    const settings = await prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
    });
    const cutoffHours = settings?.cancellationCutoffHours ?? 12;
    const bookingDateTime = getPoolDateTime(booking.bookingDate, booking.startTime);
    const hoursUntilBooking = (bookingDateTime.getTime() - Date.now()) / (1000 * 60 * 60);

    if (hoursUntilBooking < cutoffHours) {
      return NextResponse.json(
        {
          error: `Online cancellation requests must be submitted at least ${cutoffHours} hours before session start. Please contact pool management at the counter.`,
        },
        { status: 400 }
      );
    }

    const cleanReason = String(reason).trim().slice(0, 500);

    // Note: The slot remains reserved until authorized cancellation approval!
    const updated = await prisma.booking.update({
      where: { id: booking.id },
      data: {
        cancellationReason: `[REQUESTED BY CUSTOMER]: ${cleanReason}`,
      },
    });

    await prisma.auditLog.create({
      data: {
        entityType: "BOOKING",
        entityId: booking.id,
        action: "UPDATE",
        performedByUserId: null,
        userRole: "CUSTOMER",
        details: `Customer requested cancellation with reason: "${cleanReason}". Slot remains locked pending owner approval.`,
      },
    });

    return NextResponse.json({
      success: true,
      message:
        "Cancellation request received. Our management team will review and contact you regarding the refund policy.",
      booking: updated,
    });
  } catch (err: any) {
    console.error("Cancel request error:", err);
    return NextResponse.json(
      { error: "Failed to submit cancellation request." },
      { status: 500 }
    );
  }
}
