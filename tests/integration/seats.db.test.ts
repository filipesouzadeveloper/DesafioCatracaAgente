import { beforeEach, describe, expect, it } from "vitest";
import { EventNotFoundError } from "@/server/errors";
import { prisma } from "@/server/db";
import { countOccupiedSeats, getSeatSummary } from "@/server/seats";
import { makeEvent, makeTicket, resetDb } from "../helpers/db";

describe("vagas no banco (R05)", () => {
  beforeEach(resetDb);

  it("só pending e confirmed ocupam vaga", async () => {
    const event = await makeEvent({ capacity: 10 });
    for (const status of ["pending", "confirmed", "declined", "cancelled", "refunded"] as const) {
      await makeTicket(event.id, { status });
    }
    expect(await countOccupiedSeats(prisma, event.id)).toBe(2);
    expect(await getSeatSummary(prisma, event.id)).toEqual({ capacity: 10, occupied: 2, available: 8 });
  });

  it("não conta ingressos de outro evento", async () => {
    const a = await makeEvent({ capacity: 3 });
    const b = await makeEvent({ capacity: 3 });
    await makeTicket(b.id, { status: "confirmed" });
    expect(await countOccupiedSeats(prisma, a.id)).toBe(0);
  });

  it("evento cancelado tem 0 vagas disponíveis", async () => {
    const event = await makeEvent({ capacity: 5, status: "CANCELLED" });
    await makeTicket(event.id, { status: "refunded" });
    expect((await getSeatSummary(prisma, event.id)).available).toBe(0);
  });

  it("evento lotado tem 0 vagas", async () => {
    const event = await makeEvent({ capacity: 2 });
    await makeTicket(event.id, { status: "pending" });
    await makeTicket(event.id, { status: "confirmed" });
    expect(await getSeatSummary(prisma, event.id)).toEqual({ capacity: 2, occupied: 2, available: 0 });
  });

  it("evento inexistente lança EventNotFoundError", async () => {
    await expect(getSeatSummary(prisma, "evt_inexistente")).rejects.toBeInstanceOf(EventNotFoundError);
  });
});
