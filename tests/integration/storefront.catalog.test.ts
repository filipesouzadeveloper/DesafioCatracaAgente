import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { getSeatSummary } from "@/server/seats";
import { getStorefrontEvent, listStorefrontEvents } from "@/server/storefront/catalog";
import { listMyTickets } from "@/server/storefront/my-tickets";
import { makeEvent, makeTicket, makeUser, resetDb } from "../helpers/db";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("catálogo da vitrine", () => {
  beforeEach(resetDb);

  it("catálogo: só publicados (CA01, CF-04)", async () => {
    const draft = await makeEvent({ status: "DRAFT", name: "Rascunho" });
    const published = await makeEvent({ status: "PUBLISHED", name: "Publicado" });
    const cancelled = await makeEvent({ status: "CANCELLED", name: "Cancelado" });

    const list = await listStorefrontEvents(prisma);
    expect(list.map((e) => e.id)).toEqual([published.id]);

    expect(await getStorefrontEvent(prisma, draft.id)).toBeNull();
    expect(await getStorefrontEvent(prisma, cancelled.id)).toBeNull();
    expect(await getStorefrontEvent(prisma, "evt_naoexiste0000")).toBeNull();
    expect((await getStorefrontEvent(prisma, published.id))?.name).toBe("Publicado");
  });

  it("catálogo: rascunho aparece depois de publicado (CF-04)", async () => {
    const event = await makeEvent({
      status: "DRAFT",
      name: "Show F04",
      venue: "Bar F04",
      priceCents: 12_345,
      capacity: 7,
    });
    expect(await listStorefrontEvents(prisma)).toEqual([]);

    await prisma.event.update({ where: { id: event.id }, data: { status: "PUBLISHED" } });

    const expected = {
      id: event.id,
      name: "Show F04",
      startsAt: event.startsAt,
      venue: "Bar F04",
      priceCents: 12_345,
      capacity: 7,
      availableSeats: 7,
    };
    expect(await listStorefrontEvents(prisma)).toEqual([expected]);
    expect(await getStorefrontEvent(prisma, event.id)).toEqual(expected);
  });

  it("catálogo: ordem por data", async () => {
    const base = Date.now() + 10 * DAY_MS;
    const late = await makeEvent({ name: "Tarde", startsAt: new Date(base + 2 * DAY_MS) });
    const tieA = await makeEvent({ name: "Empate A", startsAt: new Date(base + DAY_MS), createdAt: new Date(1000) });
    const early = await makeEvent({ name: "Cedo", startsAt: new Date(base) });
    const tieB = await makeEvent({ name: "Empate B", startsAt: new Date(base + DAY_MS), createdAt: new Date(2000) });

    const ids = (await listStorefrontEvents(prisma)).map((e) => e.id);
    expect(ids).toEqual([early.id, tieA.id, tieB.id, late.id]);
  });

  it("catálogo: vagas pela regra do F01 (CA01)", async () => {
    const event = await makeEvent({ capacity: 5 });
    for (const status of ["pending", "confirmed", "declined", "cancelled", "refunded"] as const) {
      await makeTicket(event.id, { status });
    }
    const listed = (await listStorefrontEvents(prisma))[0];
    const single = await getStorefrontEvent(prisma, event.id);
    const summary = await getSeatSummary(prisma, event.id);

    expect(listed.availableSeats).toBe(3);
    expect(single?.availableSeats).toBe(3);
    expect(summary.available).toBe(3);
  });

  it("catálogo: evento lotado tem 0 vagas", async () => {
    const event = await makeEvent({ capacity: 1 });
    await makeTicket(event.id, { status: "pending" });
    expect((await getStorefrontEvent(prisma, event.id))?.availableSeats).toBe(0);
  });
});

describe("meus ingressos", () => {
  beforeEach(resetDb);

  it("meus ingressos: só do participante e mais recente primeiro (CA07)", async () => {
    const ana = await makeUser({ name: "Ana" });
    const bia = await makeUser({ name: "Bia" });
    const e1 = await makeEvent({ name: "Evento 1", venue: "Local 1" });
    const e2 = await makeEvent({ name: "Evento 2", venue: "Local 2" });

    const t1 = await makeTicket(e1.id, { userId: ana.id, channel: "web", status: "confirmed", createdAt: new Date(1000) });
    const t2 = await makeTicket(e2.id, { userId: ana.id, channel: "web", status: "pending", createdAt: new Date(3000) });
    const t3 = await makeTicket(e1.id, { userId: ana.id, channel: "web", status: "refunded", createdAt: new Date(2000) });
    const other = await makeTicket(e1.id, { userId: bia.id, channel: "web", status: "declined" });
    await makeTicket(e2.id, { status: "pending" }); // parceiro, sem conta

    const anaRows = await listMyTickets(prisma, ana.id);
    expect(anaRows.map((r) => r.code)).toEqual([t2.code, t3.code, t1.code]);
    expect(anaRows.map((r) => r.statusLabel)).toEqual(["pendente", "estornado", "confirmado"]);
    expect(anaRows[0]).toEqual({
      id: t2.id,
      code: t2.code,
      status: "pending",
      statusLabel: "pendente",
      createdAt: t2.createdAt,
      event: { id: e2.id, name: "Evento 2", startsAt: e2.startsAt, venue: "Local 2" },
    });

    const biaRows = await listMyTickets(prisma, bia.id);
    expect(biaRows.map((r) => r.code)).toEqual([other.code]);
    expect(biaRows[0].statusLabel).toBe("recusado");

    expect(await listMyTickets(prisma, (await makeUser()).id)).toEqual([]);
  });
});
