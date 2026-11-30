import type { EventStatus, Prisma } from "@prisma/client";
import { prisma } from "./db";
import { EventNotFoundError } from "./errors";

export type LockedEvent = {
  id: string;
  ownerId: string;
  status: EventStatus;
  capacity: number;
  priceCents: number;
};

type LockedEventRow = {
  id: string;
  owner_id: string;
  status: EventStatus;
  capacity: number;
  price_cents: number;
};

export type EventLockOptions = { timeout?: number; maxWait?: number };

/**
 * Executa `fn` numa transação com a linha do evento travada (SELECT … FOR UPDATE).
 * Toda operação que muda vagas (compra, edição de lotação, cancelamento) PRECISA passar por aqui
 * e calcular as vagas com countOccupiedSeats(tx, …) dentro da mesma transação.
 * Lança EventNotFoundError se o evento não existir; qualquer erro em `fn` desfaz a transação.
 */
export function withEventLock<T>(
  eventId: string,
  fn: (tx: Prisma.TransactionClient, event: LockedEvent) => Promise<T>,
  options: EventLockOptions = {},
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<LockedEventRow[]>`
        SELECT id, owner_id, status::text AS status, capacity, price_cents
        FROM events
        WHERE id = ${eventId}
        FOR UPDATE`;
      const row = rows[0];
      if (!row) throw new EventNotFoundError(eventId);
      return fn(tx, {
        id: row.id,
        ownerId: row.owner_id,
        status: row.status,
        capacity: row.capacity,
        priceCents: row.price_cents,
      });
    },
    { timeout: options.timeout ?? 15_000, maxWait: options.maxWait ?? 15_000 },
  );
}
