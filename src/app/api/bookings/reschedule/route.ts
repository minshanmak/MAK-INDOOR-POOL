import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkAvailability, timeToMinutes } from "@/lib/booking-engine";
import { calculateBookingPrice, resolvePricingConfig } from "@/lib/pricing";
import { notificationService } from "@/lib/notifications";
import { getPoolDate, getPoolDateTime, getPoolHour } from "@/lib/timezone";
import { doesPhoneMatch, isValidIsoDate, isValidTimeSlot } from "@/lib/phone";

export async function POST(req: NextRequest) {
  try {
    const { bookingId, phone, newDate, newStartTime, newEndTime } = await req.json();

    if (!bookingId || !phone || !newDate || !newStartTime || !newEndTime) {
      return NextResponse.json(
        { error: "Missing required rescheduling details." },
        { status: 400 }
      );
    }

    if (
      !isValidIsoDate(newDate) ||
      !isValidTimeSlot(newStartTime) ||
      !isValidTimeSlot(newEndTime, true)
    ) {
      return NextResponse.json(
        { error: "Invalid new date or time format." },
        { status: 400 }
      );
    }

    const now = new Date();
    const todayStr = getPoolDate(now);
    const currentISTHour = getPoolHour(now);
    const newStartHour = parseInt(newStartTime.split(":")[0], 10);
    if (
      newDate < todayStr ||
      (newDate === todayStr && newStartHour <= currentISTHour)
    ) {
      return NextResponse.json(
        { error: "Cannot reschedule to a date or time that has already passed." },
        { status: 400 }
      );
    }

    const booking = await prisma.booking.findUnique({
      where: { id: String(bookingId).trim() },
    });

    if (!booking) {
      return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    }

    if (!doesPhoneMatch(booking.customerPhone, phone)) {
      return NextResponse.json(
        { error: "Authorization failed for this booking." },
        { status: 403 }
      );
    }

    if (booking.status !== "CONFIRMED") {
      return NextResponse.json(
        { error: `Only confirmed bookings can be rescheduled (current status: ${booking.status}).` },
        { status: 400 }
      );
    }

    if (booking.checkInStatus !== "PENDING") {
      return NextResponse.json(
        { error: "Cannot reschedule after a session has already checked in or completed." },
        { status: 400 }
      );
    }

    const settings = await prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
    });
    const bookingDateTime = getPoolDateTime(booking.bookingDate, booking.startTime);
    const hoursUntilBooking = (bookingDateTime.getTime() - Date.now()) / (1000 * 60 * 60);
    const cutoff = settings?.rescheduleCutoffHours ?? 6;

    if (hoursUntilBooking < cutoff) {
      return NextResponse.json(
        {
          error: `Rescheduling is allowed only up to ${cutoff} hours before booking start time. (Current: ${Math.round(hoursUntilBooking * 10) / 10}h remaining)`,
        },
        { status: 400 }
      );
    }

    // Check availability of new slot excluding the booking being rescheduled
    const avail = await checkAvailability({
      bookingType: booking.type as "PUBLIC" | "FAMILY",
      date: newDate,
      startTime: newStartTime,
      endTime: newEndTime,
      guestCount: booking.guestCount,
      excludeBookingId: booking.id,
    });

    if (!avail.available) {
      return NextResponse.json(
        { error: avail.reason || "The requested new time slot is not available." },
        { status: 400 }
      );
    }

    const startMin = timeToMinutes(newStartTime);
    const endMin = timeToMinutes(newEndTime);
    const durationHours = (endMin - startMin) / 60;

    const pricing = calculateBookingPrice(
      booking.type as "PUBLIC" | "FAMILY",
      durationHours,
      booking.guestCount,
      resolvePricingConfig(settings)
    );

    if (pricing.totalPrice < booking.totalPaid - 0.01) {
      return NextResponse.json(
        {
          error: `Rescheduled slot total (₹${pricing.totalPrice}) is less than ₹${booking.totalPaid} already paid. Keep at least the paid value or request cancellation & partial refund.`,
        },
        { status: 400 }
      );
    }

    const newBalance = Math.max(
      0,
      Math.round((pricing.totalPrice - booking.totalPaid) * 100) / 100
    );
    const newPaymentStatus =
      newBalance <= 0.01 ? "PAID" : booking.totalPaid > 0 ? "PARTIAL" : "UNPAID";

    const updated = await prisma.$transaction(async (tx) => {
      const b = await tx.booking.update({
        where: { id: booking.id },
        data: {
          bookingDate: newDate,
          startTime: newStartTime,
          endTime: newEndTime,
          durationHours,
          basePrice: pricing.basePrice,
          extraGuestPrice: pricing.extraGuestPrice,
          totalAmount: pricing.totalPrice,
          advanceRequired: pricing.advanceRequired,
          balanceAmount: newBalance,
          paymentStatus: newPaymentStatus,
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "BOOKING",
          entityId: b.id,
          action: "UPDATE",
          performedByUserId: null,
          userRole: "CUSTOMER",
          details: `Rescheduled from ${booking.bookingDate} (${booking.startTime}-${booking.endTime}) to ${newDate} (${newStartTime}-${newEndTime}). New total: ₹${pricing.totalPrice}, Balance: ₹${newBalance}`,
        },
      });

      return b;
    });

    try {
      await notificationService.cancelObsoleteReminders(booking.id);
      await notificationService.scheduleBookingReminders(updated.id);
    } catch (remErr) {
      console.error("Failed updating reminders after reschedule:", remErr);
    }

    return NextResponse.json({
      success: true,
      message: "Booking rescheduled successfully.",
      booking: updated,
    });
  } catch (err: any) {
    console.error("Booking reschedule error:", err);
    return NextResponse.json(
      { error: "Failed to reschedule booking." },
      { status: 500 }
    );
  }
}
