import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getPoolDateTime } from "@/lib/timezone";
import { doesPhoneMatch, normalizeIndianPhone10 } from "@/lib/phone";
import { createOtpProofToken } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { phone, otp, userJsonUrl, purpose = "LOOKUP" } = body;

    let last10: string | null = null;

    if (userJsonUrl) {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(String(userJsonUrl).trim());
      } catch {
        return NextResponse.json(
          { error: "Invalid Phone.Email verification URL." },
          { status: 400 }
        );
      }

      if (
        parsedUrl.protocol !== "https:" ||
        parsedUrl.hostname !== "user.phone.email" ||
        parsedUrl.pathname.length <= 1
      ) {
        return NextResponse.json(
          { error: "Untrusted verification host." },
          { status: 400 }
        );
      }

      const peRes = await fetch(parsedUrl.toString(), { cache: "no-store" });
      if (!peRes.ok) {
        return NextResponse.json(
          { error: "Failed to verify phone token with Phone.Email." },
          { status: 502 }
        );
      }

      const peData = await peRes.json();
      const rawCountry = String(peData?.user_country_code || "").replace(/\D/g, "");
      if (rawCountry && rawCountry !== "91") {
        return NextResponse.json(
          { error: "Only Indian (+91) mobile numbers are supported." },
          { status: 400 }
        );
      }

      const rawPhone = peData?.user_phone_number ?? peData?.phone_no;
      last10 = normalizeIndianPhone10(rawPhone ? String(rawPhone) : "");
      if (!last10) {
        return NextResponse.json(
          { error: "Phone.Email did not return a valid 10-digit Indian mobile number." },
          { status: 400 }
        );
      }
    } else {
      if (!phone || !otp) {
        return NextResponse.json(
          { error: "Both mobile number and verification code are required." },
          { status: 400 }
        );
      }

      last10 = normalizeIndianPhone10(phone);
      if (!last10) {
        return NextResponse.json(
          { error: "Please enter a valid 10-digit mobile number." },
          { status: 400 }
        );
      }
      const cleanOtp = String(otp).trim();
      const now = new Date();

      const otpRecord = await prisma.otpVerification.findUnique({
        where: { phone: last10 },
      });

      if (!otpRecord) {
        return NextResponse.json(
          {
            error:
              "No verification code requested for this number. Please request an OTP first.",
          },
          { status: 400 }
        );
      }

      if (now > otpRecord.expiresAt) {
        return NextResponse.json(
          { error: "Verification code has expired. Please request a new code." },
          { status: 400 }
        );
      }

      if (otpRecord.attempts >= 5) {
        return NextResponse.json(
          {
            error:
              "Too many incorrect attempts. Please request a new verification code.",
          },
          { status: 429 }
        );
      }

      // Atomic conditional match + delete avoids concurrent OTP brute-force race conditions
      const consumed = await prisma.otpVerification.deleteMany({
        where: {
          phone: last10,
          code: cleanOtp,
          attempts: { lt: 5 },
          expiresAt: { gt: now },
        },
      });

      if (consumed.count !== 1) {
        const inc = await prisma.otpVerification.updateMany({
          where: { phone: last10, attempts: { lt: 5 } },
          data: { attempts: { increment: 1 } },
        });
        if (inc.count === 0) {
          return NextResponse.json(
            {
              error:
                "Too many incorrect attempts. Please request a new verification code.",
            },
            { status: 429 }
          );
        }

        return NextResponse.json(
          { error: "Invalid verification code. Please check and try again." },
          { status: 400 }
        );
      }
    }

    const normalizedPurpose = purpose === "NEW_BOOKING" ? "NEW_BOOKING" : "LOOKUP";
    const otpProofToken = await createOtpProofToken(last10, normalizedPurpose);

    if (normalizedPurpose === "NEW_BOOKING") {
      return NextResponse.json({
        success: true,
        verified: true,
        phone: last10,
        otpProofToken,
        message: "Mobile number verified successfully.",
      });
    }

    const settings = await prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
    });

    const rawBookings = await prisma.booking.findMany({
      where: {
        customerPhone: { endsWith: last10 },
      },
      include: {
        payments: { orderBy: { createdAt: "desc" } },
        receipts: { orderBy: { issuedAt: "desc" } },
        refunds: true,
      },
      orderBy: [{ bookingDate: "desc" }, { startTime: "asc" }],
    });

    const matchingBookings = rawBookings.filter((b) =>
      doesPhoneMatch(b.customerPhone, last10)
    );

    if (matchingBookings.length === 0) {
      return NextResponse.json(
        { error: "No bookings found matching this mobile number." },
        { status: 404 }
      );
    }

    const bookings = await Promise.all(
      matchingBookings.map(async (b) => {
        let qrToken = b.qrToken;
        if (!qrToken) {
          qrToken = `MAKPASS-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
          await prisma.booking
            .update({ where: { id: b.id }, data: { qrToken } })
            .catch(() => {});
        }

        const bookingDateTime = getPoolDateTime(b.bookingDate, b.startTime);
        const hoursUntilBooking =
          (bookingDateTime.getTime() - Date.now()) / (1000 * 60 * 60);

        const canReschedule =
          b.status === "CONFIRMED" &&
          b.checkInStatus === "PENDING" &&
          hoursUntilBooking >= (settings?.rescheduleCutoffHours ?? 6);

        const canCancel =
          b.status === "CONFIRMED" &&
          b.checkInStatus === "PENDING" &&
          !b.cancellationReason?.includes("[REQUESTED BY CUSTOMER]") &&
          hoursUntilBooking >= (settings?.cancellationCutoffHours ?? 12);

        return {
          booking: {
            id: b.id,
            type: b.type,
            status: b.status,
            bookingDate: b.bookingDate,
            startTime: b.startTime,
            endTime: b.endTime,
            durationHours: b.durationHours,
            guestCount: b.guestCount,
            totalAmount: b.totalAmount,
            advanceRequired: b.advanceRequired,
            totalPaid: b.totalPaid,
            balanceAmount: b.balanceAmount,
            paymentStatus: b.paymentStatus,
            customerName: b.customerName,
            customerPhone: b.customerPhone,
            customerEmail: b.customerEmail,
            customerPlace: b.customerPlace,
            qrToken,
            checkInStatus: b.checkInStatus,
            notes: b.notes,
            cancellationReason: b.cancellationReason,
            createdAt: b.createdAt,
          },
          payments: b.payments,
          receipts: b.receipts,
          refunds: b.refunds,
          policy: {
            canReschedule,
            canCancel,
            hoursUntilBooking: Math.round(hoursUntilBooking * 10) / 10,
            rescheduleCutoffHours: settings?.rescheduleCutoffHours ?? 6,
            cancellationCutoffHours: settings?.cancellationCutoffHours ?? 12,
          },
        };
      })
    );

    return NextResponse.json({
      success: true,
      phone: last10,
      otpProofToken,
      bookings,
    });
  } catch (err: any) {
    console.error("verify-otp error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to verify code." },
      { status: 500 }
    );
  }
}
