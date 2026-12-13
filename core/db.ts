import { PrismaClient } from "@prisma/client";

// Single shared Prisma client instance. Reused across API, workers, and
// scripts to avoid exhausting Postgres connections.
declare global {
  // eslint-disable-next-line no-var
  var __vikeyPrisma: PrismaClient | undefined;
}

export const prisma = global.__vikeyPrisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  global.__vikeyPrisma = prisma;
}
