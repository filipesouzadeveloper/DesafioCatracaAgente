import { beforeEach, describe, expect, it } from "vitest";
import { GET as listEvents } from "@/app/api/partner/events/route";
import { POST } from "@/app/api/partner/events/[eventId]/purchases/route";
import { prisma } from "@/server/db";
import { countOccupiedSeats } from "@/server/seats";
import { createSignal } from "../helpers/async";
import { makeEvent, resetDb } from "../helpers/db";
import { VALID_CARD, params, partnerGet, partnerPost, readJson } from "../helpers/partner";

const ROUNDS = 5;
const PURCHASES = 30;
const CAPACITY = 5;

/** Dispara 30 chamadas ao handler POST presas atrás de um sinal explícito e liberadas juntas. */
async function burst(eventId: string) {
  const start = createSignal();
  const calls = Array.from({ length: PURCHASES }, (_, i) =>
    start.reached.then(async () => {
      const req = partnerPost(`/api/partner/events/${eventId}/purchases`, {
        buyerEmail: `carga${i}@example.com`,
        cardNumber: VALID_CARD,
      });
      return readJson(await POST(req, params({ eventId })));
    }),
  );
  start.signal();
  return Promise.all(calls);
}

describe("rajada pela API de parceiros (R07)", () => {
  beforeEach(resetDb);

  it(
    `burst: ${ROUNDS} rodadas de ${PURCHASES} compras em lotação ${CAPACITY} (F05-CA07, R07)`,
    { timeout: 60_000 },
    async () => {
      for (let rodada = 1; rodada <= ROUNDS; rodada++) {
        const event = await makeEvent({ capacity: 5, name: `Rajada API ${rodada}` });
        const results = await burst(event.id);

        const accepted = results.filter((r) => r.status === 202);
        const soldOut = results.filter((r) => r.status === 409);
        const others = results.filter((r) => r.status !== 202 && r.status !== 409);
        expect(others.map((r) => `${r.status} ${r.text}`)).toEqual([]);
        expect(accepted).toHaveLength(CAPACITY);
        expect(soldOut).toHaveLength(PURCHASES - CAPACITY);
        for (const r of soldOut) expect(r.text).toBe('{"error":"sold_out"}');

        const rows = await prisma.ticket.findMany({ where: { eventId: event.id } });
        expect(rows).toHaveLength(CAPACITY);
        expect(new Set(rows.map((r) => r.code)).size).toBe(CAPACITY);
        expect(await countOccupiedSeats(prisma, event.id)).toBeLessThanOrEqual(CAPACITY);

        const list = (await readJson(await listEvents(partnerGet("/api/partner/events"), {}))).body as {
          id: string;
          availableSeats: number;
        }[];
        expect(list.find((e) => e.id === event.id)?.availableSeats).toBe(0);
      }
    },
  );
});
