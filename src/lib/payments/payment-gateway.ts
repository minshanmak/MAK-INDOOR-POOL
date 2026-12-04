import crypto from "crypto";
import { prisma } from "../prisma";
import {
  confirmBookingInTx,
  dispatchBookingNotifications,
  nextSequentialReceiptNumber,
  type ConfirmBookingInput,
} from "../booking-engine";

export interface CreateOrderParams {
  bookingId: string;
  amount: number;
  customerName: string;
  customerPhone: string;
  currency?: string;
}

export interface PaymentOrderResult {
  orderId: string;
  amount: number;
  currency: string;
  provider: "SIMULATED" | "RAZORPAY" | "STRIPE";
  isSimulated: boolean;
  keyId?: string;
}

export interface VerifyPaymentParams {
  orderId: string;
  paymentId: string;
  signature?: string;
  bookingId: string;
  amount: number;
  idempotencyKey?: string;
  skipSignatureCheck?: boolean;
  holdBookingInput?: Omit<ConfirmBookingInput, "initialPayment">;
}

export interface PaymentVerificationResult {
  success: boolean;
  transactionRef: string;
  booking?: any;
  error?: string;
  isDuplicate?: boolean;
}

function timingSafeHexEqual(expectedHex: string, actualHex?: string): boolean {
  if (!actualHex || typeof actualHex !== "string") return false;
  const cleanExpected = expectedHex.trim().toLowerCase();
  const cleanActual = actualHex.trim().toLowerCase();
  if (cleanExpected.length !== cleanActual.length || cleanExpected.length === 0) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(
      Buffer.from(cleanExpected, "utf8"),
      Buffer.from(cleanActual, "utf8")
    );
  } catch {
    return false;
  }
}

function getOrderSigningSecret(): string {
  return (
    process.env.JWT_SECRET ||
    "mak_pool_development_jwt_secret_key_32_characters_long_min_security"
  );
}

export function signSimulatedOrderId(referenceId: string, amount: number): string {
  const cleanAmount = Math.round(Number(amount) * 100) / 100;
  const ts = Date.now().toString(36);
  const sig = crypto
    .createHmac("sha256", getOrderSigningSecret())
    .update(`${referenceId}|${cleanAmount}|${ts}`)
    .digest("hex")
    .slice(0, 16);
  return `order_sim_${ts}_${sig}`;
}

export function verifySimulatedOrderId(
  orderId: string,
  referenceId: string,
  amount: number
): boolean {
  const cleanAmount = Math.round(Number(amount) * 100) / 100;
  if (orderId === `order_zero_${referenceId}` && cleanAmount === 0) {
    return true;
  }
  const match = /^order_sim_([a-z0-9]+)_([a-f0-9]{16})$/.exec(orderId);
  if (!match) return false;
  const [, ts, sig] = match;
  const expected = crypto
    .createHmac("sha256", getOrderSigningSecret())
    .update(`${referenceId}|${cleanAmount}|${ts}`)
    .digest("hex")
    .slice(0, 16);
  return timingSafeHexEqual(expected, sig);
}

export class PaymentGatewayService {
  private getProvider(): string {
    return (process.env.PAYMENT_GATEWAY_PROVIDER || "SIMULATED").toUpperCase();
  }

  getProviderName(): string {
    return this.getProvider();
  }

  isSimulated(): boolean {
    return this.getProvider() === "SIMULATED";
  }

  /**
   * Creates a payment order server-side.
   */
  async createPaymentOrder(params: CreateOrderParams): Promise<PaymentOrderResult> {
    const cleanAmount = Math.round(Number(params.amount) * 100) / 100;
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      throw new Error("Invalid payment amount.");
    }

    const provider = this.getProvider();

    if (provider === "SIMULATED") {
      const orderId = signSimulatedOrderId(String(params.bookingId || "CHECKOUT"), cleanAmount);
      return {
        orderId,
        amount: cleanAmount,
        currency: "INR",
        provider: "SIMULATED",
        isSimulated: true,
        keyId: "sim_key_dev_placeholder",
      };
    }

