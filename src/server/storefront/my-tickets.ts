import type { TicketStatus } from "@prisma/client";
import type { Db } from "@/server/db";
import { listUserTickets } from "@/server/purchase";
import { TICKET_STATUS_LABELS } from "./messages";

export type MyTicketRow = {
  id: string;
  code: string;
  status: TicketStatus;
  statusLabel: string;
  createdAt: Date;
  event: { id: string; name: string; startsAt: Date; venue: string };
};

/** Ingressos do participante, do mais recente para o mais antigo (ordem do F03), com o rótulo do status. */
export async function listMyTickets(db: Db, userId: string): Promise<MyTicketRow[]> {
  const tickets = await listUserTickets(db, userId);
  return tickets.map((t) => ({
    id: t.id,
    code: t.code,
    status: t.status,
    statusLabel: TICKET_STATUS_LABELS[t.status],
    createdAt: t.createdAt,
    event: t.event,
  }));
}
