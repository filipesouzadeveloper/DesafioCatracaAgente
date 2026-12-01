import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { withEventLock } from "@/server/event-lock";
import { applyDueGatewayResponses } from "@/server/gateway/worker";
import { EventNotAvailableError, SoldOutError, purchaseTicket } from "@/server/purchase";
import { cancelEvent } from "@/server/cancellation";
import { createSignal, waitFor } from "../helpers/async";
import { makeEvent, makeTicket, resetDb } from "../helpers/db";

const ROUNDS = 5;
const PURCHASES = 30;
const CAPACITY = 5;
/** Posição do cancelamento entre as compras, por rodada (cedo, no meio e tarde). */
const CANCEL_POSITIONS = [1, 3, 6, 15, 25];

const past = (ms: number) => new Date(Date.now() - ms);
const future = (ms: number) => new Date(Date.now() + ms);
const statusOf = async (id: string) => (await prisma.ticket.findUniqueOrThrow({ where: { id } })).status;

/** Sinal observado no banco: alguma sessão espera um lock rodando um comando que casa com `pattern`. */
async function blockedOnLock(pattern: string): Promise<boolean> {
  const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM pg_stat_activity
    WHERE wait_event_type = 'Lock' AND query ILIKE ${pattern}`;
  return Number(n) > 0;
}

describe("cancelamento concorrente (F07, R07, R11)", () => {
  beforeEach(resetDb);

  it("janela do worker: confirmação durante o cancelamento termina refunded", async () => {
    const event = await makeEvent({ capacity: 10 });
    const ticket = await makeTicket(event.id, { status: "pending", gatewayOutcome: "approved", gatewayRespondAt: past(1_000) });
    const confirmedInTx = createSignal();
    const release = createSignal();
    const order: string[] = [];

    // T1: o worker confirma o ingresso e segura a linha sem commit.
    const t1 = prisma.$transaction(
      async (tx) => {
        const applied = await applyDueGatewayResponses(tx, future(60_000));
        confirmedInTx.signal();
        await release.reached;
        order.push("t1:commit");
        return applied;
      },
      { timeout: 15_000 },
    );

    await confirmedInTx.reached;
    const cancellation = cancelEvent(event.ownerId, event.id).then((r) => {
      order.push("cancelamento:fim");
      return r;
    });

    // O UPDATE único do cancelamento chegou à linha do ingresso e está bloqueado pelo worker.
    await waitFor(() => blockedOnLock("%UPDATE tickets%refunded%"), {
      message: "UPDATE de ingressos do cancelamento bloqueado pela transação do worker",
    });
    expect(order).toEqual([]);
    release.signal();

    const [applied, result] = await Promise.all([t1, cancellation]);
    expect(applied).toEqual({ confirmed: 1, declined: 0 });
    expect(order).toEqual(["t1:commit", "cancelamento:fim"]);
    // Reavaliado sobre a versão confirmada: estornado, nunca confirmado num evento cancelado.
    expect(result).toEqual({ refunded: 1, cancelled: 0 });
    expect(await statusOf(ticket.id)).toBe("refunded");
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).status).toBe("CANCELLED");
  });

  it("janela do worker: cancelamento primeiro, worker não reativa (R11)", async () => {
    const event = await makeEvent();
    const ticket = await makeTicket(event.id, { status: "pending", gatewayOutcome: "approved", gatewayRespondAt: past(1_000) });

    expect(await cancelEvent(event.ownerId, event.id)).toEqual({ refunded: 0, cancelled: 1 });
    expect(await applyDueGatewayResponses(prisma, future(60_000))).toEqual({ confirmed: 0, declined: 0 });
    expect(await statusOf(ticket.id)).toBe("cancelled");
  });

  it("cancelamento espera a trava do evento", async () => {
    const event = await makeEvent();
    const locked = createSignal();
    const release = createSignal();
    const order: string[] = [];

    const t1 = withEventLock(event.id, async () => {
      locked.signal();
      await release.reached;
      order.push("t1:commit");
    });
    await locked.reached;

    const cancellation = cancelEvent(event.ownerId, event.id).then((r) => {
      order.push("cancelamento:fim");
      return r;
    });
    await waitFor(() => blockedOnLock("%FROM events%FOR UPDATE%"), {
      message: "cancelamento esperando a trava do evento",
    });
    expect(order).toEqual([]);
    release.signal();
    await Promise.all([t1, cancellation]);

    expect(order).toEqual(["t1:commit", "cancelamento:fim"]);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).status).toBe("CANCELLED");
  });

  it(`rajada com cancelamento no meio (CA05): ${ROUNDS} rodadas de ${PURCHASES} compras + 1 cancelamento`, { timeout: 90_000 }, async () => {
    for (let rodada = 1; rodada <= ROUNDS; rodada++) {
      const event = await makeEvent({ capacity: CAPACITY, name: `Rajada F07 ${rodada}` });
      const start = createSignal();
      const purchases = Array.from({ length: PURCHASES }, (_, i) =>
        start.reached.then(() =>
          purchaseTicket({
            eventId: event.id,
            buyerEmail: `rajada+${rodada}-${i}@teste.dev`,
            cardNumber: "4000000000000003",
            channel: i % 2 === 0 ? "web" : "partner",
          }),
        ),
      );
      // O cancelamento entra no meio, liberado pelo mesmo sinal, numa posição diferente a cada rodada.
      const at = CANCEL_POSITIONS[rodada - 1];
      const all = [...purchases.slice(0, at), start.reached.then(() => cancelEvent(event.ownerId, event.id)), ...purchases.slice(at)];
      start.signal();
      const results = await Promise.allSettled(all);
      const cancelResult = results[at];
      const purchaseResults = results.filter((_, i) => i !== at);

      expect(cancelResult.status).toBe("fulfilled");
      const ok = purchaseResults.filter((r) => r.status === "fulfilled");
      const rejected = purchaseResults.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      const unexpected = rejected.filter((r) => !(r.reason instanceof SoldOutError || r.reason instanceof EventNotAvailableError));
      expect(unexpected.map((r) => String(r.reason))).toEqual([]);
      expect(ok.length).toBeLessThanOrEqual(CAPACITY);

      const active = await prisma.ticket.count({ where: { eventId: event.id, status: { in: ["pending", "confirmed"] } } });
      expect(active).toBe(0);
      const cancelled = await prisma.ticket.count({ where: { eventId: event.id, status: "cancelled" } });
      expect(cancelled).toBe(ok.length);
      expect(await prisma.ticket.count({ where: { eventId: event.id } })).toBe(ok.length);
      const { value } = cancelResult as PromiseFulfilledResult<{ refunded: number; cancelled: number }>;
      expect(value).toEqual({ refunded: 0, cancelled: ok.length });
    }
  });

  it("compra depois do commit", async () => {
    const event = await makeEvent();
    await cancelEvent(event.ownerId, event.id);
    await expect(
      purchaseTicket({ eventId: event.id, buyerEmail: "depois@teste.dev", cardNumber: "4000000000000001", channel: "web" }),
    ).rejects.toBeInstanceOf(EventNotAvailableError);
    expect(await prisma.ticket.count({ where: { eventId: event.id } })).toBe(0);
  });
});
