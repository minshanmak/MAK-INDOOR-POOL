import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { paymentGateway } from "@/lib/payments/payment-gateway";

/**
 * Razorpay asynchronous webhook handler.
 * Verifies X-Razorpay-Signature against PAYMENT_GATEWAY_WEBHOOK_SECRET and
 * idempotently reconciles captured payments on existing bookings.
 */
export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const webhookSecret = process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET;

    if (!webhookSecret) {
      return NextResponse.json(
        { error: "Webhook secret is not configured." },
        { status: 503 }
      );
    }

    const receivedSig = req.headers.get("x-razorpay-signature") || "";
    const expectedSig = crypto
      .createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex");

    const sigMatches =
      receivedSig.length === expectedSig.length &&
      receivedSig.length > 0 &&
      crypto.timingSafeEqual(
        Buffer.from(expectedSig, "utf8"),
        Buffer.from(receivedSig.toLowerCase(), "utf8")
      );

    if (!sigMatches) {
      return NextResponse.json(
        { error: "Invalid Razorpay webhook signature." },
        { status: 401 }
      );
    }

    const event = JSON.parse(rawBody);
    if (event?.event === "payment.captured") {
      const entity = event?.payload?.payment?.entity;
      const noteBookingId = String(entity?.notes?.bookingId || "");
      if (
        entity?.id &&
        entity?.order_id &&
        noteBookingId &&
        !noteBookingId.startsWith("HOLD-") &&
        noteBookingId !== "CHECKOUT"
      ) {
        await paymentGateway.verifyAndRecordPayment({
          orderId: String(entity.order_id),
          paymentId: String(entity.id),
          bookingId: noteBookingId,
          amount: Math.round(((Number(entity.amount) || 0) / 100) * 100) / 100,
          idempotencyKey: `rzp_wh_${entity.id}`,
          skipSignatureCheck: true,
        });
      }
    }

    return NextResponse.json({ received: true });
  } catch (err: any) {
    console.error("Webhook processing error:", err);
    return NextResponse.json(
      { error: "Webhook processing failed." },
      { status: 500 }
    );
  }
}
