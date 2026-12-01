import type { NextResponse } from "next/server";
import type { SessionUser } from "@/server/auth/session";
import { DomainError } from "@/server/errors";
import { redirect303, withQuery } from "@/server/http";
import { isPurchaseError, purchaseTicket, type PurchasedTicket } from "@/server/purchase";
import { storefrontEventPath } from "./http";

/** Compra pela vitrine: canal web, e-mail e id da conta logada; propaga os erros do F03. */
export function buyAsParticipant(user: SessionUser, eventId: string, cardNumber: string): Promise<PurchasedTicket> {
  return purchaseTicket({
    eventId,
    buyerEmail: user.email,
    cardNumber: cardNumber.trim(),
    channel: "web",
    userId: user.id,
  });
}

export type PurchaseFailureCode = "invalid_card" | "sold_out" | "event_not_available" | "falha_compra";

/** Erros do domínio que não deveriam ocorrer na vitrine, mas não derrubam a página (premissa 9). */
const FAILURE_CODES = new Set(["invalid_buyer_email", "invalid_channel", "ticket_code_exhausted"]);

/** Código de `?erro=` para um erro do `purchaseTicket`, ou `null` quando o erro deve ser relançado. */
export function storefrontErrorCode(err: unknown): PurchaseFailureCode | null {
  if (isPurchaseError(err)) return err.code;
  if (err instanceof DomainError && FAILURE_CODES.has(err.code)) return "falha_compra";
  return null;
}

/** Redirecionamento PRG para a página do evento com o `?erro=` do erro; erros inesperados são relançados. */
export function purchaseRedirect(eventId: string, err: unknown): NextResponse {
  const code = storefrontErrorCode(err);
  if (!code) throw err;
  if (code === "falha_compra") {
    console.error(`compra pela vitrine falhou: ${(err as DomainError).code} (evento ${eventId})`);
  }
  return redirect303(withQuery(storefrontEventPath(eventId), { erro: code }));
}
