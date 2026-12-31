import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { notificationService } from "@/lib/notifications";
import { getSafeClientError } from "@/lib/api-error";

// GET: List pending cancellation requests & refunds
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_VIEW)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const [cancellationRequests, refunds] = await Promise.all([
    prisma.booking.findMany({
      where: {
        cancellationReason: { not: null },
      },
      orderBy: { updatedAt: "desc" },
      include: { payments: true, refunds: true },
      take: 250,
    }),
    prisma.refund.findMany({
      orderBy: { createdAt: "desc" },
      include: { booking: true },
      take: 250,
    }),
  ]);

  return NextResponse.json({
    pendingRequests: cancellationRequests,
    cancellationRequests,
    refunds,
  });
}

// POST: Approve / Reject Cancellation & Decide Refund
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
    refundId,
    refundAmount,
    refundDecision,
    markProcessed,
    refundRef,
    refundChannel,
    notifyCustomer = true,
    reason,
  } = body;

  const isOwnerOrAdmin =
    user.role === "POOL_OWNER" || user.role === "SUPER_ADMIN";

  // 1. APPROVE / EXECUTE CANCELLATION (Releases slot)
  if (action === "APPROVE_CANCELLATION") {
    if (
      !hasPermission(
        user.role,
        user.permissions,
        PERMISSIONS.BOOKINGS_CANCEL_APPROVE
      )
    ) {
      return NextResponse.json(
        { error: "Forbidden: You lack cancellation approval permission." },
        { status: 403 }
      );
    }

    if (!bookingId) {
      return NextResponse.json(
        { error: "Booking ID is required." },
        { status: 400 }
      );
    }

    let refundInfoForNotification:
      | { status: string; approvedAmount: number; reason?: string }
      | undefined;

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const b = await tx.booking.findUnique({
          where: { id: bookingId },
          include: { payments: true, refunds: true },
        });
        if (!b) throw new Error("Booking not found.");

        if (b.status === "CANCELLED") {
          throw new Error("This booking has already been cancelled.");
        }
        if (b.status === "COMPLETED" || b.checkInStatus === "CHECKED_OUT") {
          throw new Error("Completed bookings cannot be cancelled.");
        }
        if (b.checkInStatus === "CHECKED_IN") {
          throw new Error("Cannot cancel booking: guests are already checked in.");
        }

        let finalRefundAmount = 0;
        if (isOwnerOrAdmin) {
          if (refundDecision === "NO_REFUND") {
            finalRefundAmount = 0;
          } else if (
            refundAmount !== undefined &&
            refundAmount !== null &&
            refundAmount !== ""
          ) {
            const parsed = Number(refundAmount);
            if (!Number.isFinite(parsed) || parsed < 0) {
              throw new Error("Invalid refund amount.");
            }
            finalRefundAmount = Math.min(b.totalPaid, parsed);
          } else {
            finalRefundAmount = b.totalPaid;
          }
        }

        const finalReason =
          reason?.trim() || b.cancellationReason || "Cancelled by Management";

        // Staff cannot self-process refunds even if granted cancellation approval
        const shouldMarkProcessed = isOwnerOrAdmin && Boolean(markProcessed);

        const cancelledBooking = await tx.booking.update({
          where: { id: b.id },
          data: {
            status: "CANCELLED",
            cancelledAt: new Date(),
            cancellationReason: finalReason,
            paymentStatus:
              isOwnerOrAdmin &&
              finalRefundAmount >= b.totalPaid &&
              b.totalPaid > 0
                ? "REFUNDED"
                : b.paymentStatus,
          },
        });

        if (b.totalPaid > 0) {
          const isExplicitNoRefund = isOwnerOrAdmin && refundDecision === "NO_REFUND";
          const refundStatus = isExplicitNoRefund
            ? "REJECTED"
            : shouldMarkProcessed
            ? "PROCESSED"
            : isOwnerOrAdmin
            ? "APPROVED"
            : "PENDING";

          const channelPrefix =
            refundChannel === "UPI" || refundChannel === "CASH" || refundChannel === "GATEWAY"
              ? `${refundChannel}: `
              : "";
          const formattedRef = shouldMarkProcessed && !isExplicitNoRefund
            ? `${channelPrefix}${refundRef || "Counter Settlement"}`
            : null;

          const newRefund = await tx.refund.create({
            data: {
              bookingId: b.id,
              paymentId: b.payments?.[0]?.id || null,
              requestedAmount: b.totalPaid,
              approvedAmount: isOwnerOrAdmin ? finalRefundAmount : 0,
              status: refundStatus,
              reason: finalReason,
              approvedByUserId: isOwnerOrAdmin ? user.userId : null,
              transactionRef: formattedRef,
              processedAt: shouldMarkProcessed && !isExplicitNoRefund ? new Date() : null,
            },
          });

          refundInfoForNotification = {
            status: newRefund.status,
            approvedAmount: isOwnerOrAdmin ? finalRefundAmount : b.totalPaid,
            reason: finalReason,
          };
        } else {
          refundInfoForNotification = {
            status: "NO_PAYMENT",
            approvedAmount: 0,
            reason: finalReason,
          };
        }

        await tx.auditLog.create({
          data: {
            entityType: "BOOKING",
            entityId: b.id,
            action: "APPROVE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Approved cancellation for booking ${b.id}. Slot released. Refund: ₹${finalRefundAmount} (${shouldMarkProcessed ? "Processed immediately" : isOwnerOrAdmin ? "Approved" : "Queued for Owner refund review"}). Reason: ${finalReason}`,
          },
        });

        return cancelledBooking;
      });

      await notificationService.cancelObsoleteReminders(bookingId);

      if (notifyCustomer) {
        notificationService
          .sendCancellationConfirmation(bookingId, refundInfoForNotification)
          .catch((err) => {
            console.error("Failed to send cancellation notification:", err);
          });
      }

      return NextResponse.json({ success: true, booking: updated });
    } catch (err: any) {
      return NextResponse.json(
        { error: getSafeClientError(err, "Failed to cancel booking.") },
        { status: 400 }
      );
    }
  }

  // 2. STAFF CANCELLATION REQUEST (Queues for Owner review, keeps slot locked)
  if (action === "REQUEST_CANCELLATION") {
    if (
      !hasPermission(
        user.role,
        user.permissions,
        PERMISSIONS.BOOKINGS_CANCEL_REQUEST
      )
    ) {
      return NextResponse.json(
        { error: "Forbidden: You lack cancellation request permission." },
        { status: 403 }
      );
    }

    if (!bookingId) {
      return NextResponse.json(
        { error: "Booking ID is required." },
        { status: 400 }
      );
    }

    const staffReason = reason?.trim();
    if (!staffReason) {
      return NextResponse.json(
        { error: "A cancellation reason is required." },
        { status: 400 }
      );
    }

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const b = await tx.booking.findUnique({
          where: { id: bookingId },
        });
        if (!b) throw new Error("Booking not found.");

        if (b.status === "CANCELLED") {
          throw new Error("This booking is already cancelled.");
        }
        if (b.status === "COMPLETED" || b.checkInStatus === "CHECKED_OUT") {
          throw new Error("Completed bookings cannot request cancellation.");
        }
        if (b.checkInStatus === "CHECKED_IN") {
          throw new Error(
            "Cannot request cancellation: guests are already checked in."
          );
        }

        const formattedReason = `[REQUESTED BY STAFF - ${user.name || "Staff"}]: ${staffReason}`;

        const bookingWithRequest = await tx.booking.update({
          where: { id: b.id },
          data: {
            cancellationReason: formattedReason,
          },
        });

        await tx.auditLog.create({
          data: {
            entityType: "BOOKING",
            entityId: b.id,
            action: "UPDATE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Staff requested cancellation for booking ${b.id}. Reason: ${staffReason}`,
          },
        });

        return bookingWithRequest;
      });

      return NextResponse.json({ success: true, booking: updated });
    } catch (err: any) {
      return NextResponse.json(
        { error: getSafeClientError(err, "Failed to submit request.") },
        { status: 400 }
      );
    }
  }

  // 3. REJECT CANCELLATION REQUEST (Dismiss request, keep booking active)
  if (action === "REJECT_CANCELLATION") {
    if (
      !hasPermission(
        user.role,
        user.permissions,
        PERMISSIONS.BOOKINGS_CANCEL_APPROVE
      )
    ) {
      return NextResponse.json(
        { error: "Forbidden: You lack permission to manage cancellations." },
        { status: 403 }
      );
    }

    if (!bookingId) {
      return NextResponse.json(
        { error: "Booking ID is required." },
        { status: 400 }
      );
    }

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const b = await tx.booking.findUnique({
          where: { id: bookingId },
        });
        if (!b) throw new Error("Booking not found.");
        if (b.status === "CANCELLED") {
          throw new Error("Cannot dismiss cancellation request on already cancelled booking.");
        }

        const previousReason = b.cancellationReason;

        const dismissedBooking = await tx.booking.update({
          where: { id: b.id },
          data: {
            cancellationReason: null,
          },
        });

        await tx.auditLog.create({
          data: {
            entityType: "BOOKING",
            entityId: b.id,
            action: "UPDATE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Owner dismissed cancellation request for booking ${b.id}. Previous request note: "${previousReason}". Booking kept active.`,
          },
        });

        return dismissedBooking;
      });

      return NextResponse.json({ success: true, booking: updated });
    } catch (err: any) {
      return NextResponse.json(
        { error: getSafeClientError(err, "Failed to dismiss request.") },
        { status: 400 }
      );
    }
  }

  // 4. REFUND DECISION (OWNER ONLY!)
  if (action === "DECIDE_REFUND") {
    if (!hasPermission(user.role, user.permissions, PERMISSIONS.REFUNDS_DECIDE)) {
      return NextResponse.json(
        {
          error:
            "Forbidden: Refund decisions and amounts are strictly Pool Owner only.",
        },
        { status: 403 }
      );
    }

    if (!refundId) {
      return NextResponse.json(
        { error: "refundId is required." },
        { status: 400 }
      );
    }

    const { decision, approvedAmount, transactionRef } = body;

    try {
      const updatedRefund = await prisma.$transaction(async (tx) => {
        const r = await tx.refund.findUnique({
          where: { id: refundId },
        });
        if (!r) throw new Error("Refund record not found.");

        if (r.status === "PROCESSED") {
          throw new Error("This refund has already been processed and settled.");
        }

        let status = r.status;
        let finalApproved = r.approvedAmount;
        let processedAt = r.processedAt;

        if (decision === "APPROVE") {
          if (r.status !== "PENDING") {
            throw new Error(`Cannot approve refund from state ${r.status}.`);
          }
          // Preserve explicit 0 without falling back to requestedAmount
          const parsedAmt =
            approvedAmount !== undefined &&
            approvedAmount !== null &&
            approvedAmount !== ""
              ? Number(approvedAmount)
              : r.requestedAmount;
          if (!Number.isFinite(parsedAmt) || parsedAmt < 0 || parsedAmt > r.requestedAmount) {
            throw new Error(
              `Approved refund amount must be between ₹0 and ₹${r.requestedAmount}.`
            );
          }
          status = "APPROVED";
          finalApproved = Math.round(parsedAmt * 100) / 100;
        } else if (decision === "REJECT") {
          if (r.status !== "PENDING" && r.status !== "APPROVED") {
            throw new Error(`Cannot reject refund from state ${r.status}.`);
          }
          status = "REJECTED";
          finalApproved = 0;
        } else if (decision === "MARK_PROCESSED") {
          if (r.status === "REJECTED") {
            throw new Error("Cannot process a rejected refund.");
          }
          status = "PROCESSED";
          if (finalApproved <= 0 && r.status === "PENDING") {
            const parsedAmt =
              approvedAmount !== undefined &&
              approvedAmount !== null &&
              approvedAmount !== ""
                ? Number(approvedAmount)
                : r.requestedAmount;
            if (!Number.isFinite(parsedAmt) || parsedAmt < 0 || parsedAmt > r.requestedAmount) {
              throw new Error("Invalid approved amount.");
            }
            finalApproved = Math.round(parsedAmt * 100) / 100;
          }
          processedAt = new Date();
        } else {
          throw new Error("Invalid refund decision.");
        }

        const channelPrefix =
          refundChannel === "UPI" || refundChannel === "CASH" || refundChannel === "GATEWAY"
            ? `${refundChannel}: `
            : "";
        const nextRef = transactionRef
          ? `${channelPrefix}${String(transactionRef).trim()}`
          : r.transactionRef;

        const res = await tx.refund.update({
          where: { id: r.id },
          data: {
            status,
            approvedAmount: finalApproved,
            approvedByUserId: user.userId,
            transactionRef: nextRef,
            processedAt,
          },
        });

        if (status === "PROCESSED" && finalApproved > 0 && r.bookingId) {
          await tx.booking.update({
            where: { id: r.bookingId },
            data: { paymentStatus: "REFUNDED" },
          });
        }

        await tx.auditLog.create({
          data: {
            entityType: "REFUND",
            entityId: r.id,
            action: "UPDATE",
            performedByUserId: user.userId,
            userRole: user.role,
            details: `Owner decided refund ${r.id}: ${decision}. Approved amount: ₹${finalApproved}. Status: ${status}.`,
          },
        });

        return res;
      });

      return NextResponse.json({ success: true, refund: updatedRefund });
    } catch (err: any) {
      return NextResponse.json(
        { error: getSafeClientError(err, "Failed to update refund.") },
        { status: 400 }
      );
    }
  }

  return NextResponse.json({ error: "Invalid action." }, { status: 400 });
}
