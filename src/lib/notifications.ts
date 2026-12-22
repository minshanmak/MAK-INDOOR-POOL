import { prisma } from "./prisma";
import { getPoolDateTime, formatSlotTime } from "./timezone";

export type NotificationChannel = "WHATSAPP" | "SMS" | "EMAIL";

export interface SendNotificationParams {
  recipient: string; // phone or email
  channel: NotificationChannel;
  templateName: string;
  payload: Record<string, any>;
}

export interface NotificationResult {
  success: boolean;
  messageId?: string;
  error?: string;
  isSimulated: boolean;
}

export interface NotificationBranding {
  poolName?: string;
  address?: string;
  contactPhone?: string;
}

/**
 * Builds formatted WhatsApp confirmation text (used for both automated dispatch and 1-click wa.me URLs)
 */
export function buildBookingConfirmationText(booking: {
  id: string;
  type: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  guestCount: number;
  customerName: string;
  customerPlace?: string | null;
  customerPhone: string;
  totalAmount: number;
  totalPaid: number;
  balanceAmount: number;
}, appUrl?: string, branding?: NotificationBranding): string {
  const poolName = branding?.poolName || "M.A.K Indoor Pool";
  const address = branding?.address || "Kalathingalpara, Moonniyur, Malappuram";
  const contactPhone = branding?.contactPhone || "+91 99477 14716";
  const baseOrigin = appUrl || process.env.NEXT_PUBLIC_APP_URL || "https://makindoorpool.vercel.app";
  const passUrl = `${baseOrigin}/booking-status?ref=${booking.id}&phone=${booking.customerPhone}`;
  const isFamily = booking.type === "FAMILY";
  const sessionType = isFamily ? "Exclusive Family & Group" : "Public Swimming";

  const balanceNotice = booking.balanceAmount > 0
    ? `Balance Due at Counter: ₹${booking.balanceAmount}`
    : `Status: Paid in Full [Verified]`;

  return (
    `*${poolName.toUpperCase()} - BOOKING CONFIRMED*\n` +
    `${address}\n\n` +
    `Hello *${booking.customerName}*, your pool reservation is locked!\n\n` +
    `Pass ID: *${booking.id}*\n` +
    `Session Type: ${sessionType}\n` +
    `Date: ${booking.bookingDate}\n` +
    `Time Slot: ${formatSlotTime(booking.startTime)} – ${formatSlotTime(booking.endTime)}\n` +
    `Swimmers: ${booking.guestCount} ${booking.guestCount === 1 ? "Guest" : "Guests"}\n\n` +
    `Total Amount: ₹${booking.totalAmount}\n` +
    `Paid Online: ₹${booking.totalPaid}\n` +
    `${balanceNotice}\n\n` +
    `Show Digital QR Pass at Reception:\n${passUrl}\n\n` +
    `Location: ${address}\n` +
    `Reception Helpline: ${contactPhone}\n\n` +
    `_Please show the QR Pass at counter for admission. Have a refreshing swim!_`
  );
}

/**
 * Builds concise 160-char SMS text
 */
export function buildBookingConfirmationSms(booking: {
  id: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  guestCount: number;
  customerPhone: string;
}, appUrl?: string, branding?: NotificationBranding): string {
  const poolName = branding?.poolName || "MAK Indoor Pool";
  const contactPhone = branding?.contactPhone || "9947714716";
  const baseOrigin = appUrl || process.env.NEXT_PUBLIC_APP_URL || "https://makindoorpool.vercel.app";
  const passUrl = `${baseOrigin}/booking-status?ref=${booking.id}&phone=${booking.customerPhone}`;
  return `Booking Confirmed! ${poolName} Pass ID: ${booking.id} on ${booking.bookingDate} (${formatSlotTime(booking.startTime)}-${formatSlotTime(booking.endTime)}) for ${booking.guestCount} guests. Show digital pass: ${passUrl} Help: ${contactPhone}`;
}

/**
 * Builds cancellation WhatsApp message text
 */
