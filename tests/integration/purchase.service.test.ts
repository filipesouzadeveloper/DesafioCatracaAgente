import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { withEventLock } from "@/server/event-lock";
import { newId } from "@/server/ids";
import {
  EventNotAvailableError,
  InvalidCardError,
  SoldOutError,
  getTicket,
  isPurchaseError,
  listEventTickets,
  listUserTickets,
  purchaseTicket,
  type PurchaseInput,
} from "@/server/purchase";
import { TICKET_CODE_PATTERN, generateTicketCode } from "@/server/purchase/code";
import { TicketCodeGenerationError } from "@/server/purchase/errors";
import { getSeatSummary } from "@/server/seats";
import { createSignal, waitFor } from "../helpers/async";
import { makeEvent, makeTicket, makeUser, randomCode, resetDb } from "../helpers/db";

const CODE_REGEX = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;

function input(eventId: string, overrides: Partial<PurchaseInput> = {}): PurchaseInput {
  return {
    eventId,
    buyerEmail: "comprador@exemplo.com",
    cardNumber: "4000000000000001",
    channel: "partner",
    ...overrides,
  };
}

async function capture(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error("esperava uma exceção");
}

const ticketCount = (eventId: string) => prisma.ticket.count({ where: { eventId } });
const deltaMs = (row: { gatewayRespondAt: Date; createdAt: Date }) =>
  row.gatewayRespondAt.getTime() - row.createdAt.getTime();

