import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate, getPoolTime } from "@/lib/timezone";
import {
  checkAvailability,
  nextSequentialReceiptNumber,
  timeToMinutes,
} from "@/lib/booking-engine";
import { calculateBookingPrice } from "@/lib/pricing";
import { notificationService } from "@/lib/notifications";
import { isValidIsoDate, isValidTimeSlot, normalizeIndianPhone10 } from "@/lib/phone";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_VIEW)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date");
  const type = searchParams.get("type");
  const status = searchParams.get("status");
  const search = searchParams.get("search");

  const where: any = {};
  if (date) where.bookingDate = date;
  if (type && type !== "ALL") where.type = type;
  if (status && status !== "ALL") where.status = status;
  if (search) {
    where.OR = [
      { id: { contains: search, mode: "insensitive" } },
      { customerName: { contains: search, mode: "insensitive" } },
      { customerPhone: { contains: search, mode: "insensitive" } },
      { customerPlace: { contains: search, mode: "insensitive" } },
      { startTime: { contains: search, mode: "insensitive" } },
    ];
  }

  const bookings = await prisma.booking.findMany({
    where,
    orderBy: [{ bookingDate: "desc" }, { startTime: "asc" }],
    include: {
      payments: true,
      receipts: true,
      refunds: true,
    },
    take: 150,
  });

  return NextResponse.json({ bookings });
}

