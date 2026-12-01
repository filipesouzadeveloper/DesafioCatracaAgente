// Utilitário de compra do F03 (desenvolvimento e avaliação). Uso, no ambiente do produto:
//   docker compose exec -T app npx tsx scripts/compra.ts <comprar|ingresso|vagas|rajada> [opções]
// Imprime uma linha JSON no stdout; exit 0 = sucesso, 2 = erro de domínio, 1 = uso incorreto ou erro inesperado.
import { prisma } from "@/server/db";
import { runPurchaseCli } from "@/server/purchase/cli";

async function main() {
  const result = await runPurchaseCli(process.argv.slice(2));
  process.stdout.write(`${result.stdout}\n`);
  if (result.stderr) process.stderr.write(`${result.stderr}\n`);
  await prisma.$disconnect();
  process.exit(result.exitCode);
}

void main();
