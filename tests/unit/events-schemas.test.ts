import { describe, expect, it } from "vitest";
import { toIsoWithOffset } from "@/lib/time";
import { ValidationError } from "@/server/errors";
import { eventErrorMessage } from "@/server/events/messages";
import { formatPriceInput, parseCapacity, parseEventInput, parsePriceToCents } from "@/server/events/schemas";

/** Código do ValidationError lançado por `fn` (falha o teste se nada for lançado). */
function errorOf(fn: () => unknown): ValidationError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return error as ValidationError;
  }
  throw new Error("esperava ValidationError");
}

const NOW = new Date("2026-06-01T12:00:00-03:00");
const valid = {
  name: "Show",
  startsAt: "2030-12-05T21:00",
  venue: "Bar",
  capacity: "2",
  price: "100,00",
};

describe("schemas de evento", () => {
  it("preço: aceita inteiro e vírgula decimal", () => {
    expect(parsePriceToCents("150")).toBe(15000);
    expect(parsePriceToCents("150,00")).toBe(15000);
    expect(parsePriceToCents("150,5")).toBe(15050);
    expect(parsePriceToCents(" 99,90 ")).toBe(9990);
    expect(parsePriceToCents("0150")).toBe(15000);
  });

  it("preço: recusa ponto, milhar, 3 casas, zero, negativo e texto", () => {
    for (const raw of ["150.00", "1.500,00", "150,555", "0", "0,00", "-10", "abc", "", "R$ 150"]) {
      expect(errorOf(() => parsePriceToCents(raw)).code, raw).toBe("preco");
    }
  });

  it("preço: limite de R$ 100.000,00", () => {
    expect(parsePriceToCents("100000")).toBe(10_000_000);
    expect(errorOf(() => parsePriceToCents("100000,01")).code).toBe("preco_maximo");
  });

  it("lotação: aceita inteiros de 1 a 100.000", () => {
    expect(parseCapacity("1")).toBe(1);
    expect(parseCapacity("100000")).toBe(100_000);
    expect(parseCapacity(" 2 ")).toBe(2);
    expect(parseCapacity("02")).toBe(2);
  });

  it("lotação: recusa 0, negativo, decimal e texto", () => {
    for (const raw of ["0", "-1", "2.5", "2,0", "2.0", "1e3", "abc", ""]) {
      expect(errorOf(() => parseCapacity(raw)).code, raw).toBe("lotacao");
    }
  });

  it("lotação: acima de 100.000", () => {
    expect(errorOf(() => parseCapacity("100001")).code).toBe("lotacao_maxima");
  });

  it("nome e local: trim e limites", () => {
    expect(errorOf(() => parseEventInput({ ...valid, name: "   " }, NOW)).code).toBe("nome");
    expect(errorOf(() => parseEventInput({ ...valid, name: "a".repeat(121) }, NOW)).code).toBe("nome");
    expect(errorOf(() => parseEventInput({ ...valid, venue: "   " }, NOW)).code).toBe("local");
    expect(errorOf(() => parseEventInput({ ...valid, venue: "b".repeat(201) }, NOW)).code).toBe("local");

    const ok = parseEventInput({ ...valid, name: `  ${"a".repeat(120)}  `, venue: ` ${"b".repeat(200)} ` }, NOW);
    expect(ok.name).toBe("a".repeat(120));
    expect(ok.venue).toBe("b".repeat(200));
  });

  it("data: formato inválido", () => {
    for (const startsAt of ["", "05/12/2030 21:00", "2030-02-30T10:00"]) {
      expect(errorOf(() => parseEventInput({ ...valid, startsAt }, NOW)).code, startsAt).toBe("data");
    }
    expect(errorOf(() => parseEventInput({ ...valid, startsAt: undefined }, NOW)).code).toBe("data");
  });

  it("data: passado e agora são recusados", () => {
    expect(errorOf(() => parseEventInput({ ...valid, startsAt: "2026-06-01T11:59" }, NOW)).code).toBe("data_passada");
    expect(errorOf(() => parseEventInput({ ...valid, startsAt: "2026-06-01T12:00" }, NOW)).code).toBe("data_passada");
    expect(parseEventInput({ ...valid, startsAt: "2026-06-01T12:01" }, NOW).startsAt).toBeInstanceOf(Date);
  });

  it("data: futuro interpretado em −03:00", () => {
    const input = parseEventInput(valid, NOW);
    expect(toIsoWithOffset(input.startsAt)).toBe("2030-12-05T21:00:00-03:00");
    expect(input).toEqual({
      name: "Show",
      startsAt: input.startsAt,
      venue: "Bar",
      capacity: 2,
      priceCents: 10000,
    });
  });

  it("parseEventInput: código do primeiro campo inválido", () => {
    const error = errorOf(() => parseEventInput({ ...valid, name: "", price: "150.00" }, NOW));
    expect(error.code).toBe("nome");
    expect(Object.keys(error.fields).sort()).toEqual(["name", "price"]);
    expect(error.fields.price).toBe("Informe um preço maior que zero (ex.: 150,00)");
  });

  it("parseEventInput: campos extras são ignorados", () => {
    const input = parseEventInput({ ...valid, status: "PUBLISHED", ownerId: "usr_x", id: "evt_x" }, NOW);
    expect(Object.keys(input).sort()).toEqual(["capacity", "name", "priceCents", "startsAt", "venue"]);
  });

  it("formatPriceInput", () => {
    expect(formatPriceInput(15000)).toBe("150,00");
    expect(formatPriceInput(15050)).toBe("150,50");
    expect(formatPriceInput(10_000_000)).toBe("100000,00");
    for (const cents of [15000, 15050, 10_000_000, 1]) {
      expect(parsePriceToCents(formatPriceInput(cents))).toBe(cents);
    }
  });

  it("mensagens", () => {
    expect(eventErrorMessage("lotacao_ocupadas", { ocupadas: 2 })).toBe(
      "A lotação não pode ser menor que as vagas ocupadas (2)",
    );
    expect(eventErrorMessage("data_passada")).toBe("A data de início precisa estar no futuro");
    expect(eventErrorMessage("lotacao")).toBe("A lotação deve ser um número inteiro maior ou igual a 1");
    expect(eventErrorMessage("preco")).toBe("Informe um preço maior que zero (ex.: 150,00)");
    expect(eventErrorMessage("cancelado")).toBe("Evento cancelado não pode ser editado");
    expect(eventErrorMessage("desconhecido")).toBeNull();
    expect(eventErrorMessage("toString")).toBeNull();
  });
});
