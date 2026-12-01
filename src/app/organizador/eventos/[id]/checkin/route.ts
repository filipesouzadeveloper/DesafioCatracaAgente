import type { NextRequest } from "next/server";
import { checkInTicket } from "@/server/checkin";
import { EventNotFoundError } from "@/server/errors";
import { authorizeOwnedEventRequest, eventManagePath } from "@/server/events/guards";
import { eventNotFoundResponse } from "@/server/events/http";
import { readForm, redirect303, withQuery } from "@/server/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * POST: valida o código do ingresso (R10) e volta para a gestão com ?checkin=<resultado> (PRG).
 * Visitante → /entrar; participante → 403; outro organizador ou inexistente → 404 (R13).
 */
export async function POST(req: NextRequest, { params }: Context) {
  const { id } = await params;
  const owned = await authorizeOwnedEventRequest(req, id);
  if (owned.response) return owned.response;

  const form = await readForm(req);
  try {
    const result = await checkInTicket({ ownerId: owned.user.id, eventId: owned.event.id, code: form.code });
    return redirect303(withQuery(eventManagePath(owned.event.id), { checkin: result }));
  } catch (error) {
    if (error instanceof EventNotFoundError) return eventNotFoundResponse();
    throw error;
  }
}

/** GET: só o dono é levado à página de gestão; os demais recebem login, 403 ou 404. */
export async function GET(req: NextRequest, { params }: Context) {
  const { id } = await params;
  const owned = await authorizeOwnedEventRequest(req, id);
  if (owned.response) return owned.response;
  return redirect303(eventManagePath(owned.event.id));
}
