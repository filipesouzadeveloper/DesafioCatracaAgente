import { describe, expect, it } from "vitest";
import { MAX_BODY_BYTES, parsePartnerPurchaseBody } from "@/server/partner/schemas";
import { INVALID_BODIES, VALID_CARD as CARD } from "../helpers/partner";

describe("parsePartnerPurchaseBody", () => {
  it("aceita corpo válido, normaliza o e-mail e ignora campos extras", () => {
    const result = parsePartnerPurchaseBody(
      JSON.stringify({ buyerEmail: "  Ana@Example.COM ", cardNumber: CARD, extra: { a: 1 } }),
    );
    expect(result).toEqual({ ok: true, value: { buyerEmail: "ana@example.com", cardNumber: CARD } });
  });

  it("aceita e-mail com exatamente 254 caracteres", () => {
    const email = `${"a".repeat(242)}@example.com`;
    expect(email).toHaveLength(254);
    expect(parsePartnerPurchaseBody(JSON.stringify({ buyerEmail: email, cardNumber: CARD })).ok).toBe(true);
  });

  it.each(INVALID_BODIES.map((b) => [b]))("recusa corpo inválido: %s", (body) => {
    expect(parsePartnerPurchaseBody(body)).toEqual({ ok: false });
  });

  it("recusa corpo acima de 16 KiB mesmo sendo JSON válido", () => {
    const body = JSON.stringify({ buyerEmail: "t@example.com", cardNumber: CARD, pad: "a".repeat(20000) });
    expect(Buffer.byteLength(body)).toBeGreaterThan(MAX_BODY_BYTES);
    expect(parsePartnerPurchaseBody(body)).toEqual({ ok: false });
  });
});
