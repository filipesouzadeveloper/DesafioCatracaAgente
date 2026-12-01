import type { TicketStatus, UserRole } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { DomainError, ValidationError } from "@/server/errors";
import { EventNotAvailableError, InvalidCardError, SoldOutError } from "@/server/purchase";
import { purchaseModeFor } from "@/server/storefront/catalog";
import { storefrontEventPath } from "@/server/storefront/http";
import {
  EVENT_UNAVAILABLE_TEXT,
  ORGANIZER_NOTICE,
  PURCHASE_SUCCESS_MESSAGE,
  SOLD_OUT_TEXT,
  TICKET_STATUS_LABELS,
  storefrontErrorMessage,
} from "@/server/storefront/messages";
import { purchaseRedirect, storefrontErrorCode } from "@/server/storefront/purchase";

describe("messages", () => {
  it("rótulos de status", () => {
    const expected: Record<TicketStatus, string> = {
      pending: "pendente",
      confirmed: "confirmado",
      declined: "recusado",
      cancelled: "cancelado",
      refunded: "estornado",
    };
    expect(TICKET_STATUS_LABELS).toEqual(expected);
    for (const label of Object.values(TICKET_STATUS_LABELS)) expect(label).toBeTruthy();
  });

  it("textos exatos", () => {
    expect(SOLD_OUT_TEXT).toBe("Ingressos esgotados");
    expect(EVENT_UNAVAILABLE_TEXT).toBe("Evento indisponível");
    expect(ORGANIZER_NOTICE).toBe("Compras disponíveis apenas para participantes");
    expect(PURCHASE_SUCCESS_MESSAGE).toBe("Compra registrada! Aguardando confirmação do pagamento.");
    expect(storefrontErrorMessage("invalid_card")).toBe("O número do cartão deve ter 16 dígitos");
    expect(storefrontErrorMessage("sold_out")).toBe("Ingressos esgotados");
    expect(storefrontErrorMessage("event_not_available")).toBe("Evento indisponível");
    expect(storefrontErrorMessage("apenas_participantes")).toBe("Compras disponíveis apenas para participantes");
    expect(storefrontErrorMessage("falha_compra")).toBe("Não foi possível registrar a compra. Tente novamente.");
    for (const unknown of ["desconhecido", "", null, undefined, "toString", "__proto__"]) {
      expect(storefrontErrorMessage(unknown)).toBeNull();
    }
  });
});

describe("modo de compra: precedência", () => {
  const roles: (UserRole | null)[] = [null, "PARTICIPANT", "ORGANIZER"];

  it("sem vagas, esgotado para todos", () => {
    for (const role of roles) expect(purchaseModeFor({ availableSeats: 0, role })).toBe("sold_out");
  });

  it("com vagas, aviso só para organizador; formulário para visitante e participante", () => {
    expect(purchaseModeFor({ availableSeats: 3, role: "ORGANIZER" })).toBe("organizer");
    expect(purchaseModeFor({ availableSeats: 3, role: "PARTICIPANT" })).toBe("form");
    expect(purchaseModeFor({ availableSeats: 1, role: null })).toBe("form");
  });
});

describe("erros: mapeamento (premissa 9)", () => {
  it("códigos estáveis do F03 passam direto", () => {
    expect(storefrontErrorCode(new InvalidCardError())).toBe("invalid_card");
    expect(storefrontErrorCode(new SoldOutError())).toBe("sold_out");
    expect(storefrontErrorCode(new EventNotAvailableError())).toBe("event_not_available");
  });

  it("invalid_buyer_email, invalid_channel e ticket_code_exhausted viram falha_compra", () => {
    expect(
      storefrontErrorCode(new ValidationError({ buyerEmail: "Informe um e-mail válido" }, "invalid_buyer_email")),
    ).toBe("falha_compra");
    expect(storefrontErrorCode(new ValidationError({ channel: "Canal inválido" }, "invalid_channel"))).toBe(
      "falha_compra",
    );
    expect(storefrontErrorCode(new DomainError("ticket_code_exhausted", "esgotou"))).toBe("falha_compra");
  });

  it("qualquer outro erro é relançado", () => {
    expect(storefrontErrorCode(new Error("banco fora"))).toBeNull();
    expect(storefrontErrorCode(new ValidationError({ x: "y" }))).toBeNull();
    expect(storefrontErrorCode(new DomainError("event_not_found", "x"))).toBeNull();
    expect(storefrontErrorCode("texto")).toBeNull();
    const boom = new Error("banco fora");
    expect(() => purchaseRedirect("evt_1", boom)).toThrow(boom);
  });

  it("purchaseRedirect devolve 303 relativo com ?erro=", () => {
    const res = purchaseRedirect("evt_1", new SoldOutError());
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/eventos/evt_1?erro=sold_out");
    const fail = purchaseRedirect("evt_1", new ValidationError({ channel: "Canal inválido" }, "invalid_channel"));
    expect(fail.headers.get("location")).toBe("/eventos/evt_1?erro=falha_compra");
  });
});

describe("caminho do evento", () => {
  it("aplica encodeURIComponent e começa com /eventos/", () => {
    expect(storefrontEventPath("evt_abc")).toBe("/eventos/evt_abc");
    const odd = storefrontEventPath("a/b?c=d#e f");
    expect(odd).toBe("/eventos/a%2Fb%3Fc%3Dd%23e%20f");
    expect(odd.startsWith("/eventos/")).toBe(true);
    expect(storefrontEventPath("//evil.com").startsWith("/eventos/")).toBe(true);
  });
});
