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
import AuditLogsView from "@/components/admin/AuditLogsView";

export default function AdminStaffPage() {
  const [staff, setStaff] = useState<any[]>([]);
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

  // Edit Permissions & Password Reset Modal State
  const [editingMember, setEditingMember] = useState<any | null>(null);
  const [editRole, setEditRole] = useState<string>("STAFF");
  const [editPerms, setEditPerms] = useState<string[]>([]);
  const [resetPassword, setResetPassword] = useState("");
  const [editMsg, setEditMsg] = useState<string | null>(null);

  const fetchStaff = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/staff");
      const json = await res.json();
      setStaff(json.staff || []);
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
    <div className="space-y-4 max-w-7xl mx-auto pb-12">
      {/* Tabs: Staff Members, Roles & Permissions & Add Staff Button (Exact Mockup Match) */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setActiveTab("MEMBERS")}
            className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all ${
              activeTab === "MEMBERS"
                ? "bg-[#1D68BD] text-white shadow-md shadow-blue-600/20"
                : "bg-white text-slate-600 hover:text-slate-900 border border-slate-200 shadow-sm"
            }`}
          >
            Staff Members
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("ROLES")}
            className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all ${
              activeTab === "ROLES"
                ? "bg-[#1D68BD] text-white shadow-md shadow-blue-600/20"
                : "bg-white text-slate-600 hover:text-slate-900 border border-slate-200 shadow-sm"
            }`}
          >
            Roles & Permissions
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("AUDIT_LOGS")}
            className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all flex items-center gap-1.5 ${
              activeTab === "AUDIT_LOGS"
                ? "bg-[#1D68BD] text-white shadow-md shadow-blue-600/20"
                : "bg-white text-slate-600 hover:text-slate-900 border border-slate-200 shadow-sm"
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Audit Trail</span>
          </button>
        </div>

        {activeTab === "MEMBERS" && (
          <button
            onClick={() => {
              setError(null);
              setShowCreate(true);
            }}
            className="bg-[#1D68BD] hover:bg-[#155299] active:scale-95 text-white font-extrabold px-4 py-2 rounded-2xl text-xs shadow-md shadow-blue-700/20 transition flex items-center gap-2 shrink-0 self-stretch sm:self-auto justify-center"
          >
            <Plus className="w-4 h-4" />
            <span>Add Staff</span>
          </button>
        )}
      </div>

      {activeTab === "AUDIT_LOGS" ? (
        <AuditLogsView showHeader={false} />
      ) : activeTab === "ROLES" ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900">System Roles &amp; Permissions Matrix</h3>
            <p className="text-xs text-slate-500">Security permissions mapped to operational staff roles</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-2xl border border-purple-100 bg-purple-50/30 space-y-2">
              <span className="font-bold text-purple-900 block text-sm">Super Admin</span>
              <p className="text-[11px] text-slate-600">Full system master access. Can configure database, manage owners, access raw logs, and alter operating parameters.</p>
              <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-800">100% Capabilities</span>
            </div>
            <div className="p-4 rounded-2xl border border-blue-100 bg-blue-50/30 space-y-2">
              <span className="font-bold text-[#1D68BD] block text-sm">Pool Owner</span>
              <p className="text-[11px] text-slate-600">Owner-level governance. Can manage staff accounts, adjust ticket pricing, review end-of-day closings, approve cancellations, and inspect audit logs.</p>
              <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">Owner Access</span>
            </div>
            <div className="p-4 rounded-2xl border border-emerald-100 bg-emerald-50/30 space-y-2">
              <span className="font-bold text-emerald-900 block text-sm">Duty Staff</span>
              <p className="text-[11px] text-slate-600">Operational front-desk access. Create walk-in entries, verify tickets, collect balances, log pool chemical tests, and submit day closings.</p>
              <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Operational Level</span>
            </div>
          </div>
        </div>
      ) : (
        /* Staff Table Card (Exact Mockup Match) */
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-slate-400 text-xs">Loading staff ledger...</div>
        ) : staff.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className="bg-slate-50/70 border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-3.5">Staff</th>
                  <th className="px-5 py-3.5">Role</th>
                  <th className="px-5 py-3.5">Phone</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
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
                            <span className="font-extrabold text-slate-900 block text-xs">
                              {s.name}
                            </span>
                            <span className="text-[10px] text-slate-400 block font-mono">
                              {s.email || "No email assigned"}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Role */}
                      <td className="px-5 py-3.5 font-bold text-slate-700">{displayRole}</td>

                      {/* Phone */}
                      <td className="px-5 py-3.5 font-mono text-slate-600 font-medium">
                        {s.phone}
                      </td>

                      {/* Status */}
                      <td className="px-5 py-3.5">
                        <span
                          className={`px-3 py-1 rounded-full text-[10px] font-extrabold tracking-wide ${
                            s.status === "ACTIVE"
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
                              className="text-[11px] font-bold px-3 py-1 rounded-xl bg-sky-50 hover:bg-sky-100 text-[#1D68BD] transition"
                            >
                              Permissions
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleStatus(s.id, s.status)}
                              className={`text-[11px] font-bold px-3 py-1 rounded-xl transition ${
                                s.status === "ACTIVE"
                                  ? "bg-slate-100 hover:bg-slate-200 text-slate-700"
                                  : "bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
                              }`}
                            >
                              {s.status === "ACTIVE" ? "Deactivate" : "Activate"}
                            </button>
                          </>
                        ) : (
                          <span className="text-slate-400 text-[10px] font-mono">Primary</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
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
                <p className="text-[11px] text-slate-400">Create staff login credentials</p>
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
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 9847..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium"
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
                  <label className="block font-bold text-slate-700 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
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
                  className="px-5 py-2 rounded-xl bg-[#1D68BD] text-white font-bold"
                >
                  {submitting ? "Creating..." : "Save Staff"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Staff Permissions & Reset Password Modal */}
      {editingMember && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Edit Access: {editingMember.name}
                </h3>
                <p className="text-[11px] text-slate-400">{editingMember.phone}</p>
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
              <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-xs font-semibold text-sky-800">
                {editMsg}
              </div>
            )}

            <div className="space-y-3 text-xs">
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
                      className="text-[10px] font-bold text-[#1D68BD] hover:underline"
                    >
                      Restore defaults
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                    {Object.entries(PERMISSIONS).map(([key, code]) => (
                      <label key={code} className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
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
                    setEditMsg("Role & permissions saved.");
                    fetchStaff();
                  } catch (err: any) {
                    setEditMsg(err.message);
                  } finally {
                    setSubmitting(false);
                  }
                }}
                className="w-full py-2.5 rounded-xl bg-[#1D68BD] hover:bg-[#155299] text-white font-bold"
              >
                Save Role &amp; Permissions
              </button>

              <div className="pt-3 border-t border-slate-100 space-y-2">
                <label className="block font-bold text-slate-700">
                  Reset Password (Min 6 chars)
                </label>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    placeholder="New password"
                    className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                  />
                  <button
                    type="button"
                    disabled={submitting || resetPassword.trim().length < 6}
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
                        setEditMsg("Password reset & account unlocked.");
                      } catch (err: any) {
                        setEditMsg(err.message);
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
