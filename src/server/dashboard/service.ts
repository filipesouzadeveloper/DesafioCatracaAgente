import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/server/db";
import { getSeatSummary } from "@/server/seats";

/** Os seis números do painel (R12). */
export type EventDashboard = {
  /** Ingressos `confirmed` (com e sem check-in). */
  confirmed: number;
  /** Ingressos `pending`. */
  pending: number;
  /** Ingressos `confirmed` com `checked_in = true`. */
  checkedIn: number;
  /** Vagas disponíveis de `getSeatSummary` (R05; 0 em evento cancelado). */
  available: number;
  /** Soma de `price_paid_cents` (preço congelado) dos `confirmed`. */
  revenueCents: number;
  /** Ingressos `refunded`. */
  refunded: number;
};

/**
 * Calcula o painel do evento a partir da tabela `tickets` (vitrine e API juntas) e das vagas do
 * F01, numa única transação REPEATABLE READ: os seis números vêm do mesmo snapshot.
 * Lança EventNotFoundError se o evento não existir.
 */
export function getEventDashboard(eventId: string, client: PrismaClient = prisma): Promise<EventDashboard> {
  return client.$transaction(
    async (tx) => {
      const seats = await getSeatSummary(tx, eventId); // lança EventNotFoundError
      const groups = await tx.ticket.groupBy({
        by: ["status"],
        where: { eventId },
        _count: { _all: true },
        _sum: { pricePaidCents: true },
      });
      const checkedIn = await tx.ticket.count({ where: { eventId, status: "confirmed", checkedIn: true } });

      const countOf = (status: string) => groups.find((g) => g.status === status)?._count._all ?? 0;
      const confirmedGroup = groups.find((g) => g.status === "confirmed");
      return {
        confirmed: countOf("confirmed"),
        pending: countOf("pending"),
        checkedIn,
        available: seats.available,
        revenueCents: confirmedGroup?._sum.pricePaidCents ?? 0,
        refunded: countOf("refunded"),
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}
