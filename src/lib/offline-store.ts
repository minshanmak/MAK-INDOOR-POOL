/**
 * M.A.K Indoor Pool - Offline Storage & Local Sync Layer
 * Manages front-desk offline resilience, local receipt sequencing, and sync queuing.
 */

import { OfflineSyncQueueItem } from "./counter-types";
import { getPoolDate } from "./timezone";

export interface OfflineBookingCacheEntry {
  id: string;
  qrToken?: string | null;
  type: "PUBLIC" | "FAMILY" | string;
  status: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  durationHours: number;
  guestCount: number;
  customerName: string;
  customerPhone: string;
  customerPlace?: string | null;
  totalAmount: number;
  totalPaid?: number;
  advancePaid?: number;
  balanceAmount: number;
  paymentStatus: string;
  checkInStatus: string;
}

export interface IOfflineStorage {
  isOnline(): boolean;
  getPendingQueue(): OfflineSyncQueueItem[];
  enqueueAction(action: OfflineSyncQueueItem["action"], payload: any): OfflineSyncQueueItem;
  markSynced(id: string): void;
  markConflict(id: string, reason: string): void;
  clearConflicts(): void;
  cacheTodayBookings(bookings: OfflineBookingCacheEntry[]): void;
  getCachedTodayBookings(): OfflineBookingCacheEntry[];
  getCacheStats(): { count: number; cachedAt: number | null };
  markCachedBookingCheckedIn(bookingId: string): void;
  getNextLocalReceiptNumber(): string;
  verifyOfflinePass(rawToken: string): { valid: boolean; bookingId?: string; reason?: string };
}

const STORAGE_KEYS = {
  SYNC_QUEUE: "mak_offline_sync_queue_v1",
  BOOKINGS_CACHE: "mak_offline_bookings_cache_v1",
  BOOKINGS_CACHE_META: "mak_offline_bookings_cache_meta_v1",
  RECEIPT_COUNTER: "mak_offline_receipt_counter_v1",
};

export class BrowserOfflineStore implements IOfflineStorage {
  isOnline(): boolean {
    if (typeof window === "undefined" || typeof navigator === "undefined") return true;
    return navigator.onLine;
  }

