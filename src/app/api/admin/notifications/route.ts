import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { POOL_SETTING_CORE_SELECT, prisma } from "@/lib/prisma";
import { getPoolDate, getPoolTime, getPoolHour } from "@/lib/timezone";
import { timeToMinutes } from "@/lib/booking-engine";
import { getAddonStockStatus } from "@/lib/addon-presets";

export const dynamic = "force-dynamic";

export interface AdminNotification {
  id: string;
  category: "OPERATIONS" | "SAFETY" | "BOOKING" | "FINANCE" | "COMPLAINT";
  priority: "URGENT" | "IMPORTANT" | "INFO";
  title: string;
  message: string;
  time: string;
  actionUrl: string;
  actionLabel: string;
  createdAt: string;
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const canViewNotifications =
    hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_VIEW) ||
    hasPermission(user.role, user.permissions, PERMISSIONS.MAINTENANCE_VIEW) ||
    hasPermission(user.role, user.permissions, PERMISSIONS.COMPLAINTS_MANAGE) ||
    hasPermission(user.role, user.permissions, PERMISSIONS.PAYMENTS_VIEW);
  if (!canViewNotifications) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const now = new Date();
  const todayStr = getPoolDate(now);
  const currentTimeStr = getPoolTime(now);
  const currentHour = getPoolHour(now);
  const currentMinutes = timeToMinutes(currentTimeStr);

  const [
    settings,
    todayReadings,
    activeWalkIns,
    todayBookings,
    pendingRefunds,
    pendingCancellations,
    openComplaints,
    todayClosing,
    trackedAddons,
  ] = await Promise.all([
    prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
      select: POOL_SETTING_CORE_SELECT,
    }),
    prisma.waterReading.findMany({
      where: { date: todayStr },
      orderBy: { createdAt: "desc" },
    }),
    prisma.walkIn.findMany({
      where: { status: "ACTIVE" },
    }),
    prisma.booking.findMany({
      where: { bookingDate: todayStr },
    }),
    prisma.refund.findMany({
      where: { status: "PENDING" },
      include: { booking: true },
      take: 5,
    }),
    prisma.booking.findMany({
      where: {
        status: "CONFIRMED",
        cancellationReason: { not: null },
      },
      take: 5,
    }),
    prisma.complaint.findMany({
      where: { status: "OPEN" },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    prisma.endOfDayClosing.findUnique({
      where: { date: todayStr },
    }),
    prisma.addonCatalog.findMany({
      where: { isActive: true, trackStock: true },
      orderBy: [{ stockQty: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
    }),
  ]);
  const openHour = settings?.openHour ?? 9;
  const publicEndHour = settings?.publicEndHour ?? 16;
  const closeHour = settings?.closeHour ?? 23;
  const formatHour12 = (h: number) => {
    const hNorm = h % 24;
    const period = hNorm >= 12 ? "PM" : "AM";
    const h12 = hNorm % 12 === 0 ? 12 : hNorm % 12;
    return `${h12}:00 ${period}`;
  };

  const notifications: AdminNotification[] = [];

  // 1. Water Quality & Safety Notifications
  const latestWater = todayReadings[0] || null;

  if (currentHour >= openHour && todayReadings.length === 0) {
    notifications.push({
      id: "water-due-morning",
      category: "SAFETY",
      priority: "URGENT",
      title: "Morning Water Quality Test Due",
      message: `The ${formatHour12(openHour)} chlorine and pH safety check has not been logged for today.`,
      time: `${formatHour12(openHour)} IST`,
      actionUrl: "/admin/maintenance",
      actionLabel: "Log Water Test",
      createdAt: `${todayStr}T${String(openHour).padStart(2, "0")}:00:00+05:30`,
    });
  }

  const afternoonHour = Math.max(openHour + 4, publicEndHour - 1);
  if (currentHour >= afternoonHour && todayReadings.length < 2) {
    notifications.push({
      id: "water-due-afternoon",
      category: "SAFETY",
      priority: "URGENT",
      title: "Afternoon Water Quality Test Due",
      message: "The mandatory afternoon second water safety reading is due.",
      time: `${formatHour12(afternoonHour)} IST`,
      actionUrl: "/admin/maintenance",
      actionLabel: "Log Water Test",
      createdAt: `${todayStr}T${String(afternoonHour).padStart(2, "0")}:00:00+05:30`,
    });
  }

  if (latestWater) {
    const isChlorineOutOfRange =
      latestWater.chlorinePpm < 1.5 || latestWater.chlorinePpm > 3.0;
    const isPhOutOfRange = latestWater.phLevel < 7.2 || latestWater.phLevel > 7.6;
    if (isChlorineOutOfRange || isPhOutOfRange) {
      notifications.push({
        id: `water-out-of-range-${latestWater.id}`,
        category: "SAFETY",
        priority: "URGENT",
        title: "Water Chemistry Out of Safe Range",
        message: `Latest reading at ${latestWater.time}: Chlorine is ${latestWater.chlorinePpm} ppm (Safe: 1.5–3.0), pH is ${latestWater.phLevel} (Safe: 7.2–7.6). Dosing adjustment required.`,
        time: latestWater.time,
        actionUrl: "/admin/maintenance",
        actionLabel: "Review Readings",
        createdAt: latestWater.createdAt.toISOString(),
      });
    }
  }

  // 2. Public Swimming Turnover Notice (15 min before publicEndHour)
  const turnoverStartMin = publicEndHour * 60 - 15;
  if (
    !Number.isNaN(currentMinutes) &&
    currentMinutes >= turnoverStartMin &&
    currentMinutes < publicEndHour * 60
  ) {
    const pubLabel = `${publicEndHour > 12 ? publicEndHour - 12 : publicEndHour}:00 PM`;
    notifications.push({
      id: "pool-turnover-notice",
      category: "OPERATIONS",
      priority: "URGENT",
      title: "Clear Pool: Public Session Ending",
      message: `Public swimming ends at ${pubLabel}. Prompt swimmers to exit for filtration turnover before private family sessions.`,
      time: "Turnover",
      actionUrl: "/admin/operations",
      actionLabel: "Open Operations",
      createdAt: now.toISOString(),
    });
  }

  // 3. Active Overdue Sessions
  for (const w of activeWalkIns) {
    const durationMs = (w.durationHours || 1) * 3600000;
    const plannedEndMs = w.checkInTime.getTime() + durationMs;
    const diffMin = Math.round((now.getTime() - plannedEndMs) / 60000);
    if (diffMin > 5) {
      notifications.push({
        id: `overdue-walkin-${w.id}`,
        category: "OPERATIONS",
        priority: "URGENT",
        title: `Overstay: Walk-in (${w.visitorCount} Guests)`,
        message: `${w.customerName || "Walk-in guest"} is overdue by ${diffMin} minutes. Extend session or complete check-out.`,
        time: `${diffMin}m overtime`,
        actionUrl: "/admin/operations",
        actionLabel: "Manage Session",
        createdAt: new Date(plannedEndMs).toISOString(),
      });
    }
  }

  for (const b of todayBookings) {
    if (b.checkInStatus === "CHECKED_IN" && b.status === "CONFIRMED") {
      const endMin = timeToMinutes(b.endTime);
      if (!Number.isNaN(endMin) && currentMinutes > endMin + 5) {
        const diffMin = currentMinutes - endMin;
        notifications.push({
          id: `overdue-booking-${b.id}`,
          category: "OPERATIONS",
          priority: "URGENT",
          title: `Overstay: ${b.customerName} (${b.guestCount} Guests)`,
          message: `${b.type === "FAMILY" ? "Private" : "Public"} session ended at ${b.endTime}. Overdue by ${diffMin} minutes.`,
          time: `${diffMin}m overtime`,
          actionUrl: "/admin/operations",
          actionLabel: "Check out",
          createdAt: `${todayStr}T${b.endTime}:00+05:30`,
        });
      }
    }
  }

  // 4. Pending Counter Balances on Arrival
  const bookingsWithBalance = todayBookings.filter(
    (b) =>
      b.status === "CONFIRMED" &&
      b.balanceAmount > 0 &&
      b.checkInStatus !== "CHECKED_OUT"
  );
  for (const b of bookingsWithBalance) {
    const startMin = timeToMinutes(b.startTime);
    if (!Number.isNaN(startMin) && currentMinutes >= startMin - 60) {
      notifications.push({
        id: `balance-due-${b.id}`,
        category: "FINANCE",
        priority: "IMPORTANT",
        title: `Counter Balance Due: ${b.customerName}`,
        message: `Session ${b.startTime}–${b.endTime}: ₹${b.balanceAmount} balance due on arrival (Total ₹${b.totalAmount}, Paid ₹${b.totalPaid}).`,
        time: b.startTime,
        actionUrl: `/admin/scan?code=${encodeURIComponent(b.id)}`,
        actionLabel: "Collect & Admit",
        createdAt: b.createdAt.toISOString(),
      });
    }
  }

  // 5. Upcoming Private Session
  const upcomingPrivateBookings = todayBookings.filter(
    (b) =>
      b.type === "FAMILY" &&
      b.status === "CONFIRMED" &&
      b.checkInStatus === "PENDING"
  );
  for (const b of upcomingPrivateBookings) {
    const startMin = timeToMinutes(b.startTime);
    if (!Number.isNaN(startMin) && startMin > currentMinutes && startMin - currentMinutes <= 30) {
      notifications.push({
        id: `upcoming-private-${b.id}`,
        category: "BOOKING",
        priority: "IMPORTANT",
        title: `Upcoming Private Session: ${b.customerName}`,
        message: `Exclusive family booking for ${b.guestCount} guests starts in ${startMin - currentMinutes} minutes at ${b.startTime}.`,
        time: `Starts in ${startMin - currentMinutes}m`,
        actionUrl: "/admin/operations",
        actionLabel: "View Timeline",
        createdAt: b.createdAt.toISOString(),
      });
    }
  }

  // 6. Pending Cancellation & Refund Requests
  for (const r of pendingRefunds) {
    notifications.push({
      id: `refund-pending-${r.id}`,
      category: "FINANCE",
      priority: "IMPORTANT",
      title: `Refund Pending Review: ₹${r.requestedAmount}`,
      message: `Booking ${r.bookingId} (${r.booking?.customerName || "Customer"}): "${r.reason}". Awaiting owner approval.`,
      time: "Pending Approval",
      actionUrl: "/admin/cancellations",
      actionLabel: "Review Refund",
      createdAt: r.createdAt.toISOString(),
    });
  }

  for (const b of pendingCancellations) {
    notifications.push({
      id: `cancel-request-${b.id}`,
      category: "BOOKING",
      priority: "IMPORTANT",
      title: `Cancellation Request: ${b.customerName}`,
      message: `Pass ${b.id} for ${b.bookingDate} (${b.startTime}). Reason: "${b.cancellationReason}".`,
      time: b.bookingDate,
      actionUrl: "/admin/cancellations",
      actionLabel: "Manage Booking",
      createdAt: b.updatedAt.toISOString(),
    });
  }

  // 7. Open Complaints
  for (const c of openComplaints) {
    notifications.push({
      id: `complaint-open-${c.id}`,
      category: "COMPLAINT",
      priority: "IMPORTANT",
      title: `Open Complaint / Enquiry (${c.ticketNumber})`,
      message: `Customer ${c.customerName}: "${c.description.slice(0, 80)}${c.description.length > 80 ? "..." : ""}"`,
      time: c.createdAt.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Kolkata",
      }),
      actionUrl: "/admin/complaints",
      actionLabel: "View Ticket",
      createdAt: c.createdAt.toISOString(),
    });
  }

  // 8. End-of-Day Closing (Strictly AFTER closing time only)
  if (currentHour >= closeHour) {
    if (!todayClosing || todayClosing.status === "DRAFT") {
      notifications.push({
        id: `closing-pending-${todayStr}`,
        category: "FINANCE",
        priority: "URGENT",
        title: "Daily Register Closing Pending",
        message: "Facility hours have closed for today. Complete blind cash and UPI register reconciliation.",
        time: "After Close",
        actionUrl: "/admin/closing",
        actionLabel: "Balance Register",
        createdAt: `${todayStr}T${String(Math.min(23, closeHour)).padStart(2, "0")}:00:00+05:30`,
      });
    }
  }

  // 9. Counter Add-on Stock Alerts
  for (const addon of trackedAddons) {
    const stockStatus = getAddonStockStatus(addon);
    if (stockStatus === "OUT") {
      notifications.push({
        id: `addon-out-of-stock-${addon.id}-${addon.stockQty}`,
        category: "OPERATIONS",
        priority: "URGENT",
        title: `Out of Stock: ${addon.name}`,
        message: `Counter add-on "${addon.name}" is out of stock (0 remaining${addon.sku ? `, SKU: ${addon.sku}` : ""}). Restock before selling at the counter.`,
        time: "0 left",
        actionUrl: "/admin/settings?section=addons",
        actionLabel: "Restock Add-ons",
        createdAt: addon.updatedAt.toISOString(),
      });
    } else if (stockStatus === "LOW") {
      notifications.push({
        id: `addon-low-stock-${addon.id}-${addon.stockQty}`,
        category: "OPERATIONS",
        priority: "IMPORTANT",
        title: `Low Stock: ${addon.name}`,
        message: `Counter add-on "${addon.name}" has only ${addon.stockQty} left (alert threshold: ${addon.lowStockThreshold}${addon.sku ? `, SKU: ${addon.sku}` : ""}). Restock soon.`,
        time: `${addon.stockQty} left`,
        actionUrl: "/admin/settings?section=addons",
        actionLabel: "Manage Stock",
        createdAt: addon.updatedAt.toISOString(),
      });
    }
  }

  const visibleNotifications = notifications.filter((n) => {
    if (n.category === "SAFETY") {
      return hasPermission(user.role, user.permissions, PERMISSIONS.MAINTENANCE_VIEW);
    }
    if (n.category === "OPERATIONS" || n.category === "BOOKING") {
      return (
        hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_VIEW) ||
        hasPermission(user.role, user.permissions, PERMISSIONS.WALKIN_MANAGE)
      );
    }
    if (n.category === "FINANCE") {
      return (
        hasPermission(user.role, user.permissions, PERMISSIONS.PAYMENTS_VIEW) ||
        hasPermission(user.role, user.permissions, PERMISSIONS.CLOSING_SUBMIT) ||
        hasPermission(user.role, user.permissions, PERMISSIONS.REFUNDS_DECIDE)
      );
    }
    if (n.category === "COMPLAINT") {
      return hasPermission(user.role, user.permissions, PERMISSIONS.COMPLAINTS_MANAGE);
    }
    return true;
  });

  const priorityOrder = { URGENT: 0, IMPORTANT: 1, INFO: 2 };
  visibleNotifications.sort((a, b) => {
    if (priorityOrder[a.priority] !== priorityOrder[b.priority]) {
      return priorityOrder[a.priority] - priorityOrder[b.priority];
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  return NextResponse.json({
    unreadCount: visibleNotifications.length,
    urgentCount: visibleNotifications.filter((n) => n.priority === "URGENT").length,
    notifications: visibleNotifications,
  });
}
