import { NextRequest, NextResponse } from "next/server";
import { confirmBooking, timeToMinutes } from "@/lib/booking-engine";
import { prisma } from "@/lib/prisma";
import { calculateBookingPrice, resolvePricingConfig } from "@/lib/pricing";
import { getCurrentUser } from "@/lib/session";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { isValidIsoDate, isValidTimeSlot, normalizeIndianPhone10 } from "@/lib/phone";
import { isValidContactEmail } from "@/lib/settings-validation";
import { normalizeTransactionRef } from "@/lib/payment-ref";
import { getPoolDate, getPoolHour } from "@/lib/timezone";
import { getSafeClientError } from "@/lib/api-error";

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
      overrideAdvanceReason,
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
      !customerPhone ||
      !customerPlace
    ) {
      return NextResponse.json(
        { error: "Please fill in all required customer, place, and booking details." },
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

    const now = new Date();
    const todayStr = getPoolDate(now);
    const currentISTHour = getPoolHour(now);
    const startHour = parseInt(startTime.split(":")[0], 10);
    if (date < todayStr) {
      return NextResponse.json(
        { error: "Cannot create counter booking for a past calendar date." },
        { status: 400 }
      );
    }
    if (!holdToken && date === todayStr && startHour <= currentISTHour) {
      return NextResponse.json(
        { error: "Cannot book a time slot that has already started or passed." },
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

    const settings = await prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
    });
    const pricingCfg = resolvePricingConfig(settings);
    const startMins = timeToMinutes(startTime);
    const endMins = timeToMinutes(endTime);
    const durationHours = (endMins - startMins) / 60;
    if (!Number.isFinite(durationHours) || durationHours <= 0) {
      return NextResponse.json(
        { error: "End time must be after start time." },
        { status: 400 }
      );
    }

    const calc = calculateBookingPrice(bookingType, durationHours, parsedGuests, pricingCfg);
    const cleanOverrideReason = String(overrideAdvanceReason || "").trim();
    const numericInitial =
      initialAmount !== undefined && initialAmount !== null ? Number(initialAmount) : 0;

    if (numericInitial < calc.advanceRequired - 0.01) {
      const canOverride =
        hasPermission(session.role, session.permissions, PERMISSIONS.BOOKINGS_EDIT) ||
        hasPermission(session.role, session.permissions, PERMISSIONS.PAYMENTS_CREATE);
      if (!canOverride) {
        return NextResponse.json(
          { error: "Forbidden: Advance override / pay-later requires payment or booking edit permission." },
          { status: 403 }
        );
      }
      if (cleanOverrideReason.length < 3) {
        return NextResponse.json(
          {
            error: `Minimum ₹${calc.advanceRequired} advance required unless a Pay-later / override reason (min 3 characters) is provided.`,
          },
          { status: 400 }
        );
      }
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
      const refCheck = normalizeTransactionRef(transactionRef);
      if (!refCheck.valid) {
        return NextResponse.json({ error: refCheck.error }, { status: 400 });
      }
      const allowedMethods = ["CASH", "UPI", "GATEWAY"] as const;
      const cleanMethod = allowedMethods.includes(paymentMethod)
        ? paymentMethod
        : "CASH";

      initialPayment = {
        amount: cleanAmt,
        method: cleanMethod,
        transactionRef: refCheck.value || `STAFF-COLL-${Date.now()}`,
      };
    }

    const cleanName = String(customerName).trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      return NextResponse.json(
        { error: "Customer name must be between 2 and 80 characters." },
        { status: 400 }
      );
    }
    const cleanPlace = String(customerPlace).trim();
    if (cleanPlace.length < 2 || cleanPlace.length > 80) {
      return NextResponse.json(
        { error: "Customer place / town must be between 2 and 80 characters." },
        { status: 400 }
      );
    }
    const cleanEmail = customerEmail ? String(customerEmail).trim() : "";
    if (cleanEmail && !isValidContactEmail(cleanEmail)) {
      return NextResponse.json(
        { error: "Please enter a valid customer email address." },
        { status: 400 }
      );
    }

    const booking = await confirmBooking({
      holdToken,
      bookingType,
      date,
      startTime,
      endTime,
      guestCount: parsedGuests,
      customerName: cleanName,
      customerPhone: normPhone,
      customerEmail: cleanEmail || undefined,
      customerPlace: cleanPlace,
      notes:
        cleanOverrideReason.length >= 3
          ? [notes ? String(notes).trim() : "", `Advance override: ${cleanOverrideReason}`]
              .filter(Boolean)
              .join(" | ")
              .slice(0, 300)
          : notes
          ? String(notes).trim().slice(0, 300)
          : undefined,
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
      { error: getSafeClientError(err, "Failed to confirm booking.") },
      { status: 400 }
    );
  }
}
