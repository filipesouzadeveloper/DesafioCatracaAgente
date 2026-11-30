import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { EmailInUseError, InvalidCredentialsError } from "@/server/errors";
import { authenticate, registerParticipant } from "@/server/auth/service";
import { createSession, destroySession, getUserBySessionToken } from "@/server/auth/session";
import { resetDb } from "../helpers/db";

describe("auth.service", () => {
  beforeEach(resetDb);

  it("cadastro cria PARTICIPANT com e-mail em minúsculas e senha com hash", async () => {
    const user = await registerParticipant({ name: "Ana", email: "Ana@Example.com", password: "segredo123" });
    expect(user).toMatchObject({ name: "Ana", email: "ana@example.com", role: "PARTICIPANT" });
    expect(user.id).toMatch(/^usr_/);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.passwordHash).not.toBe("segredo123");
  });

  it("cadastro ignora role=ORGANIZER", async () => {
    const user = await registerParticipant({ name: "X", email: "x@example.com", password: "segredo123", role: "ORGANIZER" });
    expect(user.role).toBe("PARTICIPANT");
  });

  it("e-mail duplicado em outra combinação de maiúsculas é recusado", async () => {
    await registerParticipant({ name: "Ana", email: "ana@example.com", password: "segredo123" });
    await expect(
      registerParticipant({ name: "Outra", email: "ANA@example.com", password: "segredo123" }),
    ).rejects.toBeInstanceOf(EmailInUseError);
    expect(await prisma.user.count()).toBe(1);
  });

  it("autentica com e-mail em qualquer caixa", async () => {
    await registerParticipant({ name: "Ana", email: "ana@example.com", password: "segredo123" });
    const user = await authenticate("  ANA@example.com ", "segredo123");
    expect(user.email).toBe("ana@example.com");
  });

  it("credenciais inválidas: senha errada ou e-mail inexistente", async () => {
    await registerParticipant({ name: "Ana", email: "ana@example.com", password: "segredo123" });
    await expect(authenticate("ana@example.com", "errada")).rejects.toBeInstanceOf(InvalidCredentialsError);
    await expect(authenticate("ninguem@example.com", "segredo123")).rejects.toBeInstanceOf(InvalidCredentialsError);
    await expect(authenticate(undefined, undefined)).rejects.toBeInstanceOf(InvalidCredentialsError);
  });

  it("sessão: criar → buscar → destruir", async () => {
    const user = await registerParticipant({ name: "Ana", email: "ana@example.com", password: "segredo123" });
    const { token, expiresAt } = await createSession(user.id);
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * 24 * 3600 * 1000);
    expect(await getUserBySessionToken(token)).toMatchObject({ id: user.id, role: "PARTICIPANT" });
    const stored = await prisma.session.findFirstOrThrow({ where: { userId: user.id } });
    expect(stored.tokenHash).not.toBe(token);
    await destroySession(token);
    expect(await getUserBySessionToken(token)).toBeNull();
  });

  it("sessão expirada não vale", async () => {
    const user = await registerParticipant({ name: "Ana", email: "ana@example.com", password: "segredo123" });
    const { token } = await createSession(user.id);
    await prisma.session.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await getUserBySessionToken(token)).toBeNull();
  });

  it("token ausente ou desconhecido não vale", async () => {
    expect(await getUserBySessionToken(undefined)).toBeNull();
    expect(await getUserBySessionToken("token-inventado")).toBeNull();
  });
});
