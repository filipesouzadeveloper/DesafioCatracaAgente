// Apoio aos testes da F05 (API de parceiros). Só importa o apoio existente; não o altera.
import { NextRequest } from "next/server";
import { BASE } from "./events";

/** Chave dos gates (`test-key` no docker-compose.test.yml). */
export const PARTNER_KEY = process.env.PARTNER_API_KEY || "test-key";

type KeyOption = { key?: string | null };

function keyHeader(key: string | null | undefined): Record<string, string> {
  const value = key === undefined ? PARTNER_KEY : key;
  return value === null ? {} : { "X-Api-Key": value };
}

/** GET com a chave correta por padrão; `key: null` omite o cabeçalho. */
export function partnerGet(path: string, opts: KeyOption = {}): NextRequest {
  return new NextRequest(`${BASE}${path}`, { method: "GET", headers: keyHeader(opts.key) });
}

/** POST com corpo JSON (ou cru, com `raw: true`) e a chave correta por padrão. */
export function partnerPost(path: string, body: unknown, opts: KeyOption & { raw?: boolean } = {}): NextRequest {
  const text = opts.raw ? String(body) : JSON.stringify(body);
  return new NextRequest(`${BASE}${path}`, {
    method: "POST",
    body: text,
    headers: { "Content-Type": "application/json", ...keyHeader(opts.key) },
  });
}

/** Contexto de rota dinâmica no formato do Next 15. */
export function params<T extends Record<string, string>>(obj: T): { params: Promise<T> } {
  return { params: Promise.resolve(obj) };
}

/** Status, Content-Type e corpo interpretado de uma resposta. */
export async function readJson(res: Response): Promise<{ status: number; contentType: string | null; body: unknown; text: string }> {
  const text = await res.text();
  return { status: res.status, contentType: res.headers.get("content-type"), body: JSON.parse(text), text };
}

export const VALID_CARD = "4000000000000001";

/** Corpos inválidos (os mesmos do item C10 do contrato, mais alguns). */
export const INVALID_BODIES: string[] = [
  "",
  "{",
  '{"buyerEmail":"t@example.com","cardNumber":"4000000000000001"',
  "null",
  "[]",
  '"texto"',
  "42",
  "true",
  JSON.stringify({ cardNumber: VALID_CARD }),
  JSON.stringify({ buyerEmail: "t@example.com" }),
  '{"buyerEmail":"t@example.com","cardNumber":4000000000000001}',
  JSON.stringify({ buyerEmail: 42, cardNumber: VALID_CARD }),
  JSON.stringify({ buyerEmail: null, cardNumber: VALID_CARD }),
  JSON.stringify({ cardNumber: "123" }),
  JSON.stringify({ buyerEmail: "t@example.com", cardNumber: "123" }),
  JSON.stringify({ buyerEmail: "t@example.com", cardNumber: "400000000000001" }),
  JSON.stringify({ buyerEmail: "t@example.com", cardNumber: "40000000000000011" }),
  JSON.stringify({ buyerEmail: "t@example.com", cardNumber: "4000 0000 0000 0001" }),
  JSON.stringify({ buyerEmail: "t@example.com", cardNumber: "4000-0000-0000-0001" }),
  JSON.stringify({ buyerEmail: "t@example.com", cardNumber: "400000000000000A" }),
  JSON.stringify({ buyerEmail: "nao-e-email", cardNumber: VALID_CARD }),
  JSON.stringify({ buyerEmail: "", cardNumber: VALID_CARD }),
  JSON.stringify({ buyerEmail: "   ", cardNumber: VALID_CARD }),
  JSON.stringify({ buyerEmail: `${"a".repeat(243)}@example.com`, cardNumber: VALID_CARD }), // 255 caracteres
];
