import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { EventNotFoundError } from "@/server/errors";
import { newId } from "@/server/ids";
import { EventAlreadyCancelledError, EventNotPublishedError, cancelEvent } from "@/server/cancellation";
import { makeEvent, makeOrganizer, makeTicket, resetDb } from "../helpers/db";

const OLD = new Date(Date.now() - 60 * 60 * 1000);

const ticketRows = (eventId: string) =>
  prisma.ticket.findMany({ where: { eventId }, orderBy: { id: "asc" }, select: { id: true, status: true, updatedAt: true, checkedIn: true, checkedInAt: true } });
const eventRow = (id: string) => prisma.event.findUniqueOrThrow({ where: { id } });

// Objetos temporários de banco usados para provocar falhas dentro da transação.
async function dropTestObjects() {
  await prisma.$executeRawUnsafe("DROP TRIGGER IF EXISTS f07_falha ON events");
  await prisma.$executeRawUnsafe("DROP FUNCTION IF EXISTS f07_falha()");
  await prisma.$executeRawUnsafe("DROP SEQUENCE IF EXISTS f07_tentativas");
}

/** Trigger que falha no UPDATE do evento para CANCELLED (depois que os ingressos já mudaram). */
async function createFailingTrigger(body: string) {
  await prisma.$executeRawUnsafe("CREATE SEQUENCE f07_tentativas");
  await prisma.$executeRawUnsafe(`
    CREATE OR REPLACE FUNCTION f07_falha() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      ${body}
      RETURN NEW;
    END $$`);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER f07_falha BEFORE UPDATE ON events
    FOR EACH ROW WHEN (NEW.status = 'CANCELLED') EXECUTE FUNCTION f07_falha()`);
}

/** Quantas vezes o trigger rodou (nextval não é desfeito pelo rollback). */
async function triggerRuns(): Promise<number> {
  const [row] = await prisma.$queryRawUnsafe<{ last_value: bigint; is_called: boolean }[]>(
    "SELECT last_value, is_called FROM f07_tentativas",
  );
  return row.is_called ? Number(row.last_value) : 0;
}

describe("cancelEvent (F07)", () => {
  beforeEach(resetDb);
  afterEach(dropTestObjects);

  it("publicado: estorna e cancela (CA01, CA03)", async () => {
    const event = await makeEvent({ capacity: 10 });
    const checkedAt = new Date(Date.now() - 10 * 60 * 1000);
    const c1 = await makeTicket(event.id, { status: "confirmed", updatedAt: OLD });
    const c2 = await makeTicket(event.id, { status: "confirmed", checkedIn: true, checkedInAt: checkedAt, updatedAt: OLD });
    const p1 = await makeTicket(event.id, { status: "pending", updatedAt: OLD });
    const d1 = await makeTicket(event.id, { status: "declined", updatedAt: OLD });
    const x1 = await makeTicket(event.id, { status: "cancelled", updatedAt: OLD });
    const r1 = await makeTicket(event.id, { status: "refunded", updatedAt: OLD });

    const result = await cancelEvent(event.ownerId, event.id);
    expect(result).toEqual({ refunded: 2, cancelled: 1 });

    const after = await eventRow(event.id);
    expect(after.status).toBe("CANCELLED");
    expect(after.cancelledAt).not.toBeNull();

    const byId = new Map((await ticketRows(event.id)).map((t) => [t.id, t]));
    expect(byId.get(c1.id)?.status).toBe("refunded");
    expect(byId.get(c2.id)).toMatchObject({ status: "refunded", checkedIn: true, checkedInAt: checkedAt });
    expect(byId.get(p1.id)?.status).toBe("cancelled");
    for (const changed of [c1, c2, p1]) {
      expect(byId.get(changed.id)!.updatedAt.getTime()).toBeGreaterThan(OLD.getTime());
    }
    for (const [orig, status] of [[d1, "declined"], [x1, "cancelled"], [r1, "refunded"]] as const) {
      expect(byId.get(orig.id)).toMatchObject({ status, updatedAt: OLD });
    }
  });

  it("rascunho recusado (CA01)", async () => {
    const event = await makeEvent({ status: "DRAFT" });
    const ticket = await makeTicket(event.id, { status: "pending", updatedAt: OLD });
    const before = await eventRow(event.id);

    const err = await cancelEvent(event.ownerId, event.id).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EventNotPublishedError);
    expect((err as Error).message).toBe("Apenas eventos publicados podem ser cancelados");
    expect(await eventRow(event.id)).toEqual(before);
    expect(await ticketRows(event.id)).toEqual([expect.objectContaining({ id: ticket.id, status: "pending", updatedAt: OLD })]);
  });

  it("já cancelado", async () => {
    const event = await makeEvent();
    await makeTicket(event.id, { status: "confirmed" });
    await cancelEvent(event.ownerId, event.id);
    const first = await eventRow(event.id);
    const firstTickets = await ticketRows(event.id);

    const err = await cancelEvent(event.ownerId, event.id).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EventAlreadyCancelledError);
    expect((err as Error).message).toBe("Este evento já foi cancelado");
    const second = await eventRow(event.id);
    expect(second.updatedAt).toEqual(first.updatedAt);
    expect(second.cancelledAt).toEqual(first.cancelledAt);
    expect(await ticketRows(event.id)).toEqual(firstTickets);
  });

  it("outro dono (CA06)", async () => {
    const event = await makeEvent();
    await makeTicket(event.id, { status: "confirmed", updatedAt: OLD });
    await makeTicket(event.id, { status: "pending", updatedAt: OLD });
    const other = await makeOrganizer();
    const before = await eventRow(event.id);
    const beforeTickets = await ticketRows(event.id);

    await expect(cancelEvent(other.id, event.id)).rejects.toBeInstanceOf(EventNotFoundError);
    expect(await eventRow(event.id)).toEqual(before);
    expect(before.status).toBe("PUBLISHED");
    expect(await ticketRows(event.id)).toEqual(beforeTickets);
  });

  it("inexistente", async () => {
    const owner = await makeOrganizer();
    await expect(cancelEvent(owner.id, newId("evt"))).rejects.toBeInstanceOf(EventNotFoundError);
  });

  it("só o próprio evento", async () => {
    const owner = await makeOrganizer();
    const target = await makeEvent({ ownerId: owner.id });
    const sibling = await makeEvent({ ownerId: owner.id });
    await makeTicket(target.id, { status: "confirmed" });
    await makeTicket(sibling.id, { status: "confirmed", updatedAt: OLD });
    await makeTicket(sibling.id, { status: "pending", updatedAt: OLD });
    const siblingBefore = await ticketRows(sibling.id);

    expect(await cancelEvent(owner.id, target.id)).toEqual({ refunded: 1, cancelled: 0 });
    expect(await ticketRows(sibling.id)).toEqual(siblingBefore);
    expect((await eventRow(sibling.id)).status).toBe("PUBLISHED");
  });

  it("rollback completo", async () => {
    const event = await makeEvent();
    await makeTicket(event.id, { status: "confirmed", updatedAt: OLD });
    await makeTicket(event.id, { status: "pending", updatedAt: OLD });
    const beforeTickets = await ticketRows(event.id);
    await createFailingTrigger("RAISE EXCEPTION 'falha simulada no cancelamento';");
    try {
      await expect(cancelEvent(event.ownerId, event.id)).rejects.toThrow(/falha simulada/);
      const after = await eventRow(event.id);
      expect(after.status).toBe("PUBLISHED");
      expect(after.cancelledAt).toBeNull();
      expect(await ticketRows(event.id)).toEqual(beforeTickets);
    } finally {
      await dropTestObjects();
    }
  });

  it("repete em deadlock", async () => {
    const event = await makeEvent();
    const confirmed = await makeTicket(event.id, { status: "confirmed" });
    const pending = await makeTicket(event.id, { status: "pending" });
    await createFailingTrigger(
      "IF nextval('f07_tentativas') = 1 THEN RAISE EXCEPTION 'deadlock simulado' USING ERRCODE = '40P01'; END IF;",
    );
    try {
      expect(await cancelEvent(event.ownerId, event.id)).toEqual({ refunded: 1, cancelled: 1 });
      expect(await triggerRuns()).toBe(2);
      expect((await eventRow(event.id)).status).toBe("CANCELLED");
      const byId = new Map((await ticketRows(event.id)).map((t) => [t.id, t.status]));
      expect(byId.get(confirmed.id)).toBe("refunded");
      expect(byId.get(pending.id)).toBe("cancelled");
    } finally {
      await dropTestObjects();
    }
  });

  it("não repete outros erros", async () => {
    const event = await makeEvent();
    await makeTicket(event.id, { status: "confirmed" });
    await createFailingTrigger("PERFORM nextval('f07_tentativas'); RAISE EXCEPTION 'erro comum';");
    try {
      await expect(cancelEvent(event.ownerId, event.id)).rejects.toThrow(/erro comum/);
      expect(await triggerRuns()).toBe(1);
      expect((await eventRow(event.id)).status).toBe("PUBLISHED");
    } finally {
      await dropTestObjects();
    }
  });
});
