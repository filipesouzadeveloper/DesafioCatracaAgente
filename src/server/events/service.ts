import type { Event, EventStatus } from "@prisma/client";
import { prisma } from "@/server/db";
import { EventNotFoundError } from "@/server/errors";
import { withEventLock } from "@/server/event-lock";
import { newId } from "@/server/ids";
import { countOccupiedSeats } from "@/server/seats";
import { CapacityBelowOccupiedError, EventAlreadyPublishedError, EventCancelledError } from "./errors";
import { parseEventInput } from "./schemas";

/** Edição e publicação são permitidas para rascunho e publicado; nunca para cancelado. */
export function isEventEditable(status: EventStatus): boolean {
  return status !== "CANCELLED";
}

/** Cria um evento do organizador. Nasce sempre como rascunho (R02); status e dono nunca vêm do formulário. */
export async function createEvent(ownerId: string, raw: Record<string, unknown>): Promise<Event> {
  const input = parseEventInput(raw);
  return prisma.event.create({
    data: {
      id: newId("evt"),
      ownerId,
      name: input.name,
      startsAt: input.startsAt,
      venue: input.venue,
      capacity: input.capacity,
      priceCents: input.priceCents,
      status: "DRAFT",
    },
  });
}

/** Eventos do organizador (R13), por data de início e, no empate, por criação. */
export function listOwnerEvents(ownerId: string): Promise<Event[]> {
  return prisma.event.findMany({
    where: { ownerId },
    orderBy: [{ startsAt: "asc" }, { createdAt: "asc" }],
  });
}

/** Evento pelo id **e** pelo dono; `null` se não existir ou for de outro organizador (R13). */
export function getOwnedEvent(ownerId: string, eventId: string): Promise<Event | null> {
  return prisma.event.findFirst({ where: { id: eventId, ownerId } });
}

/**
 * Edita os 5 campos do evento dentro da trava do evento.
 * Ordem das checagens: dono (404) → cancelado → campos → lotação × vagas ocupadas (R03).
 * O preço novo vale só para compras posteriores: ingressos existentes não são tocados.
 */
export function updateEvent(ownerId: string, eventId: string, raw: Record<string, unknown>): Promise<Event> {
  return withEventLock(eventId, async (tx, locked) => {
    if (locked.ownerId !== ownerId) throw new EventNotFoundError(eventId);
    if (!isEventEditable(locked.status)) throw new EventCancelledError();
    const input = parseEventInput(raw);
    const occupied = await countOccupiedSeats(tx, eventId);
    if (input.capacity < occupied) throw new CapacityBelowOccupiedError(occupied);
    return tx.event.update({
      where: { id: eventId },
      data: {
        name: input.name,
        startsAt: input.startsAt,
        venue: input.venue,
        capacity: input.capacity,
        priceCents: input.priceCents,
      },
    });
  });
}

/** Publica um rascunho (R02), dentro da trava do evento. A transição é só de ida: não há volta a rascunho. */
export function publishEvent(ownerId: string, eventId: string): Promise<Event> {
  return withEventLock(eventId, async (tx, locked) => {
    if (locked.ownerId !== ownerId) throw new EventNotFoundError(eventId);
    if (!isEventEditable(locked.status)) throw new EventCancelledError();
    if (locked.status !== "DRAFT") throw new EventAlreadyPublishedError();
    return tx.event.update({
      where: { id: eventId },
      data: { status: "PUBLISHED", publishedAt: new Date() },
    });
  });
}