describe("purchaseTicket", () => {
  beforeEach(resetDb);

  it("purchase: compra válida (CA01)", async () => {
    const event = await makeEvent({ priceCents: 10_000, capacity: 2 });
    const started = performance.now();
    const ticket = await purchaseTicket(input(event.id, { cardNumber: "4000000000000003" }), { delayScale: 1 });
    const elapsed = performance.now() - started;

    expect(elapsed).toBeLessThan(1_000);
    expect(ticket.status).toBe("pending");
    expect(ticket.id).toMatch(/^tkt_[a-z2-7]{12}$/);
    expect(ticket.code).toMatch(CODE_REGEX);
    expect(ticket.pricePaidCents).toBe(10_000);
    expect(ticket.eventId).toBe(event.id);
    expect(ticket.userId).toBeNull();
    expect(ticket).not.toHaveProperty("gatewayOutcome");

    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(row.status).toBe("pending");
    expect(row.gatewayOutcome).toBe("approved");
    // created_at vem do início da transação no banco; o momento é calculado logo depois, na trava.
    expect(deltaMs(row)).toBeGreaterThanOrEqual(30_000 - 50);
    expect(deltaMs(row)).toBeLessThanOrEqual(40_000 + 500);
  });

  it("purchase: preço congelado (R03)", async () => {
    const event = await makeEvent({ priceCents: 10_000 });
    const first = await purchaseTicket(input(event.id));
    await prisma.event.update({ where: { id: event.id }, data: { priceCents: 15_000 } });
    const second = await purchaseTicket(input(event.id));

    expect(first.pricePaidCents).toBe(10_000);
    expect(second.pricePaidCents).toBe(15_000);
    const rows = await prisma.ticket.findMany({ where: { eventId: event.id }, orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => r.pricePaidCents)).toEqual([10_000, 15_000]);
  });

  it("purchase: e-mail, canal e participante", async () => {
    const event = await makeEvent();
    const user = await makeUser();
    const ticket = await purchaseTicket(
      input(event.id, { channel: "web", userId: user.id, buyerEmail: "  Ana.Silva@Exemplo.COM " }),
    );
    expect(ticket).toMatchObject({ channel: "web", userId: user.id, buyerEmail: "ana.silva@exemplo.com" });
    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(row).toMatchObject({ channel: "web", userId: user.id, buyerEmail: "ana.silva@exemplo.com" });
  });

  it("purchase: recusa e-mail vazio e canal inválido sem criar ingresso", async () => {
    const event = await makeEvent();
    expect(await capture(purchaseTicket(input(event.id, { buyerEmail: "   " })))).toMatchObject({
      code: "invalid_buyer_email",
    });
    expect(await capture(purchaseTicket(input(event.id, { buyerEmail: `${"a".repeat(250)}@x.dev` })))).toMatchObject({
      code: "invalid_buyer_email",
    });
    expect(
      await capture(purchaseTicket(input(event.id, { channel: "balcao" as PurchaseInput["channel"] }))),
    ).toMatchObject({ code: "invalid_channel" });
    expect(await ticketCount(event.id)).toBe(0);
  });

  it("purchase: pendente ocupa vaga (CA03)", async () => {
    const event = await makeEvent({ capacity: 1 });
    const first = await purchaseTicket(input(event.id, { channel: "partner", cardNumber: "4000000000000003" }));
    expect(first.status).toBe("pending");

    const err = await capture(purchaseTicket(input(event.id, { channel: "web", buyerEmail: "outro@exemplo.com" })));
    expect(err).toBeInstanceOf(SoldOutError);
    expect(isPurchaseError(err) && err.code).toBe("sold_out");
    expect(await ticketCount(event.id)).toBe(1);
    expect((await getSeatSummary(prisma, event.id)).available).toBe(0);
  });

  it.each([
    ["400000000000001"],
    ["40000000000000011"],
    ["400000000000000A"],
    ["4000 0000 0000 0001"],
    ["4000-0000-0000-0001"],
    [""],
  ])("purchase: cartão inválido (CA04) — %j", async (card) => {
    const event = await makeEvent();
    const err = await capture(purchaseTicket(input(event.id, { cardNumber: card })));
    expect(err).toBeInstanceOf(InvalidCardError);
    expect((err as InvalidCardError).code).toBe("invalid_card");
    expect(await ticketCount(event.id)).toBe(0);
  });

  it("purchase: cartão inválido de tipo errado (number, null)", async () => {
    const event = await makeEvent();
    for (const card of [4000000000000001, null]) {
      const err = await capture(purchaseTicket(input(event.id, { cardNumber: card as unknown as string })));
      expect(err).toBeInstanceOf(InvalidCardError);
    }
    expect(await ticketCount(event.id)).toBe(0);
  });

  it("purchase: cartão validado antes do banco", async () => {
    const err = await capture(purchaseTicket(input("evt_inexistente0", { cardNumber: "123" })));
    expect(err).toBeInstanceOf(InvalidCardError);
    expect((err as InvalidCardError).code).toBe("invalid_card");
  });

  it("purchase: evento indisponível (CA05)", async () => {
    const draft = await makeEvent({ status: "DRAFT" });
    const cancelled = await makeEvent({ status: "CANCELLED", cancelledAt: new Date() });
    for (const eventId of ["evt_naoexiste00", draft.id, cancelled.id]) {
      const err = await capture(purchaseTicket(input(eventId)));
      expect(err).toBeInstanceOf(EventNotAvailableError);
      expect((err as EventNotAvailableError).code).toBe("event_not_available");
      expect((err as EventNotAvailableError).message).toBe("Evento indisponível");
    }
    expect(await prisma.ticket.count()).toBe(0);
  });

  it.each([
    ["0001", "approved", 20, 45],
    ["0002", "declined", 20, 50],
    ["0003", "approved", 300, 400],
    ["0004", "declined", 300, 400],
    ["9999", "declined", 20, 50],
  ])("purchase: decisão do gateway gravada por final (%s, escala 0.01 do ambiente)", async (suffix, outcome, minMs, maxMs) => {
    expect(process.env.GATEWAY_DELAY_SCALE).toBe("0.01");
    const event = await makeEvent();
    const ticket = await purchaseTicket(input(event.id, { cardNumber: `400000000000${suffix}` }));
    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(row.gatewayOutcome).toBe(outcome);
    // Tolerância: created_at é o início da transação no banco; o momento é calculado depois, na trava.
    expect(deltaMs(row)).toBeGreaterThanOrEqual(minMs - 10);
    expect(deltaMs(row)).toBeLessThanOrEqual(maxMs + 200);
  });

  it("purchase: 1.000 códigos distintos (CA02)", { timeout: 60_000 }, async () => {
    const event = await makeEvent({ capacity: 1_000 });
    for (let i = 0; i < 1_000; i++) {
      await purchaseTicket(input(event.id, { buyerEmail: `c${i}@exemplo.com` }));
    }
    const [{ total, distinct, fora }] = await prisma.$queryRaw<{ total: bigint; distinct: bigint; fora: bigint }[]>`
      SELECT count(*) AS total, count(DISTINCT code) AS distinct,
             count(*) FILTER (WHERE code !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$') AS fora
      FROM tickets WHERE event_id = ${event.id}`;
    expect(Number(total)).toBe(1_000);
    expect(Number(distinct)).toBe(1_000);
    expect(Number(fora)).toBe(0);
    await expect(purchaseTicket(input(event.id))).rejects.toBeInstanceOf(SoldOutError);
  });

  it("purchase: nova tentativa em colisão", async () => {
    const event = await makeEvent();
    const existing = await makeTicket(event.id, { code: "KKKKKKKK" });
    const codes = [existing.code, "MMMMMMMM"];
    let calls = 0;
    const ticket = await purchaseTicket(input(event.id), { generateCode: () => codes[calls++] });
    expect(ticket.code).toBe("MMMMMMMM");
    expect(calls).toBe(2);
    expect(await ticketCount(event.id)).toBe(2);
  });

  it("purchase: colisões esgotadas", async () => {
    const event = await makeEvent();
    const existing = await makeTicket(event.id, { code: "KKKKKKKK" });
    let calls = 0;
    const err = await capture(
      purchaseTicket(input(event.id), {
        generateCode: () => {
          calls++;
          return existing.code;
        },
      }),
    );
    expect(err).toBeInstanceOf(TicketCodeGenerationError);
    expect((err as TicketCodeGenerationError).code).toBe("ticket_code_exhausted");
    expect(isPurchaseError(err)).toBe(false);
    expect(calls).toBe(5);
    expect(await ticketCount(event.id)).toBe(1);
  });

  it("purchase: espera a trava do evento (CF-03)", async () => {
    const event = await makeEvent({ capacity: 1 });
    const inserted = createSignal();
    const release = createSignal();
    const order: string[] = [];

    const holder = withEventLock(event.id, async (tx) => {
      await tx.ticket.create({
        data: {
          id: newId("tkt"),
          eventId: event.id,
          code: generateTicketCode(),
          pricePaidCents: 10_000,
          channel: "web",
          buyerEmail: "dono@exemplo.com",
          gatewayOutcome: "approved",
          gatewayRespondAt: new Date(Date.now() + 60_000),
        },
      });
      inserted.signal();
      await release.reached;
      order.push("holder:commit");
    });

    await inserted.reached; // a compra só dispara com a trava já ocupada
    const purchase = purchaseTicket(input(event.id)).then(
      () => order.push("compra:ok"),
      (err) => {
        order.push(err instanceof SoldOutError ? "compra:sold_out" : `compra:${String(err)}`);
      },
    );

    // Sinal observado no banco: a compra está bloqueada esperando o lock da linha do evento.
    await waitFor(
      async () => {
        const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`
          SELECT count(*) AS n FROM pg_stat_activity
          WHERE wait_event_type = 'Lock' AND query ILIKE '%FOR UPDATE%'`;
        return Number(n) > 0;
      },
      { message: "compra bloqueada na trava do evento" },
    );
    expect(order).toEqual([]);
    release.signal();
    await Promise.all([holder, purchase]);

    expect(order).toEqual(["holder:commit", "compra:sold_out"]);
    expect(await ticketCount(event.id)).toBe(1);
  });
});

