import { describe, expect, it } from "vitest";
import {
  CHECKIN_MESSAGES,
  CHECKIN_RESULTS,
  checkinResultFromQuery,
  normalizeTicketCode,
} from "@/server/checkin";

describe("catálogo do check-in", () => {
  it("normaliza: espaços e maiúsculas", () => {
    expect(normalizeTicketCode("  k7m2q9xp ")).toBe("K7M2Q9XP");
    expect(normalizeTicketCode("k7m2 q9xp")).toBe("K7M2Q9XP");
    expect(normalizeTicketCode("\tK7M2Q9XP\n")).toBe("K7M2Q9XP");
  });

  it("normaliza: não string e vazio", () => {
    expect(normalizeTicketCode(undefined)).toBe("");
    expect(normalizeTicketCode(null)).toBe("");
    expect(normalizeTicketCode(123)).toBe("");
    expect(normalizeTicketCode("   ")).toBe("");
  });

  it("mensagens exatas", () => {
    expect([...CHECKIN_RESULTS]).toEqual([
      "liberada",
      "utilizado",
      "nao_confirmado",
      "evento_cancelado",
      "invalido",
      "vazio",
    ]);
    expect(CHECKIN_MESSAGES).toEqual({
      liberada: "Entrada liberada",
      utilizado: "Ingresso já utilizado",
      nao_confirmado: "Ingresso não confirmado",
      evento_cancelado: "Evento cancelado",
      invalido: "Ingresso inválido para este evento",
      vazio: "Informe o código do ingresso",
    });
  });

  it("resultado da query", () => {
    expect(checkinResultFromQuery("liberada")).toBe("liberada");
    expect(checkinResultFromQuery(["utilizado", "x"])).toBe("utilizado");
    expect(checkinResultFromQuery("desconhecido")).toBeNull();
    expect(checkinResultFromQuery(undefined)).toBeNull();
    expect(checkinResultFromQuery([])).toBeNull();
  });
});
