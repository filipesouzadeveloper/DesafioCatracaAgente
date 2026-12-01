import type { EventStatus, UserRole } from "@prisma/client";
import type { Db } from "@/server/db";
import { computeAvailableSeats, countOccupiedSeats } from "@/server/seats";

/** Evento exibido na vitrine, com as vagas disponíveis no momento da leitura. */
export type StorefrontEvent = {
  id: string;
  name: string;
  startsAt: Date;
  venue: string;
  priceCents: number;
  capacity: number;
  availableSeats: number;
};

const EVENT_SELECT = {
  id: true,
  name: true,
  startsAt: true,
  venue: true,
  priceCents: true,
  capacity: true,
  status: true,
} as const;

type EventRow = {
  id: string;
  name: string;
  startsAt: Date;
  venue: string;
  priceCents: number;
  capacity: number;
  status: EventStatus;
};

/** Vagas só para exibição (fora da trava); a decisão de venda é do `purchaseTicket` (F03). */
async function withAvailableSeats(db: Db, event: EventRow): Promise<StorefrontEvent> {
  const occupied = await countOccupiedSeats(db, event.id);
  const { status, ...data } = event;
  return {
    ...data,
    availableSeats: computeAvailableSeats({ capacity: event.capacity, occupied, eventStatus: status }),
  };
}

/** Eventos à venda: só `PUBLISHED`, por data de início (empate por criação e id). */
export async function listStorefrontEvents(db: Db): Promise<StorefrontEvent[]> {
  const events = await db.event.findMany({
    where: { status: "PUBLISHED" },
    select: EVENT_SELECT,
    orderBy: [{ startsAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  const result: StorefrontEvent[] = [];
  for (const event of events) result.push(await withAvailableSeats(db, event));
  return result;
}

/** Evento da vitrine, ou `null` se não existir ou não estiver publicado. */
export async function getStorefrontEvent(db: Db, id: string): Promise<StorefrontEvent | null> {
  const event = await db.event.findFirst({ where: { id, status: "PUBLISHED" }, select: EVENT_SELECT });
  return event ? withAvailableSeats(db, event) : null;
}

export type PurchaseMode = "sold_out" | "organizer" | "form";

/** Seção de compra da página do evento: esgotado vence tudo; depois, aviso para organizador; senão, formulário. */
export function purchaseModeFor(input: { availableSeats: number; role: UserRole | null }): PurchaseMode {
  if (input.availableSeats <= 0) return "sold_out";
  if (input.role === "ORGANIZER") return "organizer";
  return "form";
}
