import { writeFile } from "node:fs/promises";
import { prisma, type Db } from "@/server/db";

/** Arquivo de heartbeat lido pelo healthcheck do serviço `worker` no compose. */
export const WORKER_HEARTBEAT_PATH = "/tmp/catraca-worker-heartbeat";
export const WORKER_INTERVAL_MS = 250;

export type GatewayApplyResult = { confirmed: number; declined: number };

/**
 * Aplica, num único UPDATE atômico, as respostas do gateway já vencidas (R08, R11).
 *
 * Só casa ingressos ainda `pending`: aprovado → `confirmed`, recusado → `declined`.
 * Não usa `withEventLock` de propósito: nunca aumenta a ocupação. Se um cancelamento (F07) estiver
 * com a linha travada, o UPDATE espera o commit e, em READ COMMITTED, reavalia o WHERE, deixando de
 * casar com `cancelled`/`refunded`. `updated_at` é gravado explicitamente (o @updatedAt é do cliente).
 */
export async function applyDueGatewayResponses(db: Db, now: Date = new Date()): Promise<GatewayApplyResult> {
  const rows = await db.$queryRaw<{ status: "confirmed" | "declined" }[]>`
    UPDATE tickets
    SET status = CASE gateway_outcome WHEN 'approved' THEN 'confirmed'::ticket_status
                                      ELSE 'declined'::ticket_status END,
        updated_at = now()
    WHERE status = 'pending'
      AND gateway_respond_at <= ${now}
    RETURNING status::text AS status`;
  let confirmed = 0;
  let declined = 0;
  for (const row of rows) {
    if (row.status === "confirmed") confirmed++;
    else declined++;
  }
  return { confirmed, declined };
}

export type WorkerLogger = {
  info: (message: string) => void;
  error: (message: string, err?: unknown) => void;
};

export type GatewayWorkerOptions = {
  intervalMs?: number;
  now?: () => Date;
  heartbeatPath?: string;
  logger?: WorkerLogger;
  db?: Db;
  /** Injetável nos testes (ex.: falhar um ciclo). */
  apply?: (db: Db, now: Date) => Promise<GatewayApplyResult>;
};

export type GatewayWorker = { stop: () => Promise<void> };

/**
 * Loop do worker: roda um ciclo, grava o heartbeat e agenda o próximo `intervalMs` depois do fim do
 * atual (sem sobreposição). Erro num ciclo é registrado e o loop continua. `stop()` espera o ciclo em
 * andamento terminar e garante que nenhum outro rode depois.
 */
export function startGatewayWorker(options: GatewayWorkerOptions = {}): GatewayWorker {
  const intervalMs = options.intervalMs ?? WORKER_INTERVAL_MS;
  const now = options.now ?? (() => new Date());
  const heartbeatPath = options.heartbeatPath ?? WORKER_HEARTBEAT_PATH;
  const logger = options.logger ?? console;
  const db = options.db ?? prisma;
  const apply = options.apply ?? applyDueGatewayResponses;

  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let current: Promise<void> = Promise.resolve();

  async function cycle(): Promise<void> {
    try {
      const { confirmed, declined } = await apply(db, now());
      if (confirmed > 0 || declined > 0) {
        logger.info(`worker: ${confirmed} confirmado(s), ${declined} recusado(s)`);
      }
      await writeFile(heartbeatPath, new Date().toISOString());
    } catch (err) {
      logger.error("worker: erro ao aplicar respostas do gateway", err);
    }
  }

  function schedule(delay: number) {
    timer = setTimeout(() => {
      timer = undefined;
      if (stopped) return;
      current = cycle().then(() => {
        if (!stopped) schedule(intervalMs);
      });
    }, delay);
  }

  schedule(0);

  return {
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = undefined;
      await current;
    },
  };
}
