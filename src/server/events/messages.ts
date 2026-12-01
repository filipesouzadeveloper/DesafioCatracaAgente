import type { EventStatus } from "@prisma/client";

/** Campos do formulário de evento, na ordem em que aparecem na tela. */
export const EVENT_FIELDS = ["name", "startsAt", "venue", "capacity", "price"] as const;
export type EventField = (typeof EVENT_FIELDS)[number];

/** Códigos de erro da feature (usados em ?erro=) e suas mensagens. */
export const EVENT_ERROR_MESSAGES = {
  nome: "Informe o nome do evento (até 120 caracteres)",
  data: "Informe a data e a hora de início",
  data_passada: "A data de início precisa estar no futuro",
  local: "Informe o local do evento (até 200 caracteres)",
  lotacao: "A lotação deve ser um número inteiro maior ou igual a 1",
  lotacao_maxima: "A lotação deve ser no máximo 100.000",
  lotacao_ocupadas: "A lotação não pode ser menor que as vagas ocupadas (N)",
  preco: "Informe um preço maior que zero (ex.: 150,00)",
  preco_maximo: "O preço deve ser no máximo R$ 100.000,00",
  cancelado: "Evento cancelado não pode ser editado",
  ja_publicado: "Este evento já está publicado",
} as const;

export type EventErrorCode = keyof typeof EVENT_ERROR_MESSAGES;

/** Campo do formulário junto ao qual cada erro aparece; os ausentes vão para a faixa geral. */
export const ERROR_FIELD: Partial<Record<EventErrorCode, EventField>> = {
  nome: "name",
  data: "startsAt",
  data_passada: "startsAt",
  local: "venue",
  lotacao: "capacity",
  lotacao_maxima: "capacity",
  lotacao_ocupadas: "capacity",
  preco: "price",
  preco_maximo: "price",
};

export const EVENT_SUCCESS_MESSAGES = {
  criado: "Evento criado como rascunho",
  atualizado: "Evento atualizado",
  publicado: "Evento publicado",
} as const;

export type EventSuccessCode = keyof typeof EVENT_SUCCESS_MESSAGES;

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  DRAFT: "Rascunho",
  PUBLISHED: "Publicado",
  CANCELLED: "Cancelado",
};

function isErrorCode(code: string): code is EventErrorCode {
  return Object.prototype.hasOwnProperty.call(EVENT_ERROR_MESSAGES, code);
}

/** Mensagem de um código de erro; `null` para código desconhecido. */
export function eventErrorMessage(code: string | null | undefined, opts: { ocupadas?: number } = {}): string | null {
  if (!code || !isErrorCode(code)) return null;
  if (code === "lotacao_ocupadas") {
    return `A lotação não pode ser menor que as vagas ocupadas (${opts.ocupadas ?? 0})`;
  }
  return EVENT_ERROR_MESSAGES[code];
}

/** Mensagem de sucesso de um código; `null` para código desconhecido. */
export function eventSuccessMessage(code: string | null | undefined): string | null {
  if (!code || !Object.prototype.hasOwnProperty.call(EVENT_SUCCESS_MESSAGES, code)) return null;
  return EVENT_SUCCESS_MESSAGES[code as EventSuccessCode];
}
