import { beforeEach, describe, expect, it } from "vitest";
import { GET as listEvents } from "@/app/api/partner/events/route";
import { POST } from "@/app/api/partner/events/[eventId]/purchases/route";
import { GET as getTicketRoute } from "@/app/api/partner/tickets/[ticketId]/route";
import { prisma } from "@/server/db";
import { createEvent, publishEvent, updateEvent } from "@/server/events/service";
import { applyDueGatewayResponses } from "@/server/gateway/worker";
import { purchaseTicket } from "@/server/purchase";
import { makeEvent, makeOrganizer, makeUser, resetDb } from "../helpers/db";
import { localInput, DAY_MS } from "../helpers/events";
import { params, partnerGet, partnerPost, readJson } from "../helpers/partner";

type ListedEvent = { id: string; name: string; startsAt: string; priceCents: number; availableSeats: number };

async function listed(eventId: string): Promise<ListedEvent | undefined> {
  const res = await readJson(await listEvents(partnerGet("/api/partner/events"), {}));
  return (res.body as ListedEvent[]).find((e) => e.id === eventId);
}

async function ticket(ticketId: string) {
  return readJson(await getTicketRoute(partnerGet(`/api/partner/tickets/${ticketId}`), params({ ticketId })));
}

const inOneHour = () => new Date(Date.now() + 60 * 60 * 1000);

describe("integração com F02 e F03", () => {
  beforeEach(resetDb);

  it("cross: CF-07 rascunho, publicação e lotação (R02, R03, R05)", async () => {
    const org = await makeOrganizer();
    const form = { name: "Show API", startsAt: localInput(30 * DAY_MS), venue: "Bar F05", capacity: "2", price: "100,00" };
    const ev = await createEvent(org.id, form);
    expect(await listed(ev.id)).toBeUndefined();

    await publishEvent(org.id, ev.id);
    expect(await listed(ev.id)).toMatchObject({ id: ev.id, name: "Show API", priceCents: 10_000, availableSeats: 2 });

    await updateEvent(org.id, ev.id, { ...form, capacity: "3" });
    expect((await listed(ev.id))?.availableSeats).toBe(3);
  });

  it("cross: CF-08 recusa libera a vaga (F05-CA08, R05, R06, R08)", async () => {
    const ev = await makeEvent({ capacity: 2 });
    expect((await listed(ev.id))?.availableSeats).toBe(2);

    const req = partnerPost(`/api/partner/events/${ev.id}/purchases`, { buyerEmail: "r@example.com", cardNumber: "4000000000000004" });
    const bought = await readJson(await POST(req, params({ eventId: ev.id })));
    expect(bought.status).toBe(202);
    const { ticketId } = bought.body as { ticketId: string };

    expect((await listed(ev.id))?.availableSeats).toBe(1);
    expect((await ticket(ticketId)).body).toMatchObject({ status: "pending", checkedIn: false });

    await applyDueGatewayResponses(prisma, inOneHour());

    expect((await ticket(ticketId)).body).toMatchObject({ ticketId, status: "declined", checkedIn: false });
    expect((await listed(ev.id))?.availableSeats).toBe(2);
  });

  it("cross: CF-09 ingresso do canal web (R09)", async () => {
    const ev = await makeEvent();
    const user = await makeUser();
    const web = await purchaseTicket({
      eventId: ev.id,
      buyerEmail: user.email,
      cardNumber: "4000000000000001",
      channel: "web",
      userId: user.id,
    });

    const before = await ticket(web.id);
    expect(before.status).toBe(200);
    expect(before.body).toEqual({ ticketId: web.id, code: web.code, eventId: ev.id, status: "pending", checkedIn: false });

    await applyDueGatewayResponses(prisma, inOneHour());

    expect((await ticket(web.id)).body).toEqual({ ticketId: web.id, code: web.code, eventId: ev.id, status: "confirmed", checkedIn: false });
  });
});
