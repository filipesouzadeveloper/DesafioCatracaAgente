import { NextResponse, type NextRequest } from "next/server";
import { ValidationError } from "@/server/errors";
import { isPurchaseError } from "@/server/purchase";
import { PARTNER_KEY_HEADER, isAuthorizedPartnerKey } from "./auth";

/** Códigos de erro estáveis da API de parceiros (contrato fixo). */
export type PartnerErrorCode =
  | "unauthorized"
  | "invalid_request"
  | "event_not_available"
  | "sold_out"
  | "ticket_not_found"
  | "internal_error";

export const PARTNER_ERROR_STATUS: Record<PartnerErrorCode, number> = {
  unauthorized: 401,
  invalid_request: 422,
  event_not_available: 404,
  sold_out: 409,
  ticket_not_found: 404,
  internal_error: 500,
};

/** Resposta JSON compacta com `Content-Type: application/json` exato (sem charset). */
export function partnerJson(body: unknown, status: number): NextResponse {
  return new NextResponse(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Corpo de erro sempre exatamente `{"error":"<código>"}`. */
export function partnerError(code: PartnerErrorCode): NextResponse {
  return partnerJson({ error: code }, PARTNER_ERROR_STATUS[code]);
}

/** Traduz um erro do serviço de compra (F03) para o código da API. */
export function mapPurchaseError(err: unknown): PartnerErrorCode {
  if (isPurchaseError(err)) {
    switch (err.code) {
      case "invalid_card":
        return "invalid_request";
      case "event_not_available":
        return "event_not_available";
      case "sold_out":
        return "sold_out";
    }
  }
  if (err instanceof ValidationError && err.code === "invalid_buyer_email") return "invalid_request";
  return "internal_error";
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RouteHandler<C = any> = (req: NextRequest, ctx: C) => Promise<Response> | Response;

/**
 * Envoltório comum das rotas do parceiro: verifica a chave antes de qualquer outra coisa
 * (sem ler o corpo nem tocar no banco) e converte exceções em `500 internal_error`,
 * registrando o erro só no log do servidor (nunca o corpo da requisição).
 */
export function partnerRoute<C>(handler: RouteHandler<C>): RouteHandler<C> {
  return async (req, ctx) => {
    if (!isAuthorizedPartnerKey(req.headers.get(PARTNER_KEY_HEADER))) {
      return partnerError("unauthorized");
    }
    try {
      return await handler(req, ctx);
    } catch (err) {
      console.error(`[api-parceiros] erro inesperado em ${req.method} ${req.nextUrl.pathname}`, err);
      return partnerError("internal_error");
    }
  };
}
