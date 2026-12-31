import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notificationService } from "@/lib/notifications";
import { sweepExpiredConfirmedBookings } from "@/lib/booking-sweep";

export const dynamic = "force-dynamic";

function buildReminderText(rem: {
  reminderType: string;
  booking: {
    id: string;
    customerName: string;
    bookingDate: string;
    startTime: string;
    endTime: string;
    balanceAmount: number;
  };
}): string {
  const b = rem.booking;
  if (rem.reminderType === "BALANCE_DUE") {
    return (
      `M.A.K Indoor Pool Reminder: Hi ${b.customerName}, you have a pending balance of ₹${b.balanceAmount} ` +
      `for Booking ${b.id} on ${b.bookingDate} at ${b.startTime}. Please pay online or at the counter before check-in.`
    );
  }
  const lead = rem.reminderType === "BEFORE_24H" ? "tomorrow" : "in 2 hours";
  return (
    `M.A.K Indoor Pool Reminder: Hi ${b.customerName}, your swimming session (${b.id}) starts ${lead} ` +
    `on ${b.bookingDate} from ${b.startTime} to ${b.endTime}. Please carry your Digital QR Pass at entry.`
  );
}

export async function GET(req: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret || process.env.NODE_ENV === "production") {
      const authHeader = req.headers.get("authorization") || "";
      const headerSecret = req.headers.get("x-cron-secret") || "";
      const token = authHeader.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : headerSecret.trim();

      if (!cronSecret || token !== cronSecret) {
        return NextResponse.json(
          { error: "Unauthorized cron trigger." },
          { status: 401 }
        );
      }
    }

    const now = new Date();
    const sweepResult = await sweepExpiredConfirmedBookings(now);

    const dueReminders = await prisma.scheduledReminder.findMany({
      where: {
        status: "SCHEDULED",
        scheduledFor: { lte: now },
      },
      include: { booking: true },
      take: 25,
    });

    let sentCount = 0;

    for (const rem of dueReminders) {
      // Claim atomically so overlapping cron runs cannot double-send
      const claimed = await prisma.scheduledReminder.updateMany({
        where: { id: rem.id, status: "SCHEDULED" },
        data: { status: "PROCESSING" },
      });
      if (claimed.count !== 1) continue;

      if (rem.booking.status === "CANCELLED") {
        await prisma.scheduledReminder.update({
          where: { id: rem.id },
          data: { status: "CANCELLED" },
        });
        continue;
      }

      if (rem.reminderType === "BALANCE_DUE" && rem.booking.balanceAmount <= 0) {
        await prisma.scheduledReminder.update({
          where: { id: rem.id },
          data: { status: "CANCELLED" },
        });
        continue;
      }

      const messageText = buildReminderText(rem);

      const result = await notificationService.send({
        recipient: rem.booking.customerPhone,
        channel: "WHATSAPP",
        templateName: rem.reminderType,
        payload: {
          message: messageText,
          customerName: rem.booking.customerName,
          bookingId: rem.booking.id,
          bookingDate: rem.booking.bookingDate,
          startTime: rem.booking.startTime,
          balanceAmount: rem.booking.balanceAmount,
        },
      });

      await prisma.scheduledReminder.update({
        where: { id: rem.id },
        data: {
          status: result.success ? "SENT" : "FAILED",
          sentAt: result.success ? new Date() : null,
        },
      });

      if (result.success) sentCount++;
    }

    return NextResponse.json({
      success: true,
      processed: dueReminders.length,
      sentCount,
      sweepResult,
    });
  } catch (err: any) {
    console.error("Reminders cron error:", err);
    return NextResponse.json(
      { error: "Failed to process scheduled reminders." },
      { status: 500 }
    );
  }
}
