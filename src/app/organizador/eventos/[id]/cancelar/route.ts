import type { NextRequest } from "next/server";
import { authorizeRequest } from "@/server/auth/guards";
import { EventNotFoundError } from "@/server/errors";
import { redirect303, withQuery } from "@/server/http";
import { authorizeOwnedEventRequest, eventManagePath } from "@/server/events/guards";
import { eventNotFoundResponse } from "@/server/events/http";
import {
  EventAlreadyCancelledError,
  EventNotPublishedError,
  cancelEvent,
  type CancellationResult,
} from "@/server/cancellation";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * POST: cancela o evento publicado (R11), de forma síncrona. Ordem: autenticação → dono (404, dentro da
 * trava) → já cancelado → rascunho. Resultado → gestão com ?cancelamento=ok|rascunho|ja_cancelado.
 * Erro inesperado sobe (500) e a transação é desfeita.
 */
export async function POST(req: NextRequest, { params }: Context) {
  const { id } = await params;
  const managePath = eventManagePath(id);
  const auth = await authorizeRequest(req, "ORGANIZER", managePath);
  if (auth.response) return auth.response;

  let result: CancellationResult;
  try {
    await cancelEvent(auth.user.id, id);
    result = "ok";
  } catch (error) {
    if (error instanceof EventNotFoundError) return eventNotFoundResponse();
    if (error instanceof EventNotPublishedError) result = "rascunho";
    else if (error instanceof EventAlreadyCancelledError) result = "ja_cancelado";
    else throw error;
  }
  return redirect303(withQuery(managePath, { cancelamento: result }));
}

/** GET: só o dono é levado à página de gestão; os demais recebem login, 403 ou 404. */
export async function GET(req: NextRequest, { params }: Context) {
  const { id } = await params;
  const owned = await authorizeOwnedEventRequest(req, id);
  if (owned.response) return owned.response;
  return redirect303(eventManagePath(owned.event.id));
}
