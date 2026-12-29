import { NextRequest, NextResponse } from "next/server";
import { checkAvailability, getDaySlotsAvailability, timeToMinutes } from "@/lib/booking-engine";
import { calculateBookingPrice, resolvePricingConfig } from "@/lib/pricing";
import { POOL_SETTING_CORE_SELECT, prisma } from "@/lib/prisma";
import { isValidIsoDate, isValidTimeSlot } from "@/lib/phone";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawType = (searchParams.get("type") || "PUBLIC").toUpperCase();
    const bookingType = rawType === "FAMILY" ? "FAMILY" : rawType === "PUBLIC" ? "PUBLIC" : null;
    const date = searchParams.get("date");
    const startTime = searchParams.get("startTime");
    const endTime = searchParams.get("endTime");
    const rawGuestsParam = searchParams.get("guests");
    const parsedGuests = rawGuestsParam === null ? 1 : Number(rawGuestsParam);
    if (!Number.isInteger(parsedGuests) || parsedGuests < 1 || parsedGuests > 200) {
      return NextResponse.json(
        { error: "Guest count must be a whole number between 1 and 200." },
        { status: 400 }
      );
    }
    const guestCount = parsedGuests;

    if (!bookingType) {
      return NextResponse.json({ error: "Invalid booking type." }, { status: 400 });
    }

    if (!date || !isValidIsoDate(date)) {
      return NextResponse.json(
        { error: "Missing or invalid date parameter (expected YYYY-MM-DD)." },
        { status: 400 }
      );
    }

    const [daySlots, settings] = await Promise.all([
      getDaySlotsAvailability(date, bookingType),
      prisma.poolSetting.findUnique({
        where: { id: "singleton_settings" },
        select: POOL_SETTING_CORE_SELECT,
      }),
    ]);
    const holdTtlMinutes = settings?.holdTtlMinutes || 15;
    const maxCapacity = settings?.maxCapacity ?? 25;

    if (!startTime || !endTime) {
      return NextResponse.json({
        available: true,
        slots: daySlots,
        holdTtlMinutes,
        maxCapacity,
      });
    }

    if (!isValidTimeSlot(startTime) || !isValidTimeSlot(endTime, true)) {
      return NextResponse.json(
        { error: "Invalid startTime or endTime format (expected HH:mm)." },
        { status: 400 }
      );
    }

    const avail = await checkAvailability({
      bookingType,
      date,
      startTime,
      endTime,
      guestCount,
    });

    const startMin = timeToMinutes(startTime);
    const endMin = timeToMinutes(endTime);
    const durationHours =
      !Number.isNaN(startMin) && !Number.isNaN(endMin)
        ? (endMin - startMin) / 60
        : 0;

    let pricing = null;
    if (avail.available && durationHours > 0 && guestCount > 0) {
      pricing = calculateBookingPrice(
        bookingType,
        durationHours,
        guestCount,
        resolvePricingConfig(settings)
      );
    }

    return NextResponse.json({
      ...avail,
      pricing,
      slots: daySlots,
      holdTtlMinutes,
      maxCapacity,
    });
  } catch (err: any) {
    console.error("Availability error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to check availability." },
      { status: 500 }
    );
  }
}
