// Apoio aos testes do F02 (eventos do organizador). Não altera o apoio compartilhado (tests/helpers/db.ts).
import { NextRequest } from "next/server";
import { toLocalInputValue } from "@/lib/time";
import { createSession, SESSION_COOKIE } from "@/server/auth/session";

// Simula o host que o Next enxerga com `next start -H 0.0.0.0`.
export const BASE = "http://0.0.0.0:3000";

export const DAY_MS = 24 * 60 * 60 * 1000;

function cookieHeader(token?: string): Record<string, string> {
  return token ? { cookie: `${SESSION_COOKIE}=${token}` } : {};
}

/** POST de formulário urlencoded, opcionalmente com o cookie de sessão. */
export function formRequest(path: string, fields: Record<string, string> = {}, token?: string): NextRequest {
  return new NextRequest(`${BASE}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
    headers: { "content-type": "application/x-www-form-urlencoded", ...cookieHeader(token) },
  });
}

/** GET simples, opcionalmente com o cookie de sessão. */
export function getRequest(path: string, token?: string): NextRequest {
  return new NextRequest(`${BASE}${path}`, { method: "GET", headers: cookieHeader(token) });
}

/** Cria uma sessão para o usuário e devolve o token do cookie. */
export async function sessionFor(user: { id: string }): Promise<string> {
  const { token } = await createSession(user.id);
  return token;
}

/** Valor de `datetime-local` (−03:00) deslocado de agora, ex.: localInput(-DAY_MS) = ontem. */
export function localInput(offsetMs: number): string {
  return toLocalInputValue(new Date(Date.now() + offsetMs));
}

/** Os 5 campos de um formulário de evento válido, com sobrescritas. */
export function validEventFields(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    name: "Show de Teste",
    startsAt: localInput(30 * DAY_MS),
    venue: "Bar do Teste",
    capacity: "2",
    price: "100,00",
    ...overrides,
  };
}

/** Sinal explícito para sincronizar testes concorrentes: `promise` resolve quando `resolve()` é chamado. */
export function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
