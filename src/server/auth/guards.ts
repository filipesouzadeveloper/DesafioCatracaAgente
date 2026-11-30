import type { UserRole } from "@prisma/client";
import { cookies } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { redirect303, withQuery } from "../http";
import { getUserBySessionToken, SESSION_COOKIE, type SessionUser } from "./session";

export const FORBIDDEN_MESSAGES: Record<UserRole, string> = {
  ORGANIZER: "Acesso restrito a organizadores",
  PARTICIPANT: "Acesso restrito a participantes",
};

const loginPath = (next?: string) => withQuery("/entrar", { next });

// ---------- Páginas (React Server Components) ----------

/** Usuário da sessão atual (lida do cookie da requisição), ou null. */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const store = await cookies();
  return getUserBySessionToken(store.get(SESSION_COOKIE)?.value);
}

/** Exige login; visitante é redirecionado para /entrar?next=<next>. */
export async function requireUser(next: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(loginPath(next));
  return user;
}

/** Exige organizador: visitante → /entrar?next=…; participante → 403 (src/app/forbidden.tsx). */
export async function requireOrganizer(next: string): Promise<SessionUser> {
  const user = await requireUser(next);
  if (user.role !== "ORGANIZER") forbidden();
  return user;
}

/** Exige participante: visitante → /entrar?next=…; organizador → volta para a área dele (/organizador). */
export async function requireParticipant(next: string): Promise<SessionUser> {
  const user = await requireUser(next);
  if (user.role !== "PARTICIPANT") redirect("/organizador");
  return user;
}

// ---------- Route Handlers ----------

export type AuthorizeResult = { user: SessionUser; response?: never } | { user?: never; response: NextResponse };

/**
 * Autoriza um Route Handler pelo cookie da própria requisição (sem next/headers, testável direto).
 * Visitante → 303 para /entrar (com next opcional); papel errado → 403 com a mensagem do papel exigido.
 */
export async function authorizeRequest(
  req: NextRequest,
  role: UserRole,
  next?: string,
): Promise<AuthorizeResult> {
  const user = await getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) return { response: redirect303(loginPath(next)) };
  if (user.role !== role) {
    return {
      response: new NextResponse(FORBIDDEN_MESSAGES[role], {
        status: 403,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      }),
    };
  }
  return { user };
}
