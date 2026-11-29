import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { paymentGateway } from "@/lib/payments/payment-gateway";
import {
  calculateBookingPrice,
  DEFAULT_PRICING,
  type PricingConfig,
} from "@/lib/pricing";
import { timeToMinutes } from "@/lib/booking-engine";
import { normalizeIndianPhone10 } from "@/lib/phone";
import { verifyOtpProofToken } from "@/lib/auth";
import { getPoolDate, getPoolHour } from "@/lib/timezone";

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

    if (!orderId || !paymentId) {
      return NextResponse.json(
        { error: "Missing required payment verification parameters." },
        { status: 400 }
      );
    }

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
      const pricingConfig: PricingConfig = {
        defaultPublicRate:
          settings?.defaultPublicRate || DEFAULT_PRICING.defaultPublicRate,
        defaultFamilyBaseRate:
          settings?.defaultFamilyBaseRate || DEFAULT_PRICING.defaultFamilyBaseRate,
        familyBaseGuests:
          settings?.familyBaseGuests || DEFAULT_PRICING.familyBaseGuests,
        familyExtraRate: settings?.familyExtraRate || DEFAULT_PRICING.familyExtraRate,
        familyAdvanceAmount:
          settings?.familyAdvanceAmount || DEFAULT_PRICING.familyAdvanceAmount,
      };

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

      const result = await paymentGateway.verifyAndRecordPayment({
        orderId: String(orderId),
        paymentId: String(paymentId),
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
          customerName,
          customerPhone: normPhone,
          customerEmail,
          customerPlace,
          notes,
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

    // Existing booking balance payment flow
    if (!bookingId || !amount) {
      return NextResponse.json(
        { error: "Missing bookingId or payment amount." },
        { status: 400 }
      );
    }

    const result = await paymentGateway.verifyAndRecordPayment({
      orderId: String(orderId),
      paymentId: String(paymentId),
      signature: typeof signature === "string" ? signature : undefined,
      bookingId: String(bookingId),
      amount: Number(amount),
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
      { error: err.message || "Error processing payment callback." },
      { status: 400 }
    );
  }
}
