"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import MakLogo from "@/components/MakLogo";
import { POOL_TIMEZONE } from "@/lib/timezone";
import { hasPermission, PERMISSIONS, PermissionCode } from "@/lib/permissions";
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
      <span className="tabular-nums text-xs font-semibold text-[#182638] bg-white/80 border border-slate-200/80 px-2.5 py-1 rounded-lg">
        {clock.time}
      </span>
    );
  }

  return (
    <div
      className="h-9 px-3 rounded-xl bg-white/80 backdrop-blur-md border border-slate-200/80 shadow-sm flex items-center gap-2.5 text-xs tabular-nums select-none"
      title="Pool Facility Time (IST)"
    >
      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
        <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
      </span>
      <span className="font-bold text-[#182638] tracking-tight">
        {clock.time || "--:--"}
      </span>
      <span className="h-3.5 w-px bg-slate-200 hidden xl:block" aria-hidden="true" />
      <span className="hidden xl:flex items-center gap-1.5 font-medium text-[#4d5f75]">
        <CalendarDays className="w-3.5 h-3.5 text-[#245bcb]" />
        <span>{clock.date || "Today"}</span>
      </span>
      <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-[#4d5f75] font-semibold">
        IST
      </span>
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
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [idleWarningOpen, setIdleWarningOpen] = useState(false);
  const [idleSecondsLeft, setIdleSecondsLeft] = useState(300);
  const lastActivityRef = useRef<number>(Date.now());
  const idleLoggingOutRef = useRef<boolean>(false);

  useEffect(() => {
    setSidebarOpen(false);
    setNotificationsOpen(false);
    setProfileOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setNotificationsOpen(false);
        setProfileOpen(false);
        setSidebarOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [sidebarOpen]);

  useEffect(() => {
    if (pathname === "/admin/login") return;

    fetch("/api/pool-config")
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (cfg?.poolName) setPoolName(cfg.poolName);
      })
      .catch(() => {});
  }, [pathname === "/admin/login"]);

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

    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchNotificationsSummary();
      }
    }, 30000);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchNotificationsSummary();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [pathname]);

  useEffect(() => {
    if (pathname === "/admin/login") {
      setLoading(false);
      return;
    }
    if (user) {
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
  }, [pathname, router, user]);

  const handleLogout = useCallback(async (reason?: "idle") => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setUser(null);
      setIdleWarningOpen(false);
      router.push(reason === "idle" ? "/admin/login?reason=idle" : "/admin/login");
      router.refresh();
    } catch (err) {
      console.error("Logout error", err);
    }
  }, [router]);

  useEffect(() => {
    if (pathname === "/admin/login" || !user) return;

    const WARN_AFTER_MS = 25 * 60 * 1000;
    const LOGOUT_AFTER_MS = 30 * 60 * 1000;

    lastActivityRef.current = Date.now();
    idleLoggingOutRef.current = false;

    const recordActivity = () => {
      if (idleWarningOpen) return;
      lastActivityRef.current = Date.now();
    };

    const events: Array<keyof WindowEventMap> = ["mousedown", "keydown", "touchstart", "scroll"];
    for (const evt of events) {
      window.addEventListener(evt, recordActivity, { passive: true });
    }

    const ticker = setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      if (elapsed >= LOGOUT_AFTER_MS && !idleLoggingOutRef.current) {
        idleLoggingOutRef.current = true;
        handleLogout("idle");
        return;
      }
      if (elapsed >= WARN_AFTER_MS) {
        setIdleWarningOpen(true);
        setIdleSecondsLeft(Math.max(0, Math.ceil((LOGOUT_AFTER_MS - elapsed) / 1000)));
      }
    }, 1000);

    return () => {
      clearInterval(ticker);
      for (const evt of events) {
        window.removeEventListener(evt, recordActivity);
      }
    };
  }, [pathname, user, idleWarningOpen, handleLogout]);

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
      <div className="admin-shell min-h-screen flex items-center justify-center p-4 text-[#4d5f75] text-xs font-semibold">
        <div className="admin-card flex items-center gap-2.5 px-5 py-3.5">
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
    <div className="admin-shell min-h-screen flex flex-col lg:flex-row text-slate-900 font-sans antialiased selection:bg-[#245bcb] selection:text-white">
      {/* Mobile / Tablet Backdrop */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px] z-40 lg:hidden transition-opacity"
        />
      )}

      {/* Floating Ice-Glass Sidebar (Slide-over drawer on mobile & tablet) */}
      <aside
        className={`fixed inset-y-3 left-3 z-50 w-[min(17rem,calc(100vw-1.5rem))] admin-sidebar-glass rounded-[24px] flex flex-col justify-between transform lg:sticky lg:top-3 lg:inset-auto lg:my-3 lg:ml-3 lg:w-60 lg:h-[calc(100vh-1.5rem)] lg:rounded-[24px] lg:translate-x-0 transition-transform duration-200 ease-out shrink-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-[calc(100%+1.5rem)]"
        }`}
      >
        <div className="relative px-4 pt-4 pb-3 border-b border-white/60 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden absolute right-3 top-3 w-8 h-8 rounded-xl bg-white/80 hover:bg-white text-slate-600 hover:text-slate-900 border border-white shadow-sm flex items-center justify-center transition"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
          <Link
            href="/admin"
            onClick={() => setSidebarOpen(false)}
            className="flex flex-col items-center justify-center text-center select-none group"
            title={`${poolName} Admin Console`}
          >
            <MakLogo size="lg" variant="wordmark" />
          </Link>
        </div>

        <nav className="admin-nav-scroll flex-1 overflow-y-auto px-3 py-3 space-y-3.5">
          {navigationGroups.map((group) => {
            const isCollapsed = Boolean(collapsedGroups[group.label]);
            return (
              <div key={group.label}>
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedGroups((prev) => ({
                      ...prev,
                      [group.label]: !prev[group.label],
                    }))
                  }
                  aria-expanded={!isCollapsed}
                  className="group/grp w-full flex items-center justify-between px-3 mb-1 text-xs font-semibold uppercase tracking-wider text-slate-400/90 hover:text-slate-600 transition-colors"
                >
                  <span>{group.label}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 opacity-0 group-hover/grp:opacity-100 transition-all duration-150 ${isCollapsed ? "-rotate-90 opacity-100" : ""
                      }`}
                  />
                </button>
                {!isCollapsed && (
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const isActive =
                        item.href === "/admin"
                          ? pathname === "/admin"
                          : item.href === "/admin/operations"
                            ? pathname.startsWith("/admin/operations") ||
                            pathname.startsWith("/admin/walkins")
                            : pathname.startsWith(item.href);
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setSidebarOpen(false)}
                          aria-current={isActive ? "page" : undefined}
                          data-active={isActive ? "true" : "false"}
                          className="admin-nav-link"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="admin-nav-icon">
                              <Icon className="w-4 h-4 shrink-0" />
                            </span>
                            <span className="truncate">{item.name}</span>
                          </div>

                          {item.badge !== undefined && item.badge > 0 && (
                            <span
                              className={`px-1.5 py-0.5 rounded-full text-xs font-bold leading-none tabular-nums ${isActive
                                ? "bg-sky-50 text-[#2563eb] border border-sky-200"
                                : "bg-rose-600 text-white"
                                }`}
                            >
                              {item.badge > 99 ? "99+" : item.badge}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="px-4 py-2.5 border-t border-white/60 text-center text-xs text-slate-500 shrink-0">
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
        {/* Unified Floating Ice-Glass Top Bar */}
        <header className="admin-topbar-glass mx-3 sm:mx-6 mt-3 px-3 sm:px-5 py-2.5 rounded-[20px] flex justify-between items-center gap-2 sm:gap-3 sticky top-3 z-30">
          <div className="min-w-0 flex items-center gap-2 text-sm text-[#55657a]">
            <button
              type="button"
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="lg:hidden w-9 h-9 rounded-xl bg-white/85 hover:bg-white text-slate-700 border border-slate-200/80 shadow-sm flex items-center justify-center shrink-0 transition"
              aria-label="Toggle navigation"
              aria-expanded={sidebarOpen}
            >
              {sidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <div className="hidden sm:flex items-center gap-2 shrink-0">
              <LayoutDashboard className="w-4 h-4 shrink-0 text-[#55657a]" />
              <Link href="/admin" className="hover:text-[#245bcb] font-medium transition-colors">
                Workspace
              </Link>
              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            </div>
            <span className="font-semibold text-[#182638] truncate">{headerInfo.title}</span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden md:flex items-center">
              <PoolIstClock />
            </div>
            <div className="md:hidden flex items-center">
              <PoolIstClock compact />
            </div>
            {/* Notifications Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  setNotificationsOpen(!notificationsOpen);
                }}
                className="w-9 h-9 rounded-xl bg-white/80 backdrop-blur-md border border-slate-200/80 shadow-sm flex items-center justify-center relative text-slate-600 hover:text-slate-900 hover:bg-white transition"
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
                  <div className="fixed inset-x-3 top-[4.5rem] sm:inset-auto sm:absolute sm:right-0 sm:top-auto sm:mt-2 sm:w-96 admin-popover-glass p-4 z-50 space-y-3">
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
                                className={`text-xs font-bold uppercase px-1.5 py-0.5 rounded ${n.priority === "URGENT"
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
                className="h-9 pl-1.5 pr-2.5 rounded-xl bg-white/80 backdrop-blur-md border border-slate-200/80 shadow-sm flex items-center gap-2 hover:bg-white transition"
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
                  <div className="fixed right-3 top-[4.5rem] w-[min(15.5rem,calc(100vw-1.5rem))] sm:inset-auto sm:absolute sm:right-0 sm:top-auto sm:mt-2 sm:w-60 admin-popover-glass p-3.5 z-50 space-y-2.5">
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
                        onClick={() => handleLogout()}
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
        <main className="flex-1 min-w-0 px-3 sm:px-6 pt-4 sm:pt-5 pb-6">
          {children}
        </main>
      </div>

      {/* Idle Session Timeout Warning Modal */}
      {idleWarningOpen && pathname !== "/admin/login" && (
        <div
          className="fixed inset-0 z-[100] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="idle-timeout-title"
        >
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <h2 id="idle-timeout-title" className="text-sm font-bold text-slate-900">
                  Session timing out soon
                </h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  For facility security, inactive staff sessions sign out automatically. You will be signed out in{" "}
                  <span className="font-bold text-slate-900 tabular-nums">
                    {Math.floor(idleSecondsLeft / 60)}:{String(idleSecondsLeft % 60).padStart(2, "0")}
                  </span>
                  .
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => handleLogout()}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold transition"
              >
                Sign out now
              </button>
              <button
                type="button"
                onClick={() => {
                  lastActivityRef.current = Date.now();
                  idleLoggingOutRef.current = false;
                  setIdleWarningOpen(false);
                }}
                className="px-4 py-2 rounded-xl bg-[#245bcb] hover:bg-[#184ba9] text-white text-xs font-bold transition shadow-sm"
              >
                Stay signed in
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