describe("consultas do ciclo de vida", () => {
  beforeEach(resetDb);

  it("tickets: consultas", async () => {
    const e1 = await makeEvent({ name: "Show 1", venue: "Bar 1" });
    const e2 = await makeEvent({ name: "Show 2", venue: "Bar 2", capacity: 10 });
    const u1 = await makeUser();
    const u2 = await makeUser();
    const base = Date.now() - 60_000;
    const at = (s: number) => new Date(base + s * 1_000);

    const a = await makeTicket(e1.id, { userId: u1.id, channel: "web", createdAt: at(1) });
    const b = await makeTicket(e2.id, { userId: u1.id, channel: "web", createdAt: at(2), status: "confirmed" });
    const c = await makeTicket(e1.id, { userId: u2.id, channel: "web", createdAt: at(3), checkedIn: true });
    const d = await makeTicket(e1.id, { createdAt: at(4), status: "declined" });

    const one = await getTicket(prisma, b.id);
    expect(one).toEqual({
      id: b.id,
      code: b.code,
      eventId: e2.id,
      status: "confirmed",
      checkedIn: false,
      pricePaidCents: 10_000,
      channel: "web",
      buyerEmail: "comprador@teste.dev",
      userId: u1.id,
      createdAt: at(2),
    });
    expect(await getTicket(prisma, "tkt_naoexiste00")).toBeNull();

    const byEvent = await listEventTickets(prisma, e1.id);
    expect(byEvent.map((t) => t.id)).toEqual([a.id, c.id, d.id]);
    expect(byEvent.find((t) => t.id === c.id)?.checkedIn).toBe(true);

    const byUser = await listUserTickets(prisma, u1.id);
    expect(byUser.map((t) => t.id)).toEqual([b.id, a.id]);
    expect(byUser[0].event).toEqual({ id: e2.id, name: "Show 2", startsAt: e2.startsAt, venue: "Bar 2" });
    expect(byUser[1].event.name).toBe("Show 1");

    // Também funcionam dentro de uma transação.
    const inTx = await prisma.$transaction((tx) => listUserTickets(tx, u2.id));
    expect(inTx.map((t) => t.id)).toEqual([c.id]);
  });

  it("helpers: makeTicket usa o gerador oficial", async () => {
    const event = await makeEvent({ capacity: 50 });
    const tickets = await Promise.all(Array.from({ length: 50 }, () => makeTicket(event.id)));
    for (const t of tickets) expect(t.code).toMatch(TICKET_CODE_PATTERN);
    expect(new Set(tickets.map((t) => t.code)).size).toBe(50);
    expect(randomCode).toBe(generateTicketCode);
  });
});
