import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { __dojsPrisma?: PrismaClient };

export const prisma =
  globalForPrisma.__dojsPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__dojsPrisma = prisma;
}

export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}
