// Processo do worker do gateway simulado (serviço `worker` no docker-compose.yml).
// Executado com: node --import tsx worker/index.ts
import { prisma } from "@/server/db";
import { getGatewayDelayScale } from "@/server/gateway/config";
import { WORKER_INTERVAL_MS, startGatewayWorker } from "@/server/gateway/worker";

const scale = getGatewayDelayScale();
console.info(`worker do gateway iniciado (intervalo ${WORKER_INTERVAL_MS} ms, escala ${scale})`);

const worker = startGatewayWorker({ intervalMs: WORKER_INTERVAL_MS });

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.info(`worker: ${signal} recebido, encerrando`);
  await worker.stop();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
