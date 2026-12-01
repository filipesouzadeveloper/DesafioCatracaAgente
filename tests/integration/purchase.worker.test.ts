import { mkdtempSync, rmSync, statSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma, type Db } from "@/server/db";
import { withEventLock } from "@/server/event-lock";
import {
  applyDueGatewayResponses,
  startGatewayWorker,
  type GatewayWorker,
  type GatewayWorkerOptions,
  type WorkerLogger,
} from "@/server/gateway/worker";
import { purchaseTicket, type PurchaseInput } from "@/server/purchase";
import { getSeatSummary } from "@/server/seats";
import { createSignal, waitFor } from "../helpers/async";
import { makeEvent, makeTicket, resetDb, sleep } from "../helpers/db";

const tmp = mkdtempSync(join(tmpdir(), "catraca-worker-"));
let heartbeatSeq = 0;
const heartbeatPath = () => join(tmp, `heartbeat-${++heartbeatSeq}`);

const silentLogger = (): WorkerLogger & { infos: string[]; errors: unknown[] } => {
  const infos: string[] = [];
  const errors: unknown[] = [];
  return { infos, errors, info: (m) => infos.push(m), error: (m, err) => errors.push(err ?? m) };
};

const running: GatewayWorker[] = [];
function start(options: GatewayWorkerOptions = {}): GatewayWorker {
  const worker = startGatewayWorker({ heartbeatPath: heartbeatPath(), logger: silentLogger(), ...options });
  running.push(worker);
  return worker;
}

function buy(eventId: string, suffix: string, overrides: Partial<PurchaseInput> = {}) {
  return purchaseTicket({
    eventId,
    buyerEmail: `g${suffix}@exemplo.com`,
    cardNumber: `400000000000${suffix}`,
    channel: "partner",
    ...overrides,
  });
}

const statusOf = async (id: string) => (await prisma.ticket.findUniqueOrThrow({ where: { id } })).status;
const past = (ms: number) => new Date(Date.now() - ms);
const future = (ms: number) => new Date(Date.now() + ms);

