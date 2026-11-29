import { NextRequest, NextResponse } from "next/server";
import { createTemporaryHold } from "@/lib/booking-engine";
import { isValidIsoDate, isValidTimeSlot } from "@/lib/phone";
import { getPoolDate, getPoolHour } from "@/lib/timezone";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { bookingType, startTime, endTime, guestCount } = body;
    const date = body.date || body.bookingDate;

    if (!bookingType || !date || !startTime || !endTime || !guestCount) {
      return NextResponse.json(
        { error: "Missing required booking slot details." },
        { status: 400 }
      );
    }

    if (bookingType !== "PUBLIC" && bookingType !== "FAMILY") {
      return NextResponse.json(
        { error: "Invalid booking type." },
        { status: 400 }
      );
    }

    if (
      !isValidIsoDate(date) ||
      !isValidTimeSlot(startTime) ||
      !isValidTimeSlot(endTime, true)
    ) {
      return NextResponse.json(
        { error: "Invalid date or time format." },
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

    const now = new Date();
    const todayStr = getPoolDate(now);
    const currentISTHour = getPoolHour(now);
    const startHour = parseInt(startTime.split(":")[0], 10);

    if (date < todayStr || (date === todayStr && startHour <= currentISTHour)) {
      return NextResponse.json(
        { error: "Cannot reserve a slot that has already started or passed." },
        { status: 400 }
      );
    }

    const hold = await createTemporaryHold({
      bookingType,
      date,
      startTime,
      endTime,
      guestCount: parsedGuests,
    });

    return NextResponse.json({
      success: true,
      holdToken: hold.holdToken,
      expiresAt: hold.expiresAt,
      holdTtlMinutes: hold.holdTtlMinutes,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Could not reserve temporary slot hold." },
      { status: 400 }
    );
  }
}
