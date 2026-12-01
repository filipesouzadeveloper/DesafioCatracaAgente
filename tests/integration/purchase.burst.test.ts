import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { SoldOutError, purchaseTicket, type PurchaseInput } from "@/server/purchase";
import { countOccupiedSeats } from "@/server/seats";
import { createSignal } from "../helpers/async";
import { makeEvent, resetDb } from "../helpers/db";

const ROUNDS = 10;
const PURCHASES = 30;
const CAPACITY = 5;

/** Dispara `PURCHASES` compras presas atrás de um sinal explícito e liberadas juntas. */
async function burst(eventId: string, channelFor: (i: number) => PurchaseInput["channel"]) {
  const start = createSignal();
  const calls = Array.from({ length: PURCHASES }, (_, i) =>
    start.reached.then(() =>
      purchaseTicket({
        eventId,
        buyerEmail: `rajada+${i}@teste.dev`,
        cardNumber: "4000000000000003",
        channel: channelFor(i),
      }),
    ),
  );
  start.signal();
  const results = await Promise.allSettled(calls);
  const ok = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  const soldOut = rejected.filter((r) => r.reason instanceof SoldOutError);
  const others = rejected.filter((r) => !(r.reason instanceof SoldOutError));
  return { ok, soldOut, others };
}

async function assertRound(eventId: string, result: Awaited<ReturnType<typeof burst>>) {
  expect(result.others.map((r) => String(r.reason))).toEqual([]);
  expect(result.ok).toHaveLength(CAPACITY);
  expect(result.soldOut).toHaveLength(PURCHASES - CAPACITY);

  const rows = await prisma.ticket.findMany({ where: { eventId } });
  expect(rows).toHaveLength(CAPACITY);
  expect(new Set(rows.map((r) => r.code)).size).toBe(CAPACITY);
  const occupied = await countOccupiedSeats(prisma, eventId);
  expect(occupied).toBe(CAPACITY);
  expect(occupied).toBeLessThanOrEqual(CAPACITY);
  return rows;
}

describe("rajada de compras sob withEventLock (R07, CF-03)", () => {
  beforeEach(resetDb);

  it(`burst: ${ROUNDS} rodadas de ${PURCHASES} compras em lotação ${CAPACITY} (CA06, CF-03)`, { timeout: 60_000 }, async () => {
    for (let rodada = 1; rodada <= ROUNDS; rodada++) {
      const event = await makeEvent({ capacity: 5, name: `Rajada ${rodada}` });
      const result = await burst(event.id, () => "partner");
      await assertRound(event.id, result);
    }
  });

  it("burst: rajada mista web + partner", { timeout: 60_000 }, async () => {
    const event = await makeEvent({ capacity: 5 });
    const result = await burst(event.id, (i) => (i % 2 === 0 ? "web" : "partner"));
    const rows = await assertRound(event.id, result);
    const channels = new Set(rows.map((r) => r.channel));
    expect([...channels].every((c) => c === "web" || c === "partner")).toBe(true);
    // Os dois canais disputaram a mesma lotação: todos os 30 pedidos tiveram resposta e só 5 vagas existiam.
    expect(result.ok.length + result.soldOut.length).toBe(PURCHASES);
  });
});