export function buildBookingCancellationText(
  booking: {
    id: string;
    bookingDate: string;
    startTime: string;
    endTime: string;
    guestCount: number;
    customerName: string;
    customerPhone: string;
    totalPaid?: number;
  },
  refundInfo?: {
    status?: string;
    approvedAmount?: number;
    reason?: string;
  },
  branding?: NotificationBranding
): string {
  const poolName = branding?.poolName || "M.A.K Indoor Pool";
  const address = branding?.address || "Kalathingalpara, Moonniyur, Malappuram";
  const contactPhone = branding?.contactPhone || "+91 99477 14716";
  const refundText =
    refundInfo?.approvedAmount !== undefined && refundInfo.approvedAmount > 0
      ? `Refund Status: Approved (₹${refundInfo.approvedAmount})\n_Refund will be credited back via original payment mode / at counter._`
      : refundInfo?.status === "REJECTED" || refundInfo?.approvedAmount === 0
        ? `Refund Status: Non-refundable / ₹0 (Late Cancellation)`
        : `Refund Status: Under management review`;

  const reasonLine = refundInfo?.reason ? `Reason: ${refundInfo.reason}\n` : "";

  return (
    `*${poolName.toUpperCase()} - RESERVATION CANCELLED*\n` +
    `${address}\n\n` +
    `Hello *${booking.customerName}*, your pool reservation has been cancelled.\n\n` +
    `Pass ID: ${booking.id}\n` +
    `Date: ${booking.bookingDate}\n` +
    `Time Slot: ${formatSlotTime(booking.startTime)} – ${formatSlotTime(booking.endTime)}\n` +
    `Guests: ${booking.guestCount} Persons\n` +
    `${reasonLine}` +
    `${refundText}\n\n` +
    `The reserved slot has now been released.\n` +
    `For queries or rebooking, call helpline: ${contactPhone}`
  );
}

/**
 * Builds cancellation SMS message text
 */
export function buildBookingCancellationSms(
  booking: {
    id: string;
    bookingDate: string;
    startTime: string;
    endTime: string;
    customerName: string;
  },
  refundInfo?: {
    approvedAmount?: number;
  },
  branding?: NotificationBranding
): string {
  const poolName = branding?.poolName || "MAK Indoor Pool";
  const contactPhone = branding?.contactPhone || "9947714716";
  const refundPart =
    refundInfo?.approvedAmount !== undefined && refundInfo.approvedAmount > 0
      ? ` Refund: Rs.${refundInfo.approvedAmount}.`
      : "";
  return `${poolName}: Booking ${booking.id} on ${booking.bookingDate} (${formatSlotTime(booking.startTime)}) is CANCELLED.${refundPart} Slot released. Helpline: ${contactPhone}`;
}

/**
 * Helper to build direct WhatsApp wa.me URL
 */
export function buildWhatsAppDirectUrl(phone: string, message: string): string {
  const cleanPhone = phone.replace(/\D/g, "").slice(-10);
  return `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(message)}`;
}

export class NotificationService {
  private getProvider(channel: NotificationChannel): string {
    if (channel === "WHATSAPP") return (process.env.WHATSAPP_PROVIDER || "SIMULATED").toUpperCase();
    if (channel === "SMS") return (process.env.SMS_PROVIDER || "SIMULATED").toUpperCase();
    return (process.env.EMAIL_PROVIDER || "SIMULATED").toUpperCase();
  }

