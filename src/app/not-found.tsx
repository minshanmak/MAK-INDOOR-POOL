import Link from "next/link";
import MakLogo from "@/components/MakLogo";
import { ArrowLeft, Calendar, Search } from "lucide-react";

export default function NotFound() {
  return (
    <div className="min-h-[80vh] bg-[#F0F5FA] flex items-center justify-center px-4 pt-24 pb-16 text-slate-800">
      <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6 sm:p-8 text-center space-y-5">
        <div className="flex justify-center">
          <MakLogo size="sm" light={false} />
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-widest text-[#0284C7]">404</p>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Page not found
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
            The page you are looking for may have moved or does not exist.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <Link
            href="/"
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back Home</span>
          </Link>
          <Link
            href="/book"
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0369a1] text-white text-xs font-semibold transition"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Book Slot</span>
          </Link>
        </div>

        <div className="pt-2 border-t border-slate-100">
          <Link
            href="/booking-status"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D68BD] hover:underline"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Looking for an existing booking pass?</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
