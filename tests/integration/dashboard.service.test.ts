import { beforeEach, describe, expect, it } from "vitest";
import { getEventDashboard, toDashboardRows } from "@/server/dashboard";
import { prisma } from "@/server/db";
import { EventNotFoundError } from "@/server/errors";
import { updateEvent } from "@/server/events/service";
import { applyDueGatewayResponses } from "@/server/gateway/worker";
import { SoldOutError, purchaseTicket, type PurchaseInput } from "@/server/purchase";
import { getSeatSummary } from "@/server/seats";
import { createSignal } from "../helpers/async";
import { makeEvent, makeOrganizer, makeTicket, resetDb } from "../helpers/db";
import { validEventFields } from "../helpers/events";

const APPROVE = "4000000000000001";
const inOneHour = () => new Date(Date.now() + 60 * 60 * 1000);

function buy(eventId: string, email: string, channel: PurchaseInput["channel"]) {
  return purchaseTicket({ eventId, buyerEmail: email, cardNumber: APPROVE, channel });
}

/** Dispara `n` compras presas atrás de um sinal explícito e liberadas juntas. */
async function burst(eventId: string, n: number, channel: PurchaseInput["channel"]) {
  const start = createSignal();
  const calls = Array.from({ length: n }, (_, i) =>
    start.reached.then(() => buy(eventId, `rajada+${i}@teste.dev`, channel)),
  );
  start.signal();
  const results = await Promise.allSettled(calls);
  const ok = results.filter((r) => r.status === "fulfilled").length;
  const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  const soldOut = rejected.filter((r) => r.reason instanceof SoldOutError).length;
  return { ok, soldOut, others: rejected.length - soldOut };
}

