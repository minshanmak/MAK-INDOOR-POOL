"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { Search, Plus, Phone, Calendar, User, MoreHorizontal, X, AlertCircle } from "lucide-react";
import { formatPoolDate } from "@/lib/timezone";

export default function AdminCustomersPage() {
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newPlace, setNewPlace] = useState("");
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const fetchCustomers = async () => {
    setLoading(true);
    setListError(null);
    try {
      const url = search
        ? `/api/admin/customers?search=${encodeURIComponent(search)}`
        : "/api/admin/customers";
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load customer directory.");
      setCustomers(data.customers || []);
    } catch (err: any) {
      console.error(err);
      setListError(err?.message || "Failed to load customer directory.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCustomers();
  }, []);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    fetchCustomers();
  };

  const getInitials = (fullName: string) => {
    const parts = (fullName || "Guest").trim().split(" ");
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return (parts[0][0] || "G").toUpperCase();
  };

  const avatarGradients = [
    "bg-slate-800 text-white",
    "bg-emerald-700 text-white",
    "bg-teal-600 text-white",
    "bg-rose-700 text-white",
    "bg-amber-700 text-white",
    "bg-indigo-700 text-white",
  ];

  return (
    <div className="admin-page space-y-5">
      <header className="admin-page-head">
        <div>
          <p className="admin-eyebrow">Customer profiles and booking history</p>
          <h1 className="admin-title">Customers</h1>
        </div>
        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="admin-btn-primary"
        >
          <Plus className="w-4 h-4" />
          <span>Add customer</span>
        </button>
      </header>

      {listError && (
        <div className="px-4 py-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{listError}</span>
          <button
            type="button"
            onClick={fetchCustomers}
            className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold"
          >
            Retry
          </button>
        </div>
      )}

      {/* Search Bar */}
      <div className="admin-card p-4">
        <form onSubmit={handleSearch} className="relative w-full max-w-md">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or phone..."
            className="w-full h-9 pl-9 pr-4 bg-slate-50 border border-[#dfe6ed] rounded-[10px] text-xs text-[#182638] focus:bg-white transition-all font-medium"
          />
          <Search className="w-4 h-4 text-[#55657a] absolute left-3 top-2.5 pointer-events-none" />
        </form>
      </div>

      {/* Customers Table */}
      <div className="admin-card overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-[#55657a] text-xs">Loading customer directory...</div>
        ) : customers.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-[#182638]">
              <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
                <tr>
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-5 py-3">Phone</th>
                  <th className="px-5 py-3">Total bookings</th>
                  <th className="px-5 py-3">Last booking</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c, idx) => {
                  const color = avatarGradients[idx % avatarGradients.length];
                  return (
                    <tr key={c.phone + idx} className="hover:bg-slate-50/70 transition-colors">
                      {/* Customer with Initials Avatar */}
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-2xl flex items-center justify-center font-bold text-xs shrink-0 shadow-sm ${color}`}
                          >
                            {getInitials(c.name)}
                          </div>
                          <div>
                            <span className="font-bold text-slate-900 block text-xs">
                              {c.name}
                            </span>
                            <span className="text-xs text-slate-400 block tabular-nums">
                              Total Spent: ₹{c.totalSpent?.toLocaleString("en-IN")}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Phone */}
                      <td className="px-5 py-3.5 tabular-nums text-slate-600 font-medium">
                        {c.phone}
                      </td>

                      {/* Total Bookings */}
                      <td className="px-5 py-3.5 font-bold text-slate-900 tabular-nums">
                        {c.totalBookings}
                      </td>

                      {/* Last Booking */}
                      <td className="px-5 py-3.5 text-slate-500 font-medium">
                        {c.lastBooking ? formatPoolDate(c.lastBooking) : "N/A"}
                      </td>

                      {/* Actions */}
                      <td className="px-5 py-3.5 text-right">
                        <Link
                          href={`/admin/bookings?search=${encodeURIComponent(c.phone)}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-[#245bcb] bg-sky-50 hover:bg-sky-100 transition"
                        >
                          View History
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-8 text-center text-slate-400 text-xs">No customer profiles found.</div>
        )}
      </div>

      {/* Add Customer Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900 text-sm">Add Customer Profile</h3>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSavingCustomer(true);
                setModalError(null);
                try {
                  const res = await fetch("/api/admin/customers", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      name: newName,
                      phone: newPhone,
                      place: newPlace || undefined,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    throw new Error(data.error || "Failed to save customer profile.");
                  }
                  setShowAddModal(false);
                  setNewName("");
                  setNewPhone("");
                  setNewPlace("");
                  fetchCustomers();
                } catch (err: any) {
                  setModalError(err.message || "Error creating customer.");
                } finally {
                  setSavingCustomer(false);
                }
              }}
              className="space-y-3.5 text-xs"
            >
              {modalError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center gap-1.5 font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Customer Name</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Enter full name"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Phone Number</label>
                <input
                  type="tel"
                  required
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="Enter 10-digit mobile number"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Place / Town (Optional)</label>
                <input
                  type="text"
                  value={newPlace}
                  onChange={(e) => setNewPlace(e.target.value)}
                  placeholder="e.g. Moonniyur, Tirur"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    setModalError(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCustomer}
                  className="px-5 py-2 rounded-xl bg-[#245bcb] text-white font-bold disabled:opacity-50"
                >
                  {savingCustomer ? "Saving..." : "Save Profile"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

