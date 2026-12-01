import type { TicketStatus } from "@prisma/client";
import { toIsoWithOffset } from "@/lib/time";
import { prisma, type Db } from "@/server/db";
import { getTicket, purchaseTicket } from "@/server/purchase";
import { computeAvailableSeats, countOccupiedSeats } from "@/server/seats";
import type { PartnerPurchaseBody } from "./schemas";

/** Evento à venda na API (chaves nesta ordem, contrato fixo). */
export type PartnerEvent = {
  id: string;
  name: string;
  startsAt: string;
  priceCents: number;
  availableSeats: number;
};

/** Resposta da compra (202). */
export type PartnerPurchase = {
  ticketId: string;
  code: string;
  status: "pending";
};

/** Ingresso consultado (200). */
export type PartnerTicket = {
  ticketId: string;
  code: string;
  eventId: string;
  status: TicketStatus;
  checkedIn: boolean;
};

/**
 * Eventos à venda: publicados (o que exclui rascunhos e cancelados, R02), com as vagas de R05
 * calculadas por seats.ts. Só leitura, não decide nada: não usa a trava do evento.
 */
export async function listEventsForSale(db: Db = prisma): Promise<PartnerEvent[]> {
  const events = await db.event.findMany({
    where: { status: "PUBLISHED" },
    select: { id: true, name: true, startsAt: true, priceCents: true, capacity: true, status: true },
    orderBy: [{ startsAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  return Promise.all(
    events.map(async (event) => {
      const occupied = await countOccupiedSeats(db, event.id);
      return {
        id: event.id,
        name: event.name,
        startsAt: toIsoWithOffset(event.startsAt),
        priceCents: event.priceCents,
        availableSeats: computeAvailableSeats({ capacity: event.capacity, occupied, eventStatus: event.status }),
      };
    }),
  );
}

/**
 * Compra pelo canal de parceiro, sempre pelo serviço do F03 (que trava o evento e conta as vagas).
 * Os erros do serviço sobem para a rota, que os traduz com mapPurchaseError.
 */
export async function purchaseAsPartner(eventId: string, body: PartnerPurchaseBody): Promise<PartnerPurchase> {
  const ticket = await purchaseTicket({
    eventId,
    buyerEmail: body.buyerEmail,
    cardNumber: body.cardNumber,
    channel: "partner",
  });
  return { ticketId: ticket.id, code: ticket.code, status: ticket.status };
}

/** Ingresso de qualquer canal, com o status atual do banco; `null` se não existir. */
export async function getPartnerTicket(ticketId: string, db: Db = prisma): Promise<PartnerTicket | null> {
  const ticket = await getTicket(db, ticketId);
  if (!ticket) return null;
  return {
    ticketId: ticket.id,
    code: ticket.code,
    eventId: ticket.eventId,
    status: ticket.status,
    checkedIn: ticket.checkedIn,
  };
}
