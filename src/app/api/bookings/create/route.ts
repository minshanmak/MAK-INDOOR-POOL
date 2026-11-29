import { NextRequest, NextResponse } from "next/server";
import { confirmBooking } from "@/lib/booking-engine";
import { getCurrentUser } from "@/lib/session";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { isValidIsoDate, isValidTimeSlot, normalizeIndianPhone10 } from "@/lib/phone";
import { getPoolDate } from "@/lib/timezone";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      holdToken,
      bookingType,
      date: rawDate,
      bookingDate: rawBookingDate,
      startTime,
      endTime,
      guestCount,
      customerName,
      customerPhone,
      customerEmail,
      customerPlace,
      notes,
      isStaffCreated,
      paymentMethod,
      initialAmount,
      transactionRef,
    } = body;

    const date = rawDate || rawBookingDate;

    // Require authenticated counter/admin session here so unauthenticated callers
    // cannot confirm free/cash bookings bypassing the payment gateway.
    const session = await getCurrentUser();
    if (!isStaffCreated || !session) {
      return NextResponse.json(
        { error: "Staff authentication required or complete payment checkout to confirm." },
        { status: !session ? 401 : 403 }
      );
    }

    if (!hasPermission(session.role, session.permissions, PERMISSIONS.BOOKINGS_CREATE)) {
      return NextResponse.json(
        { error: "You lack permission to create staff bookings." },
        { status: 403 }
      );
    }

    if (
      !bookingType ||
      !date ||
      !startTime ||
      !endTime ||
      !guestCount ||
      !customerName ||
      !customerPhone
    ) {
      return NextResponse.json(
        { error: "Please fill in all required customer and booking details." },
        { status: 400 }
      );
    }

    if (bookingType !== "PUBLIC" && bookingType !== "FAMILY") {
      return NextResponse.json({ error: "Invalid booking type." }, { status: 400 });
    }

    if (
      !isValidIsoDate(date) ||
      !isValidTimeSlot(startTime) ||
      !isValidTimeSlot(endTime, true)
    ) {
      return NextResponse.json(
        { error: "Invalid date or time slot format." },
        { status: 400 }
      );
    }

    const todayStr = getPoolDate(new Date());
    if (date < todayStr) {
      return NextResponse.json(
        { error: "Cannot create counter booking for a past calendar date." },
        { status: 400 }
      );
    }

    const parsedGuests = Number(guestCount);
    if (!Number.isInteger(parsedGuests) || parsedGuests < 1) {
      return NextResponse.json(
        { error: "Guest count must be a positive whole number." },
        { status: 400 }
      );
    }

    const normPhone = normalizeIndianPhone10(customerPhone);
    if (!normPhone) {
      return NextResponse.json(
        { error: "Please enter a valid 10-digit mobile number." },
        { status: 400 }
      );
    }

    let initialPayment = undefined;
    if (initialAmount !== undefined && initialAmount !== null && Number(initialAmount) !== 0) {
      const cleanAmt = Number(initialAmount);
      if (!Number.isFinite(cleanAmt) || cleanAmt < 0) {
        return NextResponse.json(
          { error: "Initial payment amount cannot be negative or invalid." },
          { status: 400 }
        );
      }
      if (!hasPermission(session.role, session.permissions, PERMISSIONS.PAYMENTS_CREATE)) {
        return NextResponse.json(
          { error: "You lack permission to record payments." },
          { status: 403 }
        );
      }
      const allowedMethods = ["CASH", "UPI", "GATEWAY"] as const;
      const cleanMethod = allowedMethods.includes(paymentMethod)
        ? paymentMethod
        : "CASH";

      initialPayment = {
        amount: cleanAmt,
        method: cleanMethod,
        transactionRef: transactionRef || `STAFF-COLL-${Date.now()}`,
      };
    }

    const booking = await confirmBooking({
      holdToken,
      bookingType,
      date,
      startTime,
      endTime,
      guestCount: parsedGuests,
      customerName: String(customerName).trim(),
      customerPhone: normPhone,
      customerEmail: customerEmail ? String(customerEmail).trim() : undefined,
      customerPlace: customerPlace ? String(customerPlace).trim() : undefined,
      notes: notes ? String(notes).trim() : undefined,
      isStaffCreated: true,
      createdByUserId: session.userId,
      initialPayment,
    });

    return NextResponse.json({
      success: true,
      bookingId: booking.id,
      booking,
    });
  } catch (err: any) {
    console.error("Booking creation error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to confirm booking." },
      { status: 400 }
    );
  }
}