describe("getEventDashboard (R12)", () => {
  beforeEach(resetDb);

  it("evento sem ingressos", async () => {
    const event = await makeEvent({ capacity: 5 });
    expect(await getEventDashboard(event.id)).toEqual({
      confirmed: 0,
      pending: 0,
      checkedIn: 0,
      available: 5,
      revenueCents: 0,
      refunded: 0,
    });
  });

  it("evento inexistente", async () => {
    await expect(getEventDashboard("evt_inexistente")).rejects.toBeInstanceOf(EventNotFoundError);
  });

  it("definições de R12 (CA06)", async () => {
    const event = await makeEvent({ capacity: 10 });
    await makeTicket(event.id, { status: "confirmed", pricePaidCents: 10_000 });
    await makeTicket(event.id, { status: "confirmed", pricePaidCents: 15_000, checkedIn: true, checkedInAt: new Date() });
    await makeTicket(event.id, { status: "pending" });
    await makeTicket(event.id, { status: "declined" });
    await makeTicket(event.id, { status: "cancelled" });
    await makeTicket(event.id, { status: "refunded" });
    expect(await getEventDashboard(event.id)).toEqual({
      confirmed: 2,
      pending: 1,
      checkedIn: 1,
      available: 7,
      revenueCents: 25_000,
      refunded: 1,
    });
  });

  it("estornados fora da receita; declined e cancelled em nada (CA08)", async () => {
    const event = await makeEvent({ capacity: 10 });
    await makeTicket(event.id, { status: "confirmed", pricePaidCents: 10_000 });
    const before = await getEventDashboard(event.id);
    expect(before).toEqual({ confirmed: 1, pending: 0, checkedIn: 0, available: 9, revenueCents: 10_000, refunded: 0 });

    await makeTicket(event.id, { status: "declined", pricePaidCents: 77_700 });
    await makeTicket(event.id, { status: "cancelled", pricePaidCents: 55_500 });
    expect(await getEventDashboard(event.id)).toEqual(before);

    await makeTicket(event.id, { status: "refunded", pricePaidCents: 99_900 });
    await makeTicket(event.id, { status: "pending", pricePaidCents: 33_300 });
    expect(await getEventDashboard(event.id)).toEqual({
      confirmed: 1,
      pending: 1,
      checkedIn: 0,
      available: 8,
      revenueCents: 10_000,
      refunded: 1,
    });
  });

  it("check-in com pending não conta", async () => {
    const event = await makeEvent({ capacity: 5 });
    await makeTicket(event.id, { status: "pending", checkedIn: true, checkedInAt: new Date() });
    const d = await getEventDashboard(event.id);
    expect(d.checkedIn).toBe(0);
    expect(d.pending).toBe(1);
  });

  it("evento cancelado (provedor de CF-18)", async () => {
    const event = await makeEvent({ capacity: 5 });
    await makeTicket(event.id, { status: "refunded", pricePaidCents: 10_000, checkedIn: true, checkedInAt: new Date() });
    await makeTicket(event.id, { status: "cancelled", pricePaidCents: 10_000 });
    await prisma.event.update({ where: { id: event.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    const d = await getEventDashboard(event.id);
    expect(d).toEqual({ confirmed: 0, pending: 0, checkedIn: 0, available: 0, revenueCents: 0, refunded: 1 });
    expect(toDashboardRows(d).find((r) => r.key === "receita")?.value).toBe("R$ 0,00");
  });

  it("só o próprio evento", async () => {
    const owner = await makeOrganizer();
    const event = await makeEvent({ ownerId: owner.id, capacity: 5 });
    const other = await makeEvent({ ownerId: owner.id, capacity: 5 });
    await makeTicket(other.id, { status: "confirmed", checkedIn: true, checkedInAt: new Date() });
    await makeTicket(other.id, { status: "refunded" });
    await makeTicket(other.id, { status: "pending" });
    expect(await getEventDashboard(event.id)).toEqual({
      confirmed: 0,
      pending: 0,
      checkedIn: 0,
      available: 5,
      revenueCents: 0,
      refunded: 0,
    });
  });

  it("preço mudado entre as compras (CA07, CF-11)", async () => {
    const owner = await makeOrganizer();
    const event = await makeEvent({ ownerId: owner.id, capacity: 2, priceCents: 10_000 });
    await buy(event.id, "web@exemplo.com", "web");
    await buy(event.id, "parceiro@exemplo.com", "partner");
    await updateEvent(owner.id, event.id, validEventFields({ price: "150,00", capacity: "3" }));
    await buy(event.id, "parceiro2@exemplo.com", "partner");
    await applyDueGatewayResponses(prisma, inOneHour());

    const prices = (await prisma.ticket.findMany({ where: { eventId: event.id }, orderBy: { createdAt: "asc" } })).map(
      (t) => t.pricePaidCents,
    );
    expect(prices).toEqual([10_000, 10_000, 15_000]);

    const d = await getEventDashboard(event.id);
    expect(d.revenueCents).toBe(35_000);
    expect(d.confirmed).toBe(3);
    expect(d.available).toBe(0);
    expect(toDashboardRows(d).find((r) => r.key === "receita")?.value).toBe("R$ 350,00");
  });

  it("dois canais e rajada (CF-12)", { timeout: 60_000 }, async () => {
    const event = await makeEvent({ capacity: 5 });
    await buy(event.id, "web1@exemplo.com", "web");
    await buy(event.id, "web2@exemplo.com", "web");
    const result = await burst(event.id, 30, "partner");
    expect(result).toEqual({ ok: 3, soldOut: 27, others: 0 });
    await applyDueGatewayResponses(prisma, inOneHour());

    const d = await getEventDashboard(event.id);
    expect(d).toMatchObject({ confirmed: 5, pending: 0, available: 0, revenueCents: 50_000 });
    const channels = await prisma.ticket.groupBy({
      by: ["channel"],
      where: { eventId: event.id, status: "confirmed" },
      _count: { _all: true },
    });
    expect(Object.fromEntries(channels.map((c) => [c.channel, c._count._all]))).toEqual({ web: 2, partner: 3 });
  });

  it("rajada pura (CF-12)", { timeout: 60_000 }, async () => {
    const event = await makeEvent({ capacity: 5 });
    const result = await burst(event.id, 30, "partner");
    expect(result).toEqual({ ok: 5, soldOut: 25, others: 0 });
    const beforeWorker = await getEventDashboard(event.id);
    expect(beforeWorker.confirmed + beforeWorker.pending).toBe(5);
    expect(beforeWorker.available).toBe(0);

    await applyDueGatewayResponses(prisma, inOneHour());
    expect(await getEventDashboard(event.id)).toMatchObject({ confirmed: 5, pending: 0, available: 0 });
  });

  it("snapshot consistente", async () => {
    const event = await makeEvent({ capacity: 10 });
    await makeTicket(event.id, { status: "confirmed" });
    await makeTicket(event.id, { status: "confirmed" });
    await makeTicket(event.id, { status: "pending" });
    await makeTicket(event.id, { status: "declined" });
    const d = await getEventDashboard(event.id);
    const seats = await getSeatSummary(prisma, event.id);
    expect(d.confirmed + d.pending).toBe(seats.occupied);
    expect(d.available).toBe(seats.available);
  });
});
