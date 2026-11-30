import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { EventNotFoundError } from "@/server/errors";
import { withEventLock } from "@/server/event-lock";
import { countOccupiedSeats } from "@/server/seats";
import { makeEvent, makeTicket, resetDb, sleep } from "../helpers/db";

/** Sinal explícito: a Promise resolve quando `signal()` é chamado. */
function createSignal() {
  let signal!: () => void;
  const reached = new Promise<void>((resolve) => {
    signal = resolve;
  });
  return { signal, reached };
}

describe("withEventLock", () => {
  beforeEach(resetDb);

  it("serializa transações do mesmo evento", async () => {
    const event = await makeEvent({ name: "original" });
    const order: string[] = [];
    const t1Locked = createSignal();

    const t1 = withEventLock(event.id, async (tx) => {
      order.push("t1:entrou");
      t1Locked.signal();
      await sleep(300);
      await tx.event.update({ where: { id: event.id }, data: { name: "marcado-por-t1" } });
      order.push("t1:saiu");
    });
    await t1Locked.reached; // T2 só dispara depois que T1 já está com a trava
    const t2 = withEventLock(event.id, async (tx) => {
      order.push("t2:entrou");
      const current = await tx.event.findUniqueOrThrow({ where: { id: event.id } });
      return current.name;
    });

    const [, nameSeenByT2] = await Promise.all([t1, t2]);
    expect(order).toEqual(["t1:entrou", "t1:saiu", "t2:entrou"]);
    expect(nameSeenByT2).toBe("marcado-por-t1");
  });

  it("a segunda transação enxerga ingressos criados pela primeira", async () => {
    const event = await makeEvent({ capacity: 1 });
    const t1Locked = createSignal();
    const t1 = withEventLock(event.id, async (tx) => {
      t1Locked.signal();
      await sleep(200);
      await tx.ticket.create({
        data: {
          id: "tkt_lockteste0001",
          eventId: event.id,
          code: "LOCK0001",
          pricePaidCents: 10_000,
          channel: "partner",
          buyerEmail: "a@teste.dev",
          gatewayOutcome: "approved",
          gatewayRespondAt: new Date(),
        },
      });
    });
    await t1Locked.reached; // T2 só dispara depois que T1 já está com a trava
    const t2 = withEventLock(event.id, (tx) => countOccupiedSeats(tx, event.id));
    const [, occupiedSeenByT2] = await Promise.all([t1, t2]);
    expect(occupiedSeenByT2).toBe(1);
  });

  it("eventos diferentes não se bloqueiam", async () => {
    const a = await makeEvent();
    const b = await makeEvent();
    const started = Date.now();
    await Promise.all([
      withEventLock(a.id, () => sleep(600)),
      withEventLock(b.id, () => sleep(600)),
    ]);
    // Em paralelo leva ~600 ms; se as travas se bloqueassem, seriam >= 1200 ms.
    expect(Date.now() - started).toBeLessThan(900);
  });

  it("evento inexistente lança EventNotFoundError", async () => {
    await expect(withEventLock("evt_inexistente", async () => 1)).rejects.toBeInstanceOf(
      EventNotFoundError,
    );
  });

  it("entrega os dados do evento travado", async () => {
    const event = await makeEvent({ capacity: 7, priceCents: 1500, status: "DRAFT" });
    const locked = await withEventLock(event.id, async (_tx, ev) => ev);
    expect(locked).toEqual({
      id: event.id,
      ownerId: event.ownerId,
      status: "DRAFT",
      capacity: 7,
      priceCents: 1500,
    });
  });

  it("desfaz tudo se a função lançar erro", async () => {
    const event = await makeEvent({ name: "antes" });
    await makeTicket(event.id);
    await expect(
      withEventLock(event.id, async (tx) => {
        await tx.event.update({ where: { id: event.id }, data: { name: "depois" } });
        throw new Error("falha proposital");
      }),
    ).rejects.toThrow("falha proposital");
    const after = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
    expect(after.name).toBe("antes");
  });
});
