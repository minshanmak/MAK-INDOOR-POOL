import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { paymentGateway } from "@/lib/payments/payment-gateway";

function safeMatch(expected: string, actual: string): boolean {
  if (!expected || !actual || expected.length !== actual.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(actual, "utf8"));
  } catch {
    return false;
  }
}

/**
 * Payment gateway asynchronous webhook handler (Razorpay & Cashfree PG v3).
 * Verifies cryptographic signatures and idempotently reconciles captured payments on existing bookings.
 */
export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const cfSignature = req.headers.get("x-webhook-signature") || "";
    const cfTimestamp = req.headers.get("x-webhook-timestamp") || "";
    const rzpSignature = req.headers.get("x-razorpay-signature") || "";

    // 1. Cashfree Webhook Handling
    if (cfSignature && cfTimestamp) {
      const cfSecret =
        process.env.PAYMENT_GATEWAY_KEY_SECRET || process.env.PAYMENT_WEBHOOK_SECRET;
      if (!cfSecret) {
        return NextResponse.json(
          { error: "Cashfree webhook secret is not configured." },
          { status: 503 }
        );
      }

      const expectedCfSig = crypto
        .createHmac("sha256", cfSecret)
        .update(`${cfTimestamp}${rawBody}`)
        .digest("base64");

      if (!safeMatch(expectedCfSig, cfSignature.trim())) {
        return NextResponse.json(
          { error: "Invalid Cashfree webhook signature." },
          { status: 401 }
        );
      }

      const cfEvent = JSON.parse(rawBody);
      if (cfEvent?.type === "PAYMENT_SUCCESS_WEBHOOK") {
        const cfOrderId = String(cfEvent?.data?.order?.order_id || "");
        const cfPaymentId = String(cfEvent?.data?.payment?.cf_payment_id || "");
        const paidAmount = Math.round((Number(cfEvent?.data?.payment?.payment_amount) || 0) * 100) / 100;
        const tagBookingId = String(cfEvent?.data?.order?.order_tags?.bookingId || "");

        if (
          cfOrderId &&
          cfPaymentId &&
          tagBookingId &&
          !tagBookingId.startsWith("HOLD-") &&
          tagBookingId !== "CHECKOUT"
        ) {
          await paymentGateway.verifyAndRecordPayment({
            orderId: cfOrderId,
            paymentId: cfPaymentId,
            bookingId: tagBookingId,
            amount: paidAmount,
            idempotencyKey: `cf_wh_${cfPaymentId}`,
            skipSignatureCheck: true,
          });
        }
      }

      return NextResponse.json({ received: true });
    }

    // 2. Razorpay Webhook Handling
    const webhookSecret = process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      return NextResponse.json(
        { error: "Webhook secret is not configured." },
        { status: 503 }
      );
    }

    const expectedSig = crypto
      .createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex");

    if (!safeMatch(expectedSig, rzpSignature.toLowerCase())) {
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
