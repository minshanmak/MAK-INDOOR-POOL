import { NextRequest, NextResponse } from "next/server";
import { checkAvailability, getDaySlotsAvailability, timeToMinutes } from "@/lib/booking-engine";
import { calculateBookingPrice, DEFAULT_PRICING } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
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
    const rawGuests = Number(searchParams.get("guests") || "1");
    const guestCount = Number.isInteger(rawGuests) && rawGuests >= 1 ? rawGuests : 1;

    if (!bookingType) {
      return NextResponse.json({ error: "Invalid booking type." }, { status: 400 });
    }

    if (!date || !isValidIsoDate(date)) {
      return NextResponse.json(
        { error: "Missing or invalid date parameter (expected YYYY-MM-DD)." },
        { status: 400 }
      );
    }

    const daySlots = await getDaySlotsAvailability(date, bookingType);

    const settings = await prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
    });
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
    if (durationHours > 0 && guestCount > 0) {
      pricing = calculateBookingPrice(bookingType, durationHours, guestCount, {
        defaultPublicRate:
          settings?.defaultPublicRate || DEFAULT_PRICING.defaultPublicRate,
        defaultFamilyBaseRate:
          settings?.defaultFamilyBaseRate || DEFAULT_PRICING.defaultFamilyBaseRate,
        familyBaseGuests:
          settings?.familyBaseGuests || DEFAULT_PRICING.familyBaseGuests,
        familyExtraRate: settings?.familyExtraRate || DEFAULT_PRICING.familyExtraRate,
        familyAdvanceAmount:
          settings?.familyAdvanceAmount || DEFAULT_PRICING.familyAdvanceAmount,
      });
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