  /**
   * Dispatches a notification across the configured channel with delivery logging.
   */
  async send(params: SendNotificationParams): Promise<NotificationResult> {
    const provider = this.getProvider(params.channel);
    if (provider === "DISABLED" || provider === "NONE" || provider === "OFF") {
      return {
        success: true,
        messageId: `disabled_${params.channel.toLowerCase()}_${Date.now()}`,
        isSimulated: true,
      };
    }

    const isSimulated = provider === "SIMULATED";

    try {
      let messageId: string | undefined = undefined;
      let logStatus = "SENT";

      if (isSimulated) {
        messageId = `sim_msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        console.log(`[SIMULATED ${params.channel}] To: ${params.recipient} | Template: ${params.templateName}`);
      } else {
        // Real Gateway Dispatches
        if (params.channel === "SMS") {
          messageId = await this.dispatchSms(params);
          if (messageId.startsWith("skipped_dlt_")) {
            logStatus = "SKIPPED";
          }
        } else if (params.channel === "WHATSAPP") {
          messageId = await this.dispatchWhatsApp(
            params.recipient,
            params.payload.message || params.payload.text || ""
          );
        } else {
          messageId = `prod_${Date.now()}`;
        }
      }

      // Record in authoritative audit NotificationLog
      await prisma.notificationLog.create({
        data: {
          recipient: params.recipient,
          channel: params.channel,
          templateName: params.templateName,
          payload: JSON.stringify(params.payload),
          status: logStatus,
          attempts: 1,
        },
      });

      return {
        success: true,
        messageId,
        isSimulated,
      };
    } catch (err: any) {
      console.error(`Failed to send ${params.channel} notification to ${params.recipient}:`, err);
      await prisma.notificationLog.create({
        data: {
          recipient: params.recipient,
          channel: params.channel,
          templateName: params.templateName,
          payload: JSON.stringify(params.payload),
          status: "FAILED",
          errorMessage: err.message || "Failed dispatch",
          attempts: 1,
        },
      });

      return {
        success: false,
        error: err.message,
        isSimulated,
      };
    }
  }

  /**
   * Real SMS Gateway Dispatcher (Fast2SMS, TextBee, or Twilio)
   */
  private async dispatchSms(params: SendNotificationParams): Promise<string> {
    const smsProvider = this.getProvider("SMS");
    const cleanPhone = params.recipient.replace(/\D/g, "").slice(-10);
    const messageText = params.payload.message || params.payload.text || "";

    // 1. Fast2SMS (India: Quick SMS 'q' by default, or DLT 'dlt' when DLT template IDs are set)
    if (smsProvider === "FAST2SMS") {
      const apiKey = (process.env.FAST2SMS_API_KEY || "").trim();
      if (!apiKey) {
        throw new Error("FAST2SMS_API_KEY environment variable is not set.");
      }

      const route = (process.env.FAST2SMS_ROUTE || "q").trim().toLowerCase();
      let requestBody: Record<string, any>;

      if (route === "dlt") {
        const senderId = (process.env.FAST2SMS_SENDER_ID || "").trim();
        if (!senderId) {
          throw new Error("FAST2SMS_SENDER_ID environment variable is required when FAST2SMS_ROUTE=dlt.");
        }

        const dltSpecs: Record<string, { envVar: string; required: boolean; vars: string }> = {
          PASS_VERIFICATION_OTP: {
            envVar: "FAST2SMS_OTP_TEMPLATE_ID",
            required: true,
            vars: String(params.payload.code || ""),
          },
          BOOKING_CONFIRMATION_SMS: {
            envVar: "FAST2SMS_CONFIRMATION_TEMPLATE_ID",
            required: false,
            vars: [params.payload.bookingId, params.payload.bookingDate, params.payload.slotLabel]
              .filter(Boolean)
              .join("|"),
          },
          BOOKING_CANCELLATION_SMS: {
            envVar: "FAST2SMS_CANCELLATION_TEMPLATE_ID",
            required: false,
            vars: [params.payload.bookingId, params.payload.bookingDate]
              .filter(Boolean)
              .join("|"),
          },
        };

        const spec = dltSpecs[params.templateName];
        if (!spec) {
          console.warn(`[FAST2SMS DLT] Skipping ${params.templateName}: no DLT template mapping configured.`);
          return `skipped_dlt_${params.templateName.toLowerCase()}_${Date.now()}`;
        }

        const templateId = (process.env[spec.envVar] || "").trim();
        if (!templateId) {
          if (spec.required) {
            throw new Error(`${spec.envVar} environment variable is required when FAST2SMS_ROUTE=dlt.`);
          }
          // Avoid silent fallback to expensive ₹7 route=q when optional DLT templates aren't registered yet
          console.warn(`[FAST2SMS DLT] Skipping ${params.templateName}: ${spec.envVar} is not configured.`);
          return `skipped_dlt_${params.templateName.toLowerCase()}_${Date.now()}`;
        }

        requestBody = {
          route: "dlt",
          sender_id: senderId,
          message: templateId,
          variables_values: spec.vars,
          numbers: cleanPhone,
        };
      } else {
        requestBody = {
          route: "q",
          message: messageText,
          numbers: cleanPhone,
        };
      }

      const res = await fetch("https://www.fast2sms.com/dev/bulkV2", {
        method: "POST",
        headers: {
          authorization: apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
      });
      const data = await res.json();
      if (!res.ok || data.return === false) {
        const errText = Array.isArray(data.message) ? data.message.join(", ") : data.message;
        throw new Error(errText || "Fast2SMS dispatch failed");
      }
      return data.request_id || `fast2sms_${Date.now()}`;
    }

    // 2. TextBee Android SMS Gateway (uses counter Android phone + SIM via textbee.dev)
    if (smsProvider === "TEXTBEE") {
      const apiKey = (process.env.TEXTBEE_API_KEY || "").trim();
      if (!apiKey) {
        throw new Error("TEXTBEE_API_KEY environment variable is not set.");
      }
      if (!messageText) {
        throw new Error("SMS message text is empty.");
      }

      const deviceId = (process.env.TEXTBEE_DEVICE_ID || "").trim();
      const baseUrl = (process.env.TEXTBEE_BASE_URL || "https://api.textbee.dev")
        .trim()
        .replace(/\/+$/, "");
      const rawRecipient = String(params.recipient || "").trim();
      const formattedPhone = rawRecipient.startsWith("+")
        ? rawRecipient.replace(/[^\d+]/g, "")
        : `+91${cleanPhone}`;

      const requestBody: Record<string, any> = {
        recipients: [formattedPhone],
        message: messageText,
        ...(deviceId ? { deviceId } : {}),
      };

      const res = await fetch(`${baseUrl}/api/v1/gateway/send-sms`, {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        const errText = Array.isArray(data?.message)
          ? data.message.join(", ")
          : data?.message || data?.error;
        throw new Error(errText || `TextBee SMS dispatch failed (${res.status})`);
      }
      return (
        data?.data?._id ||
        data?.data?.smsBatchId ||
        data?.id ||
        data?.messageId ||
        `textbee_${Date.now()}`
      );
    }

    // 3. Twilio SMS (Optional alternative)
    if (smsProvider === "TWILIO") {
      const accountSid = (process.env.TWILIO_ACCOUNT_SID || "").trim();
      const authToken = (process.env.TWILIO_AUTH_TOKEN || "").trim();
      const fromPhone = (process.env.TWILIO_FROM_PHONE || "").trim();
      if (!accountSid || !authToken || !fromPhone) {
        throw new Error("Twilio SMS credentials (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_PHONE) are incomplete.");
      }
      const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;

      const urlParams = new URLSearchParams();
      urlParams.append("To", params.recipient.startsWith("+") ? params.recipient : `+91${cleanPhone}`);
      urlParams.append("From", fromPhone);
      urlParams.append("Body", messageText);

      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: urlParams.toString(),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Twilio SMS dispatch failed");
      }
      return data.sid || `twilio_${Date.now()}`;
    }

    throw new Error(`Unsupported SMS_PROVIDER: ${smsProvider}`);
  }

  /**
   * Real WhatsApp Gateway Dispatcher (Meta Cloud API or Twilio)
   */
  private async dispatchWhatsApp(recipientPhone: string, messageText: string): Promise<string> {
    const whatsappProvider = this.getProvider("WHATSAPP");
    const cleanPhone = recipientPhone.replace(/\D/g, "").slice(-10);

    // 1. Meta WhatsApp Cloud API
    if (whatsappProvider === "META_CLOUD") {
      const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
      const token = (process.env.WHATSAPP_API_TOKEN || "").trim();
      if (!phoneNumberId || !token) {
        throw new Error("Meta WhatsApp credentials (WHATSAPP_API_TOKEN, WHATSAPP_PHONE_NUMBER_ID) are incomplete.");
      }
      const res = await fetch(`https://graph.facebook.com/v19.0/${phoneNumberId}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: `91${cleanPhone}`,
          type: "text",
          text: { preview_url: true, body: messageText },
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error?.message || "Meta WhatsApp Cloud dispatch failed");
      }
      return data.messages?.[0]?.id || `meta_wa_${Date.now()}`;
    }

