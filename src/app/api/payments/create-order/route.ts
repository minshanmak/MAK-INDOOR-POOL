import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { paymentGateway } from "@/lib/payments/payment-gateway";
import {
  calculateBookingPrice,
  resolvePricingConfig,
} from "@/lib/pricing";
import { timeToMinutes } from "@/lib/booking-engine";
import { normalizeIndianPhone10 } from "@/lib/phone";
import { verifyOtpProofToken } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate, getPoolHour } from "@/lib/timezone";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      bookingId,
      holdToken,
      paymentOption,
      amount,
      customerName,
      customerPhone,
      customerEmail,
      otpProofToken,
    } = body;

    let authoritativeAmount = 0;
    let referenceId = "PENDING_CHECKOUT";
    let resolvedName = typeof customerName === "string" ? customerName.trim() : "Customer";
    let resolvedPhone = typeof customerPhone === "string" ? customerPhone.trim() : "";
    let resolvedEmail = typeof customerEmail === "string" && customerEmail.trim() ? customerEmail.trim() : undefined;

    if (holdToken) {
      // Authoritative pricing directly from active SlotHold + PoolSetting
      const normPhone = normalizeIndianPhone10(customerPhone);
      if (!normPhone) {
        return NextResponse.json(
          { error: "Valid 10-digit customer phone number is required." },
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
          { error: "Phone OTP verification is required before online payment." },
          { status: 403 }
        );
      }

      const hold = await prisma.slotHold.findUnique({
        where: { holdToken: String(holdToken) },
      });
      if (!hold || hold.status !== "ACTIVE" || hold.expiresAt <= new Date()) {
        return NextResponse.json(
          { error: "Slot hold has expired or is invalid. Please re-select your slot." },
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

      const now = new Date();
      const todayStr = getPoolDate(now);
      const currentHour = getPoolHour(now);
      const startHour = parseInt(String(hold.startTime).split(":")[0], 10);
      if (hold.date < todayStr || (hold.date === todayStr && startHour <= currentHour)) {
        return NextResponse.json(
          { error: "Selected slot time has already passed. Please choose an upcoming slot." },
          { status: 400 }
        );
      }

      const pricingConfig = resolvePricingConfig(settings);

      const startMin = timeToMinutes(hold.startTime);
      const endMin = timeToMinutes(hold.endTime);
      const durationHours = (endMin - startMin) / 60;
      const calc = calculateBookingPrice(
        hold.bookingType as "PUBLIC" | "FAMILY",
        durationHours,
        hold.guestCount,
        pricingConfig
      );

      if (hold.bookingType === "FAMILY") {
        authoritativeAmount =
          paymentOption === "FULL" ? calc.totalPrice : calc.advanceRequired;
      } else {
        authoritativeAmount = calc.totalPrice;
      }
      referenceId = hold.holdToken;
      resolvedPhone = normPhone;

      if (authoritativeAmount === 0) {
        return NextResponse.json({
          orderId: `order_zero_${hold.holdToken}`,
          amount: 0,
          currency: "INR",
          provider: "SIMULATED",
          isSimulated: true,
          isZeroAdvance: true,
        });
      }
    } else if (bookingId && bookingId !== "PENDING_CHECKOUT") {
      // Balance payment for an existing confirmed booking (staff session or verified OTP required)
      const booking = await prisma.booking.findUnique({
        where: { id: String(bookingId) },
      });
      if (!booking) {
        return NextResponse.json({ error: "Booking not found." }, { status: 404 });
      }

      const session = await getCurrentUser();
      const isStaffAllowed =
        session &&
        hasPermission(session.role, session.permissions, PERMISSIONS.PAYMENTS_CREATE);
      const customerNorm = normalizeIndianPhone10(booking.customerPhone);
      const otpOk = customerNorm
        ? await verifyOtpProofToken(otpProofToken, customerNorm, "LOOKUP")
        : false;
      if (!isStaffAllowed && !otpOk) {
        return NextResponse.json(
          { error: "Authentication or verified OTP session required for balance payment." },
          { status: 401 }
        );
      }

      if (booking.status === "CANCELLED") {
        return NextResponse.json(
          { error: "Cannot pay for a cancelled booking." },
          { status: 400 }
        );
      }
      if (booking.balanceAmount <= 0) {
        return NextResponse.json(
          { error: "This booking has no pending balance." },
          { status: 400 }
        );
      }

      const requested = Number(amount);
      if (
        Number.isFinite(requested) &&
        requested > 0 &&
        requested <= booking.balanceAmount
      ) {
        authoritativeAmount = Math.round(requested * 100) / 100;
      } else {
        authoritativeAmount = booking.balanceAmount;
      }
      referenceId = booking.id;
      resolvedName = booking.customerName;
      resolvedPhone = booking.customerPhone;
      resolvedEmail = booking.customerEmail || resolvedEmail;
    } else {
      return NextResponse.json(
        { error: "A valid slot hold or booking ID is required to create an order." },
        { status: 400 }
      );
    }

    if (!Number.isFinite(authoritativeAmount) || authoritativeAmount <= 0) {
      return NextResponse.json(
        { error: "Invalid payment amount." },
        { status: 400 }
      );
    }

    const order = await paymentGateway.createPaymentOrder({
      bookingId: referenceId,
      amount: authoritativeAmount,
      customerName: resolvedName,
      customerPhone: resolvedPhone,
      customerEmail: resolvedEmail,
    });

    return NextResponse.json(order);
  } catch (err: any) {
    console.error("Create payment order error:", err);
    return NextResponse.json(
      { error: "Failed to create payment order." },
      { status: 500 }
    );
  }
}
