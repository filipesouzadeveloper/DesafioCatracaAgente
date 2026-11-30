import type { NextRequest } from "next/server";
import { authorizeRequest } from "@/server/auth/guards";
import { readForm, redirect303, withQuery } from "@/server/http";
import { eventManagePath } from "@/server/events/guards";
import { eventErrorRedirect } from "@/server/events/http";
import { createEvent } from "@/server/events/service";

export const dynamic = "force-dynamic";

const NEW_EVENT_PATH = "/organizador/eventos/novo";

/** POST (form): cria o evento como rascunho → gestão com ?ok=criado; erro → formulário com ?erro= e os valores. */
export async function POST(req: NextRequest) {
  const auth = await authorizeRequest(req, "ORGANIZER", NEW_EVENT_PATH);
  if (auth.response) return auth.response;

  const form = await readForm(req);
  try {
    const event = await createEvent(auth.user.id, form);
    return redirect303(withQuery(eventManagePath(event.id), { ok: "criado" }));
  } catch (error) {
    return eventErrorRedirect(NEW_EVENT_PATH, error, form);
  }
}

/** GET: não há página nesta URL; o organizador volta para a lista. */
export async function GET(req: NextRequest) {
  const auth = await authorizeRequest(req, "ORGANIZER", NEW_EVENT_PATH);
  if (auth.response) return auth.response;
  return redirect303("/organizador");
}
