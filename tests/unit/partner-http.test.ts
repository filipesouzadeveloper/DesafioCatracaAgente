import { afterEach, describe, expect, it, vi } from "vitest";
import { ValidationError } from "@/server/errors";
import { EventNotAvailableError, InvalidCardError, SoldOutError } from "@/server/purchase";
import { TicketCodeGenerationError } from "@/server/purchase/errors";
import { PARTNER_ERROR_STATUS, mapPurchaseError, partnerJson, partnerRoute } from "@/server/partner/http";
import { PARTNER_KEY, partnerGet, readJson } from "../helpers/partner";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("partnerRoute", () => {
  it("sem chave ou com chave errada responde 401 sem chamar o handler", async () => {
    const handler = vi.fn(() => partnerJson({ a: 1 }, 200));
    const route = partnerRoute(handler);
    for (const key of [null, "errada", "", PARTNER_KEY.toUpperCase() + "x"]) {
      const res = await route(partnerGet("/api/partner/events", { key }), {});
      const { status, contentType, text } = await readJson(res);
      expect(status).toBe(401);
      expect(contentType).toBe("application/json");
      expect(text).toBe('{"error":"unauthorized"}');
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it("com a chave correta devolve a resposta do handler", async () => {
    const route = partnerRoute(() => partnerJson({ a: 1 }, 200));
    const { status, contentType, text } = await readJson(await route(partnerGet("/api/partner/events"), {}));
    expect(status).toBe(200);
    expect(contentType).toBe("application/json");
    expect(text).toBe('{"a":1}');
  });

  it("aceita o nome do cabeçalho em minúsculas", async () => {
    const route = partnerRoute(() => partnerJson({ ok: true }, 200));
    const req = partnerGet("/api/partner/events", { key: null });
    req.headers.set("x-api-key", PARTNER_KEY);
    expect((await route(req, {})).status).toBe(200);
  });

  it("erro inesperado vira 500 internal_error sem mensagem nem stack, com log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const route = partnerRoute(() => {
      throw new Error("boom");
    });
    const { status, contentType, text } = await readJson(await route(partnerGet("/api/partner/tickets/tkt_x"), {}));
    expect(status).toBe(500);
    expect(contentType).toBe("application/json");
    expect(text).toBe('{"error":"internal_error"}');
    expect(text).not.toMatch(/boom|stack/);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toBe("[api-parceiros] erro inesperado em GET /api/partner/tickets/tkt_x");
  });
});

describe("mapPurchaseError", () => {
  it("traduz os erros do serviço de compra para os códigos da API", () => {
    expect(mapPurchaseError(new InvalidCardError())).toBe("invalid_request");
    expect(mapPurchaseError(new EventNotAvailableError())).toBe("event_not_available");
    expect(mapPurchaseError(new SoldOutError())).toBe("sold_out");
    expect(mapPurchaseError(new ValidationError({ buyerEmail: "x" }, "invalid_buyer_email"))).toBe("invalid_request");
    expect(mapPurchaseError(new ValidationError({ channel: "x" }, "invalid_channel"))).toBe("internal_error");
    expect(mapPurchaseError(new TicketCodeGenerationError(5))).toBe("internal_error");
    expect(mapPurchaseError(new Error("x"))).toBe("internal_error");
  });

  it("tem os status do contrato", () => {
    expect(PARTNER_ERROR_STATUS).toEqual({
      unauthorized: 401,
      invalid_request: 422,
      event_not_available: 404,
      sold_out: 409,
      ticket_not_found: 404,
      internal_error: 500,
    });
  });
});
