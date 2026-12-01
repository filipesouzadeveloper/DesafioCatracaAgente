import { beforeEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/partner/events/route";
import { makeEvent, makeTicket, resetDb } from "../helpers/db";
import { partnerGet, readJson } from "../helpers/partner";

const EVENT_KEYS = ["id", "name", "startsAt", "priceCents", "availableSeats"];

async function list(key?: string | null) {
  return readJson(await GET(partnerGet("/api/partner/events", { key }), {}));
}

describe("GET /api/partner/events", () => {
  beforeEach(resetDb);

  it("events: 401 sem chave e com chave errada (F05-CA01)", async () => {
    await makeEvent();
    for (const key of [null, "errada", ""]) {
      const res = await list(key);
      expect(res.status).toBe(401);
      expect(res.contentType).toBe("application/json");
      expect(res.text).toBe('{"error":"unauthorized"}');
    }
  });

  it("events: só publicados e não cancelados (F05-CA02, R02)", async () => {
    await makeEvent({ status: "DRAFT", name: "Rascunho" });
    const pub = await makeEvent({ status: "PUBLISHED", name: "Publicado", priceCents: 4_500 });
    await makeEvent({ status: "CANCELLED", name: "Cancelado" });
    const res = await list();
    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown>[];
    expect(body).toHaveLength(1);
    expect(Object.keys(body[0])).toEqual(EVENT_KEYS);
    expect(body[0]).toMatchObject({ id: pub.id, name: "Publicado", priceCents: 4_500, availableSeats: 5 });
  });

  it("events: startsAt com -03:00", async () => {
    const ev = await makeEvent({ startsAt: new Date("2030-12-06T00:00:00Z"), name: "Jazz", priceCents: 10_000, capacity: 2 });
    const res = await list();
    expect(res.text).toBe(
      `[{"id":"${ev.id}","name":"Jazz","startsAt":"2030-12-05T21:00:00-03:00","priceCents":10000,"availableSeats":2}]`,
    );
  });

  it("events: availableSeats conforme R05 (só pending e confirmed ocupam)", async () => {
    const ev = await makeEvent({ capacity: 5 });
    for (const status of ["pending", "confirmed", "declined", "cancelled", "refunded"] as const) {
      await makeTicket(ev.id, { status });
    }
    const body = (await list()).body as { availableSeats: number }[];
    expect(body[0].availableSeats).toBe(3);
  });

  it("events: lista vazia e ordem por startsAt", async () => {
    const empty = await list();
    expect(empty.status).toBe(200);
    expect(empty.text).toBe("[]");

    const day = 24 * 60 * 60 * 1000;
    const c = await makeEvent({ startsAt: new Date(Date.now() + 30 * day), name: "C" });
    const a = await makeEvent({ startsAt: new Date(Date.now() + 10 * day), name: "A" });
    const b = await makeEvent({ startsAt: new Date(Date.now() + 20 * day), name: "B" });
    const body = (await list()).body as { id: string }[];
    expect(body.map((e) => e.id)).toEqual([a.id, b.id, c.id]);
  });

  it("events: Content-Type application/json", async () => {
    await makeEvent();
    expect((await list()).contentType).toBe("application/json");
  });
});
