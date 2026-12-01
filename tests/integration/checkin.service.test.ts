import { beforeEach, describe, expect, it } from "vitest";
import { checkInTicket, type CheckinResult } from "@/server/checkin";
import { prisma, type Db } from "@/server/db";
import { EventNotFoundError } from "@/server/errors";
import { withEventLock } from "@/server/event-lock";
import { applyDueGatewayResponses } from "@/server/gateway/worker";
import { purchaseTicket } from "@/server/purchase";
import { createSignal, waitFor } from "../helpers/async";
import { makeEvent, makeOrganizer, makeTicket, resetDb } from "../helpers/db";

const ticketRow = (id: string) => prisma.ticket.findUniqueOrThrow({ where: { id } });

/** Há uma sessão (além desta) esperando lock de linha: o UPDATE do check-in ficou bloqueado. */
async function checkinWaitingForLock(): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM pg_stat_activity
    WHERE pid <> pg_backend_pid() AND state = 'active' AND wait_event_type = 'Lock'
      AND query ILIKE 'UPDATE%tickets%'`;
  return Number(rows[0]?.n ?? 0) > 0;
}

/** Banco que falha em qualquer acesso: prova que o serviço não consultou nada. */
const noDb = new Proxy({}, {
  get() {
    throw new Error("acesso inesperado ao banco");
  },
}) as Db;

describe("checkInTicket (R10)", () => {
  beforeEach(resetDb);

  async function setup() {
    const owner = await makeOrganizer();
    const event = await makeEvent({ ownerId: owner.id, capacity: 50 });
    return { owner, event, check: (code: unknown) => checkInTicket({ ownerId: owner.id, eventId: event.id, code }) };
  }

  it("vazio: sem consulta", async () => {
    const { owner, event } = await setup();
    const ticket = await makeTicket(event.id, { status: "confirmed" });
    expect(await checkInTicket({ ownerId: owner.id, eventId: event.id, code: "   " }, noDb)).toBe("vazio");
    expect(await checkInTicket({ ownerId: owner.id, eventId: event.id, code: undefined }, noDb)).toBe("vazio");
    expect(await ticketRow(ticket.id)).toEqual(ticket);
  });

  it("inválido: inexistente (CA01)", async () => {
    const { check } = await setup();
    expect(await check("ZZZZZZZZ")).toBe("invalido");
    expect(await check("zzzzzzzz")).toBe("invalido");
    expect(await check("X".repeat(65))).toBe("invalido");
  });

  it("inválido: de outro evento do mesmo dono (CA01)", async () => {
    const { owner, check } = await setup();
    const e2 = await makeEvent({ ownerId: owner.id });
    const other = await makeTicket(e2.id, { status: "confirmed" });
    expect(await check(other.code)).toBe("invalido");
    expect((await ticketRow(other.id)).checkedIn).toBe(false);
  });

  it("inválido: de evento de outro organizador (CF-10)", async () => {
    const { check } = await setup();
    const eventB = await makeEvent();
    const ticketB = await makeTicket(eventB.id, { status: "confirmed" });
    expect(await check(ticketB.code)).toBe("invalido");
    expect(await ticketRow(ticketB.id)).toEqual(ticketB);
  });

  it("não confirmado: pending e declined (CA02)", async () => {
    const { event, check } = await setup();
    const pending = await makeTicket(event.id, { status: "pending" });
    const declined = await makeTicket(event.id, { status: "declined" });
    expect(await check(pending.code)).toBe("nao_confirmado");
    expect(await check(declined.code)).toBe("nao_confirmado");
    expect((await ticketRow(pending.id)).checkedIn).toBe(false);
    expect((await ticketRow(declined.id)).checkedIn).toBe(false);
  });

  it("liberada e depois utilizado (CA03)", async () => {
    const { event, check } = await setup();
    const ticket = await makeTicket(event.id, { status: "confirmed" });
    const typed = `  ${ticket.code.slice(0, 4).toLowerCase()} ${ticket.code.slice(4).toLowerCase()} `;
    expect(await check(typed)).toBe("liberada");
    const after = await ticketRow(ticket.id);
    expect(after.checkedIn).toBe(true);
    expect(after.checkedInAt).toBeInstanceOf(Date);
    expect(after.status).toBe("confirmed");

    expect(await check(ticket.code)).toBe("utilizado");
    expect((await ticketRow(ticket.id)).checkedInAt).toEqual(after.checkedInAt);
  });

  it("cancelado: ordem de R10 (CA04)", async () => {
    const { owner, event, check } = await setup();
    const tickets = [
      await makeTicket(event.id, { status: "confirmed" }),
      await makeTicket(event.id, { status: "confirmed", checkedIn: true, checkedInAt: new Date() }),
      await makeTicket(event.id, { status: "pending" }),
      await makeTicket(event.id, { status: "refunded" }),
      await makeTicket(event.id, { status: "cancelled" }),
    ];
    const other = await makeTicket((await makeEvent({ ownerId: owner.id })).id, { status: "confirmed" });
    await prisma.event.update({ where: { id: event.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });

    for (const t of tickets) expect(await check(t.code)).toBe("evento_cancelado");
    expect(await check(other.code)).toBe("invalido");
    for (const t of tickets) expect(await ticketRow(t.id)).toEqual(t);
    expect(await ticketRow(other.id)).toEqual(other);
  });

  it("refunded/cancelled em evento ativo", async () => {
    const { event, check } = await setup();
    const refunded = await makeTicket(event.id, { status: "refunded" });
    const cancelled = await makeTicket(event.id, { status: "cancelled" });
    expect(await check(refunded.code)).toBe("nao_confirmado");
    expect(await check(cancelled.code)).toBe("nao_confirmado");
  });

  it("concorrência: duas validações simultâneas (CA05)", async () => {
    const { event, check } = await setup();
    for (let rodada = 0; rodada < 20; rodada++) {
      const ticket = await makeTicket(event.id, { status: "confirmed" });
      const go = createSignal();
      const calls = [go.reached.then(() => check(ticket.code)), go.reached.then(() => check(ticket.code))];
      go.signal();
      const results = (await Promise.all(calls)).sort();
      expect(results, `rodada ${rodada}`).toEqual(["liberada", "utilizado"]);
      expect((await ticketRow(ticket.id)).checkedIn).toBe(true);
    }
  });

  it("concorrência: dez validações simultâneas", async () => {
    const { event, check } = await setup();
    const ticket = await makeTicket(event.id, { status: "confirmed" });
    const go = createSignal();
    const calls = Array.from({ length: 10 }, () => go.reached.then(() => check(ticket.code)));
    go.signal();
    const results = await Promise.all(calls);
    const count = (r: CheckinResult) => results.filter((x) => x === r).length;
    expect(count("liberada")).toBe(1);
    expect(count("utilizado")).toBe(9);
    const after = await ticketRow(ticket.id);
    expect(after.checkedIn).toBe(true);
    expect(after.checkedInAt).toBeInstanceOf(Date);
  });

  it("concorrência: espera o lock e reavalia", async () => {
    const { event, check } = await setup();
    const ticket = await makeTicket(event.id, { status: "confirmed" });
    const order: string[] = [];
    const locked = createSignal();

    const t1 = prisma
      .$transaction(
        async (tx) => {
          await tx.$executeRaw`UPDATE tickets SET updated_at = now() WHERE id = ${ticket.id}`;
          locked.signal();
          await waitFor(checkinWaitingForLock, { message: "check-in bloqueado no lock da linha" });
          await tx.$executeRaw`UPDATE tickets SET checked_in = true, checked_in_at = now() WHERE id = ${ticket.id}`;
        },
        { timeout: 15_000 },
      )
      .then(() => order.push("t1:commit"));

    await locked.reached;
    const result = await check(ticket.code).then((r) => {
      order.push("checkin:fim");
      return r;
    });
    await t1;

    expect(result).toBe("utilizado");
    expect(order).toEqual(["t1:commit", "checkin:fim"]);
  });

  it("corrida com cancelamento (provedor de CF-18)", async () => {
    const { event, check } = await setup();
    const ticket = await makeTicket(event.id, { status: "confirmed" });
    const locked = createSignal();

    const t1 = prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`UPDATE tickets SET updated_at = now() WHERE id = ${ticket.id}`;
        await tx.event.update({ where: { id: event.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
        await tx.ticket.update({ where: { id: ticket.id }, data: { status: "refunded" } });
        locked.signal();
        await waitFor(checkinWaitingForLock, { message: "check-in bloqueado no lock da linha" });
      },
      { timeout: 15_000 },
    );

    await locked.reached;
    const result = await check(ticket.code);
    await t1;

    expect(result).toBe("evento_cancelado");
    const after = await ticketRow(ticket.id);
    expect(after.checkedIn).toBe(false);
    expect(after.checkedInAt).toBeNull();
    expect(after.status).toBe("refunded");
  });

  it("worker muda o resultado (CF-13)", async () => {
    const { event, check } = await setup();
    const purchased = await purchaseTicket({
      eventId: event.id,
      buyerEmail: "comprador@exemplo.com",
      cardNumber: "4000000000000001",
      channel: "web",
    });
    expect(await check(purchased.code)).toBe("nao_confirmado");
    await applyDueGatewayResponses(prisma, new Date(Date.now() + 60 * 60 * 1000));
    expect((await ticketRow(purchased.id)).status).toBe("confirmed");
    expect(await check(purchased.code)).toBe("liberada");
  });

  it("outro dono: nada marcado (CA09)", async () => {
    const { event } = await setup();
    const ownerB = await makeOrganizer();
    const ticket = await makeTicket(event.id, { status: "confirmed" });
    await expect(checkInTicket({ ownerId: ownerB.id, eventId: event.id, code: ticket.code })).rejects.toBeInstanceOf(
      EventNotFoundError,
    );
    await expect(checkInTicket({ ownerId: ownerB.id, eventId: "evt_inexistente", code: ticket.code })).rejects.toBeInstanceOf(
      EventNotFoundError,
    );
    expect(await ticketRow(ticket.id)).toEqual(ticket);
  });

  it("não usa a trava do evento", async () => {
    const { event, check } = await setup();
    const ticket = await makeTicket(event.id, { status: "confirmed" });
    const locked = createSignal();
    const release = createSignal();
    const order: string[] = [];

    const lock = withEventLock(event.id, async () => {
      locked.signal();
      await release.reached;
      order.push("trava:liberada");
    });

    await locked.reached;
    const result = await check(ticket.code);
    order.push("checkin:fim");
    release.signal();
    await lock;

    expect(result).toBe("liberada");
    expect(order).toEqual(["checkin:fim", "trava:liberada"]);
  });
});
