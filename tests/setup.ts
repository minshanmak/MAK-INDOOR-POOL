// Guard tests against dispatching real paid SMS/WhatsApp/Email notifications using live .env keys.
// Unit tests that verify real provider dispatch mock `fetch` and override env vars locally in try/finally.
process.env.WHATSAPP_PROVIDER = "SIMULATED";
process.env.SMS_PROVIDER = "SIMULATED";
process.env.EMAIL_PROVIDER = "SIMULATED";
process.env.PAYMENT_GATEWAY_PROVIDER = "SIMULATED";
process.env.FAST2SMS_API_KEY = "";
