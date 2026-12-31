import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { paymentGateway, verifySimulatedOrderId } from "@/lib/payments/payment-gateway";
import {
  calculateBookingPrice,
  resolvePricingConfig,
} from "@/lib/pricing";
import { timeToMinutes } from "@/lib/booking-engine";
import { normalizeIndianPhone10 } from "@/lib/phone";
import { isValidContactEmail } from "@/lib/settings-validation";
import { verifyOtpProofToken } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate, getPoolHour } from "@/lib/timezone";
import { getSafeClientError } from "@/lib/api-error";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      orderId,
      paymentId,
      signature,
      bookingId,
      amount,
      holdToken,
      paymentOption,
      otpProofToken,
      bookingDetails,
    } = body;

    if (!orderId || (!paymentId && paymentGateway.getProviderName() !== "CASHFREE")) {
      return NextResponse.json(
        { error: "Missing required payment verification parameters." },
        { status: 400 }
      );
    }
    const resolvedPaymentId = String(paymentId || `cf_verify_${orderId}`);

    // Checkout flow confirming a SlotHold atomically after verified payment
    if (holdToken && bookingDetails) {
      const {
        bookingType,
        date,
        startTime,
        endTime,
        guestCount,
        customerName,
        customerPhone,
        customerEmail,
        customerPlace,
        notes,
      } = bookingDetails;

      const normPhone = normalizeIndianPhone10(customerPhone);
      if (!normPhone) {
        return NextResponse.json(
          { error: "Valid 10-digit mobile number is required." },
          { status: 400 }
        );
      }

      const otpValid = await verifyOtpProofToken(
        otpProofToken,
        normPhone,
        "NEW_BOOKING"
      );
      if (!otpValid) {
        return NextResponse.json(
          { error: "Phone OTP verification required." },
          { status: 403 }
        );
      }

      const cleanName = String(customerName ?? "").trim();
      if (cleanName.length < 2 || cleanName.length > 80) {
        return NextResponse.json(
          { error: "Full name must be between 2 and 80 characters." },
          { status: 400 }
        );
      }
      const cleanEmail = customerEmail ? String(customerEmail).trim() : "";
      if (cleanEmail && !isValidContactEmail(cleanEmail)) {
        return NextResponse.json(
          { error: "Please enter a valid email address." },
          { status: 400 }
        );
      }
      const cleanPlace = customerPlace ? String(customerPlace).trim().slice(0, 80) : undefined;
      const cleanNotes = notes ? String(notes).trim().slice(0, 300) : undefined;

      // Reject stale dates/times on public checkout
      const now = new Date();
      const todayStr = getPoolDate(now);
      const currentHour = getPoolHour(now);
      const startHour = parseInt(String(startTime).split(":")[0], 10);
      if (date < todayStr || (date === todayStr && startHour <= currentHour)) {
        return NextResponse.json(
          { error: "Selected slot time has already passed." },
          { status: 400 }
        );
      }

      const settings = await prisma.poolSetting.findUnique({
        where: { id: "singleton_settings" },
      });
      if (settings?.maintenanceMode) {
        return NextResponse.json(
          {
            error:
              settings.maintenanceMessage ||
              "Pool is temporarily closed for scheduled maintenance.",
          },
          { status: 400 }
        );
      }
      const pricingConfig = resolvePricingConfig(settings);

      const startMin = timeToMinutes(startTime);
      const endMin = timeToMinutes(endTime);
      const durationHours = (endMin - startMin) / 60;
      if (Number.isNaN(durationHours) || durationHours <= 0) {
        return NextResponse.json(
          { error: "Invalid time window for booking." },
          { status: 400 }
        );
      }

      const calc = calculateBookingPrice(
        bookingType,
        durationHours,
        Number(guestCount),
        pricingConfig
      );
      const expectedAmount =
        bookingType === "FAMILY"
          ? paymentOption === "FULL"
            ? calc.totalPrice
            : calc.advanceRequired
          : calc.totalPrice;

      if (
        paymentGateway.isSimulated() &&
        !verifySimulatedOrderId(String(orderId), String(holdToken), expectedAmount)
      ) {
        return NextResponse.json(
          { error: "Untrusted or expired checkout order reference." },
          { status: 400 }
        );
      }

      const result = await paymentGateway.verifyAndRecordPayment({
        orderId: String(orderId),
        paymentId: resolvedPaymentId,
        signature: typeof signature === "string" ? signature : undefined,
        bookingId: "NEW_HOLD_CHECKOUT",
        amount: expectedAmount,
        holdBookingInput: {
          holdToken: String(holdToken),
          bookingType,
          date,
          startTime,
          endTime,
          guestCount: Number(guestCount),
          customerName: cleanName,
          customerPhone: normPhone,
          customerEmail: cleanEmail || undefined,
          customerPlace: cleanPlace,
          notes: cleanNotes,
          isStaffCreated: false,
        },
      });

      if (!result.success) {
        return NextResponse.json(
          { error: result.error || "Payment verification failed." },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        transactionRef: result.transactionRef,
        isDuplicate: result.isDuplicate,
        booking: result.booking,
      });
    }

    // Existing booking balance payment flow (requires staff permission or customer OTP proof)
    if (!bookingId || !amount) {
      return NextResponse.json(
        { error: "Missing bookingId or payment amount." },
        { status: 400 }
      );
    }

    const existingBooking = await prisma.booking.findUnique({
      where: { id: String(bookingId) },
    });
    if (!existingBooking) {
      return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    }
    const session = await getCurrentUser();
    const isStaffAllowed =
      session &&
      hasPermission(session.role, session.permissions, PERMISSIONS.PAYMENTS_CREATE);
    const customerNorm = normalizeIndianPhone10(existingBooking.customerPhone);
    const otpOk = customerNorm
      ? await verifyOtpProofToken(otpProofToken, customerNorm, "LOOKUP")
      : false;
    if (!isStaffAllowed && !otpOk) {
      return NextResponse.json(
        { error: "Authentication or verified OTP session required for balance payment." },
        { status: 401 }
      );
    }

    const numericAmount = Number(amount);
    if (
      paymentGateway.isSimulated() &&
      !verifySimulatedOrderId(String(orderId), existingBooking.id, numericAmount)
    ) {
      return NextResponse.json(
        { error: "Untrusted payment order reference." },
        { status: 400 }
      );
    }

    const result = await paymentGateway.verifyAndRecordPayment({
      orderId: String(orderId),
      paymentId: resolvedPaymentId,
      signature: typeof signature === "string" ? signature : undefined,
      bookingId: String(bookingId),
      amount: numericAmount,
    });

    if (!result.success) {
      return NextResponse.json(
        { error: result.error || "Payment verification failed." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      transactionRef: result.transactionRef,
      isDuplicate: result.isDuplicate,
      booking: result.booking,
    });
  } catch (err: any) {
    console.error("Payment verification error:", err);
    return NextResponse.json(
      { error: getSafeClientError(err, "Error processing payment callback.") },
      { status: 400 }
    );
  }
}
