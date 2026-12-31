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
import { calculateBookingPrice, resolvePricingConfig } from "@/lib/pricing";
import { notificationService } from "@/lib/notifications";
import { isValidIsoDate, isValidTimeSlot, normalizeIndianPhone10 } from "@/lib/phone";
import { settleHeldAddonDepositsTx } from "@/lib/counter-addons";
import { normalizeTransactionRef } from "@/lib/payment-ref";
import { getSafeClientError } from "@/lib/api-error";
import { maybeSweepExpiredConfirmedBookings } from "@/lib/booking-sweep";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_VIEW)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await maybeSweepExpiredConfirmedBookings();

  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date");
  const type = searchParams.get("type");
  const status = searchParams.get("status");
  const search = searchParams.get("search");

  const where: any = { isTest: false };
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
      addonOrders: true,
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

    if (existing.status === "CANCELLED" || existing.status === "COMPLETED") {
      return NextResponse.json(
        { error: "Completed or cancelled bookings cannot be updated." },
        { status: 400 }
      );
    }

    const allowedStatuses = new Set(["CONFIRMED", "COMPLETED", "NO_SHOW"]);
    const allowedCheckInStatuses = new Set(["PENDING", "CHECKED_IN", "CHECKED_OUT"]);
    if (status !== undefined && !allowedStatuses.has(status)) {
      return NextResponse.json({ error: "Invalid booking status." }, { status: 400 });
    }
    if (checkInStatus !== undefined && !allowedCheckInStatuses.has(checkInStatus)) {
      return NextResponse.json({ error: "Invalid check-in status." }, { status: 400 });
    }

    const targetCheckInStatus =
      checkInStatus || (status === "COMPLETED" ? "CHECKED_OUT" : existing.checkInStatus);
    const targetStatus = status || existing.status;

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
      { error: getSafeClientError(err, "Failed to update booking status.") },
      { status: 400 }
    );
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }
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

    const refCheck = normalizeTransactionRef(transactionRef);
    if (!refCheck.valid) {
      return NextResponse.json(
        { error: refCheck.error },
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
          refCheck.value ||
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
        { error: getSafeClientError(err, "Failed to collect balance.") },
        { status: 400 }
      );
    }
  }

  if (action === "WAIVE_BALANCE") {
    if (
      !hasPermission(user.role, user.permissions, PERMISSIONS.PAYMENTS_CREATE) &&
      !hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_EDIT)
    ) {
      return NextResponse.json(
        { error: "Forbidden: Staff booking or payment permission required." },
        { status: 403 }
      );
    }

    const waiveReason = String(body.reason || "").trim();
    if (waiveReason.length < 3) {
      return NextResponse.json(
        { error: "Please enter a brief reason (min 3 characters) to waive/write off this balance." },
        { status: 400 }
      );
    }

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const b = await tx.booking.findUnique({ where: { id: bookingId } });
        if (!b) throw new Error("Booking not found.");
        if (b.status === "CANCELLED") {
          throw new Error("Cannot waive balance on a cancelled booking.");
        }
        if (b.balanceAmount <= 0) {
          throw new Error("This booking has no pending balance.");
        }

        const requestedAmount =
          body.amount !== undefined && body.amount !== null
            ? Number(body.amount)
            : b.balanceAmount;
        if (
          !Number.isFinite(requestedAmount) ||
          requestedAmount <= 0 ||
          requestedAmount > b.balanceAmount + 0.01
        ) {
          throw new Error(
            `Waive amount must be between ₹1 and ₹${b.balanceAmount}.`
          );
        }

        const waivedNow = Math.min(
          b.balanceAmount,
          Math.round(requestedAmount * 100) / 100
        );
        const newBalance = Math.max(
          0,
          Math.round((b.balanceAmount - waivedNow) * 100) / 100
        );
        const totalWaived = Math.round(((b.balanceWaivedAmount || 0) + waivedNow) * 100) / 100;
        const newPaymentStatus =
          newBalance <= 0.01
            ? b.totalPaid > 0
              ? "PAID"
              : "WAIVED"
            : b.totalPaid > 0
            ? "PARTIAL"
            : "UNPAID";

        const saved = await tx.booking.update({
          where: { id: b.id },
          data: {
            balanceAmount: newBalance,
            balanceWaivedAmount: totalWaived,
            balanceWaivedReason: waiveReason.slice(0, 300),
            balanceWaivedAt: new Date(),
            balanceWaivedByUserId: user.userId,
            paymentStatus: newPaymentStatus,
          },
        });

        if (newBalance <= 0.01) {
          await tx.scheduledReminder.updateMany({
            where: {
              bookingId: b.id,
              reminderType: "BALANCE_DUE",
              status: { in: ["SCHEDULED", "PROCESSING"] },
            },
            data: { status: "CANCELLED" },
          });
        }

        await tx.auditLog.create({
          data: {
            entityType: "BOOKING",
            entityId: b.id,
            action: "WAIVE_BALANCE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Waived/wrote off ₹${waivedNow} on booking ${b.id} (${b.status}). Balance ₹${b.balanceAmount} -> ₹${newBalance}. Reason: ${waiveReason}`,
          },
        });

        return saved;
      });

      return NextResponse.json({ success: true, booking: updated });
    } catch (err: any) {
      return NextResponse.json(
        { error: getSafeClientError(err, "Failed to waive pending balance.") },
        { status: err?.message === "Booking not found." ? 404 : 400 }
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

    const now = new Date();
    const todayStr = getPoolDate(now);
    const checkInTimeStr = getPoolTime(now);

    try {
      const updated = await prisma.$transaction(
        async (tx) => {
          const b = await tx.booking.findUnique({ where: { id: bookingId } });
          if (!b) throw new Error("Booking not found.");
          if (b.status !== "CONFIRMED") {
            throw new Error(`Cannot admit: Booking status is ${b.status}.`);
          }
          if (b.checkInStatus === "CHECKED_IN") {
            throw new Error("Guest is already checked in.");
          }
          if (b.checkInStatus !== "PENDING") {
            throw new Error(`Cannot admit: Booking is already ${b.checkInStatus}.`);
          }
          if (b.bookingDate !== todayStr) {
            const isPast = b.bookingDate < todayStr;
            throw new Error(
              `Cannot admit: Booking is for ${b.bookingDate} (${isPast ? "Past Date" : "Future Date"}), not today (${todayStr}). Please reschedule or update the session date to today first.`
            );
          }

          const settings = await tx.poolSetting.findUnique({
            where: { id: "singleton_settings" },
          });
          if (settings?.maintenanceMode) {
            throw new Error(
              settings.maintenanceMessage || "Pool is temporarily closed for maintenance."
            );
          }

          if (b.type === "PUBLIC") {
            const [activeWalkIns, activeMembers, checkedInBookings] = await Promise.all([
              tx.walkIn.findMany({ where: { status: "ACTIVE" } }),
              tx.memberCheckIn.findMany({ where: { status: "ACTIVE" } }),
              tx.booking.findMany({
                where: {
                  bookingDate: todayStr,
                  status: "CONFIRMED",
                  checkInStatus: "CHECKED_IN",
                  id: { not: b.id },
                },
              }),
            ]);
            if (checkedInBookings.some((cb) => cb.type === "FAMILY")) {
              throw new Error(
                "Cannot admit public pass while a private family session is active in the pool."
              );
            }
            const maxCap = settings?.maxCapacity ?? 25;
            const liveGuests =
              activeWalkIns.reduce((s, w) => s + w.visitorCount, 0) +
              activeMembers.length +
              checkedInBookings.reduce((s, cb) => s + cb.guestCount, 0);
            if (liveGuests + b.guestCount > maxCap) {
              throw new Error(
                `Pool at live capacity (${liveGuests}/${maxCap} swimmers currently inside). Wait for a swimmer to exit before admitting ${b.guestCount} guest(s).`
              );
            }
          }

          const existingNotes = b.notes ? `${b.notes} | ` : "";
          const updatedNotes = `${existingNotes}Checked in at ${checkInTimeStr}`;

          const claimed = await tx.booking.updateMany({
            where: {
              id: b.id,
              status: "CONFIRMED",
              checkInStatus: "PENDING",
            },
            data: {
              notes: updatedNotes,
              checkInStatus: "CHECKED_IN",
              admittedAt: now,
              admittedByUserId: user.userId,
            },
          });
          if (claimed.count !== 1) {
            throw new Error("Booking was already admitted or modified concurrently.");
          }

          const saved = await tx.booking.findUnique({ where: { id: b.id } });
          await tx.auditLog.create({
            data: {
              entityType: "BOOKING",
              entityId: b.id,
              action: "UPDATE",
              performedByUserId: user.userId,
              userRole: user.role,
              details: `Online guest for booking ${b.id} arrived and checked in at ${checkInTimeStr}.`,
            },
          });

          return saved;
        },
        { isolationLevel: "Serializable" }
      );

      return NextResponse.json({ success: true, booking: updated });
    } catch (err: any) {
      return NextResponse.json(
        { error: getSafeClientError(err, "Failed to admit online booking.") },
        { status: err?.message === "Booking not found." ? 404 : 400 }
      );
    }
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

    const {
      overstayCollected,
      overstayPaymentMethod = "CASH",
      waiveOverstay,
      overrideReason,
      depositAction,
      depositRefundMethod = "CASH",
    } = body;

    const rawOverstay =
      overstayCollected === undefined || overstayCollected === null
        ? 0
        : Number(overstayCollected);
    if (!Number.isFinite(rawOverstay) || rawOverstay < 0) {
      return NextResponse.json({ error: "Invalid overstay payment amount." }, { status: 400 });
    }
    if (
      rawOverstay > 0 &&
      !hasPermission(user.role, user.permissions, PERMISSIONS.PAYMENTS_CREATE)
    ) {
      return NextResponse.json(
        { error: "Forbidden: Payment collection permission required to settle overstay." },
        { status: 403 }
      );
    }

    const overstayPayMethod = overstayPaymentMethod === "UPI" ? "UPI" : "CASH";
    const depRefundMethod = depositRefundMethod === "UPI" ? "UPI" : "CASH";
    const depTargetStatus = depositAction === "FORFEITED" ? "FORFEITED" : "REFUNDED";

    try {
      const result = await prisma.$transaction(async (tx) => {
        const b = await tx.booking.findUnique({
          where: { id: bookingId },
          include: { addonOrders: true, receipts: { orderBy: { issuedAt: "desc" }, take: 1 } },
        });
        if (!b) throw new Error("Booking not found.");
        if (b.status === "CANCELLED") throw new Error("Booking is cancelled.");
        if (b.checkInStatus === "CHECKED_OUT" || b.status === "COMPLETED") {
          return { booking: b, receiptNumber: b.receipts?.[0]?.receiptNumber || null };
        }

        const now = new Date();
        const checkOutStr = getPoolTime(now);
        const claimed = await tx.booking.updateMany({
          where: {
            id: b.id,
            status: "CONFIRMED",
            checkInStatus: { not: "CHECKED_OUT" },
          },
          data: {
            status: "COMPLETED",
            checkInStatus: "CHECKED_OUT",
            ...(rawOverstay > 0
              ? { totalPaid: Math.round((b.totalPaid + rawOverstay) * 100) / 100 }
              : {}),
          },
        });
        if (claimed.count !== 1) {
          const latest = await tx.booking.findUnique({ where: { id: b.id } });
          return { booking: latest || b, receiptNumber: null };
        }

        if (rawOverstay > 0) {
          await tx.payment.create({
            data: {
              bookingId: b.id,
              amount: rawOverstay,
              method: overstayPayMethod,
              category: "OVERSTAY",
              status: "SUCCESS",
              transactionRef: `BKOVS-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
              recordedByUserId: user.userId,
              notes: `Booking overstay settlement at counter exit`,
            },
          });
        }

        const heldOrders = (b.addonOrders || []).filter((o) => o.depositStatus === "HELD");
        let totalSettledDeposit = 0;
        if (heldOrders.length > 0) {
          totalSettledDeposit = await settleHeldAddonDepositsTx(tx, {
            orders: heldOrders,
            targetStatus: depTargetStatus,
            refundMethod: depRefundMethod,
            now,
          });
        }

        let receiptNumber: string | null = null;
        if (rawOverstay > 0 || totalSettledDeposit > 0) {
          receiptNumber = await nextSequentialReceiptNumber(
            tx,
            getPoolDate(now).replace(/-/g, "")
          );
          await tx.receipt.create({
            data: {
              receiptNumber,
              bookingId: b.id,
              customerName: b.customerName,
              customerPhone: b.customerPhone,
              totalAmount: rawOverstay,
              paidAmount: rawOverstay,
              balanceAmount: 0,
              paymentMethod: rawOverstay > 0 ? overstayPayMethod : depRefundMethod,
              itemsSummary: JSON.stringify([
                ...(rawOverstay > 0 ? [{ label: "Overstay Fee", amount: rawOverstay }] : []),
                ...(totalSettledDeposit > 0
                  ? [
                      {
                        label:
                          depTargetStatus === "REFUNDED"
                            ? `Deposit Returned (${depRefundMethod})`
                            : "Deposit Forfeited",
                        amount: totalSettledDeposit,
                      },
                    ]
                  : []),
              ]),
            },
          });
        }

        const saved = await tx.booking.findUnique({ where: { id: b.id } });
        await tx.auditLog.create({
          data: {
            entityType: "BOOKING",
            entityId: b.id,
            action: "UPDATE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Booking ${b.id} checked out & completed at ${checkOutStr}.${rawOverstay > 0 ? ` Overstay collected: ₹${rawOverstay} via ${overstayPayMethod}.` : ""}${waiveOverstay ? ` (Waived: ${overrideReason || "staff"})` : ""}${totalSettledDeposit > 0 ? ` Deposit ₹${totalSettledDeposit} marked ${depTargetStatus}.` : ""}`,
          },
        });
        return { booking: saved, receiptNumber };
      });

      return NextResponse.json({
        success: true,
        booking: result.booking,
        receiptNumber: result.receiptNumber,
      });
    } catch (err: any) {
      return NextResponse.json(
        { error: getSafeClientError(err, "Failed to check out booking.") },
        { status: err?.message === "Booking not found." ? 404 : 400 }
      );
    }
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

    if (booking.status === "CANCELLED" || booking.status === "COMPLETED") {
      return NextResponse.json(
        { error: "Completed or cancelled bookings cannot be modified." },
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
    const normalizedPhone = normalizeIndianPhone10(targetPhoneRaw);
    if (!normalizedPhone) {
      return NextResponse.json(
        { error: "Please provide a valid 10-digit Indian mobile number." },
        { status: 400 }
      );
    }
    const targetPhone = normalizedPhone;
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
      resolvePricingConfig(settings)
    );

    const newTotalAmount = pricing.totalPrice;
    if (newTotalAmount < booking.totalPaid - 0.01) {
      return NextResponse.json(
        {
          error: `Updated booking total (₹${newTotalAmount}) is lower than already paid amount (₹${booking.totalPaid}). Cancel & refund instead or keep paid slot value.`,
        },
        { status: 400 }
      );
    }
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
