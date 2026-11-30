import { PrismaClient, type Prisma } from "@prisma/client";

// Singleton do Prisma (reaproveitado entre recargas no modo dev).
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

/** Cliente aceito pelas funções de leitura: o Prisma global ou uma transação. */
export type Db = PrismaClient | Prisma.TransactionClient;
