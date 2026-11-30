import type { EventStatus, TicketStatus } from "@prisma/client";
import type { Db } from "./db";
import { EventNotFoundError } from "./errors";

/** R05: ingressos que ocupam vaga. */
export const OCCUPYING_STATUSES: TicketStatus[] = ["pending", "confirmed"];

/** R05: vagas disponíveis = lotação − ocupadas (nunca negativo); zero em evento cancelado. */
export function computeAvailableSeats(input: {
  capacity: number;
  occupied: number;
  eventStatus: EventStatus;
}): number {
  if (input.eventStatus === "CANCELLED") return 0;
  return Math.max(0, input.capacity - input.occupied);
}

/** Conta as vagas ocupadas (pendentes + confirmados) de um evento. */
export function countOccupiedSeats(db: Db, eventId: string): Promise<number> {
  return db.ticket.count({ where: { eventId, status: { in: OCCUPYING_STATUSES } } });
}

export type SeatSummary = { capacity: number; occupied: number; available: number };

/** Lotação, vagas ocupadas e disponíveis de um evento. Use dentro de withEventLock quando for decidir algo. */
export async function getSeatSummary(db: Db, eventId: string): Promise<SeatSummary> {
  const event = await db.event.findUnique({
    where: { id: eventId },
    select: { capacity: true, status: true },
  });
  if (!event) throw new EventNotFoundError(eventId);
  const occupied = await countOccupiedSeats(db, eventId);
  return {
    capacity: event.capacity,
    occupied,
    available: computeAvailableSeats({ capacity: event.capacity, occupied, eventStatus: event.status }),
  };
}