export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !hasPermission(user.role, user.permissions, PERMISSIONS.WALKIN_MANAGE) &&
    !hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_EDIT)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await req.json();
    const { bookingId, status, checkInStatus } = body;
    if (!bookingId) {
      return NextResponse.json({ error: "bookingId is required" }, { status: 400 });
    }

    const existing = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!existing) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }

    if (existing.status === "CANCELLED") {
      return NextResponse.json(
        { error: "Cancelled bookings cannot be updated." },
        { status: 400 }
      );
    }

    const targetCheckInStatus =
      checkInStatus || (status === "COMPLETED" ? "CHECKED_OUT" : existing.checkInStatus);
    const targetStatus =
      status === "COMPLETED" || status === "NO_SHOW" || status === "CONFIRMED"
        ? status
        : existing.status;

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.booking.update({
        where: { id: existing.id },
        data: {
          status: targetStatus,
          checkInStatus: targetCheckInStatus,
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "BOOKING",
          entityId: existing.id,
          action: "UPDATE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `Booking ${existing.id} transitioned to status=${targetStatus}, checkInStatus=${targetCheckInStatus}.`,
        },
      });

      return saved;
    });

    return NextResponse.json({ success: true, booking: updated });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to update booking status." },
      { status: 400 }
    );
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const {
    action,
    bookingId,
    paymentAmount,
    paymentMethod = "CASH",
    transactionRef,
    notes,
  } = body;

  if (action === "COLLECT_BALANCE") {
    if (!hasPermission(user.role, user.permissions, PERMISSIONS.PAYMENTS_CREATE)) {
      return NextResponse.json(
        { error: "Forbidden: You cannot collect payments" },
        { status: 403 }
      );
    }

    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        { error: "Invalid collection amount" },
        { status: 400 }
      );
    }

    const allowedMethod =
      paymentMethod === "UPI" || paymentMethod === "GATEWAY" ? paymentMethod : "CASH";

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const b = await tx.booking.findUnique({
          where: { id: bookingId },
        });
        if (!b) throw new Error("Booking not found.");
        if (b.status === "CANCELLED") {
          throw new Error("Cannot collect payment for a cancelled booking.");
        }
        if (b.balanceAmount <= 0) {
          throw new Error("This booking is already fully paid.");
        }
        if (amount > b.balanceAmount + 0.01) {
          throw new Error(
            `Collection amount (₹${amount}) exceeds pending balance (₹${b.balanceAmount}).`
          );
        }

        const newTotalPaid = Math.round((b.totalPaid + amount) * 100) / 100;
        const newBalance = Math.max(
          0,
          Math.round((b.totalAmount - newTotalPaid) * 100) / 100
        );
        const newStatus = newBalance <= 0.01 ? "PAID" : "PARTIAL";

        const updatedBooking = await tx.booking.update({
          where: { id: b.id },
          data: {
            totalPaid: newTotalPaid,
            balanceAmount: newBalance,
            paymentStatus: newStatus,
          },
        });

        const trxRef =
          transactionRef ||
          `CTR-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

        const p = await tx.payment.create({
          data: {
            bookingId: b.id,
            amount,
            method: allowedMethod,
            status: "SUCCESS",
            transactionRef: trxRef,
            recordedByUserId: user.userId,
            notes: notes || "Counter balance payment",
          },
        });

        const cleanDate = b.bookingDate.replace(/-/g, "");
        const receiptNumber = await nextSequentialReceiptNumber(tx, cleanDate);
        await tx.receipt.create({
          data: {
            receiptNumber,
            bookingId: b.id,
            customerName: b.customerName,
            customerPhone: b.customerPhone,
            totalAmount: b.totalAmount,
            paidAmount: newTotalPaid,
            balanceAmount: newBalance,
            paymentMethod: allowedMethod,
          },
        });

        await tx.auditLog.create({
          data: {
            entityType: "PAYMENT",
            entityId: p.id,
            action: "CREATE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Collected balance ₹${amount} via ${allowedMethod} for booking ${b.id}. Remaining balance: ₹${newBalance}`,
          },
        });

        return updatedBooking;
      });

      return NextResponse.json({ success: true, booking: updated });
    } catch (err: any) {
      return NextResponse.json(
        { error: err.message || "Failed to collect balance." },
        { status: 400 }
      );
    }
  }

  if (action === "CHECK_IN_ONLINE") {
    if (
      !hasPermission(user.role, user.permissions, PERMISSIONS.WALKIN_MANAGE) &&
      !hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_EDIT)
    ) {
      return NextResponse.json(
        { error: "Forbidden: Check-in permission required" },
        { status: 403 }
      );
    }
    if (!bookingId) {
      return NextResponse.json({ error: "bookingId is required" }, { status: 400 });
    }

    const b = await prisma.booking.findUnique({
      where: { id: bookingId },
    });
    if (!b) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }

    if (b.status === "CANCELLED") {
      return NextResponse.json(
        { error: "Cannot admit: Booking has been cancelled." },
        { status: 400 }
      );
    }
    if (b.checkInStatus === "CHECKED_IN") {
      return NextResponse.json(
        { error: "Guest is already checked in." },
        { status: 400 }
      );
    }

    const todayStr = getPoolDate(new Date());
    if (b.bookingDate !== todayStr) {
      const isPast = b.bookingDate < todayStr;
      return NextResponse.json(
        {
          error: `Cannot admit: Booking is for ${b.bookingDate} (${isPast ? "Past Date" : "Future Date"}), not today (${todayStr}). Please reschedule or update the session date to today first.`,
        },
        { status: 400 }
      );
    }

    const checkInTimeStr = getPoolTime(new Date());
    const existingNotes = b.notes ? `${b.notes} | ` : "";
    const updatedNotes = `${existingNotes}Checked in at ${checkInTimeStr}`;

    const updated = await prisma.booking.update({
      where: { id: bookingId },
      data: {
        notes: updatedNotes,
        checkInStatus: "CHECKED_IN",
        admittedAt: new Date(),
        admittedByUserId: user.userId,
      },
    });

    await prisma.auditLog.create({
      data: {
        entityType: "BOOKING",
        entityId: b.id,
        action: "UPDATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Online guest for booking ${b.id} arrived and checked in at ${checkInTimeStr}.`,
      },
    });

    return NextResponse.json({ success: true, booking: updated });
  }

  if (action === "CHECK_OUT_BOOKING") {
    if (
      !hasPermission(user.role, user.permissions, PERMISSIONS.WALKIN_MANAGE) &&
      !hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_EDIT)
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (!bookingId) {
      return NextResponse.json({ error: "bookingId is required" }, { status: 400 });
    }

    const b = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!b) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    if (b.status === "CANCELLED") {
      return NextResponse.json({ error: "Booking is cancelled." }, { status: 400 });
    }

    const checkOutStr = getPoolTime(new Date());
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.booking.update({
        where: { id: b.id },
        data: {
          status: "COMPLETED",
          checkInStatus: "CHECKED_OUT",
        },
      });
      await tx.auditLog.create({
        data: {
          entityType: "BOOKING",
          entityId: b.id,
          action: "UPDATE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `Booking ${b.id} checked out & completed at ${checkOutStr}.`,
        },
      });
      return saved;
    });

    return NextResponse.json({ success: true, booking: updated });
  }

  if (action === "UPDATE_BOOKING") {
    if (!hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_EDIT)) {
      return NextResponse.json(
        { error: "Forbidden: You lack permission to edit bookings" },
        { status: 403 }
      );
    }

    const {
      bookingDate: newDate,
      startTime: newStartTime,
      endTime: newEndTime,
      guestCount: rawGuestCount,
      customerName: newName,
      customerPhone: newPhone,
      customerPlace: newPlace,
      notes: newNotes,
      staffReason,
    } = body;

    if (!bookingId) {
      return NextResponse.json({ error: "Booking ID is required" }, { status: 400 });
    }

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
    });
    if (!booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }

    if (booking.status === "CANCELLED") {
      return NextResponse.json(
        { error: "Cancelled bookings cannot be modified." },
        { status: 400 }
      );
    }

    const targetDate = newDate || booking.bookingDate;
    const targetStartTime = newStartTime || booking.startTime;
    const targetEndTime = newEndTime || booking.endTime;
    const targetGuestCount = rawGuestCount ? Number(rawGuestCount) : booking.guestCount;
    const targetName =
      newName !== undefined ? String(newName).trim() : booking.customerName;
    const targetPhoneRaw =
      newPhone !== undefined ? String(newPhone).trim() : booking.customerPhone;
    const targetPhone = normalizeIndianPhone10(targetPhoneRaw) || targetPhoneRaw;
    const targetPlace =
      newPlace !== undefined ? String(newPlace).trim() : booking.customerPlace;
    const targetNotes = newNotes !== undefined ? newNotes : booking.notes;

    if (!isValidIsoDate(targetDate)) {
      return NextResponse.json({ error: "Invalid booking date." }, { status: 400 });
    }
    if (!isValidTimeSlot(targetStartTime) || !isValidTimeSlot(targetEndTime, true)) {
      return NextResponse.json({ error: "Invalid start or end time." }, { status: 400 });
    }
    if (!Number.isInteger(targetGuestCount) || targetGuestCount < 1) {
      return NextResponse.json(
        { error: "Guest count must be a positive whole number." },
        { status: 400 }
      );
    }
    if (!targetName || !targetPhone) {
      return NextResponse.json(
        { error: "Customer name and phone number are required." },
        { status: 400 }
      );
    }

    const slotOrCapacityChanged =
      targetDate !== booking.bookingDate ||
      targetStartTime !== booking.startTime ||
      targetEndTime !== booking.endTime ||
      targetGuestCount !== booking.guestCount;

    if (slotOrCapacityChanged) {
      const avail = await checkAvailability({
        bookingType: booking.type as "PUBLIC" | "FAMILY",
        date: targetDate,
        startTime: targetStartTime,
        endTime: targetEndTime,
        guestCount: targetGuestCount,
        excludeBookingId: booking.id,
      });

      if (!avail.available) {
        return NextResponse.json(
          { error: avail.reason || "The selected time slot or guest count exceeds capacity." },
          { status: 400 }
        );
      }
    }

    const startMin = timeToMinutes(targetStartTime);
    const endMin = timeToMinutes(targetEndTime);
    const durationHours = (endMin - startMin) / 60;
    if (Number.isNaN(durationHours) || durationHours <= 0) {
      return NextResponse.json(
        { error: "End time must be after start time." },
        { status: 400 }
      );
    }

    const settings = await prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
    });
    const pricing = calculateBookingPrice(
      booking.type as "PUBLIC" | "FAMILY",
      durationHours,
      targetGuestCount,
      {
        defaultPublicRate: settings?.defaultPublicRate || 150,
        defaultFamilyBaseRate: settings?.defaultFamilyBaseRate || 1500,
        familyBaseGuests: settings?.familyBaseGuests || 12,
        familyExtraRate: settings?.familyExtraRate || 100,
        familyAdvanceAmount: settings?.familyAdvanceAmount || 750,
      }
    );

    const newTotalAmount = pricing.totalPrice;
    const newBalance = Math.max(
      0,
      Math.round((newTotalAmount - booking.totalPaid) * 100) / 100
    );
    const newPaymentStatus =
      newBalance <= 0.01 ? "PAID" : booking.totalPaid > 0 ? "PARTIAL" : "UNPAID";

    const updated = await prisma.$transaction(async (tx) => {
      const b = await tx.booking.update({
        where: { id: booking.id },
        data: {
          bookingDate: targetDate,
          startTime: targetStartTime,
          endTime: targetEndTime,
          durationHours,
          guestCount: targetGuestCount,
          customerName: targetName,
          customerPhone: targetPhone,
          customerPlace: targetPlace || null,
          notes: targetNotes,
          basePrice: pricing.basePrice,
          extraGuestPrice: pricing.extraGuestPrice,
          totalAmount: newTotalAmount,
          advanceRequired: pricing.advanceRequired,
          balanceAmount: newBalance,
          paymentStatus: newPaymentStatus,
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "BOOKING",
          entityId: b.id,
          action: "UPDATE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `Staff updated booking ${b.id}: Date ${booking.bookingDate}->${targetDate}, Slot ${booking.startTime}-${booking.endTime}->${targetStartTime}-${targetEndTime}, Guests ${booking.guestCount}->${targetGuestCount}. Total: ₹${newTotalAmount}, Balance: ₹${newBalance}. ${staffReason ? `Reason: ${staffReason}` : ""}`,
        },
      });

      return b;
    });

    if (
      targetDate !== booking.bookingDate ||
      targetStartTime !== booking.startTime
    ) {
      try {
        await notificationService.cancelObsoleteReminders(updated.id);
        await notificationService.scheduleBookingReminders(updated.id);
      } catch (remErr) {
        console.error("Failed to update reminders after booking edit:", remErr);
      }
    }

    try {
      await notificationService.sendBookingConfirmation(updated.id);
    } catch (notifErr) {
      console.error("Failed to dispatch updated confirmation:", notifErr);
    }

    return NextResponse.json({
      success: true,
      message: `Booking ${updated.id} updated successfully.`,
      booking: updated,
    });
  }

  return NextResponse.json({ error: "Invalid action" }, { status: 400 });
}
