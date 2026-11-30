import type { Ticket } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { EventNotFoundError, ValidationError } from "@/server/errors";
import { withEventLock } from "@/server/event-lock";
import { newId } from "@/server/ids";
import { CapacityBelowOccupiedError, EventAlreadyPublishedError, EventCancelledError } from "@/server/events/errors";
import {
  createEvent,
  getOwnedEvent,
  isEventEditable,
  listOwnerEvents,
  publishEvent,
  updateEvent,
} from "@/server/events/service";
import { makeEvent, makeOrganizer, makeTicket, randomCode, resetDb } from "../helpers/db";
import { DAY_MS, deferred, localInput, validEventFields } from "../helpers/events";

const row = (id: string) => prisma.event.findUniqueOrThrow({ where: { id } });

/** Campos que não são copiados do ingresso-modelo (gerados de novo ou pelo banco). */
const COPY_OMIT = new Set(["id", "code", "createdAt", "updatedAt"]);

/** Espera até haver uma sessão do Postgres bloqueada aguardando trava (sinal vindo do próprio banco). */
async function waitForBlockedBackend(timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const rows = await prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    if (rows[0].n > 0) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error("nenhuma transação ficou esperando a trava");
}

describe("serviço de eventos", () => {
  beforeEach(resetDb);

  it("criar: nasce rascunho com preço em centavos", async () => {
    const org = await makeOrganizer();
    const event = await createEvent(org.id, validEventFields({ capacity: "2", price: "100,00" }));
    expect(event.id).toMatch(/^evt_[a-z2-7]{12}$/);
    const saved = await row(event.id);
    expect(saved).toMatchObject({ status: "DRAFT", priceCents: 10000, capacity: 2, ownerId: org.id, publishedAt: null });
  });

  it("criar: ignora status e dono vindos do formulário", async () => {
    const org = await makeOrganizer();
    const other = await makeOrganizer();
    const event = await createEvent(org.id, validEventFields({ status: "PUBLISHED", ownerId: other.id, id: "evt_forjado0000" }));
    const saved = await row(event.id);
    expect(saved.status).toBe("DRAFT");
    expect(saved.ownerId).toBe(org.id);
    expect(saved.id).not.toBe("evt_forjado0000");
  });

  it("criar: data no passado", async () => {
    const org = await makeOrganizer();
    const error = await createEvent(org.id, validEventFields({ startsAt: localInput(-DAY_MS) })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).code).toBe("data_passada");
    expect(await prisma.event.count()).toBe(0);
  });

  it("listar: só os eventos do dono, por data", async () => {
    const a = await makeOrganizer();
    const b = await makeOrganizer();
    const later = await makeEvent({ ownerId: a.id, name: "Depois", startsAt: new Date(Date.now() + 20 * DAY_MS) });
    const sooner = await makeEvent({ ownerId: a.id, name: "Antes", startsAt: new Date(Date.now() + 10 * DAY_MS) });
    const ofB = await makeEvent({ ownerId: b.id, name: "De B" });

    expect((await listOwnerEvents(a.id)).map((e) => e.id)).toEqual([sooner.id, later.id]);
    expect((await listOwnerEvents(b.id)).map((e) => e.id)).toEqual([ofB.id]);
  });

  it("obter do dono: outro organizador ou inexistente", async () => {
    const a = await makeOrganizer();
    const b = await makeOrganizer();
    const event = await makeEvent({ ownerId: a.id });
    expect(await getOwnedEvent(b.id, event.id)).toBeNull();
    expect(await getOwnedEvent(a.id, newId("evt"))).toBeNull();
    expect((await getOwnedEvent(a.id, event.id))?.id).toBe(event.id);
  });

  it("editar: atualiza todos os campos", async () => {
    const org = await makeOrganizer();
    const event = await makeEvent({ ownerId: org.id, status: "DRAFT" });
    await updateEvent(org.id, event.id, {
      name: "  Novo Nome ",
      startsAt: "2031-01-10T20:30",
      venue: "Novo Local",
      capacity: "7",
      price: "75,5",
    });
    const saved = await row(event.id);
    expect(saved).toMatchObject({ name: "Novo Nome", venue: "Novo Local", capacity: 7, priceCents: 7550, status: "DRAFT" });
    expect(saved.startsAt.toISOString()).toBe(new Date("2031-01-10T20:30:00-03:00").toISOString());
  });

  it("editar: lotação abaixo das ocupadas (CF-01)", async () => {
    const org = await makeOrganizer();
    const event = await makeEvent({ ownerId: org.id, capacity: 2 });
    for (const status of ["pending", "confirmed", "declined", "cancelled", "refunded"] as const) {
      await makeTicket(event.id, { status });
    }
    const error = await updateEvent(org.id, event.id, validEventFields({ capacity: "1" })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CapacityBelowOccupiedError);
    expect((error as CapacityBelowOccupiedError).occupied).toBe(2);
    expect((await row(event.id)).capacity).toBe(2);
  });

  it("editar: lotação igual às ocupadas e maior são aceitas", async () => {
    const org = await makeOrganizer();
    const event = await makeEvent({ ownerId: org.id, capacity: 2 });
    for (const status of ["pending", "confirmed", "declined", "cancelled", "refunded"] as const) {
      await makeTicket(event.id, { status });
    }
    await updateEvent(org.id, event.id, validEventFields({ capacity: "2" }));
    expect((await row(event.id)).capacity).toBe(2);
    await updateEvent(org.id, event.id, validEventFields({ capacity: "3" }));
    expect((await row(event.id)).capacity).toBe(3);
  });

  it("editar: preço novo não reprecifica ingressos", async () => {
    const org = await makeOrganizer();
    const event = await makeEvent({ ownerId: org.id, priceCents: 10000 });
    await makeTicket(event.id, { status: "pending", pricePaidCents: 10000 });
    await makeTicket(event.id, { status: "confirmed", pricePaidCents: 10000 });
    await updateEvent(org.id, event.id, validEventFields({ price: "150,00" }));
    expect((await row(event.id)).priceCents).toBe(15000);
    const tickets = await prisma.ticket.findMany({ where: { eventId: event.id } });
    expect(tickets).toHaveLength(2);
    expect(tickets.every((t) => t.pricePaidCents === 10000)).toBe(true);
  });

  it("editar: data no passado", async () => {
    const org = await makeOrganizer();
    const event = await makeEvent({ ownerId: org.id });
    await expect(updateEvent(org.id, event.id, validEventFields({ startsAt: localInput(-DAY_MS) }))).rejects.toMatchObject({
      code: "data_passada",
    });
    expect((await row(event.id)).startsAt).toEqual(event.startsAt);
  });

  it("editar: outro organizador ou inexistente", async () => {
    const a = await makeOrganizer();
    const b = await makeOrganizer();
    const event = await makeEvent({ ownerId: a.id });
    const before = await row(event.id);
    await expect(updateEvent(b.id, event.id, validEventFields({ name: "Hackeado" }))).rejects.toBeInstanceOf(EventNotFoundError);
    await expect(updateEvent(a.id, newId("evt"), validEventFields())).rejects.toBeInstanceOf(EventNotFoundError);
    expect(await row(event.id)).toEqual(before);
  });

  it("editar: evento cancelado", async () => {
    const org = await makeOrganizer();
    const event = await makeEvent({ ownerId: org.id, status: "CANCELLED", cancelledAt: new Date() });
    const before = await row(event.id);
    await expect(updateEvent(org.id, event.id, validEventFields({ capacity: "10" }))).rejects.toBeInstanceOf(EventCancelledError);
    await expect(
      updateEvent(org.id, event.id, { name: "", startsAt: localInput(-DAY_MS), venue: "", capacity: "0", price: "abc" }),
    ).rejects.toBeInstanceOf(EventCancelledError);
    expect(await row(event.id)).toEqual(before);
  });

  it("publicar: rascunho vira publicado", async () => {
    const org = await makeOrganizer();
    const event = await makeEvent({ ownerId: org.id, status: "DRAFT" });
    await publishEvent(org.id, event.id);
    const saved = await row(event.id);
    expect(saved.status).toBe("PUBLISHED");
    expect(saved.publishedAt).toBeInstanceOf(Date);
  });

  it("publicar: já publicado", async () => {
    const org = await makeOrganizer();
    const event = await makeEvent({ ownerId: org.id, status: "DRAFT" });
    await publishEvent(org.id, event.id);
    const first = await row(event.id);
    await expect(publishEvent(org.id, event.id)).rejects.toBeInstanceOf(EventAlreadyPublishedError);
    expect((await row(event.id)).publishedAt).toEqual(first.publishedAt);
  });

  it("publicar: outro organizador e cancelado", async () => {
    const a = await makeOrganizer();
    const b = await makeOrganizer();
    const draft = await makeEvent({ ownerId: a.id, status: "DRAFT" });
    const cancelled = await makeEvent({ ownerId: a.id, status: "CANCELLED", cancelledAt: new Date() });
    await expect(publishEvent(b.id, draft.id)).rejects.toBeInstanceOf(EventNotFoundError);
    await expect(publishEvent(a.id, cancelled.id)).rejects.toBeInstanceOf(EventCancelledError);
    expect((await row(draft.id)).status).toBe("DRAFT");
    expect((await row(cancelled.id)).status).toBe("CANCELLED");
  });

  it("trava: redução de lotação espera e enxerga ocupação comprometida", async () => {
    const org = await makeOrganizer();
    const event = await makeEvent({ ownerId: org.id, capacity: 2 });
    // Ingresso confirmado já existente; serve também de modelo para o ingresso que T1 insere.
    const model = await makeTicket(event.id, { status: "confirmed" });
    const modelFields = Object.fromEntries(
      Object.entries(model).filter(([key]) => !COPY_OMIT.has(key)),
    ) as Omit<Ticket, "id" | "code" | "createdAt" | "updatedAt">;

    const order: string[] = [];
    const t1Inserted = deferred();
    const releaseT1 = deferred();

    const t1 = withEventLock(event.id, async (tx) => {
      await tx.ticket.create({
        data: { ...modelFields, id: newId("tkt"), code: randomCode(), status: "pending" },
      });
      t1Inserted.resolve();
      await releaseT1.promise;
    }).then(() => {
      order.push("t1:commit");
    });

    await t1Inserted.promise; // T1 já tem a trava e inseriu o ingresso (ainda sem commit)
    const t2 = updateEvent(org.id, event.id, validEventFields({ capacity: "1" }))
      .then(
        () => null,
        (e: unknown) => e,
      )
      .finally(() => {
        order.push("t2:fim");
      });

    await waitForBlockedBackend(); // T2 está parada na trava do evento
    expect(order).toEqual([]);
    releaseT1.resolve();

    const [, t2Error] = await Promise.all([t1, t2]);
    expect(order).toEqual(["t1:commit", "t2:fim"]);
    expect(t2Error).toBeInstanceOf(CapacityBelowOccupiedError);
    expect((t2Error as CapacityBelowOccupiedError).occupied).toBe(2);
    expect((await row(event.id)).capacity).toBe(2);
  });

  it("isEventEditable", () => {
    expect(isEventEditable("DRAFT")).toBe(true);
    expect(isEventEditable("PUBLISHED")).toBe(true);
    expect(isEventEditable("CANCELLED")).toBe(false);
  });
});
