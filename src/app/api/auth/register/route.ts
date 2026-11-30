import type { NextRequest } from "next/server";
import { DomainError } from "@/server/errors";
import { readForm, redirect303, withQuery } from "@/server/http";
import { registerParticipant } from "@/server/auth/service";
import { createSession, SESSION_COOKIE, sessionCookieOptions } from "@/server/auth/session";

export const dynamic = "force-dynamic";

/** POST (form): cadastra participante, abre a sessão e redireciona (303) para a vitrine. */
export async function POST(req: NextRequest) {
  const form = await readForm(req);
  try {
    // Só nome, e-mail e senha seguem para o serviço; um campo "role" é descartado aqui e lá.
    const user = await registerParticipant({ name: form.name, email: form.email, password: form.password });
    const { token } = await createSession(user.id);
    const res = redirect303("/");
    res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
    return res;
  } catch (error) {
    if (error instanceof DomainError) {
      return redirect303(
        withQuery("/cadastro", {
          erro: error.code,
          nome: form.name?.trim(),
          email: form.email?.trim().toLowerCase(),
        }),
      );
    }
    throw error;
  }
}