  getPendingQueue(): OfflineSyncQueueItem[] {
    if (typeof window === "undefined") return [];
    try {
      const data = localStorage.getItem(STORAGE_KEYS.SYNC_QUEUE);
      const parsed = data ? JSON.parse(data) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  enqueueAction(action: OfflineSyncQueueItem["action"], payload: any): OfflineSyncQueueItem {
    const queue = this.getPendingQueue();
    const localReceiptNumber =
      action === "WALKIN_CREATE" ? this.getNextLocalReceiptNumber() : undefined;

    const item: OfflineSyncQueueItem = {
      id: `queue-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      action,
      payload,
      localReceiptNumber,
      createdAt: Date.now(),
      status: "PENDING",
    };

    queue.push(item);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(STORAGE_KEYS.SYNC_QUEUE, JSON.stringify(queue));
      } catch (err) {
        console.error("Failed to enqueue offline item", err);
      }
    }
    return item;
  }

  markSynced(id: string): void {
    const queue = this.getPendingQueue();
    const filtered = queue.filter((item) => item.id !== id);
    if (typeof window !== "undefined") {
      localStorage.setItem(STORAGE_KEYS.SYNC_QUEUE, JSON.stringify(filtered));
    }
  }

  markConflict(id: string, reason: string): void {
    const queue = this.getPendingQueue();
    const item = queue.find((q) => q.id === id);
    if (item) {
      item.status = "CONFLICT";
      item.error = reason;
      if (typeof window !== "undefined") {
        localStorage.setItem(STORAGE_KEYS.SYNC_QUEUE, JSON.stringify(queue));
      }
    }
  }

  clearConflicts(): void {
    const queue = this.getPendingQueue();
    const remaining = queue.filter((q) => q.status !== "CONFLICT");
    if (typeof window !== "undefined") {
      localStorage.setItem(STORAGE_KEYS.SYNC_QUEUE, JSON.stringify(remaining));
    }
  }

  cacheTodayBookings(bookings: OfflineBookingCacheEntry[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(STORAGE_KEYS.BOOKINGS_CACHE, JSON.stringify(bookings));
      localStorage.setItem(
        STORAGE_KEYS.BOOKINGS_CACHE_META,
        JSON.stringify({ count: bookings.length, cachedAt: Date.now() })
      );
    } catch (err) {
      console.warn("Storage quota exceeded caching bookings", err);
    }
  }

  getCachedTodayBookings(): OfflineBookingCacheEntry[] {
    if (typeof window === "undefined") return [];
    try {
      const data = localStorage.getItem(STORAGE_KEYS.BOOKINGS_CACHE);
      const parsed = data ? JSON.parse(data) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  getCacheStats(): { count: number; cachedAt: number | null } {
    if (typeof window === "undefined") return { count: 0, cachedAt: null };
    try {
      const bookings = this.getCachedTodayBookings();
      const metaRaw = localStorage.getItem(STORAGE_KEYS.BOOKINGS_CACHE_META);
      const meta = metaRaw ? JSON.parse(metaRaw) : null;
      return {
        count: bookings.length,
        cachedAt: typeof meta?.cachedAt === "number" ? meta.cachedAt : null,
      };
    } catch {
      return { count: 0, cachedAt: null };
    }
  }

  markCachedBookingCheckedIn(bookingId: string): void {
    if (typeof window === "undefined") return;
    try {
      const cached = this.getCachedTodayBookings();
      const updated = cached.map((b) =>
        b.id.toLowerCase() === bookingId.toLowerCase()
          ? {
              ...b,
              checkInStatus: "CHECKED_IN",
              balanceAmount: 0,
              totalPaid: b.totalAmount ?? b.totalPaid ?? b.advancePaid ?? 0,
              paymentStatus: "PAID",
            }
          : b
      );
      localStorage.setItem(STORAGE_KEYS.BOOKINGS_CACHE, JSON.stringify(updated));
    } catch {
      // Safe fallback if localStorage unavailable
    }
  }

  getNextLocalReceiptNumber(): string {
    if (typeof window === "undefined") return `REC-LOCAL-${Date.now()}`;
    const today = getPoolDate().replace(/-/g, "");
    let count = 1;
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.RECEIPT_COUNTER);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed.date === today) {
          count = Number(parsed.count) + 1;
        }
      }
      localStorage.setItem(
        STORAGE_KEYS.RECEIPT_COUNTER,
        JSON.stringify({ date: today, count })
      );
    } catch {
      // Fallback
    }
    return `REC-OFFLINE-${today}-${String(count).padStart(4, "0")}`;
  }

  /**
   * Offline verification against cached today bookings or structured MAK QR tokens.
   */
  verifyOfflinePass(rawToken: string): { valid: boolean; bookingId?: string; reason?: string } {
    if (!rawToken || typeof rawToken !== "string") {
      return { valid: false, reason: "Empty or invalid QR code format." };
    }

    let clean = rawToken.trim();
    if (clean.includes("http://") || clean.includes("https://")) {
      try {
        const parsedUrl = new URL(clean);
        clean =
          parsedUrl.searchParams.get("code") ||
          parsedUrl.searchParams.get("ref") ||
          clean;
      } catch {
        // Keep raw clean value
      }
    }

    const cached = this.getCachedTodayBookings();

    // Direct match against cached booking ID or QR token
    const directMatch = cached.find(
      (b) =>
        b.id.toLowerCase() === clean.toLowerCase() ||
        (b.qrToken && b.qrToken.toLowerCase() === clean.toLowerCase())
    );
    if (directMatch) {
      if (directMatch.status === "CANCELLED") {
        return { valid: false, bookingId: directMatch.id, reason: "Booking is cancelled." };
      }
      if (directMatch.checkInStatus === "CHECKED_OUT" || directMatch.status === "COMPLETED") {
        return { valid: false, bookingId: directMatch.id, reason: "Pass has already checked out." };
      }
      if (directMatch.checkInStatus === "CHECKED_IN") {
        return { valid: false, bookingId: directMatch.id, reason: "Pass already used and checked in." };
      }
      return { valid: true, bookingId: directMatch.id };
    }

    // Structured token MAK:ID:DATE:START:SIG
    if (clean.includes(":")) {
      const parts = clean.split(":");
      if (parts[0] === "MAK" && parts.length >= 4 && parts[1]) {
        const bookingId = parts[1];
        const structuredMatch = cached.find(
          (b) => b.id.toLowerCase() === bookingId.toLowerCase()
        );
        if (structuredMatch) {
          if (structuredMatch.status === "CANCELLED") {
            return { valid: false, bookingId: structuredMatch.id, reason: "Booking is cancelled." };
          }
          if (structuredMatch.checkInStatus === "CHECKED_IN") {
            return {
              valid: false,
              bookingId: structuredMatch.id,
              reason: "Pass already used and checked in.",
            };
          }
        }
        return { valid: true, bookingId };
      }
    }

    return {
      valid: false,
      reason: "Pass not found in offline cache. Connect to internet or refresh cache before going offline.",
    };
  }
}

export const offlineStore = new BrowserOfflineStore();
