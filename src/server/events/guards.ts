import type { Event } from "@prisma/client";
import { notFound } from "next/navigation";
import type { NextRequest, NextResponse } from "next/server";
import { authorizeRequest, requireOrganizer } from "@/server/auth/guards";
import type { SessionUser } from "@/server/auth/session";
import { eventNotFoundResponse } from "./http";
import { getOwnedEvent } from "./service";

/** Caminho da página de gestão de um evento (id codificado: um id vindo da URL nunca quebra o Location). */
export function eventManagePath(eventId: string): string {
  return `/organizador/eventos/${encodeURIComponent(eventId)}`;
}

/**
 * Páginas: exige organizador (visitante → /entrar?next=<gestão>; participante → 403) e que o evento
 * seja dele; senão `notFound()` ("Evento não encontrado"). Reaproveitado por F06 e F07.
 */
export async function requireOwnedEvent(eventId: string): Promise<{ user: SessionUser; event: Event }> {
  const user = await requireOrganizer(eventManagePath(eventId));
  const event = await getOwnedEvent(user.id, eventId);
  if (!event) notFound();
  return { user, event };
}

export type OwnedEventResult =
  | { user: SessionUser; event: Event; response?: never }
  | { user?: never; event?: never; response: NextResponse };

/**
 * Route Handlers: visitante → 303 /entrar?next=<gestão>; participante → 403; evento inexistente ou
 * de outro organizador → 404 "Evento não encontrado". Reaproveitado por F06 e F07.
 */
export async function authorizeOwnedEventRequest(req: NextRequest, eventId: string): Promise<OwnedEventResult> {
  const auth = await authorizeRequest(req, "ORGANIZER", eventManagePath(eventId));
  if (auth.response) return { response: auth.response };
  const event = await getOwnedEvent(auth.user.id, eventId);
  if (!event) return { response: eventNotFoundResponse() };
  return { user: auth.user, event };
}
