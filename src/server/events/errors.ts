import { DomainError } from "@/server/errors";
import { EVENT_ERROR_MESSAGES } from "./messages";

/** Edição ou publicação de evento cancelado (regra consumida por F07). */
export class EventCancelledError extends DomainError {
  constructor() {
    super("cancelado", EVENT_ERROR_MESSAGES.cancelado);
  }
}

/** R03: a nova lotação é menor que as vagas ocupadas no momento (lidas dentro da trava). */
export class CapacityBelowOccupiedError extends DomainError {
  constructor(public readonly occupied: number) {
    super("lotacao_ocupadas", `A lotação não pode ser menor que as vagas ocupadas (${occupied})`);
  }
}

/** Publicação de um evento que já está publicado. */
export class EventAlreadyPublishedError extends DomainError {
  constructor() {
    super("ja_publicado", EVENT_ERROR_MESSAGES.ja_publicado);
  }
}
