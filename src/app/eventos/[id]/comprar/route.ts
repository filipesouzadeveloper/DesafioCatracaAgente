import type { NextRequest } from "next/server";
import { readForm, redirect303 } from "@/server/http";
import { authorizePurchase, storefrontEventPath } from "@/server/storefront/http";
import { buyAsParticipant, purchaseRedirect } from "@/server/storefront/purchase";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * POST (form da página do evento): visitante → login com retorno ao evento; organizador → ?erro=apenas_participantes;
 * participante → purchaseTicket (F03) com canal web → "Meus ingressos" com ?ok=compra, ou evento com ?erro=.
 * Erros inesperados (ex.: banco fora) propagam (500). O número do cartão nunca vai para a URL nem para o log.
 */
export async function POST(req: NextRequest, { params }: Context) {
  const { id } = await params;
  const auth = await authorizePurchase(req, id);
  if (auth.response) return auth.response;

  const form = await readForm(req);
  try {
    await buyAsParticipant(auth.user, id, form.cardNumber ?? "");
  } catch (error) {
    return purchaseRedirect(id, error);
  }
  return redirect303("/meus-ingressos?ok=compra");
}

/** GET: não há página nesta URL; volta para a página do evento. */
export async function GET(_req: NextRequest, { params }: Context) {
  const { id } = await params;
  return redirect303(storefrontEventPath(id));
}
