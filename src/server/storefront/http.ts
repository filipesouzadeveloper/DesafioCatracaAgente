import type { NextRequest, NextResponse } from "next/server";
import { getUserBySessionToken, SESSION_COOKIE, type SessionUser } from "@/server/auth/session";
import { redirect303, withQuery } from "@/server/http";

/** Caminho relativo da página do evento na vitrine. */
export function storefrontEventPath(id: string): string {
  return `/eventos/${encodeURIComponent(id)}`;
}

export type PurchaseAuthorization = { user: SessionUser; response?: never } | { user?: never; response: NextResponse };

/**
 * Autoriza a compra pelo cookie da própria requisição.
 * Visitante ou sessão inválida/expirada → 303 /entrar?next=<evento>; organizador → 303 <evento>?erro=apenas_participantes.
 */
export async function authorizePurchase(req: NextRequest, eventId: string): Promise<PurchaseAuthorization> {
  const eventPath = storefrontEventPath(eventId);
  const user = await getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) return { response: redirect303(withQuery("/entrar", { next: eventPath })) };
  if (user.role !== "PARTICIPANT") {
    return { response: redirect303(withQuery(eventPath, { erro: "apenas_participantes" })) };
  }
  return { user };
}
