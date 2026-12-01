import type { NextRequest } from "next/server";
import { authorizeRequest } from "@/server/auth/guards";
import { EventNotFoundError } from "@/server/errors";
import { redirect303, withQuery } from "@/server/http";
import { authorizeOwnedEventRequest, eventManagePath } from "@/server/events/guards";
import { eventErrorRedirect, eventNotFoundResponse } from "@/server/events/http";
import { publishEvent } from "@/server/events/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * POST: publica o rascunho (R02). Ordem: autenticação → dono (404) → cancelado → já publicado.
 * Sucesso → gestão com ?ok=publicado; erro de domínio → gestão com ?erro=.
 */
export async function POST(req: NextRequest, { params }: Context) {
  const { id } = await params;
  const managePath = eventManagePath(id);
  const auth = await authorizeRequest(req, "ORGANIZER", managePath);
  if (auth.response) return auth.response;

  try {
    await publishEvent(auth.user.id, id);
    return redirect303(withQuery(managePath, { ok: "publicado" }));
  } catch (error) {
    if (error instanceof EventNotFoundError) return eventNotFoundResponse();
    return eventErrorRedirect(managePath, error);
  }
}

/** GET: só o dono é levado à página de gestão; os demais recebem login, 403 ou 404. */
export async function GET(req: NextRequest, { params }: Context) {
  const { id } = await params;
  const owned = await authorizeOwnedEventRequest(req, id);
  if (owned.response) return owned.response;
  return redirect303(eventManagePath(owned.event.id));
}
