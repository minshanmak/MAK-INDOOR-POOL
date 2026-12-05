"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { POOL_TIMEZONE } from "@/lib/timezone";
import { hasPermission, PERMISSIONS, PermissionCode } from "@/lib/permissions";
import MakLogo from "@/components/MakLogo";
import "./admin.css";
import {
  Waves,
  LayoutDashboard,
  CalendarDays,
  XCircle,
  FileCheck2,
  Droplets,
  Users2,
  BarChart3,
  MessageSquareWarning,
  Settings,
  LogOut,
  ExternalLink,
  Menu,
  X,
  WifiOff,
  Bell,
  ChevronRight,
  ChevronDown,
  User,
  CreditCard,
  QrCode,
  CheckCircle2,
  ShieldCheck,
  Ticket,
  Clock,
} from "lucide-react";

interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  ownerOnly?: boolean;
  anyOf?: PermissionCode[];
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

function formatIstClockParts(now: Date) {
  const timeParts = new Intl.DateTimeFormat("en-US", {
    timeZone: POOL_TIMEZONE,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(now);

  const hours = timeParts.find((p) => p.type === "hour")?.value || "";
  const minutes = timeParts.find((p) => p.type === "minute")?.value || "";
  const period = timeParts.find((p) => p.type === "dayPeriod")?.value?.toUpperCase() || "";

  const dateStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: POOL_TIMEZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(now);

  return {
    clockTime: `${hours}:${minutes}`,
    period,
    time: `${hours}:${minutes} ${period}`.trim(),
    date: dateStr,
  };
}

const PoolIstClock = React.memo(function PoolIstClock({ compact = false }: { compact?: boolean }) {
  const [clock, setClock] = useState<{
    clockTime: string;
    period: string;
    time: string;
    date: string;
  }>({ clockTime: "", period: "", time: "", date: "" });

  useEffect(() => {
    const sync = () => setClock(formatIstClockParts(new Date()));
    sync();
    const timer = setInterval(sync, 15000);
    return () => clearInterval(timer);
  }, []);

  if (compact) {
    if (!clock.time) return null;
    return (
      <span className="tabular-nums text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-md tabular-nums">
        {clock.time}
      </span>
    );
  }

  return (
    <div className="px-2 py-2.5 flex flex-col items-center justify-center text-center">
      {/* Digital Time: e.g. 1:25 PM */}
      <div className="flex items-baseline justify-center gap-1.5 tabular-nums">
        <span className="text-2xl font-bold text-[#0B2545] tracking-tight">
          {clock.clockTime || "--:--"}
        </span>
        <span className="text-base font-bold text-slate-500 tracking-wide">
          {clock.period || ""}
        </span>
      </div>

      {/* Light blue line divider with calendar icon */}
      <div className="flex items-center justify-center gap-2.5 w-full my-2 px-1">
        <div className="h-[1.5px] flex-1 bg-sky-300 rounded-full" />
        <div className="text-[#0B2545] shrink-0">
          <CalendarDays className="w-4 h-4 text-[#0B2545] stroke-[2]" />
        </div>
        <div className="h-[1.5px] flex-1 bg-sky-300 rounded-full" />
      </div>

      {/* Date display */}
      <div className="text-xs sm:text-sm font-bold text-[#0B2545] tracking-tight">
        {clock.date || "Today"}
      </div>
    </div>
  );
});

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [poolName, setPoolName] = useState("M.A.K Indoor Pool");
  const [notificationData, setNotificationData] = useState<{ unreadCount: number; notifications: any[] }>({
    unreadCount: 0,
    notifications: [],
  });
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  useEffect(() => {
    if (pathname === "/admin/login") return;

    const fetchNotificationsSummary = async () => {
      try {
        const res = await fetch("/api/admin/notifications");
        if (res.ok) {
          const json = await res.json();
          setNotificationData(json);
        }
      } catch {
        // Non-fatal alert badge refresh
      }
    };

    fetchNotificationsSummary();
    fetch("/api/pool-config")
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (cfg?.poolName) setPoolName(cfg.poolName);
      })
      .catch(() => {});
    const interval = setInterval(fetchNotificationsSummary, 30000);
    return () => clearInterval(interval);
  }, [pathname]);

  useEffect(() => {
    if (pathname === "/admin/login") {
      setLoading(false);
      return;
    }

    const checkAuth = async () => {
      try {
        const res = await fetch("/api/auth/me");
        const data = await res.json();
        if (!res.ok || !data.authenticated) {
          const currentUrl =
            typeof window !== "undefined"
              ? window.location.pathname + window.location.search
              : "/admin";
          router.push(`/admin/login?redirect=${encodeURIComponent(currentUrl)}`);
        } else {
          setUser(data.user);
        }
      } catch {
        router.push("/admin/login");
      } finally {
        setLoading(false);
      }
    };

    checkAuth();
  }, [pathname, router]);

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/admin/login");
      router.refresh();
    } catch (err) {
      console.error("Logout error", err);
    }
  };

  const isOwnerOrAdmin = user?.role === "POOL_OWNER" || user?.role === "SUPER_ADMIN";

  const permissionsJson = useMemo(() => {
    if (!user?.permissions) return null;
    if (Array.isArray(user.permissions)) {
      return user.permissions.length > 0 ? JSON.stringify(user.permissions) : null;
    }
    return typeof user.permissions === "string" ? user.permissions : null;
  }, [user?.permissions]);

  const navigationGroups = useMemo<NavGroup[]>(() => {
    const canSee = (item: NavItem) => {
      if (item.ownerOnly) return isOwnerOrAdmin;
      if (!user?.role) return true;
      if (!item.anyOf || item.anyOf.length === 0) return true;
      return item.anyOf.some((perm) => hasPermission(user.role, permissionsJson, perm));
    };

    const rawGroups: NavGroup[] = [
      {
        label: "Counter Desk",
        items: [
          { name: "Dashboard", href: "/admin", icon: LayoutDashboard },
          {
            name: "Live Operations",
            href: "/admin/operations",
            icon: Waves,
            anyOf: [PERMISSIONS.WALKIN_MANAGE, PERMISSIONS.BOOKINGS_VIEW],
          },
          {
            name: "QR Scanner",
            href: "/admin/scan",
            icon: QrCode,
            anyOf: [PERMISSIONS.WALKIN_MANAGE, PERMISSIONS.BOOKINGS_VIEW],
          },
          {
            name: "Offline Sync",
            href: "/admin/offline",
            icon: WifiOff,
            anyOf: [PERMISSIONS.WALKIN_MANAGE],
          },
        ],
      },
      {
        label: "Bookings & CRM",
        items: [
          {
            name: "Bookings",
            href: "/admin/bookings",
            icon: CalendarDays,
            anyOf: [PERMISSIONS.BOOKINGS_VIEW],
          },
          {
            name: "Members & Passes",
            href: "/admin/memberships",
            icon: Ticket,
            anyOf: [PERMISSIONS.MEMBERSHIPS_MANAGE],
          },
          {
            name: "Customers",
            href: "/admin/customers",
            icon: User,
            anyOf: [PERMISSIONS.BOOKINGS_VIEW],
          },
        ],
      },
      {
        label: "Finance & Service",
        items: [
          {
            name: "Payments",
            href: "/admin/payments",
            icon: CreditCard,
            anyOf: [PERMISSIONS.PAYMENTS_VIEW],
          },
          {
            name: "Cancellations & Refunds",
            href: "/admin/cancellations",
            icon: XCircle,
            anyOf: [PERMISSIONS.BOOKINGS_VIEW, PERMISSIONS.REFUNDS_DECIDE],
          },
          {
            name: "Complaints & Feedback",
            href: "/admin/complaints",
            icon: MessageSquareWarning,
            anyOf: [PERMISSIONS.COMPLAINTS_MANAGE],
          },
          {
            name: "Closing & Expenses",
            href: "/admin/closing",
            icon: FileCheck2,
            anyOf: [PERMISSIONS.CLOSING_SUBMIT, PERMISSIONS.EXPENSES_VIEW, PERMISSIONS.CLOSING_REVIEW],
          },
        ],
      },
      {
        label: "Facility & Admin",
        items: [
          {
            name: "Maintenance",
            href: "/admin/maintenance",
            icon: Droplets,
            anyOf: [PERMISSIONS.MAINTENANCE_VIEW],
          },
          {
            name: "Notifications",
            href: "/admin/notifications",
            icon: Bell,
            badge: notificationData.unreadCount > 0 ? notificationData.unreadCount : undefined,
            anyOf: [PERMISSIONS.BOOKINGS_VIEW, PERMISSIONS.MAINTENANCE_VIEW],
          },
          {
            name: "Reports",
            href: "/admin/reports",
            icon: BarChart3,
            anyOf: [PERMISSIONS.REPORTS_VIEW],
          },
          { name: "Staff & Permissions", href: "/admin/staff", icon: Users2, ownerOnly: true },
          { name: "Audit Trail", href: "/admin/audit-logs", icon: ShieldCheck, ownerOnly: true },
          { name: "System Settings", href: "/admin/settings", icon: Settings, ownerOnly: true },
        ],
      },
    ];

    return rawGroups
      .map((group) => ({ ...group, items: group.items.filter(canSee) }))
      .filter((group) => group.items.length > 0);
  }, [isOwnerOrAdmin, user?.role, permissionsJson, notificationData.unreadCount]);

  if (pathname === "/admin/login") {
    return <>{children}</>;
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-600 text-xs font-semibold">
        <div className="flex items-center gap-2.5 bg-white px-5 py-3 rounded-xl shadow-sm border border-slate-200">
          <div className="w-4 h-4 border-2 border-[#245bcb] border-t-transparent rounded-full animate-spin" />
          <span>Authenticating operations session...</span>
        </div>
      </div>
    );
  }

  const getPageHeaderInfo = () => {
    if (pathname === "/admin") {
      return {
        title: "Overview",
        subtitle: `${poolName} daily summary and facility readiness`,
      };
    }
    if (pathname.startsWith("/admin/operations") || pathname.startsWith("/admin/walkins")) {
      return {
        title: "Live Operations & Walk-ins",
        subtitle: "Live occupancy, spot walk-in counter, active timers, and turnover alerts",
      };
    }
    if (pathname.startsWith("/admin/bookings")) {
      return {
        title: "Bookings",
        subtitle: "Manage public and exclusive family reservations",
      };
    }
    if (pathname.startsWith("/admin/customers")) {
      return {
        title: "Customers",
        subtitle: "Manage customer profiles and booking history",
      };
    }
    if (pathname.startsWith("/admin/memberships")) {
      return {
        title: "Members & Passes",
        subtitle: "Monthly plans, session passes, and QR check-ins",
      };
    }
    if (pathname.startsWith("/admin/scan")) {
      return {
        title: "QR Admission Scanner",
        subtitle: "Instant counter admission and balance settlement",
      };
    }
    if (pathname.startsWith("/admin/payments")) {
      return {
        title: "Payments & Revenue",
        subtitle: "All transactions and counter balance tracking",
      };
    }
    if (pathname.startsWith("/admin/notifications")) {
      return {
        title: "Notifications Center",
        subtitle: "Operational alerts, water quality checks, and pending balances",
      };
    }
    if (pathname.startsWith("/admin/cancellations")) {
      return {
        title: "Cancellations & Refunds",
        subtitle: "Manage cancellation requests and refund processing",
      };
    }
    if (pathname.startsWith("/admin/complaints")) {
      return {
        title: "Complaints & Feedback",
        subtitle: "Log and resolve customer issues and moderate feedback",
      };
    }
    if (pathname.startsWith("/admin/maintenance")) {
      return {
        title: "Maintenance & Water Safety",
        subtitle: "Daily maintenance, water quality and safety checks",
      };
    }
    if (pathname.startsWith("/admin/reports")) {
      return {
        title: "Reports",
        subtitle: "Business reports and operational analytics",
      };
    }
    if (pathname.startsWith("/admin/closing")) {
      return {
        title: "Closing & Expenses",
        subtitle: "End-of-day register reconciliation and operating expenses",
      };
    }
    if (pathname.startsWith("/admin/staff")) {
      return {
        title: "Staff & Permissions",
        subtitle: "Manage staff accounts and access permissions",
      };
    }
    if (pathname.startsWith("/admin/audit-logs")) {
      return {
        title: "Audit Trail",
        subtitle: "System activity, staff overrides, and financial audit logs",
      };
    }
    if (pathname.startsWith("/admin/settings")) {
      return {
        title: "System Settings",
        subtitle: "Configure pool operations, pricing and preferences",
      };
    }
    if (pathname.startsWith("/admin/offline")) {
      return {
        title: "Offline Operations",
        subtitle: "Local emergency counter queue sync",
      };
    }
    return {
      title: "Overview",
      subtitle: `${poolName} Management`,
    };
  };

  const headerInfo = getPageHeaderInfo();
  const displayName = user?.name || "Account";
  const displayInitial = displayName.charAt(0).toUpperCase();
  const displayRole =
    user?.role === "SUPER_ADMIN"
      ? "Super Admin"
      : user?.role === "POOL_OWNER"
      ? "Owner (Full Access)"
      : "Front Desk Staff";

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row text-slate-900 font-sans antialiased selection:bg-[#245bcb] selection:text-white">
      {/* Mobile Header */}
      <div className="lg:hidden bg-white text-slate-900 px-4 py-3 flex justify-between items-center border-b border-slate-200 sticky top-0 z-50">
        <div className="flex items-center gap-2.5 min-w-0">
          <MakLogo variant="mark" size="sm" />
          <div className="min-w-0">
            <span className="font-bold text-sm tracking-tight block leading-tight text-slate-900 truncate">
              {poolName}
            </span>
            <span className="text-xs text-slate-500 font-medium block leading-tight">
              Admin Console
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <PoolIstClock compact />
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition"
            aria-label="Toggle navigation"
          >
            {sidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Backdrop */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-slate-900/40 z-30 lg:hidden transition-opacity"
        />
      )}

      {/* Grounded Full-Height Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white border-r border-slate-200 flex flex-col justify-between transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 transition-transform duration-200 ease-out shrink-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="p-4 border-b border-slate-100 shrink-0">
          <PoolIstClock />
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
          {navigationGroups.map((group) => (
            <div key={group.label}>
              <div className="px-2.5 mb-1.5 text-xs font-semibold text-[#55657a]">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const isActive =
                    item.href === "/admin"
                      ? pathname === "/admin"
                      : pathname.startsWith(item.href);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setSidebarOpen(false)}
                      aria-current={isActive ? "page" : undefined}
                      className={`flex items-center justify-between px-3 py-2 rounded-[10px] text-sm font-semibold transition-colors ${
                        isActive
                          ? "bg-[#e9efff] text-[#245bcb]"
                          : "text-[#55657a] hover:text-[#182638] hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon className={`w-4 h-4 shrink-0 ${isActive ? "text-[#245bcb]" : "text-[#55657a]"}`} />
                        <span className="truncate">{item.name}</span>
                      </div>

                      {item.badge !== undefined && item.badge > 0 && (
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-xs font-bold leading-none tabular-nums ${
                            isActive ? "bg-white text-[#245bcb]" : "bg-rose-600 text-white"
                          }`}
                        >
                          {item.badge > 99 ? "99+" : item.badge}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="px-4 py-3 border-t border-slate-100 text-center text-xs text-slate-400 shrink-0">
          Powered by{" "}
          <a
            href="https://mishga.in"
            target="_blank"
            rel="noopener noreferrer"
            className="text-slate-600 hover:text-[#245bcb] hover:underline font-semibold transition-colors"
          >
            MishGa
          </a>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Utility Top Bar */}
        <header className="bg-white border-b border-[#dfe6ed] px-4 sm:px-6 py-3 flex justify-between items-center gap-3 lg:sticky lg:top-0 z-20">
          <div className="min-w-0 flex items-center gap-2 text-sm text-[#55657a]">
            <LayoutDashboard className="w-4 h-4 shrink-0 text-[#55657a]" />
            <Link href="/admin" className="hover:text-[#245bcb] font-medium transition-colors">
              Workspace
            </Link>
            <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            <span className="font-semibold text-[#182638] truncate">{headerInfo.title}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Notifications Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  setNotificationsOpen(!notificationsOpen);
                }}
                className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center relative text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition"
                title="Operational Notifications"
                aria-label="Operational Notifications"
              >
                <Bell className="w-4 h-4" />
                {notificationData.unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 px-1 min-w-[16px] h-4 bg-rose-600 text-white text-xs font-bold rounded-full flex items-center justify-center leading-none tabular-nums">
                    {notificationData.unreadCount > 9 ? "9+" : notificationData.unreadCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <>
                  <div
                    onClick={() => setNotificationsOpen(false)}
                    className="fixed inset-0 z-40 bg-transparent"
                  />
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-xl p-4 shadow-lg border border-slate-200 z-50 space-y-3">
                    <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <Bell className="w-4 h-4 text-[#245bcb]" />
                        <span className="font-bold text-xs text-slate-900">
                          Operational Alerts ({notificationData.unreadCount})
                        </span>
                      </div>
                      <Link
                        href="/admin/notifications"
                        onClick={() => setNotificationsOpen(false)}
                        className="text-xs font-semibold text-[#245bcb] hover:underline"
                      >
                        View all
                      </Link>
                    </div>

                    <div className="space-y-2 max-h-72 overflow-y-auto">
                      {notificationData.notifications.length === 0 ? (
                        <div className="p-6 text-center text-slate-500 text-xs">
                          <CheckCircle2 className="w-5 h-5 mx-auto text-emerald-500 mb-1.5" />
                          <p className="font-semibold text-slate-700">No active alerts</p>
                          <p className="text-xs text-slate-400 mt-0.5">Operations running normally</p>
                        </div>
                      ) : (
                        notificationData.notifications.slice(0, 4).map((n) => (
                          <Link
                            key={n.id}
                            href={n.actionUrl}
                            onClick={() => setNotificationsOpen(false)}
                            className="p-2.5 rounded-lg bg-slate-50 hover:bg-slate-100 transition block text-left space-y-1 border border-slate-200/80"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-xs font-bold uppercase px-1.5 py-0.5 rounded ${
                                  n.priority === "URGENT"
                                    ? "bg-rose-100 text-rose-700"
                                    : "bg-slate-200 text-slate-700"
                                }`}
                              >
                                {n.priority}
                              </span>
                              <span className="text-xs text-slate-400 tabular-nums">{n.time}</span>
                            </div>
                            <h5 className="font-semibold text-xs text-slate-900 truncate">{n.title}</h5>
                            <p className="text-xs text-slate-500 line-clamp-1">{n.message}</p>
                          </Link>
                        ))
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-100">
                      <Link
                        href="/admin/notifications"
                        onClick={() => setNotificationsOpen(false)}
                        className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5"
                      >
                        <span>Open Notifications Center</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* User Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotificationsOpen(false);
                  setProfileOpen(!profileOpen);
                }}
                className="h-9 pl-1.5 pr-2.5 rounded-lg bg-white border border-slate-200 flex items-center gap-2 hover:bg-slate-50 transition"
                title="Account & Sign Out"
              >
                <div className="w-6 h-6 rounded-md bg-slate-800 text-white font-bold text-xs flex items-center justify-center shrink-0">
                  {displayInitial}
                </div>
                <span className="text-xs font-semibold text-slate-700 max-w-[130px] truncate hidden sm:inline-block">
                  {displayName}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {profileOpen && (
                <>
                  <div
                    onClick={() => setProfileOpen(false)}
                    className="fixed inset-0 z-40 bg-transparent"
                  />
                  <div className="absolute right-0 mt-2 w-60 bg-white rounded-xl p-3.5 shadow-lg border border-slate-200 z-50 space-y-2.5">
                    <div className="px-1 pb-2.5 border-b border-slate-100">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-slate-900 text-white font-bold text-xs flex items-center justify-center shrink-0">
                          {displayInitial}
                        </div>
                        <div className="overflow-hidden">
                          <span className="font-bold text-xs text-slate-900 block truncate leading-tight">
                            {displayName}
                          </span>
                          <span className="text-xs text-slate-500 font-medium block leading-tight mt-0.5">
                            {displayRole}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-0.5 text-xs font-semibold text-slate-700">
                      <Link
                        href="/"
                        target="_blank"
                        onClick={() => setProfileOpen(false)}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-slate-100 transition text-slate-700"
                      >
                        <ExternalLink className="w-4 h-4 text-slate-400" />
                        <span>Public Website</span>
                      </Link>

                      {isOwnerOrAdmin && (
                        <>
                          <Link
                            href="/admin/staff"
                            onClick={() => setProfileOpen(false)}
                            className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-slate-100 transition text-slate-700"
                          >
                            <Users2 className="w-4 h-4 text-slate-400" />
                            <span>Staff &amp; Permissions</span>
                          </Link>
                          <Link
                            href="/admin/settings"
                            onClick={() => setProfileOpen(false)}
                            className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-slate-100 transition text-slate-700"
                          >
                            <Settings className="w-4 h-4 text-slate-400" />
                            <span>System Settings</span>
                          </Link>
                        </>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 transition text-left"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Logout</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Page Children Content */}
        <main className="flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
