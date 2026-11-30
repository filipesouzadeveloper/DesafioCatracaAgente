import { describe, expect, it } from "vitest";
import { formatBRL, formatDateTime } from "@/lib/format";
import { parseLocalDateTime, toIsoWithOffset, toLocalInputValue } from "@/lib/time";

describe("formatBRL", () => {
  it("formata centavos em reais com espaço comum", () => {
    expect(formatBRL(35000)).toBe("R$ 350,00");
    expect(formatBRL(0)).toBe("R$ 0,00");
    expect(formatBRL(5)).toBe("R$ 0,05");
    expect(formatBRL(123456)).toBe("R$ 1.234,56");
    expect(formatBRL(10000000)).toBe("R$ 100.000,00");
  });
});

describe("datas no fuso do produto (-03:00)", () => {
  it("interpreta datetime-local em -03:00", () => {
    const d = parseLocalDateTime("2026-12-05T21:00");
    expect(d?.toISOString()).toBe("2026-12-06T00:00:00.000Z");
  });

  it("serializa em ISO com offset -03:00", () => {
    expect(toIsoWithOffset(new Date("2026-12-06T00:00:00.000Z"))).toBe("2026-12-05T21:00:00-03:00");
  });

  it("ida e volta entre datetime-local e Date", () => {
    const d = parseLocalDateTime("2027-01-31T09:30")!;
    expect(toLocalInputValue(d)).toBe("2027-01-31T09:30");
    expect(formatDateTime(d)).toBe("31/01/2027 09:30");
  });

  it("rejeita formato ou data inválidos", () => {
    expect(parseLocalDateTime("")).toBeNull();
    expect(parseLocalDateTime("05/12/2026 21:00")).toBeNull();
    expect(parseLocalDateTime("2026-02-30T10:00")).toBeNull();
    expect(parseLocalDateTime("2026-12-05T25:00")).toBeNull();
  });
});
