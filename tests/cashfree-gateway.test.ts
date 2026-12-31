import crypto from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PaymentGatewayService } from "@/lib/payments/payment-gateway";
import { POST as webhookPost } from "@/app/api/payments/webhook/route";

describe("Cashfree Payment Gateway PG v3", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.PAYMENT_GATEWAY_PROVIDER = "CASHFREE";
    process.env.PAYMENT_GATEWAY_KEY_ID = "TEST11434352e12b1b99a521e2c5b54c25343411";
    process.env.PAYMENT_GATEWAY_KEY_SECRET = "cfsk_ma_test_dummy_secret_key";
    process.env.CASHFREE_ENV = "SANDBOX";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it("creates a Cashfree sandbox order and returns paymentSessionId", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          order_id: "cf_HOLD123_1700000",
          order_currency: "INR",
          payment_session_id: "session_abc123",
        }),
        { status: 200 }
      )
    );

    const svc = new PaymentGatewayService();
    const order = await svc.createPaymentOrder({
      bookingId: "HOLD-123",
      amount: 750,
      customerName: "Ameen",
      customerPhone: "+91 98765 43210",
      customerEmail: "ameen@example.com",
    });

    expect(order).toMatchObject({
      orderId: "cf_HOLD123_1700000",
      amount: 750,
      currency: "INR",
      provider: "CASHFREE",
      isSimulated: false,
      paymentSessionId: "session_abc123",
      cashfreeMode: "sandbox",
    });

    const [calledUrl, init] = fetchSpy.mock.calls[0];
    expect(calledUrl).toBe("https://sandbox.cashfree.com/pg/orders");
    const headers = (init?.headers || {}) as Record<string, string>;
    expect(headers["x-client-id"]).toBe("TEST11434352e12b1b99a521e2c5b54c25343411");
    expect(headers["x-client-secret"]).toBe("cfsk_ma_test_dummy_secret_key");
    expect(headers["x-api-version"]).toBe("2025-01-01");
  });

  it("rejects mismatched or incomplete Cashfree payments during verification", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            cf_payment_id: "99887766",
            payment_status: "PENDING",
            payment_amount: 750,
          },
        ]),
        { status: 200 }
      )
    );

    const svc = new PaymentGatewayService();
    const unpaid = await svc.verifyAndRecordPayment({
      orderId: "cf_unpaid_order",
      paymentId: "cf_chk_unpaid",
      bookingId: "NONEXISTENT",
      amount: 750,
    });
    expect(unpaid.success).toBe(false);
    expect(unpaid.error).toContain("not completed on Cashfree");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            cf_payment_id: "99887767",
            payment_status: "SUCCESS",
            payment_amount: 500,
          },
        ]),
        { status: 200 }
      )
    );

    const mismatch = await svc.verifyAndRecordPayment({
      orderId: "cf_mismatch_order",
      paymentId: "cf_chk_mismatch",
      bookingId: "NONEXISTENT",
      amount: 750,
    });
    expect(mismatch.success).toBe(false);
    expect(mismatch.error).toContain("does not match");
  });

  it("verifies Cashfree webhook HMAC-SHA256 Base64 signature", async () => {
    const rawBody = JSON.stringify({
      type: "PAYMENT_SUCCESS_WEBHOOK",
      data: {
        order: { order_id: "cf_order_1", order_tags: { bookingId: "HOLD-123" } },
        payment: { cf_payment_id: "1234567", payment_amount: 750 },
      },
    });
    const timestamp = "1735453000000";

    const invalidReq = new NextRequest("http://localhost:3000/api/payments/webhook", {
      method: "POST",
      headers: {
        "x-webhook-timestamp": timestamp,
        "x-webhook-signature": "invalid_sig",
      },
      body: rawBody,
    });
    const badRes = await webhookPost(invalidReq);
    expect(badRes.status).toBe(401);

    const validSig = crypto
      .createHmac("sha256", "cfsk_ma_test_dummy_secret_key")
      .update(`${timestamp}${rawBody}`)
      .digest("base64");

    const validReq = new NextRequest("http://localhost:3000/api/payments/webhook", {
      method: "POST",
      headers: {
        "x-webhook-timestamp": timestamp,
        "x-webhook-signature": validSig,
      },
      body: rawBody,
    });
    const okRes = await webhookPost(validReq);
    expect(okRes.status).toBe(200);
    await expect(okRes.json()).resolves.toEqual({ received: true });
  });
});
