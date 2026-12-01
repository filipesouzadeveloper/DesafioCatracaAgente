import type { TicketStatus } from "@prisma/client";

/** Rótulos em português dos status de ingresso exibidos em "Meus ingressos". */
export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  pending: "pendente",
  confirmed: "confirmado",
  declined: "recusado",
  cancelled: "cancelado",
  refunded: "estornado",
};

export const SOLD_OUT_TEXT = "Ingressos esgotados";
export const ORGANIZER_NOTICE = "Compras disponíveis apenas para participantes";
export const EVENT_UNAVAILABLE_TEXT = "Evento indisponível";
export const PURCHASE_SUCCESS_MESSAGE = "Compra registrada! Aguardando confirmação do pagamento.";
export const INVALID_CARD_MESSAGE = "O número do cartão deve ter 16 dígitos";
export const PURCHASE_FAILURE_MESSAGE = "Não foi possível registrar a compra. Tente novamente.";

/** Códigos de `?erro=` da página do evento. */
export type StorefrontErrorCode =
  | "invalid_card"
  | "sold_out"
  | "event_not_available"
  | "apenas_participantes"
  | "falha_compra";

/** Mensagem de cada código de `?erro=` (premissa 9 da spec). */
export const STOREFRONT_ERROR_MESSAGES: Record<StorefrontErrorCode, string> = {
  invalid_card: INVALID_CARD_MESSAGE,
  sold_out: SOLD_OUT_TEXT,
  event_not_available: EVENT_UNAVAILABLE_TEXT,
  apenas_participantes: ORGANIZER_NOTICE,
  falha_compra: PURCHASE_FAILURE_MESSAGE,
};

/** Mensagem de um código de `?erro=`, ou `null` se o código for desconhecido. */
export function storefrontErrorMessage(code: string | null | undefined): string | null {
  if (!code || !Object.hasOwn(STOREFRONT_ERROR_MESSAGES, code)) return null;
  return STOREFRONT_ERROR_MESSAGES[code as StorefrontErrorCode];
}
