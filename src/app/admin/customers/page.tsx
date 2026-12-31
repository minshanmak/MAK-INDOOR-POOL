"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { Search, Plus, X, AlertCircle, MapPin, Pencil } from "lucide-react";
import { formatPoolDate } from "@/lib/timezone";
import { sanitizeIndianPhoneInput } from "@/lib/phone";
import MaskedPhone from "@/components/admin/MaskedPhone";

export default function AdminCustomersPage() {
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<any | null>(null);
  const [formName, setFormName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPlace, setFormPlace] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const openAddModal = () => {
    setEditingCustomer(null);
    setFormName("");
    setFormPhone("");
    setFormEmail("");
    setFormPlace("");
    setFormNotes("");
    setModalError(null);
    setModalOpen(true);
  };

  const openEditModal = (customer: any) => {
    setEditingCustomer(customer);
    setFormName(customer.name || "");
    setFormPhone(customer.phone && customer.phone !== "N/A" ? customer.phone : "");
    setFormEmail(customer.email || "");
    setFormPlace(customer.place || "");
    setFormNotes(customer.notes || "");
    setModalError(null);
    setModalOpen(true);
  };

  const fetchCustomers = async (searchTerm = search, targetPage = page) => {
    setLoading(true);
    setListError(null);
    try {
      const trimmed = searchTerm.trim();
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: "50",
      });
      if (trimmed) params.set("search", trimmed);
      const res = await fetch(`/api/admin/customers?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load customer directory.");
      setCustomers(data.customers || []);
      setTotal(typeof data.total === "number" ? data.total : (data.customers || []).length);
      setTotalPages(typeof data.totalPages === "number" ? data.totalPages : 1);
      if (typeof data.page === "number") setPage(data.page);
    } catch (err: any) {
      console.error(err);
      setListError(err?.message || "Failed to load customer directory.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchCustomers(search, 1);
    }, search ? 350 : 0);
    return () => clearTimeout(timer);
  }, [search]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    fetchCustomers(search, 1);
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
          onClick={openAddModal}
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
            onClick={() => fetchCustomers()}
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
            placeholder="Search by name, phone, or place..."
            className="w-full h-9 pl-9 pr-4 bg-slate-50 border border-[#dfe6ed] rounded-[10px] text-xs text-[#182638] focus:bg-white transition-all font-medium"
          />
          <Search className="w-4 h-4 text-[#55657a] absolute left-3 top-2.5 pointer-events-none" />
        </form>
      </div>

      {/* Customers Table & Mobile Cards */}
      <div className="admin-card overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-[#55657a] text-xs">Loading customer directory...</div>
        ) : customers.length > 0 ? (
          <>
            <div className="md:hidden divide-y divide-slate-100 text-xs">
              {customers.map((c, idx) => (
                <div key={`mob-${c.phone}-${idx}`} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${avatarGradients[idx % avatarGradients.length]}`}>
                        {getInitials(c.name)}
                      </div>
                      <div>
                        <span className="font-bold text-slate-900 block">{c.name}</span>
                        <MaskedPhone phone={c.phone} entityType="CUSTOMER" entityId={c.id || c.phone} className="text-slate-600" />
                      </div>
                    </div>
                    <span className="font-bold text-slate-900 tabular-nums">
                      ₹{c.totalSpent?.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600">
                    <span>{c.place || "No town logged"}</span>
                    <span>{c.totalBookings} booking{c.totalBookings === 1 ? "" : "s"}</span>
                    <span>Last: {c.lastBooking ? formatPoolDate(c.lastBooking) : "N/A"}</span>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(c)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <Link
                      href={`/admin/bookings?search=${encodeURIComponent(c.phone)}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-[#245bcb] bg-sky-50 hover:bg-sky-100"
                    >
                      View History
                    </Link>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs text-[#182638]">
              <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
                <tr>
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-5 py-3">Phone</th>
                  <th className="px-5 py-3">Place</th>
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
                        <MaskedPhone
                          phone={c.phone}
                          entityType="CUSTOMER"
                          entityId={c.id || c.phone}
                        />
                      </td>

                      {/* Place */}
                      <td className="px-5 py-3.5 text-slate-600 font-medium">
                        {c.place ? (
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{c.place}</span>
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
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
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <Link
                            href={`/admin/bookings?search=${encodeURIComponent(c.phone)}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-[#245bcb] bg-sky-50 hover:bg-sky-100 transition"
                          >
                            View History
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="tabular-nums font-medium">
                Showing {customers.length} of {total} customer{total === 1 ? "" : "s"}
              </span>
              {totalPages > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1 || loading}
                    onClick={() => fetchCustomers(search, page - 1)}
                    className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-semibold hover:bg-slate-100 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span className="tabular-nums font-semibold">
                    Page {page} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages || loading}
                    onClick={() => fetchCustomers(search, page + 1)}
                    className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-semibold hover:bg-slate-100 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="p-8 text-center text-slate-400 text-xs">No customer profiles found.</div>
        )}
      </div>

      {/* Add / Edit Customer Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900 text-sm">
                {editingCustomer ? "Edit Customer Profile" : "Add Customer Profile"}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setModalError(null);
                }}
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
                  const isEdit = Boolean(editingCustomer);
                  const res = await fetch("/api/admin/customers", {
                    method: isEdit ? "PATCH" : "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      ...(isEdit
                        ? {
                            id: editingCustomer.id,
                            originalPhone: editingCustomer.phone,
                          }
                        : {}),
                      name: formName,
                      phone: formPhone,
                      email: formEmail || undefined,
                      place: formPlace || undefined,
                      notes: formNotes || undefined,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    throw new Error(data.error || "Failed to save customer profile.");
                  }
                  setModalOpen(false);
                  setEditingCustomer(null);
                  fetchCustomers();
                } catch (err: any) {
                  setModalError(err.message || "Error saving customer.");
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
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Enter full name"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Phone Number</label>
                <input
                  type="tel"
                  required
                  inputMode="numeric"
                  maxLength={12}
                  value={formPhone}
                  onChange={(e) => setFormPhone(sanitizeIndianPhoneInput(e.target.value))}
                  placeholder="Enter 10-digit mobile number"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium tabular-nums"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Place / Town (Optional)</label>
                <input
                  type="text"
                  value={formPlace}
                  onChange={(e) => setFormPlace(e.target.value)}
                  placeholder="Enter town or locality"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Email (Optional)</label>
                <input
                  type="email"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="Enter email address"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Notes (Optional)</label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Any customer notes"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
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
                  {savingCustomer
                    ? "Saving..."
                    : editingCustomer
                      ? "Save Changes"
                      : "Save Profile"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

