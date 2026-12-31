"use client";

import React, { useState, useEffect } from "react";
import {
  Users2,
  Plus,
  ShieldCheck,
  UserX,
  UserCheck,
  AlertCircle,
  CheckCircle2,
  X,
  MoreHorizontal,
} from "lucide-react";
import { PERMISSIONS, ROLE_DEFAULT_PERMISSIONS } from "@/lib/permissions";
import { sanitizeIndianPhoneInput } from "@/lib/phone";
import AuditLogsView from "@/components/admin/AuditLogsView";

export default function AdminStaffPage() {
  const [staff, setStaff] = useState<any[]>([]);
  const [currentUserRole, setCurrentUserRole] = useState<string>("POOL_OWNER");
  const [loading, setLoading] = useState(true);

  // Tabs: "MEMBERS" | "ROLES" | "AUDIT_LOGS"
  const [activeTab, setActiveTab] = useState<"MEMBERS" | "ROLES" | "AUDIT_LOGS">("MEMBERS");

  // New Staff Modal State
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("Password@123");
  const [role, setRole] = useState("STAFF");
  const [selectedPerms, setSelectedPerms] = useState<string[]>([
    PERMISSIONS.BOOKINGS_VIEW,
    PERMISSIONS.BOOKINGS_CREATE,
    PERMISSIONS.BOOKINGS_EDIT,
    PERMISSIONS.BOOKINGS_CANCEL_REQUEST,
    PERMISSIONS.PAYMENTS_VIEW,
    PERMISSIONS.PAYMENTS_CREATE,
    PERMISSIONS.WALKIN_MANAGE,
    PERMISSIONS.MAINTENANCE_VIEW,
    PERMISSIONS.MAINTENANCE_LOG,
    PERMISSIONS.CLOSING_SUBMIT,
    PERMISSIONS.COMPLAINTS_MANAGE,
    PERMISSIONS.REPORTS_VIEW,
  ]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Edit Profile, Permissions & Password Reset Modal State
  const [editingMember, setEditingMember] = useState<any | null>(null);
  const [editName, setEditName] = useState<string>("");
  const [editEmail, setEditEmail] = useState<string>("");
  const [editPhone, setEditPhone] = useState<string>("");
  const [editRole, setEditRole] = useState<string>("STAFF");
  const [editPerms, setEditPerms] = useState<string[]>([]);
  const [resetPassword, setResetPassword] = useState("");
  const [editMsg, setEditMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const fetchStaff = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/staff");
      const json = await res.json();
      setStaff(json.staff || []);
      if (json.currentUserRole) setCurrentUserRole(json.currentUserRole);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStaff();
  }, []);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE",
          name,
          phone,
          email,
          password,
          role,
          permissions: selectedPerms,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to create staff account.");
      }
      setShowCreate(false);
      setName("");
      setPhone("");
      setEmail("");
      fetchStaff();
    } catch (err: any) {
      setError(err.message || "Failed to create staff account.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (userId: string, currentStatus: string) => {
    const nextStatus = currentStatus === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    setError(null);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_STATUS",
          userId,
          status: nextStatus,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || "Failed to update staff account status.");
      }
      fetchStaff();
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Failed to update staff status.");
    }
  };

  const getInitials = (fullName: string) => {
    const parts = (fullName || "Staff").trim().split(" ");
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return (parts[0][0] || "S").toUpperCase();
  };

  const avatarColors = [
    "bg-purple-600 text-white",
    "bg-teal-600 text-white",
    "bg-indigo-600 text-white",
    "bg-blue-600 text-white",
    "bg-amber-600 text-white",
    "bg-emerald-600 text-white",
  ];

  return (
    <div className="admin-page space-y-5">
      <header className="admin-page-head">
        <div>
          <p className="admin-eyebrow">Manage staff accounts, roles, and access permissions</p>
          <h1 className="admin-title">Staff &amp; permissions</h1>
        </div>
        {activeTab === "MEMBERS" && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setShowCreate(true);
            }}
            className="admin-btn-primary"
          >
            <Plus className="w-4 h-4" />
            <span>Add staff</span>
          </button>
        )}
      </header>

      {/* Tabs */}
      <div className="admin-card p-3 flex items-center justify-between gap-3">
        <div className="admin-tabs">
          <button
            type="button"
            data-active={activeTab === "MEMBERS"}
            onClick={() => setActiveTab("MEMBERS")}
            className="admin-tab"
          >
            Staff members
          </button>
          <button
            type="button"
            data-active={activeTab === "ROLES"}
            onClick={() => setActiveTab("ROLES")}
            className="admin-tab"
          >
            Roles &amp; permissions
          </button>
          <button
            type="button"
            data-active={activeTab === "AUDIT_LOGS"}
            onClick={() => setActiveTab("AUDIT_LOGS")}
            className="admin-tab inline-flex items-center gap-1.5"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Audit trail</span>
          </button>
        </div>
      </div>

      {activeTab === "AUDIT_LOGS" ? (
        <AuditLogsView showHeader={false} />
      ) : activeTab === "ROLES" ? (
        <div className="admin-card p-5 sm:p-6 space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-base font-bold text-[#182638]">System roles &amp; permissions matrix</h3>
            <p className="text-xs text-[#55657a]">
              Authoritative RBAC access control across roles. Click &ldquo;Edit / Access&rdquo; on any staff account to customize individual capabilities.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-[#182638]">
              <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
                <tr>
                  <th className="px-4 py-3">Capability</th>
                  <th className="px-4 py-3 text-center">Super Admin</th>
                  <th className="px-4 py-3 text-center">Pool Owner</th>
                  <th className="px-4 py-3 text-center">Duty Staff (Default)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[
                  { label: "View Bookings & Customers", code: PERMISSIONS.BOOKINGS_VIEW },
                  { label: "Create Counter Bookings", code: PERMISSIONS.BOOKINGS_CREATE },
                  { label: "Edit / Reschedule Bookings", code: PERMISSIONS.BOOKINGS_EDIT },
                  { label: "Request Cancellations", code: PERMISSIONS.BOOKINGS_CANCEL_REQUEST },
                  { label: "Approve Cancellations", code: PERMISSIONS.BOOKINGS_CANCEL_APPROVE },
                  { label: "View & Collect Payments / Waive Balances", code: PERMISSIONS.PAYMENTS_CREATE },
                  { label: "Decide Refunds (Owner-only)", code: PERMISSIONS.REFUNDS_DECIDE },
                  { label: "Manage Walk-ins & Counter POS", code: PERMISSIONS.WALKIN_MANAGE },
                  { label: "Members & Passes Admission", code: PERMISSIONS.MEMBERSHIPS_MANAGE },
                  { label: "Water Safety & Maintenance", code: PERMISSIONS.MAINTENANCE_LOG },
                  { label: "Submit Daily Register Closing", code: PERMISSIONS.CLOSING_SUBMIT },
                  { label: "Review / Lock Closing (Owner-only)", code: PERMISSIONS.CLOSING_REVIEW },
                  { label: "Expenses Management", code: PERMISSIONS.EXPENSES_MANAGE },
                  { label: "View Reports", code: PERMISSIONS.REPORTS_VIEW },
                  { label: "Export Financial Reports", code: PERMISSIONS.REPORTS_EXPORT },
                  { label: "Manage Staff & Audit Trail (Owner-only)", code: PERMISSIONS.STAFF_MANAGE },
                  { label: "System Settings & Pricing (Owner-only)", code: PERMISSIONS.SETTINGS_MANAGE },
                ].map((row) => {
                  const staffHas = ROLE_DEFAULT_PERMISSIONS.STAFF.includes(row.code);
                  const ownerHas = ROLE_DEFAULT_PERMISSIONS.POOL_OWNER.includes(row.code);
                  return (
                    <tr key={row.code} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-semibold text-slate-800">{row.label}</td>
                      <td className="px-4 py-2.5 text-center">
                        <span className="inline-flex px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold">Yes</span>
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <span className={`inline-flex px-2 py-0.5 rounded font-bold ${ownerHas ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                          {ownerHas ? "Yes" : "No"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <span className={`inline-flex px-2 py-0.5 rounded font-bold ${staffHas ? "bg-sky-50 text-[#245bcb]" : "bg-rose-50 text-rose-700"}`}>
                          {staffHas ? "Default" : "Owner Only"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Staff Table Card & Mobile Cards */
        <div className="admin-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-[#55657a] text-xs">Loading staff ledger...</div>
          ) : staff.length > 0 ? (
            <>
              <div className="md:hidden divide-y divide-slate-100 text-xs">
                {staff.map((s, idx) => {
                  const avatarColor = avatarColors[idx % avatarColors.length];
                  const displayRole =
                    s.role === "POOL_OWNER"
                      ? "Owner / Manager"
                      : s.role === "SUPER_ADMIN"
                        ? "Administrator"
                        : "Front Desk";
                  return (
                    <div key={`mob-st-${s.id}`} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${avatarColor}`}>
                            {getInitials(s.name)}
                          </div>
                          <div>
                            <span className="font-bold text-slate-900 block">{s.name}</span>
                            <span className="text-[11px] text-slate-500">{displayRole} · {s.phone}</span>
                          </div>
                        </div>
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          s.status === "ACTIVE" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                        }`}>
                          {s.status === "ACTIVE" ? "Active" : "Inactive"}
                        </span>
                      </div>
                      {s.role !== "SUPER_ADMIN" && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMember(s);
                              setEditName(s.name || "");
                              setEditEmail(s.email || "");
                              setEditPhone(s.phone || "");
                              setEditRole(s.role);
                              const rawPerms = Array.isArray(s.permissions) ? s.permissions : [];
                              if (rawPerms.includes("NONE")) setEditPerms([]);
                              else if (rawPerms.length === 0) setEditPerms([...(ROLE_DEFAULT_PERMISSIONS[s.role as keyof typeof ROLE_DEFAULT_PERMISSIONS] || [])]);
                              else setEditPerms(rawPerms);
                              setResetPassword("");
                              setEditMsg(null);
                            }}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-sky-50 text-[#245bcb]"
                          >
                            Edit / Access
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(s.id, s.status)}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-700"
                          >
                            {s.status === "ACTIVE" ? "Deactivate" : "Activate"}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs text-[#182638]">
                <thead className="bg-[#f7f9fc] border-b border-[#dfe6ed] font-semibold text-[#55657a]">
                  <tr>
                    <th className="px-5 py-3">Staff</th>
                    <th className="px-5 py-3">Role</th>
                    <th className="px-5 py-3">Phone</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {staff.map((s, idx) => {
                    const avatarColor = avatarColors[idx % avatarColors.length];
                    const displayRole =
                      s.role === "POOL_OWNER"
                        ? "Owner / Manager"
                        : s.role === "SUPER_ADMIN"
                          ? "Administrator"
                          : "Front Desk";
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70 transition-colors">
                        {/* Avatar Initials + Name */}
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <div
                              className={`w-9 h-9 rounded-2xl flex items-center justify-center font-bold text-xs shrink-0 shadow-sm ${avatarColor}`}
                            >
                              {getInitials(s.name)}
                            </div>
                            <div>
                              <span className="font-bold text-slate-900 block text-xs">
                                {s.name}
                              </span>
                              <span className="text-xs text-slate-400 block tabular-nums">
                                {s.email || "No email assigned"}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* Role */}
                        <td className="px-5 py-3.5 font-bold text-slate-700">{displayRole}</td>

                        {/* Phone */}
                        <td className="px-5 py-3.5 tabular-nums text-slate-600 font-medium">
                          {s.phone}
                        </td>

                        {/* Status */}
                        <td className="px-5 py-3.5">
                          <span
                            className={`px-3 py-1 rounded-full text-xs font-bold tracking-wide ${s.status === "ACTIVE"
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200/80"
                              : "bg-rose-50 text-rose-700 border border-rose-200/80"
                              }`}
                          >
                            {s.status === "ACTIVE" ? "Active" : "Inactive"}
                          </span>
                        </td>

                        {/* Actions */}
                        <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-1.5">
                          {s.role !== "SUPER_ADMIN" ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMember(s);
                                  setEditName(s.name || "");
                                  setEditEmail(s.email || "");
                                  setEditPhone(s.phone || "");
                                  setEditRole(s.role);
                                  const rawPerms = Array.isArray(s.permissions) ? s.permissions : [];
                                  if (rawPerms.includes("NONE")) {
                                    setEditPerms([]);
                                  } else if (rawPerms.length === 0) {
                                    setEditPerms([...(ROLE_DEFAULT_PERMISSIONS[s.role as keyof typeof ROLE_DEFAULT_PERMISSIONS] || [])]);
                                  } else {
                                    setEditPerms(rawPerms);
                                  }
                                  setResetPassword("");
                                  setEditMsg(null);
                                }}
                                className="text-xs font-bold px-3 py-1 rounded-xl bg-sky-50 hover:bg-sky-100 text-[#245bcb] transition"
                              >
                                Edit / Access
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleStatus(s.id, s.status)}
                                className={`text-xs font-bold px-3 py-1 rounded-xl transition ${s.status === "ACTIVE"
                                  ? "bg-slate-100 hover:bg-slate-200 text-slate-700"
                                  : "bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
                                  }`}
                              >
                                {s.status === "ACTIVE" ? "Deactivate" : "Activate"}
                              </button>
                            </>
                          ) : currentUserRole === "SUPER_ADMIN" ? (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMember(s);
                                setEditName(s.name || "");
                                setEditEmail(s.email || "");
                                setEditPhone(s.phone || "");
                                setEditRole(s.role);
                                setEditPerms([]);
                                setResetPassword("");
                                setEditMsg(null);
                              }}
                              className="text-xs font-bold px-3 py-1 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 transition"
                            >
                              Edit Profile &amp; Password
                            </button>
                          ) : (
                            <span className="text-slate-400 text-xs tabular-nums">Primary</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          ) : (
            <div className="p-8 text-center text-slate-400 text-xs">No staff accounts found.</div>
          )}
        </div>
      )}

      {/* Create Staff Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Add New Staff Member</h3>
                <p className="text-xs text-slate-400">Create staff login credentials</p>
              </div>
              <button
                onClick={() => setShowCreate(false)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="p-3 bg-red-50 text-red-700 text-xs rounded-xl flex items-center gap-1.5 border border-red-200">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleCreateStaff} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Shabeer Ali"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Phone Number</label>
                  <input
                    type="tel"
                    required
                    inputMode="numeric"
                    maxLength={12}
                    value={phone}
                    onChange={(e) => setPhone(sanitizeIndianPhoneInput(e.target.value))}
                    placeholder="Enter 10-digit mobile number"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Email (Optional)</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="staff@makpool.com"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Staff Role</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                  >
                    <option value="STAFF">Front Desk / Staff</option>
                    <option value="POOL_OWNER">Manager / Owner</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Password (Min 10 chars)</label>
                  <input
                    type="password"
                    required
                    minLength={10}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 10 characters"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-xl bg-[#245bcb] text-white font-bold"
                >
                  {submitting ? "Creating..." : "Save Staff"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Staff Profile, Permissions & Reset Password Modal */}
      {editingMember && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  {editingMember.role === "SUPER_ADMIN" ? "Edit Super Admin" : "Edit Account"}: {editingMember.name}
                </h3>
                <p className="text-xs text-slate-400 tabular-nums">{editingMember.phone}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editMsg && (
              <div
                className={`p-2.5 rounded-xl border text-xs font-semibold ${editMsg.type === "error"
                  ? "bg-rose-50 border-rose-200 text-rose-800"
                  : "bg-emerald-50 border-emerald-200 text-emerald-800"
                  }`}
              >
                {editMsg.text}
              </div>
            )}

            <div className="space-y-4 text-xs">
              {/* Account Profile Details (Name, Email, Phone) */}
              <div className="space-y-2.5">
                <span className="block font-bold text-slate-700">Account Details</span>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="Enter full name"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Email</label>
                    <input
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      placeholder="admin@makpool.com"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Phone Number</label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={12}
                      value={editPhone}
                      onChange={(e) => setEditPhone(sanitizeIndianPhoneInput(e.target.value))}
                      placeholder="Enter mobile number"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl tabular-nums"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={submitting || editName.trim().length < 2}
                  onClick={async () => {
                    setSubmitting(true);
                    setEditMsg(null);
                    try {
                      const res = await fetch("/api/admin/staff", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          action: "UPDATE_PROFILE",
                          userId: editingMember.id,
                          name: editName,
                          email: editEmail,
                          phone: editPhone,
                        }),
                      });
                      const json = await res.json();
                      if (!res.ok) throw new Error(json.error || "Failed updating profile.");
                      setEditingMember(json.user);
                      setEditName(json.user.name || "");
                      setEditEmail(json.user.email || "");
                      setEditPhone(json.user.phone || "");
                      setEditMsg({ type: "success", text: "Name, email & phone updated." });
                      fetchStaff();
                    } catch (err: any) {
                      setEditMsg({ type: "error", text: err.message });
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                  className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold disabled:opacity-40 transition"
                >
                  Save Profile Details
                </button>
              </div>

              {editingMember.role !== "SUPER_ADMIN" && (
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Role</label>
                    <select
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                    >
                      <option value="STAFF">Front Desk / Staff</option>
                      <option value="POOL_OWNER">Manager / Owner</option>
                    </select>
                  </div>

                  {editRole === "STAFF" && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block font-bold text-slate-700">
                          Granular Permissions (uncheck all to revoke access)
                        </label>
                        <button
                          type="button"
                          onClick={() => setEditPerms([...(ROLE_DEFAULT_PERMISSIONS.STAFF || [])])}
                          className="text-xs font-bold text-[#245bcb] hover:underline"
                        >
                          Restore defaults
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                        {Object.entries(PERMISSIONS).map(([key, code]) => (
                          <label key={code} className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                            <input
                              type="checkbox"
                              checked={editPerms.includes(code)}
                              onChange={(e) => {
                                if (e.target.checked) setEditPerms([...editPerms, code]);
                                else setEditPerms(editPerms.filter((p) => p !== code));
                              }}
                            />
                            <span className="truncate">{key}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={async () => {
                      setSubmitting(true);
                      setEditMsg(null);
                      try {
                        const res = await fetch("/api/admin/staff", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            action: "UPDATE_PERMISSIONS",
                            userId: editingMember.id,
                            role: editRole,
                            permissions: editPerms,
                          }),
                        });
                        const json = await res.json();
                        if (!res.ok) throw new Error(json.error || "Failed updating permissions.");
                        setEditMsg({ type: "success", text: "Role & permissions saved." });
                        fetchStaff();
                      } catch (err: any) {
                        setEditMsg({ type: "error", text: err.message });
                      } finally {
                        setSubmitting(false);
                      }
                    }}
                    className="w-full py-2.5 rounded-xl bg-[#245bcb] hover:bg-[#184ba9] text-white font-bold"
                  >
                    Save Role &amp; Permissions
                  </button>
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 space-y-2">
                <label className="block font-bold text-slate-700">
                  Reset Password (Min 10 chars)
                </label>
                <div className="flex gap-2">
                  <input
                    type="password"
                    minLength={10}
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    placeholder="Enter new password (min 10 chars)"
                    className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                  />
                  <button
                    type="button"
                    disabled={submitting || resetPassword.trim().length < 10}
                    onClick={async () => {
                      setSubmitting(true);
                      setEditMsg(null);
                      try {
                        const res = await fetch("/api/admin/staff", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            action: "RESET_PASSWORD",
                            userId: editingMember.id,
                            password: resetPassword,
                          }),
                        });
                        const json = await res.json();
                        if (!res.ok) throw new Error(json.error || "Password reset failed.");
                        setResetPassword("");
                        setEditMsg({ type: "success", text: "Password reset & account unlocked." });
                      } catch (err: any) {
                        setEditMsg({ type: "error", text: err.message });
                      } finally {
                        setSubmitting(false);
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold disabled:opacity-40"
                  >
                    Reset
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
