import { beforeEach, describe, expect, it } from "vitest";
import { POST } from "@/app/eventos/[id]/comprar/route";
import { registerParticipant } from "@/server/auth/service";
import { prisma } from "@/server/db";
import { applyDueGatewayResponses } from "@/server/gateway/worker";
import { purchaseTicket } from "@/server/purchase";
import { getStorefrontEvent, listStorefrontEvents, purchaseModeFor } from "@/server/storefront/catalog";
import { listMyTickets } from "@/server/storefront/my-tickets";
import { createSignal } from "../helpers/async";
import { makeEvent, makeUser, resetDb } from "../helpers/db";
import { formRequest, sessionFor } from "../helpers/events";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const buy = (id: string, cardNumber: string, token?: string) =>
  POST(formRequest(`/eventos/${id}/comprar`, { cardNumber }, token), ctx(id));
/** Worker do gateway aplicado de forma determinística: "agora" 60 s no futuro vence qualquer atraso dos gates. */
const runWorker = () => applyDueGatewayResponses(prisma, new Date(Date.now() + 60_000));

describe("fluxos cross-feature da vitrine", () => {
  beforeEach(resetDb);

  it("fluxo: cadastro, compra e confirmação (CF-05, CF-19)", async () => {
    const event = await makeEvent({ name: "Show do Fluxo", capacity: 2 });
    const ana = await registerParticipant({ name: "Ana Fluxo", email: "Ana.Fluxo@Exemplo.com", password: "SenhaF04@123" });
    const other = await makeUser();

    const res = await buy(event.id, "4000000000000001", await sessionFor(ana));
    expect(res.headers.get("location")).toBe("/meus-ingressos?ok=compra");

    const before = await listMyTickets(prisma, ana.id);
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ status: "pending", statusLabel: "pendente", event: { name: "Show do Fluxo" } });
    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: before[0].id } });
    expect(ticket).toMatchObject({ channel: "web", buyerEmail: "ana.fluxo@exemplo.com", userId: ana.id });

    expect(await runWorker()).toEqual({ confirmed: 1, declined: 0 });

    const after = await listMyTickets(prisma, ana.id);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ code: before[0].code, status: "confirmed", statusLabel: "confirmado" });
    expect(await listMyTickets(prisma, other.id)).toEqual([]);
  });

  it("fluxo: recusa (CA04) libera a vaga", async () => {
    const event = await makeEvent({ capacity: 2 });
    const user = await makeUser();
    await buy(event.id, "4000000000000002", await sessionFor(user));
    expect((await getStorefrontEvent(prisma, event.id))?.availableSeats).toBe(1);

    expect(await runWorker()).toEqual({ confirmed: 0, declined: 1 });

    const rows = await listMyTickets(prisma, user.id);
    expect(rows[0]).toMatchObject({ status: "declined", statusLabel: "recusado" });
    expect((await getStorefrontEvent(prisma, event.id))?.availableSeats).toBe(2);
  });

  it("fluxo: sold_out por pendente de parceiro (CF-06)", async () => {
    const event = await makeEvent({ capacity: 1 });
    const partner = await purchaseTicket({
      eventId: event.id,
      buyerEmail: "parceiro@exemplo.com",
      cardNumber: "4000000000000004",
      channel: "partner",
    });
    expect(partner.status).toBe("pending");

    const res = await buy(event.id, "4000000000000001", await sessionFor(await makeUser()));
    expect(res.headers.get("location")).toBe(`/eventos/${event.id}?erro=sold_out`);
    expect(await prisma.ticket.count({ where: { eventId: event.id } })).toBe(1);

    const shown = await getStorefrontEvent(prisma, event.id);
    expect(shown?.availableSeats).toBe(0);
    expect(purchaseModeFor({ availableSeats: shown!.availableSeats, role: "PARTICIPANT" })).toBe("sold_out");
  });

  it("fluxo: corrida pela última vaga (CA05)", async () => {
    const event = await makeEvent({ capacity: 1 });
    const tokens = [await sessionFor(await makeUser()), await sessionFor(await makeUser())];
    const go = createSignal();

    const racers = tokens.map(async (token) => {
      await go.reached;
      return buy(event.id, "4000000000000003", token);
    });
    go.signal();
    const locations = (await Promise.all(racers)).map((r) => r.headers.get("location")).sort();

    expect(locations).toEqual([`/eventos/${event.id}?erro=sold_out`, "/meus-ingressos?ok=compra"]);
    expect(await prisma.ticket.count({ where: { eventId: event.id } })).toBe(1);
  });

  it("fluxo: status atual após cancelamento (CF-16, lado provedor)", async () => {
    const event = await makeEvent({ capacity: 3 });
    const user = await makeUser();
    const token = await sessionFor(user);
    await buy(event.id, "4000000000000001", token);
    await runWorker();
    await buy(event.id, "4000000000000004", token);

    // Simula o cancelamento do F07 (evento CANCELLED; confirmed → refunded; pending → cancelled).
    await prisma.event.update({ where: { id: event.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    await prisma.ticket.updateMany({ where: { eventId: event.id, status: "confirmed" }, data: { status: "refunded" } });
    await prisma.ticket.updateMany({ where: { eventId: event.id, status: "pending" }, data: { status: "cancelled" } });

    expect((await listStorefrontEvents(prisma)).map((e) => e.id)).not.toContain(event.id);
    expect(await getStorefrontEvent(prisma, event.id)).toBeNull();
    const labels = (await listMyTickets(prisma, user.id)).map((r) => r.statusLabel);
    expect(labels).toEqual(["cancelado", "estornado"]);
  });
});
