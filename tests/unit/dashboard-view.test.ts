import { describe, expect, it } from "vitest";
import { toDashboardRows, type EventDashboard } from "@/server/dashboard";

const base: EventDashboard = { confirmed: 3, pending: 0, checkedIn: 1, available: 0, revenueCents: 35000, refunded: 0 };

describe("linhas do painel", () => {
  it("linhas na ordem do PRD", () => {
    expect(toDashboardRows(base)).toEqual([
      { key: "confirmados", label: "Confirmados", value: "3" },
      { key: "pendentes", label: "Pendentes", value: "0" },
      { key: "checkins", label: "Check-ins", value: "1" },
      { key: "vagas", label: "Vagas disponíveis", value: "0" },
      { key: "receita", label: "Receita", value: "R$ 350,00" },
      { key: "estornados", label: "Estornados", value: "0" },
    ]);
  });

  it("receita formatada", () => {
    const receita = (revenueCents: number) =>
      toDashboardRows({ ...base, revenueCents }).find((r) => r.key === "receita")?.value;
    expect(receita(0)).toBe("R$ 0,00");
    expect(receita(35000)).toBe("R$ 350,00");
    expect(receita(123456)).toBe("R$ 1.234,56");
  });

  it("inteiros como texto", () => {
    const rows = toDashboardRows({ ...base, confirmed: 5, available: 0, refunded: 100000 });
    const value = (key: string) => rows.find((r) => r.key === key)?.value;
    expect(value("confirmados")).toBe("5");
    expect(value("vagas")).toBe("0");
    expect(value("estornados")).toBe("100000");
  });
});
