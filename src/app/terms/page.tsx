import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";

export const metadata: Metadata = {
  title: "Terms & Conditions | M.A.K Indoor Pool",
  description:
    "Booking, rescheduling, cancellation, safety, and pool usage terms at M.A.K Indoor Pool, Moonniyur.",
};

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-[#F0F5FA] pt-24 sm:pt-28 pb-16 px-4 sm:px-6 lg:px-8">
      <main className="max-w-3xl mx-auto bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6 sm:p-10 space-y-6">
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0284C7]">
              M.A.K Indoor Pool &bull; Moonniyur
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight mt-1">
              Terms &amp; Conditions
            </h1>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-sky-50 text-[#0284C7] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="space-y-5 text-xs sm:text-sm text-slate-600 leading-relaxed">
          <section className="space-y-1.5">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">1. Reservations &amp; Payments</h2>
            <p>
              Public swimming bookings require full payment online at the time of reservation. Exclusive Family sessions require the configured online advance lock, with the remaining balance payable at the facility reception prior to admission.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">2. Rescheduling &amp; Cancellations</h2>
            <p>
              Bookings may be rescheduled up to the configured cutoff window (default 6 hours before slot start) via the Find Booking page. Cancellation requests must be submitted within the cancellation window (default 12 hours before start) and are subject to management review.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">3. Pool Hygiene &amp; Safety Rules</h2>
            <p>
              Proper swimming attire is mandatory for all swimmers. Showering before entering the water is compulsory. Children below 12 years must remain under active adult supervision at all times. Management reserves the right to refuse entry in cases of safety non-compliance or intoxication.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">4. Slot Timings &amp; Capacity</h2>
            <p>
              Sessions begin and end strictly according to your booked time slot (Indian Standard Time). Extended stays beyond the booked exit time may incur hourly overstay charges based on live facility rates.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">5. Facility Location &amp; Support</h2>
            <p>
              M.A.K Indoor Pool, Kalathingalpara, Near MAK Auditorium, Moonniyur, Malappuram, Kerala 676311. For assistance, call +91 99477 14716 or email info@makindoorpool.com.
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
