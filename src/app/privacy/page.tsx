import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";

export const metadata: Metadata = {
  title: "Privacy Policy | M.A.K Indoor Pool",
  description:
    "How M.A.K Indoor Pool handles booking contact information, OTP verification, and online payments.",
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-[#F0F5FA] pt-24 sm:pt-28 pb-16 px-4 sm:px-6 lg:px-8">
      <main className="max-w-3xl mx-auto bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6 sm:p-10 space-y-6">
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0284C7]">
              M.A.K Indoor Pool &bull; Moonniyur
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight mt-1">
              Privacy Policy
            </h1>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-sky-50 text-[#0284C7] flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" />
          </div>
        </div>

        <div className="space-y-5 text-xs sm:text-sm text-slate-600 leading-relaxed">
          <section className="space-y-1.5">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">1. Information We Collect</h2>
            <p>
              When you book a swimming session or member pass, we collect your name, Indian mobile number, town/locality, optional email address, and reservation timestamps solely to confirm slots, verify bookings via OTP, and issue digital QR entry passes.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">2. Verification &amp; Notifications</h2>
            <p>
              Your mobile number is used to verify booking requests via WhatsApp/SMS OTP and to deliver booking confirmations, reminders, and pass lookup verification. We do not sell or rent customer phone numbers or personal data to third parties.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">3. Payment Processing</h2>
            <p>
              Online payments (UPI, Cards, NetBanking, Wallets) are processed securely via Cashfree Payments. M.A.K Indoor Pool does not store full card numbers, CVVs, or UPI PINs on our servers.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">4. Data Retention &amp; Contact</h2>
            <p>
              Booking and receipt records are retained for facility operations and statutory accounting. To update or request correction of your customer profile, please contact M.A.K Indoor Pool, Kalathingalpara, Near MAK Auditorium, Moonniyur, Kerala 676311 (+91 99477 14716 / info@makindoorpool.com).
            </p>
          </section>
        </div>

        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </Link>
          <Link
            href="/book"
            className="px-4 py-2 rounded-full bg-slate-950 hover:bg-slate-800 text-white text-xs font-bold transition"
          >
            Book a Slot
          </Link>
        </div>
      </main>
    </div>
  );
}
