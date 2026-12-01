import { prisma, type Db } from "@/server/db";
import { EventNotFoundError } from "@/server/errors";
import { MAX_CODE_INPUT, normalizeTicketCode, type CheckinResult } from "./messages";

export type CheckinInput = {
  /** Organizador da sessão. */
  ownerId: string;
  /** Evento da página de gestão. */
  eventId: string;
  /** Texto digitado (normalizado aqui). */
  code: unknown;
};

/**
 * Classifica o ingresso pela lista de R10, na ordem. Devolve `null` quando nenhuma condição vale
 * (caso 5: a entrada pode ser liberada). Lê o evento e o ingresso a cada chamada.
 */
async function classify(
  db: Db,
  ownerId: string,
  eventId: string,
  code: string,
): Promise<{ result: CheckinResult } | { result: null; ticketId: string }> {
  const event = await db.event.findFirst({ where: { id: eventId, ownerId }, select: { status: true } });
  if (!event) throw new EventNotFoundError(eventId);
  if (code.length > MAX_CODE_INPUT) return { result: "invalido" }; // nenhum código válido passa de 8

  const ticket = await db.ticket.findFirst({
    where: { code, eventId },
    select: { id: true, status: true, checkedIn: true },
  });
  if (!ticket) return { result: "invalido" }; // caso 1
  if (event.status === "CANCELLED") return { result: "evento_cancelado" }; // caso 2
  if (ticket.status !== "confirmed") return { result: "nao_confirmado" }; // caso 3
  if (ticket.checkedIn) return { result: "utilizado" }; // caso 4
  return { result: null, ticketId: ticket.id }; // caso 5
}

/**
 * Check-in (R10). Aplica as condições na ordem e, só no caso 5, marca o ingresso com um único
 * UPDATE condicional (`checked_in = false AND status = 'confirmed'`): duas validações simultâneas
 * liberam a entrada uma única vez. Não usa withEventLock (não ocupa nem libera vagas).
 * Lança EventNotFoundError se o evento não existir ou for de outro organizador, sem escrever nada.
 */
export async function checkInTicket(input: CheckinInput, db: Db = prisma): Promise<CheckinResult> {
  const code = normalizeTicketCode(input.code);
  if (code === "") return "vazio";

  const first = await classify(db, input.ownerId, input.eventId, code);
  if (first.result !== null) return first.result;

  const now = new Date();
  const marked = await db.ticket.updateMany({
    where: { id: first.ticketId, checkedIn: false, status: "confirmed" },
    data: { checkedIn: true, checkedInAt: now },
  });
  if (marked.count === 1) return "liberada";

  // Outra transação mudou o ingresso entre a leitura e a escrita: reclassifica com nova leitura.
  // As transições possíveis são monotônicas (check-in feito; confirmed → refunded no cancelamento),
  // então a segunda leitura cai em 2, 3 ou 4. Um caso 5 aqui seria impossível: responde utilizado.
  const second = await classify(db, input.ownerId, input.eventId, code);
  return second.result ?? "utilizado";
}
