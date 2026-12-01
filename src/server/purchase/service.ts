import type { TicketChannel } from "@prisma/client";
import { normalizeEmail } from "@/server/auth/schemas";
import { EventNotFoundError, ValidationError } from "@/server/errors";
import { withEventLock } from "@/server/event-lock";
import { newId } from "@/server/ids";
import { computeAvailableSeats, countOccupiedSeats } from "@/server/seats";
import { getGatewayDelayScale } from "@/server/gateway/config";
import { decideGateway } from "@/server/gateway/simulator";
import { assertValidCard } from "./card";
import { MAX_CODE_ATTEMPTS, generateTicketCode } from "./code";
import { EventNotAvailableError, SoldOutError, TicketCodeGenerationError } from "./errors";

const CHANNELS: readonly TicketChannel[] = ["web", "partner"];
const MAX_EMAIL_LENGTH = 254;

export type PurchaseInput = {
  eventId: string;
  /** Normalizado (trim + minúsculas). O formato é validado pelo chamador (F04/F05). */
  buyerEmail: string;
  /** Exatamente 16 dígitos; só o final decide o gateway e o número nunca é persistido. */
  cardNumber: string;
  channel: TicketChannel;
  userId?: string | null;
};

export type PurchasedTicket = {
  id: string;
  code: string;
  status: "pending";
  eventId: string;
  pricePaidCents: number;
  channel: TicketChannel;
  buyerEmail: string;
  userId: string | null;
  createdAt: Date;
};

/** Dependências injetáveis só nos testes; os padrões são os reais. */
export type PurchaseDeps = {
  now?: () => Date;
  random?: () => number;
  generateCode?: () => string;
  delayScale?: number;
};

/**
 * Compra um ingresso (R03, R05, R06, R07, R09).
 *
 * Valida o cartão antes de qualquer acesso ao banco; depois, dentro de `withEventLock`, confere o
 * status do evento, calcula as vagas com `countOccupiedSeats`/`computeAvailableSeats` (F01) e grava
 * o ingresso `pending` com o preço congelado e o resultado previsto do gateway.
 *
 * Lança `InvalidCardError`, `EventNotAvailableError` ou `SoldOutError` (códigos estáveis);
 * qualquer outro erro é inesperado para o consumidor.
 */
export async function purchaseTicket(input: PurchaseInput, deps: PurchaseDeps = {}): Promise<PurchasedTicket> {
  assertValidCard(input.cardNumber);

  const buyerEmail = typeof input.buyerEmail === "string" ? normalizeEmail(input.buyerEmail) : "";
  if (buyerEmail === "" || buyerEmail.length > MAX_EMAIL_LENGTH) {
    throw new ValidationError({ buyerEmail: "Informe um e-mail válido" }, "invalid_buyer_email");
  }
  if (!CHANNELS.includes(input.channel)) {
    throw new ValidationError({ channel: "Canal inválido" }, "invalid_channel");
  }

  const now = deps.now ?? (() => new Date());
  const generateCode = deps.generateCode ?? generateTicketCode;
  const gateway = decideGateway(input.cardNumber, {
    scale: deps.delayScale ?? getGatewayDelayScale(),
    random: deps.random,
  });
  const userId = input.userId ?? null;

  try {
    return await withEventLock(input.eventId, async (tx, event) => {
      if (event.status !== "PUBLISHED") throw new EventNotAvailableError();

      const occupied = await countOccupiedSeats(tx, event.id);
      const available = computeAvailableSeats({ capacity: event.capacity, occupied, eventStatus: event.status });
      if (available <= 0) throw new SoldOutError();

      // Calculado dentro da trava: a espera pela trava não consome o atraso do gateway.
      const gatewayRespondAt = new Date(now().getTime() + gateway.delayMs);

      for (let attempt = 1; attempt <= MAX_CODE_ATTEMPTS; attempt++) {
        const id = newId("tkt");
        // ON CONFLICT DO NOTHING: uma colisão não aborta a transação, permitindo nova tentativa (R09).
        const { count } = await tx.ticket.createMany({
          data: [
            {
              id,
              eventId: event.id,
              code: generateCode(),
              status: "pending",
              pricePaidCents: event.priceCents,
              channel: input.channel,
              buyerEmail,
              userId,
              gatewayOutcome: gateway.outcome,
              gatewayRespondAt,
            },
          ],
          skipDuplicates: true,
        });
        if (count === 1) {
          const row = await tx.ticket.findUniqueOrThrow({ where: { id } });
          return {
            id: row.id,
            code: row.code,
            status: "pending",
            eventId: row.eventId,
            pricePaidCents: row.pricePaidCents,
            channel: row.channel,
            buyerEmail: row.buyerEmail,
            userId: row.userId,
            createdAt: row.createdAt,
          };
        }
      }
      throw new TicketCodeGenerationError(MAX_CODE_ATTEMPTS);
    });
  } catch (err) {
    if (err instanceof EventNotFoundError) throw new EventNotAvailableError();
    throw err;
  }
}
