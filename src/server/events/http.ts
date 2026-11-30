import { NextResponse } from "next/server";
import { ValidationError } from "@/server/errors";
import { redirect303, withQuery } from "@/server/http";
import { CapacityBelowOccupiedError, EventAlreadyPublishedError, EventCancelledError } from "./errors";
import { EVENT_FIELDS } from "./messages";

export const EVENT_NOT_FOUND_MESSAGE = "Evento não encontrado";
const ECHO_MAX = 200;

/** 404 das rotas para evento inexistente ou de outro organizador, sem nenhum dado do evento. */
export function eventNotFoundResponse(): NextResponse {
  return new NextResponse(EVENT_NOT_FOUND_MESSAGE, {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

/** Valores digitados nos 5 campos, truncados, para ecoar na query string após um erro. */
export function eventFormEcho(form: Record<string, string>): Record<string, string> {
  const echo: Record<string, string> = {};
  for (const field of EVENT_FIELDS) {
    const value = form[field];
    if (value) echo[field] = value.slice(0, ECHO_MAX);
  }
  return echo;
}

/**
 * Traduz um erro de domínio da feature num 303 para `path` com `?erro=<código>` (padrão PRG).
 * Erros de campo e de lotação levam o eco dos valores; cancelado e já publicado não.
 * Qualquer outro erro é relançado (vira 500 ou é tratado por quem chamou).
 */
export function eventErrorRedirect(path: string, error: unknown, form: Record<string, string> = {}): NextResponse {
  if (error instanceof CapacityBelowOccupiedError) {
    return redirect303(
      withQuery(path, { erro: error.code, ocupadas: String(error.occupied), ...eventFormEcho(form) }),
    );
  }
  if (error instanceof ValidationError) {
    return redirect303(withQuery(path, { erro: error.code, ...eventFormEcho(form) }));
  }
  if (error instanceof EventCancelledError || error instanceof EventAlreadyPublishedError) {
    return redirect303(withQuery(path, { erro: error.code }));
  }
  throw error;
}
