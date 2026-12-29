import dns from "node:dns";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

// Prefer IPv4 DNS results to avoid IPv6 connect timeouts on networks where AAAA blackholes
dns.setDefaultResultOrder("ipv4first");

/**
 * Slim PoolSetting projection excluding potentially multi-MB `galleryData`, `faqData`, and `siteMediaData` blobs.
 * Use this for scheduling, pricing, capacity, notifications, and availability checks.
 */
export const POOL_SETTING_CORE_SELECT = {
  id: true,
  poolName: true,
  address: true,
  contactPhone: true,
  contactEmail: true,
  openHour: true,
  closeHour: true,
  publicEndHour: true,
  maxCapacity: true,
  defaultPublicRate: true,
  defaultFamilyBaseRate: true,
  familyBaseGuests: true,
  familyExtraRate: true,
  familyAdvanceAmount: true,
  holdTtlMinutes: true,
  maintenanceMode: true,
  maintenanceMessage: true,
  cancellationCutoffHours: true,
  rescheduleCutoffHours: true,
  receiptFooter: true,
} as const;

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  pgPool: Pool | undefined;
};

function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    return new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
  }

  const pool =
    globalForPrisma.pgPool ??
    new Pool({
      connectionString,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 30000,
      max: process.env.NODE_ENV === "production" ? 5 : 10,
    });

  globalForPrisma.pgPool = pool;

  const adapter = new PrismaPg(pool);
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

globalForPrisma.prisma = prisma;
