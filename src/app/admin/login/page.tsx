"use client";

import React, { useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Lock,
  Phone,
  AlertCircle,
  Eye,
  EyeOff,
  ArrowLeft,
} from "lucide-react";

function AdminLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = searchParams.get("redirect") || "/admin";

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Login failed.");
      }
      router.push(redirectTarget);
      router.refresh();
    } catch (err: any) {
      setError(err.message || "Invalid credentials.");
    } finally {
      setLoading(false);
    }
  };

  const fillDemoAccount = (phone: string, pass: string) => {
    setIdentifier(phone);
    setPassword(pass);
    setError(null);
  };

  return (
    <div className="admin-shell min-h-screen flex flex-col justify-between p-4 sm:p-6 text-[#182638] font-sans antialiased selection:bg-[#245bcb] selection:text-white">
      {/* Minimal Floating Ice-Glass Top Bar */}
      <header className="admin-topbar-glass w-full max-w-5xl mx-auto px-3.5 sm:px-5 py-2.5 rounded-[20px] flex items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#4d5f75] hover:text-[#245bcb] transition-colors"
        >
          <span className="w-7 h-7 rounded-lg bg-white/85 border border-slate-200/80 flex items-center justify-center shadow-sm">
            <ArrowLeft className="w-3.5 h-3.5" />
          </span>
          <span>Public Website</span>
        </Link>
      </header>

      {/* Centered Liquid Glass Sign-In Card */}
      <main className="flex-1 flex items-center justify-center py-8 sm:py-10">
        <div className="w-full max-w-[430px] admin-card p-6 sm:p-8 space-y-6">
          {/* Wordmark matching Admin Sidebar */}
          <div className="text-center pb-5 border-b border-white/70">
            <Link
              href="/"
              className="inline-flex flex-col items-center justify-center text-center select-none group"
            >
              <span className="text-2xl sm:text-[28px] font-extrabold tracking-[0.06em] leading-none text-[#002F67] group-hover:text-[#245bcb] transition-colors">
                M.A.K
              </span>
              <span className="mt-1.5 flex items-center justify-center gap-2">
                <span className="h-[2px] w-6 rounded-full bg-gradient-to-r from-transparent to-[#0284C7]" />
                <span className="text-xs font-bold uppercase tracking-[0.2em] text-[#002F67] leading-none whitespace-nowrap">
                  INDOOR POOL
                </span>
                <span className="h-[2px] w-6 rounded-full bg-gradient-to-l from-transparent to-[#0284C7]" />
              </span>
            </Link>

            <h1 className="mt-4 text-lg font-bold tracking-tight text-[#182638]">
              Staff &amp; Operations Portal
            </h1>
            <p className="text-xs text-[#4d5f75] mt-1">
              Sign in with your authorized staff account to manage operations
            </p>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50/90 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <label
                htmlFor="admin-identifier"
                className="block font-semibold text-[#182638] text-xs"
              >
                Registered Phone or Email
              </label>
              <div className="relative">
                <input
                  id="admin-identifier"
                  type="text"
                  required
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Enter registered phone or email"
                  className="w-full h-11 pl-10 pr-3.5 bg-white/85 border border-slate-200/90 rounded-xl text-sm sm:text-xs font-medium text-[#182638] focus:bg-white focus:border-[#245bcb] focus:ring-2 focus:ring-[#245bcb]/15 focus:outline-none transition"
                />
                <Phone className="w-4 h-4 text-[#4d5f75] absolute left-3.5 top-3.5 pointer-events-none" />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-password"
                className="block font-semibold text-[#182638] text-xs"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full h-11 pl-10 pr-10 bg-white/85 border border-slate-200/90 rounded-xl text-sm sm:text-xs font-medium text-[#182638] focus:bg-white focus:border-[#245bcb] focus:ring-2 focus:ring-[#245bcb]/15 focus:outline-none transition"
                />
                <Lock className="w-4 h-4 text-[#4d5f75] absolute left-3.5 top-3.5 pointer-events-none" />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-2 p-1.5 rounded-lg text-slate-400 hover:text-[#182638] hover:bg-slate-100/80 transition"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="admin-btn-primary w-full h-11 rounded-xl text-sm font-semibold disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading ? "Authenticating..." : "Sign In to Operations"}
            </button>
          </form>

          {/* Demonstration Accounts Shortcut (Development Only) */}
          {process.env.NODE_ENV !== "production" && (
            <div className="pt-5 border-t border-white/70 space-y-2.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 block text-center">
                Quick Demonstration Accounts
              </span>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => fillDemoAccount("+919999900002", "Password@123")}
                  className="py-2 px-1.5 rounded-xl bg-white/75 hover:bg-white border border-white text-[#182638] font-semibold shadow-sm hover:border-[#245bcb]/30 hover:text-[#245bcb] text-center transition"
                >
                  Pool Owner
                </button>
                <button
                  type="button"
                  onClick={() => fillDemoAccount("+919999900003", "Password@123")}
                  className="py-2 px-1.5 rounded-xl bg-white/75 hover:bg-white border border-white text-[#182638] font-semibold shadow-sm hover:border-[#245bcb]/30 hover:text-[#245bcb] text-center transition"
                >
                  Duty Staff
                </button>
                <button
                  type="button"
                  onClick={() => fillDemoAccount("+919999900001", "Password@123")}
                  className="py-2 px-1.5 rounded-xl bg-white/75 hover:bg-white border border-white text-[#182638] font-semibold shadow-sm hover:border-[#245bcb]/30 hover:text-[#245bcb] text-center transition"
                >
                  Super Admin
                </button>
              </div>
              <p className="text-xs text-[#4d5f75] text-center">
                Dev password: <code className="font-mono font-semibold text-[#182638]">Password@123</code>
              </p>
            </div>
          )}
        </div>
      </main>

      {/* Attribution matching Admin Sidebar Footer */}
      <footer className="text-center text-xs text-slate-500 pb-2">
        Powered by{" "}
        <a
          href="https://mishga.in"
          target="_blank"
          rel="noopener noreferrer"
          className="text-slate-600 hover:text-[#245bcb] hover:underline font-semibold transition-colors"
        >
          MishGa
        </a>
      </footer>
    </div>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="admin-shell min-h-screen flex items-center justify-center p-4 text-xs font-semibold text-[#4d5f75]">
          <div className="admin-card px-5 py-3.5 flex items-center gap-2.5">
            <div className="w-4 h-4 border-2 border-[#245bcb] border-t-transparent rounded-full animate-spin" />
            <span>Loading login portal...</span>
          </div>
        </div>
      }
    >
      <AdminLoginForm />
    </Suspense>
  );
}