    // 2. Twilio WhatsApp
    if (whatsappProvider === "TWILIO") {
      const accountSid = (process.env.TWILIO_ACCOUNT_SID || "").trim();
      const authToken = (process.env.TWILIO_AUTH_TOKEN || "").trim();
      const fromWa = (process.env.TWILIO_WHATSAPP_FROM || "whatsapp:+14155238886").trim();
      if (!accountSid || !authToken) {
        throw new Error("Twilio WhatsApp credentials (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN) are incomplete.");
      }
      const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;

      const urlParams = new URLSearchParams();
      urlParams.append("To", `whatsapp:+91${cleanPhone}`);
      urlParams.append("From", fromWa);
      urlParams.append("Body", messageText);

      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: urlParams.toString(),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Twilio WhatsApp dispatch failed");
      }
      return data.sid || `twilio_wa_${Date.now()}`;
    }

    throw new Error(`Unsupported WHATSAPP_PROVIDER: ${whatsappProvider}`);
  }

  /**
   * Dispatches instant booking confirmation across WhatsApp and SMS
   */
  async sendBookingConfirmation(
    bookingId: string,
    channels: ("WHATSAPP" | "SMS")[] = ["WHATSAPP", "SMS"]
  ): Promise<{ whatsapp?: NotificationResult; sms?: NotificationResult }> {
    const [booking, settings] = await Promise.all([
      prisma.booking.findUnique({ where: { id: bookingId } }),
      prisma.poolSetting.findUnique({
        where: { id: "singleton_settings" },
        select: { poolName: true, address: true, contactPhone: true },
      }),
    ]);
    if (!booking || !booking.customerPhone) {
      return {};
    }

    const branding: NotificationBranding = {
      poolName: settings?.poolName || undefined,
      address: settings?.address || undefined,
      contactPhone: settings?.contactPhone || undefined,
    };
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://makindoorpool.vercel.app";
    const waText = buildBookingConfirmationText(booking, appUrl, branding);
    const smsText = buildBookingConfirmationSms(booking, appUrl, branding);

    const results: { whatsapp?: NotificationResult; sms?: NotificationResult } = {};

    if (channels.includes("WHATSAPP")) {
      results.whatsapp = await this.send({
        recipient: booking.customerPhone,
        channel: "WHATSAPP",
        templateName: "BOOKING_CONFIRMATION",
        payload: {
          bookingId: booking.id,
          message: waText,
          customerName: booking.customerName,
          bookingDate: booking.bookingDate,
          startTime: booking.startTime,
          endTime: booking.endTime,
        },
      });
    }

    if (channels.includes("SMS")) {
      results.sms = await this.send({
        recipient: booking.customerPhone,
        channel: "SMS",
        templateName: "BOOKING_CONFIRMATION_SMS",
        payload: {
          bookingId: booking.id,
          bookingDate: booking.bookingDate,
          slotLabel: `${formatSlotTime(booking.startTime)}-${formatSlotTime(booking.endTime)}`,
          message: smsText,
          customerName: booking.customerName,
        },
      });
    }

    return results;
  }

  /**
   * Schedules automated reminders for a newly confirmed booking:
   * - 24 hours before start
   * - 2 hours before start
   * - Balance due reminder if balance > 0
   */
  async scheduleBookingReminders(bookingId: string) {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
    });
    if (!booking) return;

    const bookingDateTime = getPoolDateTime(booking.bookingDate, booking.startTime);

    // 1. 24h before
    const tMinus24h = new Date(bookingDateTime.getTime() - 24 * 60 * 60 * 1000);
    if (tMinus24h > new Date()) {
      await prisma.scheduledReminder.create({
        data: {
          bookingId: booking.id,
          reminderType: "BEFORE_24H",
          scheduledFor: tMinus24h,
          status: "SCHEDULED",
        },
      });
    }

    // 2. 2h before
    const tMinus2h = new Date(bookingDateTime.getTime() - 2 * 60 * 60 * 1000);
    if (tMinus2h > new Date()) {
      await prisma.scheduledReminder.create({
        data: {
          bookingId: booking.id,
          reminderType: "BEFORE_2H",
          scheduledFor: tMinus2h,
          status: "SCHEDULED",
        },
      });
    }

    // 3. Balance reminder
    if (booking.balanceAmount > 0) {
      const balanceTime = new Date(bookingDateTime.getTime() - 4 * 60 * 60 * 1000);
      if (balanceTime > new Date()) {
        await prisma.scheduledReminder.create({
          data: {
            bookingId: booking.id,
            reminderType: "BALANCE_DUE",
            scheduledFor: balanceTime,
            status: "SCHEDULED",
          },
        });
      }
    }
  }

  /**
   * Dispatches cancellation notice across WhatsApp and SMS
   */
  async sendCancellationConfirmation(
    bookingId: string,
    refundInfo?: {
      status?: string;
      approvedAmount?: number;
      reason?: string;
    },
    channels: ("WHATSAPP" | "SMS")[] = ["WHATSAPP", "SMS"]
  ): Promise<{ whatsapp?: NotificationResult; sms?: NotificationResult }> {
    const [booking, settings] = await Promise.all([
      prisma.booking.findUnique({ where: { id: bookingId } }),
      prisma.poolSetting.findUnique({
        where: { id: "singleton_settings" },
        select: { poolName: true, address: true, contactPhone: true },
      }),
    ]);
    if (!booking || !booking.customerPhone) {
      return {};
    }

    const branding: NotificationBranding = {
      poolName: settings?.poolName || undefined,
      address: settings?.address || undefined,
      contactPhone: settings?.contactPhone || undefined,
    };
    const waText = buildBookingCancellationText(booking, refundInfo, branding);
    const smsText = buildBookingCancellationSms(booking, refundInfo, branding);

    const results: { whatsapp?: NotificationResult; sms?: NotificationResult } = {};

    if (channels.includes("WHATSAPP")) {
      results.whatsapp = await this.send({
        recipient: booking.customerPhone,
        channel: "WHATSAPP",
        templateName: "BOOKING_CANCELLATION",
        payload: {
          bookingId: booking.id,
          message: waText,
          customerName: booking.customerName,
          bookingDate: booking.bookingDate,
          refundAmount: refundInfo?.approvedAmount ?? 0,
        },
      });
    }

    if (channels.includes("SMS")) {
      results.sms = await this.send({
        recipient: booking.customerPhone,
        channel: "SMS",
        templateName: "BOOKING_CANCELLATION_SMS",
        payload: {
          bookingId: booking.id,
          bookingDate: booking.bookingDate,
          message: smsText,
          customerName: booking.customerName,
        },
      });
    }

    return results;
  }

  /**
   * Reschedules or cancels reminders after a booking date change or cancellation.
   */
  async cancelObsoleteReminders(bookingId: string) {
    await prisma.scheduledReminder.updateMany({
      where: { bookingId, status: "SCHEDULED" },
      data: { status: "CANCELLED" },
    });
  }
}

export const notificationService = new NotificationService();
