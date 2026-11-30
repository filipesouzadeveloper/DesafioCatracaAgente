import { describe, expect, it } from "vitest";
import { computeAvailableSeats, OCCUPYING_STATUSES } from "@/server/seats";

describe("computeAvailableSeats (R05)", () => {
  it("disponíveis = lotação − ocupadas", () => {
    expect(computeAvailableSeats({ capacity: 5, occupied: 2, eventStatus: "PUBLISHED" })).toBe(3);
  });

  it("evento cancelado tem 0 vagas", () => {
    expect(computeAvailableSeats({ capacity: 5, occupied: 0, eventStatus: "CANCELLED" })).toBe(0);
  });

  it("nunca fica negativo", () => {
    expect(computeAvailableSeats({ capacity: 1, occupied: 1, eventStatus: "PUBLISHED" })).toBe(0);
    expect(computeAvailableSeats({ capacity: 1, occupied: 3, eventStatus: "PUBLISHED" })).toBe(0);
  });

  it("rascunho segue a mesma conta", () => {
    expect(computeAvailableSeats({ capacity: 2, occupied: 0, eventStatus: "DRAFT" })).toBe(2);
  });

  it("só pending e confirmed ocupam vaga", () => {
    expect([...OCCUPYING_STATUSES].sort()).toEqual(["confirmed", "pending"]);
  });
});
