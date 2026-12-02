import { DomainError } from "@/server/errors";
import { CANCELLATION_MESSAGES } from "./messages";

/** Cancelamento de evento em rascunho (só eventos publicados podem ser cancelados). */
export class EventNotPublishedError extends DomainError {
  constructor() {
    super("rascunho", CANCELLATION_MESSAGES.rascunho);
  }
}

/** Cancelamento de evento que já está cancelado (sem nenhuma escrita). */
export class EventAlreadyCancelledError extends DomainError {
  constructor() {
    super("ja_cancelado", CANCELLATION_MESSAGES.ja_cancelado);
  }
}
