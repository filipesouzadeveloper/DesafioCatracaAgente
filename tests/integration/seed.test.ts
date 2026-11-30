import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { authenticate } from "@/server/auth/service";
import { runSeed, SEED_PASSWORD, SEED_USERS } from "@/server/seed";
import { resetDb } from "../helpers/db";

describe("seed", () => {
  beforeEach(resetDb);

  it("é idempotente: rodar duas vezes mantém exatamente as 3 contas", async () => {
    await runSeed(prisma);
    await runSeed(prisma);
    const users = await prisma.user.findMany({ orderBy: { email: "asc" }, select: { email: true, role: true } });
    expect(users).toEqual([
      { email: "orga@catraca.dev", role: "ORGANIZER" },
      { email: "orgb@catraca.dev", role: "ORGANIZER" },
      { email: "participante@catraca.dev", role: "PARTICIPANT" },
    ]);
  });

  it("as contas entram com a senha documentada", async () => {
    await runSeed(prisma);
    for (const { email, role } of SEED_USERS) {
      const user = await authenticate(email, SEED_PASSWORD);
      expect(user.role).toBe(role);
    }
  });

  it("restaura papel e senha se alguém alterou a conta", async () => {
    await runSeed(prisma);
    await prisma.user.update({
      where: { email: "orga@catraca.dev" },
      data: { role: "PARTICIPANT", passwordHash: "x" },
    });
    await runSeed(prisma);
    const user = await authenticate("orga@catraca.dev", SEED_PASSWORD);
    expect(user.role).toBe("ORGANIZER");
  });

  it("não apaga contas criadas pelo produto", async () => {
    await prisma.user.create({
      data: { id: "usr_produto00001", name: "Ana", email: "ana@example.com", passwordHash: "x" },
    });
    await runSeed(prisma);
    expect(await prisma.user.count()).toBe(4);
  });
});
