import type { NextRequest } from "next/server";
import { InvalidCredentialsError } from "@/server/errors";
import { readForm, redirect303, safeNext, withQuery } from "@/server/http";
import { authenticate } from "@/server/auth/service";
import { createSession, SESSION_COOKIE, sessionCookieOptions } from "@/server/auth/session";

export const dynamic = "force-dynamic";

/** POST (form): organizador → /organizador; participante → next seguro ou /; erro → /entrar?erro=credenciais. */
export async function POST(req: NextRequest) {
  const form = await readForm(req);
  try {
    const user = await authenticate(form.email, form.password);
    const { token } = await createSession(user.id);
    const destination = user.role === "ORGANIZER" ? "/organizador" : (safeNext(form.next) ?? "/");
    const res = redirect303(destination);
    res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
    return res;
  } catch (error) {
    if (error instanceof InvalidCredentialsError) {
      return redirect303(
        withQuery("/entrar", {
          erro: error.code,
          email: form.email?.trim().toLowerCase(),
          next: safeNext(form.next),
        }),
      );
    }
    throw error;
  }
}
