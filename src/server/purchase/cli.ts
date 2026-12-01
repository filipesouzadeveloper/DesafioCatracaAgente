// Lógica do utilitário de linha de comando de compra (scripts/compra.ts).
// Ferramenta de desenvolvimento e avaliação: verifica o F03 no ambiente real sem depender de F04/F05.
// Sempre devolve uma linha JSON; exit 0 = sucesso, 2 = erro de domínio com código estável, 1 = uso/erro inesperado.
import type { TicketChannel } from "@prisma/client";
import { prisma } from "@/server/db";
import { EventNotFoundError, ValidationError } from "@/server/errors";
import { getSeatSummary } from "@/server/seats";
import { isPurchaseError } from "./errors";
import { purchaseTicket } from "./service";
import { getTicket } from "./tickets";

export type CliResult = { exitCode: 0 | 1 | 2; stdout: string; stderr?: string };

const USAGE = [
  "uso: compra.ts <subcomando> [opções]",
  "  comprar --evento <id> --email <e-mail> --cartao <número> [--canal web|partner] [--participante <usr_id>]",
  "  ingresso --id <tkt_id>",
  "  vagas --evento <id>",
  "  rajada --evento <id> [--compras 30] [--cartao 4000000000000001]",
].join("\n");

class UsageError extends Error {}

const json = (value: unknown) => JSON.stringify(value);
const ok = (payload: Record<string, unknown>): CliResult => ({ exitCode: 0, stdout: json({ ok: true, ...payload }) });
const domainError = (error: string): CliResult => ({ exitCode: 2, stdout: json({ ok: false, error }) });

/** Lê `--opção valor` a partir da lista de argumentos. */
function parseOptions(args: string[]): Map<string, string> {
  const options = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) throw new UsageError(`argumento inesperado: ${arg}`);
    const value = args[i + 1];
    if (value === undefined) throw new UsageError(`opção sem valor: ${arg}`);
    options.set(arg.slice(2), value);
    i++;
  }
  return options;
}

function required(options: Map<string, string>, name: string): string {
  const value = options.get(name);
  if (value === undefined || value === "") throw new UsageError(`opção obrigatória ausente: --${name}`);
  return value;
}

function channelOption(options: Map<string, string>): TicketChannel {
  const channel = options.get("canal") ?? "partner";
  if (channel !== "web" && channel !== "partner") throw new UsageError("--canal deve ser web ou partner");
  return channel;
}

async function comprar(options: Map<string, string>): Promise<CliResult> {
  const eventId = required(options, "evento");
  const buyerEmail = required(options, "email");
  const cardNumber = required(options, "cartao");
  const channel = channelOption(options);
  const userId = options.get("participante") ?? null;

  const started = performance.now();
  try {
    const ticket = await purchaseTicket({ eventId, buyerEmail, cardNumber, channel, userId });
    return ok({ elapsedMs: Math.round(performance.now() - started), ticket });
  } catch (err) {
    if (isPurchaseError(err)) return domainError(err.code);
    if (err instanceof ValidationError) throw new UsageError(err.message);
    throw err;
  }
}

async function ingresso(options: Map<string, string>): Promise<CliResult> {
  const id = required(options, "id");
  const ticket = await getTicket(prisma, id);
  if (!ticket) return domainError("ticket_not_found");
  const extra = await prisma.ticket.findUniqueOrThrow({
    where: { id },
    select: { gatewayOutcome: true, gatewayRespondAt: true, updatedAt: true },
  });
  return ok({ ticket: { ...ticket, ...extra } });
}

async function vagas(options: Map<string, string>): Promise<CliResult> {
  const eventId = required(options, "evento");
  try {
    const summary = await getSeatSummary(prisma, eventId);
    return ok({ eventId, ...summary });
  } catch (err) {
    if (err instanceof EventNotFoundError) return domainError("event_not_found");
    throw err;
  }
}

async function rajada(options: Map<string, string>): Promise<CliResult> {
  const eventId = required(options, "evento");
  const compras = Number(options.get("compras") ?? "30");
  if (!Number.isInteger(compras) || compras < 1 || compras > 200) {
    throw new UsageError("--compras deve ser um inteiro entre 1 e 200");
  }
  const cardNumber = options.get("cartao") ?? "4000000000000001";

  try {
    await getSeatSummary(prisma, eventId);
  } catch (err) {
    if (err instanceof EventNotFoundError) return domainError("event_not_found");
    throw err;
  }

  // Todas disparadas ao mesmo tempo; a trava do evento serializa as compras.
  const results = await Promise.allSettled(
    Array.from({ length: compras }, (_, i) =>
      purchaseTicket({ eventId, buyerEmail: `rajada+${i + 1}@teste.dev`, cardNumber, channel: "partner" }),
    ),
  );
  let sucesso = 0;
  let soldOut = 0;
  let outros = 0;
  for (const r of results) {
    if (r.status === "fulfilled") sucesso++;
    else if (isPurchaseError(r.reason) && r.reason.code === "sold_out") soldOut++;
    else outros++;
  }
  const summary = await getSeatSummary(prisma, eventId);
  return ok({
    eventId,
    compras,
    sucesso,
    sold_out: soldOut,
    outros,
    capacity: summary.capacity,
    occupied: summary.occupied,
  });
}

const COMMANDS: Record<string, (options: Map<string, string>) => Promise<CliResult>> = {
  comprar,
  ingresso,
  vagas,
  rajada,
};

/** Executa o utilitário sem chamar `process.exit` (testável). */
export async function runPurchaseCli(argv: string[]): Promise<CliResult> {
  const [command, ...rest] = argv;
  try {
    const handler = command ? COMMANDS[command] : undefined;
    if (!handler) throw new UsageError(command ? `subcomando desconhecido: ${command}` : "informe um subcomando");
    return await handler(parseOptions(rest));
  } catch (err) {
    if (err instanceof UsageError) {
      return { exitCode: 1, stdout: json({ ok: false, error: "uso", message: err.message }), stderr: USAGE };
    }
    return {
      exitCode: 1,
      stdout: json({ ok: false, error: "internal_error" }),
      stderr: err instanceof Error ? (err.stack ?? err.message) : String(err),
    };
  }
}
