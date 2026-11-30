import { describe, expect, it } from "vitest";
import { assertValidCard, cardSuffix, isValidCardNumber } from "@/server/purchase/card";
import {
  MAX_CODE_ATTEMPTS,
  TICKET_CODE_ALPHABET,
  TICKET_CODE_LENGTH,
  TICKET_CODE_PATTERN,
  generateTicketCode,
} from "@/server/purchase/code";
import { InvalidCardError, PurchaseError, isPurchaseError } from "@/server/purchase/errors";
import { randomCode } from "../helpers/db";

const INVALID_CARDS: unknown[] = [
  "400000000000001", // 15 dígitos
  "40000000000000011", // 17 dígitos
  "400000000000000A", // letra
  "4000 0000 0000 0001", // espaços
  "4000-0000-0000-0001", // hífens
  "",
  4000000000000001, // number
  null,
  undefined,
];

describe("card", () => {
  it("card: aceita exatamente 16 dígitos", () => {
    expect(isValidCardNumber("4000000000000001")).toBe(true);
    expect(() => assertValidCard("4000000000000001")).not.toThrow();
    expect(cardSuffix("4000000000000001")).toBe("0001");
  });

  it.each(INVALID_CARDS.map((c) => [c]))("card: recusa formatos inválidos (%j)", (card) => {
    expect(isValidCardNumber(card)).toBe(false);
    let caught: unknown;
    try {
      assertValidCard(card);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(InvalidCardError);
    expect(caught).toBeInstanceOf(PurchaseError);
    expect(isPurchaseError(caught)).toBe(true);
    expect((caught as InvalidCardError).code).toBe("invalid_card");
    expect((caught as InvalidCardError).message).toBe("O número do cartão deve ter 16 dígitos");
  });
});

describe("code", () => {
  it("code: alfabeto e tamanho oficiais", () => {
    expect(TICKET_CODE_ALPHABET).toHaveLength(32);
    expect(new Set(TICKET_CODE_ALPHABET).size).toBe(32);
    expect(TICKET_CODE_ALPHABET).not.toMatch(/[01OI]/);
    expect(TICKET_CODE_LENGTH).toBe(8);
    expect(MAX_CODE_ATTEMPTS).toBe(5);
  });

  it("code: formato", () => {
    for (let i = 0; i < 10_000; i++) {
      const code = generateTicketCode();
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
      expect(code).toMatch(TICKET_CODE_PATTERN);
    }
  });

  it("code: distribuição", () => {
    const codes = new Set<string>();
    const symbols = new Set<string>();
    for (let i = 0; i < 100_000; i++) {
      const code = generateTicketCode();
      codes.add(code);
      for (const ch of code) symbols.add(ch);
    }
    expect(codes.size).toBe(100_000);
    expect([...symbols].sort().join("")).toBe([...TICKET_CODE_ALPHABET].sort().join(""));
  });

  it("helpers: randomCode é apelido do gerador oficial", () => {
    expect(randomCode).toBe(generateTicketCode);
  });
});
