/**
 * Prisma client singleton (Phase 7a) — lazily constructed.
 *
 * Nothing is instantiated at import time: the client is created on
 * first actual use, so importing the store factory in memory mode
 * (no DATABASE_URL) never touches Prisma. One client per process,
 * cached on globalThis so Next.js dev hot reloads do not leak a new
 * connection pool per reload.
 */
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { qestinoPrisma?: PrismaClient };

export function getPrismaClient(): PrismaClient {
  if (!globalForPrisma.qestinoPrisma) {
    globalForPrisma.qestinoPrisma = new PrismaClient();
  }
  return globalForPrisma.qestinoPrisma;
}
