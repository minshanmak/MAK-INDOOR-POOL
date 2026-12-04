import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notificationService } from "@/lib/notifications";
import { doesPhoneMatch, normalizeIndianPhone10 } from "@/lib/phone";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { phone, purpose = "LOOKUP", name } = body;

    if (!phone) {
      return NextResponse.json({ error: "Mobile number is required." }, { status: 400 });
    }

    const last10 = normalizeIndianPhone10(phone);
    if (!last10) {
      return NextResponse.json(
        { error: "Please enter a valid 10-digit mobile number." },
        { status: 400 }
      );
    }

    // Cooldown check (45 seconds) to prevent SMS/WhatsApp flooding
    const existingOtp = await prisma.otpVerification.findUnique({
      where: { phone: last10 },
    });
    const cooldownThresholdMs = Date.now() + (5 * 60 - 45) * 1000;
    if (existingOtp && existingOtp.expiresAt.getTime() > cooldownThresholdMs) {
      const retrySec = Math.ceil(
        (existingOtp.expiresAt.getTime() - cooldownThresholdMs) / 1000
      );
      return NextResponse.json(
        {
          error: `Please wait ${retrySec} seconds before requesting another OTP.`,
        },
        { status: 429 }
      );
    }

    // Match bookings strictly by trailing 10 digits + phone verifier
    const candidateBookings = await prisma.booking.findMany({
      where: {
        customerPhone: { endsWith: last10 },
      },
      select: { id: true, customerName: true, customerPhone: true },
      take: 10,
    });
    const existingBookings = candidateBookings.filter((b) =>
      doesPhoneMatch(b.customerPhone, last10)
    );

    if (purpose === "LOOKUP" && existingBookings.length === 0) {
      return NextResponse.json(
        {
          error:
            "No bookings found matching this mobile number. Please check the number or book a new session.",
          notFound: true,
        },
        { status: 404 }
      );
    }

    // CSPRNG 4-digit OTP
    const code = crypto.randomInt(1000, 10000).toString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes TTL

    await prisma.otpVerification.upsert({
      where: { phone: last10 },
      create: {
        phone: last10,
        code,
        expiresAt,
        attempts: 0,
      },
      update: {
        code,
        expiresAt,
        attempts: 0,
      },
    });

    const settings = await prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
      select: { poolName: true },
    });
    const poolName = settings?.poolName || "M.A.K Indoor Pool";

    const customerName =
      (typeof name === "string" && name.trim()) ||
      existingBookings[0]?.customerName ||
      "Customer";
    const otpMsg =
      `${poolName.toUpperCase()} VERIFICATION CODE\n\n` +
      `Hello ${customerName},\n` +
      `Your one-time mobile verification code is: ${code}\n\n` +
      `This code is valid for 5 minutes. Enter this code to confirm your pool reservation.`;

    try {
      await notificationService.send({
        recipient: `+91${last10}`,
        channel: "WHATSAPP",
        templateName: "PASS_VERIFICATION_OTP",
        payload: {
          code,
          customerName,
          message: otpMsg,
        },
      });
    } catch (e) {
      console.warn("Failed sending WhatsApp OTP:", e);
    }

    try {
      await notificationService.send({
        recipient: last10,
        channel: "SMS",
        templateName: "PASS_VERIFICATION_OTP",
        payload: {
          code,
          customerName,
          message: `Your ${poolName} verification code is ${code}. Valid for 5 mins.`,
        },
      });
    } catch (e) {
      console.warn("Failed sending SMS OTP:", e);
    }

    return NextResponse.json({
      success: true,
      message: `Verification code sent to +91 ${last10}`,
      phone: last10,
      bookingsCount: existingBookings.length,
      debugOtp: process.env.NODE_ENV === "development" ? code : undefined,
    });
  } catch (err: any) {
    console.error("send-otp error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to dispatch verification code." },
      { status: 500 }
    );
  }
}
