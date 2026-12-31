"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  IndianRupee,
  TrendingUp,
  CreditCard,
  RotateCcw,
  Search,
  Calendar,
  Filter,
  CheckCircle2,
} from "lucide-react";
import { formatPoolDate } from "@/lib/timezone";
import MaskedPhone from "@/components/admin/MaskedPhone";

export default function AdminPaymentsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Tabs: "ALL" | "RECEIVED" | "PENDING" | "REFUNDS"
  const [activeTab, setActiveTab] = useState<"ALL" | "RECEIVED" | "PENDING" | "REFUNDS">("ALL");
  const [selectedDate, setSelectedDate] = useState("");
  const [selectedMethod, setSelectedMethod] = useState("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const fetchPayments = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/payments");
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Failed to load payments ledger.");
      }
      setData(json);
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Failed to load payments ledger.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPayments();
  }, []);

  const metrics = data?.metrics || {
    todayCollection: 0,
    monthlyRevenue: 0,
    outstanding: 0,
    refundsMtd: 0,
  };

  const filteredTransactions = useMemo(() => {
    const list = data?.transactions || [];
    return list.filter((t: any) => {
      // Tab filter
      if (activeTab === "RECEIVED" && t.status !== "Paid") return false;
      if (activeTab === "PENDING" && t.status !== "Pending") return false;
      if (activeTab === "REFUNDS" && t.status !== "Refunded") return false;

      // Method filter
      if (selectedMethod !== "ALL") {
        const mUpper = String(t.method || "").toUpperCase();
        if (selectedMethod === "ONLINE") {
          if (mUpper !== "GATEWAY" && mUpper !== "ONLINE") return false;
        } else if (!mUpper.includes(selectedMethod.toUpperCase())) {
          return false;
        }
      }

      // Date filter
      if (selectedDate && t.date !== selectedDate) {
        return false;
      }

      // Search filter
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchId =
          t.ref?.toLowerCase().includes(q) ||
          t.bookingId?.toLowerCase().includes(q) ||
          t.id?.toLowerCase().includes(q);
        const matchCustomer = t.customer?.toLowerCase().includes(q) || t.phone?.toLowerCase().includes(q);
        if (!matchId && !matchCustomer) return false;
      }

      return true;
    });
  }, [data, activeTab, selectedMethod, selectedDate, search]);

  useEffect(() => {
    setPage(1);
  }, [activeTab, selectedMethod, selectedDate, search]);

  const totalPages = Math.max(1, Math.ceil(filteredTransactions.length / pageSize));
  const pagedTransactions = filteredTransactions.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="admin-page space-y-5">
      <header className="admin-page-head">
        <div>
          <p className="admin-eyebrow">All transactions and counter balance tracking</p>
          <h1 className="admin-title">Payments &amp; revenue</h1>
        </div>
        <button
          type="button"
          onClick={fetchPayments}
          className="admin-btn-secondary"
        >
          Refresh ledger
        </button>
      </header>

      {error && (
        <div className="px-4 py-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={fetchPayments}
            className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700"
          >
            Retry
          </button>
        </div>
      )}

      {/* 4 Unified KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="admin-kpi">
          <div className="flex items-center justify-between gap-2">
            <span className="admin-kpi-icon mint">
              <IndianRupee className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Today&apos;s collection</p>
          <strong className="mt-0.5 text-2xl font-bold tracking-tight text-[#182638] tabular-nums">
            ₹{metrics.todayCollection.toLocaleString("en-IN")}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a]">Counter and online receipts</small>
        </div>

        <div className="admin-kpi">
          <div className="flex items-center justify-between gap-2">
            <span className="admin-kpi-icon blue">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Monthly revenue</p>
          <strong className="mt-0.5 text-2xl font-bold tracking-tight text-[#182638] tabular-nums">
            ₹{metrics.monthlyRevenue.toLocaleString("en-IN")}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a]">Month-to-date total</small>
        </div>

        <div className="admin-kpi">
          <div className="flex items-center justify-between gap-2">
            <span className="admin-kpi-icon apricot">
              <CreditCard className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Pending balance</p>
          <strong
            className={`mt-0.5 text-2xl font-bold tracking-tight tabular-nums ${
              metrics.outstanding > 0 ? "text-amber-700" : "text-[#182638]"
            }`}
          >
            ₹{metrics.outstanding.toLocaleString("en-IN")}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a]">Due at front counter</small>
        </div>

        <div className="admin-kpi">
          <div className="flex items-center justify-between gap-2">
            <span className="admin-kpi-icon violet">
              <RotateCcw className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3.5 text-sm font-semibold text-[#55657a]">Refunds (MTD)</p>
          <strong className="mt-0.5 text-2xl font-bold tracking-tight text-[#182638] tabular-nums">
            ₹{metrics.refundsMtd.toLocaleString("en-IN")}
          </strong>
          <small className="mt-auto pt-3 text-xs text-[#55657a]">Processed this month</small>
        </div>
      </div>

      {/* Filter Bar & Tabs */}
      <div className="admin-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="admin-tabs">
          {[
            { id: "ALL", label: "All payments" },
            { id: "RECEIVED", label: "Received" },
            { id: "PENDING", label: "Pending" },
            { id: "REFUNDS", label: "Refunds" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              data-active={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className="admin-tab"
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 flex-1 lg:justify-end">
          <div className="relative">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="pl-8 pr-3 h-9 bg-slate-50 border border-[#dfe6ed] rounded-[10px] text-xs font-semibold text-[#182638] tabular-nums focus:bg-white transition"
            />
            <Calendar className="w-3.5 h-3.5 text-[#55657a] absolute left-2.5 top-2.5 pointer-events-none" />
          </div>

          <select
            value={selectedMethod}
            onChange={(e) => setSelectedMethod(e.target.value)}
            className="px-3 h-9 bg-slate-50 border border-[#dfe6ed] rounded-[10px] text-xs font-semibold text-[#182638] focus:bg-white transition"
          >
            <option value="ALL">All methods</option>
            <option value="UPI">UPI</option>
            <option value="CASH">Cash</option>
            <option value="ONLINE">Online gateway</option>
            <option value="COUNTER">Counter pending</option>
          </select>

          <div className="relative w-full sm:w-64">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by ID or customer..."
              className="w-full h-9 pl-9 pr-3 bg-slate-50 border border-[#dfe6ed] rounded-[10px] text-xs text-[#182638] focus:bg-white transition"
            />
            <Search className="w-3.5 h-3.5 text-[#55657a] absolute left-3 top-2.5 pointer-events-none" />
          </div>
        </div>
      </div>

      {/* Transactions Table & Mobile Cards */}
      <div className="admin-card overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-[#55657a] text-xs">Loading transactions ledger...</div>
        ) : pagedTransactions.length > 0 ? (
          <>
            {/* Mobile Card Layout */}
            <div className="md:hidden divide-y divide-slate-100 text-xs">
              {pagedTransactions.map((t: any, idx: number) => (
                <div key={`mob-${t.id}-${idx}`} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-[#182638] tabular-nums">
                        {t.ref && t.ref !== "-" ? t.ref : t.bookingId}
                      </div>
                      <div className="text-[11px] text-[#55657a] tabular-nums">
                        {t.bookingId} · {formatPoolDate(t.date)}
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-md text-xs font-semibold shrink-0 ${
                        t.status === "Paid"
                          ? "bg-emerald-50 text-emerald-700"
                          : t.status === "Refunded"
                          ? "bg-rose-50 text-rose-700"
                          : "bg-amber-50 text-amber-800"
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[#182638]">{t.customer}</div>
                      <MaskedPhone
                        phone={t.phone}
                        entityType="PAYMENT"
                        entityId={t.bookingId || t.id}
                        className="text-[#55657a]"
                      />
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-[#182638] text-sm tabular-nums">
                        ₹{t.amount?.toLocaleString("en-IN")}
                      </div>
                      <div className="text-[11px] font-semibold text-[#245bcb]">{t.method}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs text-[#182638]">
                <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
                  <tr>
                    <th className="px-5 py-3">Transaction</th>
                    <th className="px-5 py-3">Customer</th>
                    <th className="px-5 py-3">Amount</th>
                    <th className="px-5 py-3">Method</th>
                    <th className="px-5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedTransactions.map((t: any, idx: number) => {
                    const isUPI = t.method?.toLowerCase().includes("upi");
                    const isCash = t.method?.toLowerCase().includes("cash");
                    return (
                      <tr key={t.id + idx} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-5 py-3">
                          <div className="tabular-nums font-semibold text-[#182638]">
                            {t.ref && t.ref !== "-" ? t.ref : t.bookingId}
                          </div>
                          <div className="text-xs text-[#55657a] tabular-nums mt-0.5 flex items-center gap-1.5">
                            {t.type === "BOOKING" && t.bookingId ? (
                              <Link
                                href={`/admin/bookings?focus=${encodeURIComponent(t.bookingId)}`}
                                className="text-[#245bcb] hover:underline font-medium"
                              >
                                {t.bookingId}
                              </Link>
                            ) : (
                              <span>{t.bookingId}</span>
                            )}
                            <span>·</span>
                            <span>{formatPoolDate(t.date)}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3">
                          <div className="font-semibold text-[#182638]">{t.customer}</div>
                          <MaskedPhone
                            phone={t.phone}
                            entityType="PAYMENT"
                            entityId={t.bookingId || t.id}
                            className="text-[#55657a]"
                          />
                        </td>
                        <td className="px-5 py-3 font-bold text-[#182638] tabular-nums">
                          ₹{t.amount?.toLocaleString("en-IN")}
                        </td>
                        <td className="px-5 py-3">
                          <span
                            className={`px-2.5 py-0.5 rounded-md text-xs font-semibold ${
                              isUPI
                                ? "bg-purple-50 text-purple-700"
                                : isCash
                                ? "bg-blue-50 text-[#245bcb]"
                                : "bg-sky-50 text-sky-700"
                            }`}
                          >
                            {t.method}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <span
                            className={`px-2.5 py-0.5 rounded-md text-xs font-semibold ${
                              t.status === "Paid"
                                ? "bg-emerald-50 text-emerald-700"
                                : t.status === "Refunded"
                                ? "bg-rose-50 text-rose-700"
                                : "bg-amber-50 text-amber-800"
                            }`}
                          >
                            {t.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="tabular-nums font-medium">
                Showing {pagedTransactions.length} of {filteredTransactions.length} transaction
                {filteredTransactions.length === 1 ? "" : "s"}
              </span>
              {totalPages > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-semibold hover:bg-slate-100 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span className="tabular-nums font-semibold">
                    Page {page} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-semibold hover:bg-slate-100 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="p-8 text-center text-[#55657a] text-xs">No transactions found.</div>
        )}
      </div>
    </div>
  );
}

