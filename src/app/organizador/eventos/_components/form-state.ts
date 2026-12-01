import { ERROR_FIELD, EVENT_FIELDS, eventErrorMessage, type EventErrorCode } from "@/server/events/messages";
import type { EventFormError, EventFormValues } from "./EventForm";

export type SearchParams = Record<string, string | string[] | undefined>;

/** Primeiro valor de um parâmetro de query (ou ""). */
export const first = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value) ?? "";

/** Valores digitados ecoados na query depois de um erro (campos ausentes ficam vazios). */
export function echoedValues(params: SearchParams): EventFormValues {
  return Object.fromEntries(EVENT_FIELDS.map((field) => [field, first(params[field])])) as EventFormValues;
}

/** `true` se o código de ?erro= é de um campo do formulário (e, portanto, veio com o eco dos valores). */
export function isFieldError(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(ERROR_FIELD, code);
}

/** Erro de campo para o formulário, a partir de ?erro= (e de `ocupadas` no erro de lotação). */
export function formErrorFrom(code: string, ocupadas?: number): EventFormError {
  if (!isFieldError(code)) return null;
  const message = eventErrorMessage(code, { ocupadas });
  const field = ERROR_FIELD[code as EventErrorCode];
  return message && field ? { field, message } : null;
}

/** Inteiro não negativo da query (ex.: ocupadas=2), ou `null` se ausente ou inválido. */
export function parseCount(raw: string): number | null {
  return /^\d{1,9}$/.test(raw) ? Number(raw) : null;
}