    if (provider === "RAZORPAY") {
      const keyId = process.env.PAYMENT_GATEWAY_KEY_ID;
      const keySecret = process.env.PAYMENT_GATEWAY_KEY_SECRET;
      if (!keyId || !keySecret) {
        throw new Error("Razorpay credentials missing from environment.");
      }

      const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
      const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${authHeader}`,
        },
        body: JSON.stringify({
          amount: Math.round(cleanAmount * 100), // paise
          currency: params.currency || "INR",
          receipt: String(params.bookingId || "CHECKOUT").slice(0, 40),
          notes: {
            bookingId: String(params.bookingId || "CHECKOUT"),
            customerName: params.customerName || "Customer",
            customerPhone: params.customerPhone || "",
          },
        }),
      });

      const rzpData = await rzpRes.json().catch(() => ({}));
      if (!rzpRes.ok || !rzpData?.id) {
        throw new Error(
          rzpData?.error?.description || "Failed to initialize Razorpay order."
        );
      }

      return {
        orderId: rzpData.id,
        amount: cleanAmount,
        currency: rzpData.currency || "INR",
        provider: "RAZORPAY",
        isSimulated: false,
        keyId,
      };
    }

    throw new Error(`Unsupported payment provider: ${provider}`);
  }

  /**
   * Verifies payment result idempotently and commits authoritative payment record.
   * Supports both paying an existing booking's balance OR atomically confirming a held checkout slot.
   */
  async verifyAndRecordPayment(
    params: VerifyPaymentParams
  ): Promise<PaymentVerificationResult> {
    const cleanAmount = Math.round(Number(params.amount) * 100) / 100;
    const allowZeroHoldAdvance = Boolean(params.holdBookingInput) && cleanAmount === 0;
    if (!Number.isFinite(cleanAmount) || cleanAmount < 0 || (cleanAmount === 0 && !allowZeroHoldAdvance)) {
      return {
        success: false,
        transactionRef: "",
        error: "Invalid payment amount.",
      };
    }

    const key =
      params.idempotencyKey || `idem_${params.orderId}_${params.paymentId}`;

    // Check for duplicate processing
    const existingPayment = await prisma.payment.findUnique({
      where: { idempotencyKey: key },
      include: { booking: true },
    });
    if (existingPayment) {
      return {
        success: existingPayment.status === "SUCCESS",
        transactionRef: existingPayment.transactionRef || existingPayment.id,
        booking: existingPayment.booking || undefined,
        isDuplicate: true,
      };
    }

    const provider = this.getProvider();

    if (provider === "SIMULATED") {
      if (!params.paymentId || params.paymentId.startsWith("fail_")) {
        return {
          success: false,
          transactionRef: "",
          error: "Simulated payment failed as requested.",
        };
      }
    } else if (provider === "RAZORPAY") {
      const keyId = process.env.PAYMENT_GATEWAY_KEY_ID || "";
      const secret = process.env.PAYMENT_GATEWAY_KEY_SECRET || "";
      if (!keyId || !secret) {
        return {
          success: false,
          transactionRef: "",
          error: "Razorpay gateway credentials missing.",
        };
      }

      if (!params.skipSignatureCheck) {
        const expectedSignature = crypto
          .createHmac("sha256", secret)
          .update(`${params.orderId}|${params.paymentId}`)
          .digest("hex");

        if (!timingSafeHexEqual(expectedSignature, params.signature)) {
          return {
            success: false,
            transactionRef: "",
            error: "Payment signature mismatch. Transaction untrusted.",
          };
        }
      }

      // Verify capture status & paid paise directly from Razorpay
      const authHeader = Buffer.from(`${keyId}:${secret}`).toString("base64");
      const verifyRes = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.paymentId)}`,
        {
          headers: { Authorization: `Basic ${authHeader}` },
        }
      );
      const rzpPay = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok) {
        return {
          success: false,
          transactionRef: "",
          error: "Could not verify payment with Razorpay API.",
        };
      }
      if (
        rzpPay.order_id !== params.orderId ||
        (rzpPay.status !== "captured" && rzpPay.status !== "authorized")
      ) {
        return {
          success: false,
          transactionRef: "",
          error: `Unexpected Razorpay payment status: ${rzpPay.status || "unknown"}.`,
        };
      }
      const expectedPaise = Math.round(cleanAmount * 100);
      if (Number(rzpPay.amount) !== expectedPaise) {
        return {
          success: false,
          transactionRef: "",
          error: "Paid gateway amount does not match booking order amount.",
        };
      }
    } else {
      return {
        success: false,
        transactionRef: "",
        error: `Unsupported payment provider: ${provider}`,
      };
    }

    const transactionRef = `TRX-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    // Path B: Atomic confirmation from temporary hold during checkout
    if (params.holdBookingInput) {
      const booking = await prisma.$transaction(
        async (tx) =>
          confirmBookingInTx(tx, {
            ...params.holdBookingInput!,
            initialPayment: {
              amount: cleanAmount,
              method: "GATEWAY",
              transactionRef,
              gatewayPaymentId: params.paymentId,
              gatewayOrderId: params.orderId,
              idempotencyKey: key,
            },
          }),
        { isolationLevel: "Serializable", maxWait: 10000, timeout: 15000 }
      );

      await dispatchBookingNotifications(booking.id);

      return {
        success: true,
        transactionRef,
        booking,
      };
    }

    // Path A: Record payment against existing booking
    const updatedBooking = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: params.bookingId },
      });
      if (!booking) {
        throw new Error(`Booking ${params.bookingId} not found.`);
      }
      if (booking.status === "CANCELLED") {
        throw new Error("Cannot record payment on a cancelled booking.");
      }
      if (cleanAmount > booking.balanceAmount + 0.01) {
        throw new Error(
          `Payment amount (₹${cleanAmount}) exceeds remaining booking balance (₹${booking.balanceAmount}).`
        );
      }

      const payment = await tx.payment.create({
        data: {
          bookingId: booking.id,
          amount: cleanAmount,
          method: "GATEWAY",
          status: "SUCCESS",
          transactionRef,
          gatewayPaymentId: params.paymentId,
          gatewayOrderId: params.orderId,
          idempotencyKey: key,
        },
      });

      const newTotalPaid =
        Math.round((booking.totalPaid + cleanAmount) * 100) / 100;
      const newBalance = Math.max(
        0,
        Math.round((booking.totalAmount - newTotalPaid) * 100) / 100
      );
      const newPaymentStatus = newBalance <= 0.01 ? "PAID" : "PARTIAL";

      const savedBooking = await tx.booking.update({
        where: { id: booking.id },
        data: {
          totalPaid: newTotalPaid,
          balanceAmount: newBalance,
          paymentStatus: newPaymentStatus,
          status: "CONFIRMED",
        },
      });

      const cleanDate = booking.bookingDate.replace(/-/g, "");
      const receiptNumber = await nextSequentialReceiptNumber(tx, cleanDate);

      await tx.receipt.create({
        data: {
          receiptNumber,
          bookingId: booking.id,
          customerName: booking.customerName,
          customerPhone: booking.customerPhone,
          totalAmount: booking.totalAmount,
          paidAmount: newTotalPaid,
          balanceAmount: newBalance,
          paymentMethod: "GATEWAY",
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "PAYMENT",
          entityId: payment.id,
          action: "CREATE",
          performedByUserId: null,
          userRole: "CUSTOMER",
          details: `Gateway payment of ₹${cleanAmount} verified for Booking ${booking.id}. Ref: ${transactionRef}. Remaining balance: ₹${newBalance}`,
        },
      });

      return savedBooking;
    });

    return {
      success: true,
      transactionRef,
      booking: updatedBooking,
    };
  }
}

export const paymentGateway = new PaymentGatewayService();
