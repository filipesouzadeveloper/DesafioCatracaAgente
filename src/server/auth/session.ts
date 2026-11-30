import { createHash, randomBytes } from "node:crypto";
import type { UserRole } from "@prisma/client";
import { prisma } from "../db";
import { newId } from "../ids";

export const SESSION_COOKIE = "catraca_session";
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

export type SessionUser = { id: string; name: string; email: string; role: UserRole };

/** Opções do cookie de sessão (HTTP-only; Secure fica desligado porque o produto roda em http://localhost). */
export function sessionCookieOptions(maxAge: number = SESSION_TTL_SECONDS) {
  return { httpOnly: true, sameSite: "lax" as const, path: "/", secure: false, maxAge };
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Cria a sessão no banco e devolve o token puro (vai só no cookie; o banco guarda o SHA-256). */
export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  await prisma.session.create({
    data: { id: newId("ses"), tokenHash: hashToken(token), userId, expiresAt },
  });
  return { token, expiresAt };
}

/** Usuário dono de uma sessão válida, ou null (token ausente, desconhecido ou expirado). */
export async function getUserBySessionToken(token: string | undefined | null): Promise<SessionUser | null> {
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      expiresAt: true,
      user: { select: { id: true, name: true, email: true, role: true } },
    },
  });
  if (!session || session.expiresAt.getTime() <= Date.now()) return null;
  return session.user;
}

/** Apaga a sessão do banco: o token deixa de valer mesmo que o cookie seja reaproveitado. */
export async function destroySession(token: string | undefined | null): Promise<void> {
  if (!token) return;
  await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}
