import type { NextRequest } from "next/server";
import { authorizeRequest } from "@/server/auth/guards";
import { EventNotFoundError } from "@/server/errors";
import { readForm, redirect303, withQuery } from "@/server/http";
import { authorizeOwnedEventRequest, eventManagePath } from "@/server/events/guards";
import { eventErrorRedirect, eventNotFoundResponse } from "@/server/events/http";
import { updateEvent } from "@/server/events/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * POST (form): edita os 5 campos. Ordem: autenticação → dono (404) → cancelado → campos → lotação × ocupadas.
 * Sucesso → gestão com ?ok=atualizado; erro de domínio → gestão com ?erro= (e os valores, se for de campo).
 */
export async function POST(req: NextRequest, { params }: Context) {
  const { id } = await params;
  const managePath = eventManagePath(id);
  const auth = await authorizeRequest(req, "ORGANIZER", managePath);
  if (auth.response) return auth.response;

  const form = await readForm(req);
  try {
    await updateEvent(auth.user.id, id, form);
    return redirect303(withQuery(managePath, { ok: "atualizado" }));
  } catch (error) {
    if (error instanceof EventNotFoundError) return eventNotFoundResponse();
    return eventErrorRedirect(managePath, error, form);
  }
}

/** GET: só o dono é levado à página de gestão; os demais recebem login, 403 ou 404. */
export async function GET(req: NextRequest, { params }: Context) {
  const { id } = await params;
  const owned = await authorizeOwnedEventRequest(req, id);
  if (owned.response) return owned.response;
  return redirect303(eventManagePath(owned.event.id));
}
