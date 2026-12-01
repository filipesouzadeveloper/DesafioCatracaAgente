import { InvalidCardError } from "./errors";

const CARD_PATTERN = /^[0-9]{16}$/;

/** Cartão válido: string com exatamente 16 dígitos 0-9, sem espaços nem hífens. */
export function isValidCardNumber(value: unknown): value is string {
  return typeof value === "string" && CARD_PATTERN.test(value);
}

export function assertValidCard(value: unknown): asserts value is string {
  if (!isValidCardNumber(value)) throw new InvalidCardError();
}

/** Os 4 últimos dígitos, únicos usados para decidir o gateway (o número nunca é persistido). */
export function cardSuffix(card: string): string {
  return card.slice(-4);
}
