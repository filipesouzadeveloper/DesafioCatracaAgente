import { beforeEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/partner/events/[eventId]/purchases/route";
import { GET } from "@/app/api/partner/tickets/[ticketId]/route";
import { makeEvent, makeTicket, makeUser, resetDb } from "../helpers/db";
import { VALID_CARD, params, partnerGet, partnerPost, readJson } from "../helpers/partner";

const TICKET_KEYS = ["ticketId", "code", "eventId", "status", "checkedIn"];

async function fetchTicket(ticketId: string, key?: string | null) {
  return readJson(await GET(partnerGet(`/api/partner/tickets/${ticketId}`, { key }), params({ ticketId })));
}

describe("GET /api/partner/tickets/{ticketId}", () => {
  beforeEach(resetDb);

  it("tickets: 401 com id inexistente e existente (F05-CA01)", async () => {
    const ev = await makeEvent();
    const t = await makeTicket(ev.id);
    for (const key of [null, "errada"]) {
      for (const id of ["tkt_inexistente", t.id]) {
        const res = await fetchTicket(id, key);
        expect([res.status, res.contentType, res.text]).toEqual([401, "application/json", '{"error":"unauthorized"}']);
      }
    }
  });

  it("tickets: ingresso da API (F05-CA06)", async () => {
    const ev = await makeEvent();
    const req = partnerPost(`/api/partner/events/${ev.id}/purchases`, { buyerEmail: "a@example.com", cardNumber: VALID_CARD });
    const bought = (await readJson(await POST(req, params({ eventId: ev.id })))).body as { ticketId: string; code: string };

    const res = await fetchTicket(bought.ticketId);
    expect(res.status).toBe(200);
    expect(res.contentType).toBe("application/json");
    expect(Object.keys(res.body as object)).toEqual(TICKET_KEYS);
    expect(res.text).toBe(
      `{"ticketId":"${bought.ticketId}","code":"${bought.code}","eventId":"${ev.id}","status":"pending","checkedIn":false}`,
    );
  });

  it("tickets: ingresso da vitrine e checkedIn", async () => {
    const ev = await makeEvent();
    const user = await makeUser();
    const t = await makeTicket(ev.id, { channel: "web", userId: user.id, status: "confirmed", checkedIn: true, checkedInAt: new Date() });
    const res = await fetchTicket(t.id);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ticketId: t.id, code: t.code, eventId: ev.id, status: "confirmed", checkedIn: true });
  });

  it("tickets: todos os status", async () => {
    const ev = await makeEvent();
    for (const status of ["pending", "confirmed", "declined", "cancelled", "refunded"] as const) {
      const t = await makeTicket(ev.id, { status });
      expect((await fetchTicket(t.id)).body).toMatchObject({ ticketId: t.id, status });
    }
  });

  it("tickets: inexistente", async () => {
    const ev = await makeEvent();
    for (const id of ["tkt_inexistente", ev.id]) {
      const res = await fetchTicket(id);
      expect([res.status, res.contentType, res.text]).toEqual([404, "application/json", '{"error":"ticket_not_found"}']);
    }
  });
});
