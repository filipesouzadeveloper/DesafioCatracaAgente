import { Prisma } from "@prisma/client";
import { withEventLock } from "@/server/event-lock";
import { EventNotFoundError } from "@/server/errors";
import { EventAlreadyCancelledError, EventNotPublishedError } from "./errors";

/** Tentativas da transação inteira (só repete em deadlock ou falha de serialização). */
export const MAX_CANCEL_ATTEMPTS = 3;

export type CancelEventResult = { refunded: number; cancelled: number };

/** SQLSTATE de deadlock (40P01) e de falha de serialização (40001). */
const RETRYABLE_SQLSTATES = ["40P01", "40001"];

/**
 * Deadlock ou falha de serialização: Prisma `P2034` (conflito de escrita/deadlock), ou erro de SQL cru
 * (`P2010`/desconhecido) cujo SQLSTATE é 40P01/40001. Qualquer outro erro não é repetível.
 */
export function isRetryableTransactionError(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2034") return true;
    const meta = err.meta as { code?: unknown } | undefined;
    if (typeof meta?.code === "string" && RETRYABLE_SQLSTATES.includes(meta.code)) return true;
    return RETRYABLE_SQLSTATES.some((code) => err.message.includes(`code: "${code}"`));
  }
  if (err instanceof Prisma.PrismaClientUnknownRequestError) {
    return RETRYABLE_SQLSTATES.some((code) => err.message.includes(`code: "${code}"`));
  }
  return false;
}

/** Uma tentativa: tudo numa transação com a linha do evento travada. */
function cancelOnce(ownerId: string, eventId: string): Promise<CancelEventResult> {
  return withEventLock(eventId, async (tx, event) => {
    if (event.ownerId !== ownerId) throw new EventNotFoundError(eventId);
    if (event.status === "CANCELLED") throw new EventAlreadyCancelledError();
    if (event.status !== "PUBLISHED") throw new EventNotPublishedError();

    // UM ÚNICO comando para os ingressos (nunca dois): se o worker estiver com a linha travada, o
    // Postgres espera o commit dele, relê a versão nova, reavalia o WHERE e recalcula o CASE
    // (confirmed → refunded). Se o cancelamento travar primeiro, o UPDATE do worker deixa de casar
    // com status = 'pending' depois do commit (R11).
    const rows = await tx.$queryRaw<{ status: "refunded" | "cancelled" }[]>`
      UPDATE tickets
         SET status = CASE status WHEN 'confirmed' THEN 'refunded'::ticket_status
                                  ELSE 'cancelled'::ticket_status END,
             updated_at = now()
       WHERE event_id = ${eventId} AND status IN ('pending', 'confirmed')
      RETURNING status::text AS status`;

    await tx.event.update({
      where: { id: eventId },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });

    let refunded = 0;
    let cancelled = 0;
    for (const row of rows) {
      if (row.status === "refunded") refunded++;
      else cancelled++;
    }
    return { refunded, cancelled };
  });
}

/**
 * Cancela um evento publicado do organizador (R11), de forma síncrona e irreversível.
 *
 * Dentro de `withEventLock`: evento de outro dono ou inexistente → `EventNotFoundError`; já cancelado →
 * `EventAlreadyCancelledError`; rascunho → `EventNotPublishedError` (sem escrita). Publicado: um único
 * `UPDATE` muda `confirmed` → `refunded` e `pending` → `cancelled`, e o evento vira `CANCELLED` com
 * `cancelled_at`, tudo na mesma transação. Repete a transação inteira até `MAX_CANCEL_ATTEMPTS` vezes
 * apenas em deadlock/serialização.
 */
export async function cancelEvent(ownerId: string, eventId: string): Promise<CancelEventResult> {
  for (let attempt = 1; ; attempt++) {
    try {
      const result = await cancelOnce(ownerId, eventId);
      console.info(
        `[cancelamento] evento ${eventId} cancelado: ${result.refunded} estornados, ${result.cancelled} cancelados`,
      );
      return result;
    } catch (err) {
      if (attempt >= MAX_CANCEL_ATTEMPTS || !isRetryableTransactionError(err)) throw err;
    }
  }
}
