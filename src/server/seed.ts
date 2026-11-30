import type { PrismaClient, UserRole } from "@prisma/client";
import { hashPassword } from "./auth/password";
import { newId } from "./ids";

/** Contas da seed (documentadas no README e no AGENTS.md). */
export const SEED_PASSWORD = "Catraca@123";

export const SEED_USERS: ReadonlyArray<{ email: string; name: string; role: UserRole }> = [
  { email: "orga@catraca.dev", name: "Organizadora A", role: "ORGANIZER" },
  { email: "orgb@catraca.dev", name: "Organizador B", role: "ORGANIZER" },
  { email: "participante@catraca.dev", name: "Participante Seed", role: "PARTICIPANT" },
];

/**
 * Idempotente: cria ou atualiza (por e-mail) as contas da seed, restaurando nome, papel e senha.
 * Pode rodar quantas vezes for preciso, inclusive com o ambiente no ar. Não cria eventos.
 */
export async function runSeed(prisma: PrismaClient): Promise<void> {
  const passwordHash = await hashPassword(SEED_PASSWORD);
  for (const user of SEED_USERS) {
    await prisma.user.upsert({
      where: { email: user.email },
      update: { name: user.name, role: user.role, passwordHash },
      create: { id: newId("usr"), email: user.email, name: user.name, role: user.role, passwordHash },
    });
  }
}
