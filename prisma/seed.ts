// Executado por `prisma db seed` (configurado no package.json) e pelo entrypoint do app.
import { prisma } from "../src/server/db";
import { runSeed, SEED_USERS } from "../src/server/seed";

runSeed(prisma)
  .then(() => {
    console.log(`Seed concluída: ${SEED_USERS.map((u) => u.email).join(", ")}`);
  })
  .catch((error) => {
    console.error("Falha na seed:", error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
