import { DomainError } from "@/server/errors";

/** Códigos estáveis da compra, consumidos por F04 (vitrine) e F05 (API de parceiros). */
export type PurchaseErrorCode = "invalid_card" | "event_not_available" | "sold_out";

/** Base dos erros esperados da compra; `code` é sempre um dos códigos estáveis. */
export class PurchaseError extends DomainError {
  declare readonly code: PurchaseErrorCode;

  constructor(code: PurchaseErrorCode, message: string) {
    super(code, message);
  }
}

export class InvalidCardError extends PurchaseError {
  constructor() {
    super("invalid_card", "O número do cartão deve ter 16 dígitos");
  }
}

export class EventNotAvailableError extends PurchaseError {
  constructor() {
    super("event_not_available", "Evento indisponível");
  }
}

export class SoldOutError extends PurchaseError {
  constructor() {
    super("sold_out", "Ingressos esgotados");
  }
}

export function isPurchaseError(err: unknown): err is PurchaseError {
  return err instanceof PurchaseError;
}

/**
 * Interno: as tentativas de gerar um código único se esgotaram (R09).
 * Não faz parte dos códigos estáveis; os consumidores tratam como erro inesperado.
 */
export class TicketCodeGenerationError extends DomainError {
  constructor(attempts: number) {
    super("ticket_code_exhausted", `Não foi possível gerar um código único após ${attempts} tentativas`);
  }
}
