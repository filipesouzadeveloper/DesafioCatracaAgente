import { z } from "zod";
import { parseLocalDateTime } from "@/lib/time";
import { ValidationError } from "@/server/errors";
import { ERROR_FIELD, EVENT_ERROR_MESSAGES as M, EVENT_FIELDS, type EventErrorCode, type EventField } from "./messages";

export const NAME_MAX = 120;
export const VENUE_MAX = 200;
export const CAPACITY_MAX = 100_000;
export const PRICE_MAX_CENTS = 10_000_000; // R$ 100.000,00

export type EventInput = {
  name: string;
  startsAt: Date;
  venue: string;
  capacity: number;
  priceCents: number;
};

type Check<T> = { ok: true; value: T } | { ok: false; code: EventErrorCode };

const ok = <T>(value: T): Check<T> => ({ ok: true, value });
const fail = <T>(code: EventErrorCode): Check<T> => ({ ok: false, code });

function fieldError(code: EventErrorCode): ValidationError {
  const field = ERROR_FIELD[code] ?? "form";
  return new ValidationError({ [field]: M[code] }, code);
}

function unwrap<T>(check: Check<T>): T {
  if (!check.ok) throw fieldError(check.code);
  return check.value;
}

// Preço em reais: só inteiro ou vírgula decimal com até 2 casas ("150", "150,00", "150,5").
const PRICE_RE = /^(\d{1,9})(?:,(\d{1,2}))?$/;

function checkPrice(raw: string): Check<number> {
  const match = PRICE_RE.exec(raw.trim());
  if (!match) return fail("preco");
  const [, reais, decimals = ""] = match;
  const cents = Number(reais) * 100 + Number(decimals.padEnd(2, "0"));
  if (cents <= 0) return fail("preco");
  if (cents > PRICE_MAX_CENTS) return fail("preco_maximo");
  return ok(cents);
}

function checkCapacity(raw: string): Check<number> {
  const value = raw.trim();
  if (!/^\d+$/.test(value)) return fail("lotacao");
  const capacity = Number(value);
  if (capacity < 1) return fail("lotacao");
  if (capacity > CAPACITY_MAX) return fail("lotacao_maxima");
  return ok(capacity);
}

function checkText(raw: string, max: number, code: EventErrorCode): Check<string> {
  const value = raw.trim();
  if (value.length < 1 || value.length > max) return fail(code);
  return ok(value);
}

function checkStartsAt(raw: string, now: Date): Check<Date> {
  const date = parseLocalDateTime(raw);
  if (!date) return fail("data");
  if (date.getTime() <= now.getTime()) return fail("data_passada");
  return ok(date);
}

/** Converte o preço digitado em centavos ("150,5" → 15050) ou lança ValidationError (`preco`/`preco_maximo`). */
export function parsePriceToCents(raw: string): number {
  return unwrap(checkPrice(raw));
}

/** Converte a lotação digitada em inteiro (1–100.000) ou lança ValidationError (`lotacao`/`lotacao_maxima`). */
export function parseCapacity(raw: string): number {
  return unwrap(checkCapacity(raw));
}

/** Centavos no formato aceito de volta pelo formulário: 15000 → "150,00" (sem separador de milhar). */
export function formatPriceInput(cents: number): string {
  return `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, "0")}`;
}

// Qualquer valor que não seja string (campo ausente, tipo errado) vira "" e falha na validação do campo.
const textValue = z.preprocess((v) => (typeof v === "string" ? v : ""), z.string());
const rawEventSchema = z.object({
  name: textValue,
  startsAt: textValue,
  venue: textValue,
  capacity: textValue,
  price: textValue,
});

/**
 * Valida os 5 campos do formulário de evento. Campos extras (status, ownerId, id) são ignorados.
 * Em caso de erro lança ValidationError com `fields` contendo todos os campos inválidos e `code`
 * igual ao do primeiro campo inválido na ordem do formulário (nome → data → local → lotação → preço).
 */
export function parseEventInput(raw: Record<string, unknown>, now: Date = new Date()): EventInput {
  const form = rawEventSchema.parse(raw);
  const name = checkText(form.name, NAME_MAX, "nome");
  const startsAt = checkStartsAt(form.startsAt, now);
  const venue = checkText(form.venue, VENUE_MAX, "local");
  const capacity = checkCapacity(form.capacity);
  const price = checkPrice(form.price);

  if (name.ok && startsAt.ok && venue.ok && capacity.ok && price.ok) {
    return {
      name: name.value,
      startsAt: startsAt.value,
      venue: venue.value,
      capacity: capacity.value,
      priceCents: price.value,
    };
  }

  const checks: Record<EventField, Check<unknown>> = { name, startsAt, venue, capacity, price };
  const fields: Record<string, string> = {};
  let firstCode: EventErrorCode | null = null;
  for (const field of EVENT_FIELDS) {
    const check = checks[field];
    if (!check.ok) {
      fields[field] = M[check.code];
      firstCode ??= check.code;
    }
  }
  throw new ValidationError(fields, firstCode ?? "validation");
}
