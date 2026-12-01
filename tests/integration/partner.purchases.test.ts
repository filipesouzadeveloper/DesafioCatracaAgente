import { beforeEach, describe, expect, it } from "vitest";
import { GET as listEvents } from "@/app/api/partner/events/route";
import { POST } from "@/app/api/partner/events/[eventId]/purchases/route";
import { prisma } from "@/server/db";
import { TICKET_CODE_PATTERN } from "@/server/purchase/code";
import { makeEvent, resetDb } from "../helpers/db";
import { INVALID_BODIES, VALID_CARD, params, partnerGet, partnerPost, readJson } from "../helpers/partner";

const VALID = { buyerEmail: "x@example.com", cardNumber: VALID_CARD };
const INVALID = { buyerEmail: "x@example.com", cardNumber: "123" };

async function buy(eventId: string, body: unknown, opts: { key?: string | null; raw?: boolean } = {}) {
  const req = partnerPost(`/api/partner/events/${eventId}/purchases`, body, opts);
  return readJson(await POST(req, params({ eventId })));
}

async function seatsOf(eventId: string): Promise<number | undefined> {
  const res = await readJson(await listEvents(partnerGet("/api/partner/events"), {}));
  return (res.body as { id: string; availableSeats: number }[]).find((e) => e.id === eventId)?.availableSeats;
}

const ticketCount = () => prisma.ticket.count();

describe("POST /api/partner/events/{eventId}/purchases", () => {
  beforeEach(resetDb);

  it("purchases: chave antes de tudo (F05-CA01)", async () => {
    const ev = await makeEvent();
    for (const key of [null, "errada"]) {
      const a = await buy("evt_inexistente", '{"cardNumber":"123"}', { key, raw: true });
      expect([a.status, a.text]).toEqual([401, '{"error":"unauthorized"}']);
      const b = await buy(ev.id, VALID, { key });
      expect([b.status, b.text]).toEqual([401, '{"error":"unauthorized"}']);
    }
    expect(await ticketCount()).toBe(0);
  });

  it("purchases: compra válida (F05-CA03, R06)", async () => {
    const ev = await makeEvent({ capacity: 5, priceCents: 7_500 });
    const res = await buy(ev.id, { buyerEmail: "Ana@Example.com", cardNumber: VALID_CARD });
    expect(res.status).toBe(202);
    expect(res.contentType).toBe("application/json");
    const body = res.body as { ticketId: string; code: string; status: string };
    expect(Object.keys(body)).toEqual(["ticketId", "code", "status"]);
    expect(body.ticketId).toMatch(/^tkt_[a-z2-7]{12}$/);
    expect(body.code).toMatch(TICKET_CODE_PATTERN);
    expect(body.status).toBe("pending");

    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: body.ticketId } });
    expect(row).toMatchObject({
      status: "pending",
      channel: "partner",
      userId: null,
      buyerEmail: "ana@example.com",
      pricePaidCents: 7_500,
      code: body.code,
      eventId: ev.id,
    });
    expect(await seatsOf(ev.id)).toBe(4);
  });

  it("purchases: corpo inválido (F05-CA05)", async () => {
    const ev = await makeEvent();
    for (const raw of INVALID_BODIES) {
      const res = await buy(ev.id, raw, { raw: true });
      expect([raw, res.status, res.contentType, res.text]).toEqual([
        raw,
        422,
        "application/json",
        '{"error":"invalid_request"}',
      ]);
    }
    const big = JSON.stringify({ ...VALID, pad: "a".repeat(20_000) });
    expect((await buy(ev.id, big, { raw: true })).status).toBe(422);
    expect(await ticketCount()).toBe(0);
    expect(await seatsOf(ev.id)).toBe(5);
  });

  it("purchases: ordem dos erros corpo → evento → vaga (F05-CA04, R07)", async () => {
    const draft = await makeEvent({ status: "DRAFT" });
    const cancelled = await makeEvent({ status: "CANCELLED" });
    const full = await makeEvent({ capacity: 1 });

    for (const id of ["evt_inexistente", draft.id, cancelled.id]) {
      expect((await buy(id, INVALID)).text).toBe('{"error":"invalid_request"}');
    }
    for (const id of ["evt_inexistente", draft.id, cancelled.id]) {
      const res = await buy(id, VALID);
      expect([res.status, res.contentType, res.text]).toEqual([404, "application/json", '{"error":"event_not_available"}']);
    }

    expect((await buy(full.id, { buyerEmail: "lotado@example.com", cardNumber: "4000000000000003" })).status).toBe(202);
    const before = await ticketCount();
    const inv = await buy(full.id, INVALID);
    expect([inv.status, inv.text]).toEqual([422, '{"error":"invalid_request"}']);
    const sold = await buy(full.id, VALID);
    expect([sold.status, sold.contentType, sold.text]).toEqual([409, "application/json", '{"error":"sold_out"}']);
    expect(await ticketCount()).toBe(before);
    expect(await prisma.ticket.count({ where: { eventId: { in: [draft.id, cancelled.id] } } })).toBe(0);
  });

  it("purchases: pendente ocupa vaga", async () => {
    const ev = await makeEvent({ capacity: 1 });
    const first = await buy(ev.id, { buyerEmail: "a@example.com", cardNumber: "4000000000000003" });
    expect(first.status).toBe(202);
    const second = await buy(ev.id, { buyerEmail: "b@example.com", cardNumber: VALID_CARD });
    expect([second.status, second.text]).toEqual([409, '{"error":"sold_out"}']);
  });
});