describe("worker do gateway", () => {
  beforeEach(resetDb);
  afterEach(async () => {
    await Promise.all(running.splice(0).map((w) => w.stop()));
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("worker: aplica só respostas vencidas", async () => {
    const event = await makeEvent({ capacity: 10 });
    const oldUpdatedAt = past(60_000);
    const dueApproved = await makeTicket(event.id, { gatewayOutcome: "approved", gatewayRespondAt: past(1_000), updatedAt: oldUpdatedAt });
    const dueDeclined = await makeTicket(event.id, { gatewayOutcome: "declined", gatewayRespondAt: past(1_000), updatedAt: oldUpdatedAt });
    const futureApproved = await makeTicket(event.id, { gatewayOutcome: "approved", gatewayRespondAt: future(60_000) });
    const futureDeclined = await makeTicket(event.id, { gatewayOutcome: "declined", gatewayRespondAt: future(60_000) });

    const result = await applyDueGatewayResponses(prisma, new Date());
    expect(result).toEqual({ confirmed: 1, declined: 1 });

    expect(await statusOf(dueApproved.id)).toBe("confirmed");
    expect(await statusOf(dueDeclined.id)).toBe("declined");
    expect(await statusOf(futureApproved.id)).toBe("pending");
    expect(await statusOf(futureDeclined.id)).toBe("pending");
    const updated = await prisma.ticket.findUniqueOrThrow({ where: { id: dueApproved.id } });
    expect(updated.updatedAt.getTime()).toBeGreaterThan(oldUpdatedAt.getTime() + 30_000);

    // Segunda passada: nada mais a aplicar.
    expect(await applyDueGatewayResponses(prisma, new Date())).toEqual({ confirmed: 0, declined: 0 });
  });

  it("worker: finais com escala baixa (CA07)", async () => {
    expect(process.env.GATEWAY_DELAY_SCALE).toBe("0.01");
    const event = await makeEvent({ capacity: 10 });
    const tickets: Record<string, string> = {};
    for (const suffix of ["0001", "0002", "0003", "0004", "9999"]) {
      tickets[suffix] = (await buy(event.id, suffix)).id;
    }
    start({ intervalMs: 25 });

    await waitFor(async () => (await prisma.ticket.count({ where: { eventId: event.id, status: "pending" } })) === 0, {
      message: "todos os ingressos processados",
    });
    expect(await statusOf(tickets["0001"])).toBe("confirmed");
    expect(await statusOf(tickets["0003"])).toBe("confirmed");
    expect(await statusOf(tickets["0002"])).toBe("declined");
    expect(await statusOf(tickets["0004"])).toBe("declined");
    expect(await statusOf(tickets["9999"])).toBe("declined");
  });

  it("worker: recusa libera vaga (CA09)", async () => {
    const event = await makeEvent({ capacity: 1 });
    const declined = await buy(event.id, "0002");
    expect((await getSeatSummary(prisma, event.id)).available).toBe(0);

    start({ intervalMs: 25 });
    await waitFor(async () => (await getSeatSummary(prisma, event.id)).available === 1, { message: "vaga liberada" });
    expect(await statusOf(declined.id)).toBe("declined");

    const next = await buy(event.id, "0001", { buyerEmail: "novo@exemplo.com" });
    expect(next.status).toBe("pending");
  });

  it("worker: não altera cancelled nem refunded (CA10)", async () => {
    const event = await makeEvent({ capacity: 10 });
    const cancelled = await makeTicket(event.id, { status: "pending", gatewayOutcome: "approved", gatewayRespondAt: future(10_000) });
    const refunded = await makeTicket(event.id, { status: "pending", gatewayOutcome: "approved", gatewayRespondAt: future(10_000) });
    await prisma.ticket.update({ where: { id: cancelled.id }, data: { status: "cancelled" } });
    await prisma.ticket.update({ where: { id: refunded.id }, data: { status: "refunded" } });

    const result = await applyDueGatewayResponses(prisma, future(60_000));
    expect(result).toEqual({ confirmed: 0, declined: 0 });
    expect(await statusOf(cancelled.id)).toBe("cancelled");
    expect(await statusOf(refunded.id)).toBe("refunded");
  });

  it("worker: corrida com cancelamento sob trava (CA10)", async () => {
    const event = await makeEvent({ capacity: 10 });
    const ticket = await makeTicket(event.id, { gatewayOutcome: "approved", gatewayRespondAt: past(1_000) });
    const cancelledInTx = createSignal();
    const release = createSignal();
    const order: string[] = [];

    const canceller = withEventLock(event.id, async (tx) => {
      await tx.ticket.update({ where: { id: ticket.id }, data: { status: "cancelled" } });
      cancelledInTx.signal();
      await release.reached;
      order.push("cancelamento:commit");
    });

    await cancelledInTx.reached; // o worker só roda com a linha já alterada e travada
    const apply = applyDueGatewayResponses(prisma, new Date()).then((r) => {
      order.push("worker:fim");
      return r;
    });

    // Sinal observado no banco: o UPDATE do worker está esperando o lock da linha do ingresso.
    await waitFor(
      async () => {
        const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`
          SELECT count(*) AS n FROM pg_stat_activity
          WHERE wait_event_type = 'Lock' AND query ILIKE '%UPDATE tickets%'`;
        return Number(n) > 0;
      },
      { message: "UPDATE do worker bloqueado pelo cancelamento" },
    );
    expect(order).toEqual([]);
    release.signal();
    const [, result] = await Promise.all([canceller, apply]);

    expect(order).toEqual(["cancelamento:commit", "worker:fim"]);
    expect(result).toEqual({ confirmed: 0, declined: 0 });
    expect(await statusOf(ticket.id)).toBe("cancelled");
  });

  it("worker: pendência sobrevive a restart (CA11)", async () => {
    const event = await makeEvent({ capacity: 5 });
    const first = start({ intervalMs: 25 });
    await first.stop();

    const ticket = await buy(event.id, "0001");
    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    // Resposta vencida com o worker parado: continua pendente.
    await waitFor(() => Date.now() > row.gatewayRespondAt.getTime() + 50, { message: "resposta vencida" });
    expect(await statusOf(ticket.id)).toBe("pending");

    start({ intervalMs: 25 });
    await waitFor(async () => (await statusOf(ticket.id)) === "confirmed", { message: "confirmado após restart" });
  });

  it("worker: heartbeat e parada limpa", async () => {
    const path = heartbeatPath();
    let calls = 0;
    const worker = startGatewayWorker({
      intervalMs: 20,
      heartbeatPath: path,
      logger: silentLogger(),
      apply: async (db: Db, now: Date) => {
        calls++;
        return applyDueGatewayResponses(db, now);
      },
    });
    running.push(worker);

    await waitFor(() => existsSync(path), { message: "heartbeat criado" });
    const firstMtime = statSync(path).mtimeMs;
    await waitFor(() => statSync(path).mtimeMs > firstMtime, { message: "heartbeat atualizado" });

    await worker.stop();
    const callsAtStop = calls;
    const mtimeAtStop = statSync(path).mtimeMs;
    // Asserção de ausência: espera vários intervalos e confirma que nenhum ciclo rodou depois do stop().
    await sleep(200);
    expect(calls).toBe(callsAtStop);
    expect(statSync(path).mtimeMs).toBe(mtimeAtStop);
  });

  it("worker: erro num ciclo não derruba o loop", async () => {
    const logger = silentLogger();
    const path = heartbeatPath();
    let calls = 0;
    start({
      intervalMs: 20,
      heartbeatPath: path,
      logger,
      apply: async (db: Db, now: Date) => {
        calls++;
        if (calls === 1) throw new Error("banco indisponível");
        return applyDueGatewayResponses(db, now);
      },
    });

    await waitFor(() => calls >= 3 && existsSync(path), { message: "ciclos seguintes rodaram" });
    expect(logger.errors).toHaveLength(1);
    expect(String(logger.errors[0])).toContain("banco indisponível");
  });

  it("worker: registra em log só os ciclos que alteraram algo", async () => {
    const event = await makeEvent({ capacity: 10 });
    await makeTicket(event.id, { gatewayOutcome: "approved", gatewayRespondAt: past(1_000) });
    await makeTicket(event.id, { gatewayOutcome: "declined", gatewayRespondAt: past(1_000) });
    const logger = silentLogger();
    const path = heartbeatPath();
    start({ intervalMs: 20, heartbeatPath: path, logger });

    await waitFor(() => logger.infos.length > 0, { message: "log do ciclo" });
    await waitFor(() => existsSync(path), { message: "heartbeat criado" });
    const firstMtime = statSync(path).mtimeMs;
    await waitFor(() => statSync(path).mtimeMs > firstMtime, { message: "ciclo vazio seguinte" });
    expect(logger.infos).toEqual(["worker: 1 confirmado(s), 1 recusado(s)"]);
  });
});
