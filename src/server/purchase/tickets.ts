import type { Prisma, TicketChannel, TicketStatus } from "@prisma/client";
import type { Db } from "@/server/db";

/** Visão de um ingresso para as features consumidoras (F04–F07). */
export type TicketView = {
  id: string;
  code: string;
  eventId: string;
  status: TicketStatus;
  checkedIn: boolean;
  pricePaidCents: number;
  channel: TicketChannel;
  buyerEmail: string;
  userId: string | null;
  createdAt: Date;
};

export type UserTicketView = TicketView & {
  event: { id: string; name: string; startsAt: Date; venue: string };
};

const TICKET_SELECT = {
  id: true,
  code: true,
  eventId: true,
  status: true,
  checkedIn: true,
  pricePaidCents: true,
  channel: true,
  buyerEmail: true,
  userId: true,
  createdAt: true,
} satisfies Prisma.TicketSelect;

/** Ingresso por id, ou `null` se não existir. */
export function getTicket(db: Db, ticketId: string): Promise<TicketView | null> {
  return db.ticket.findUnique({ where: { id: ticketId }, select: TICKET_SELECT });
}

/** Ingressos de um evento, do mais antigo para o mais recente. */
export function listEventTickets(db: Db, eventId: string): Promise<TicketView[]> {
  return db.ticket.findMany({
    where: { eventId },
    select: TICKET_SELECT,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}

/** Ingressos de um participante, do mais recente para o mais antigo, com os dados do evento. */
export function listUserTickets(db: Db, userId: string): Promise<UserTicketView[]> {
  return db.ticket.findMany({
    where: { userId },
    select: {
      ...TICKET_SELECT,
      event: { select: { id: true, name: true, startsAt: true, venue: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}
