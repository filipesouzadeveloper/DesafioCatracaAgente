import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { EventNotFoundError } from "@/server/errors";
import {
  CANCELLATION_MESSAGES,
  CANCELLATION_RESULTS,
  CANCELLATION_TEXTS,
  EventAlreadyCancelledError,
  EventNotPublishedError,
  cancellationResultFromQuery,
  isConfirmStep,
  isRetryableTransactionError,
  MAX_CANCEL_ATTEMPTS,
} from "@/server/cancellation";

const known = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError("erro de teste", { code, clientVersion: "6.0.0", meta });

describe("catálogo do cancelamento (F07)", () => {
  it("mensagens exatas", () => {
    expect(CANCELLATION_RESULTS).toEqual(["ok", "rascunho", "ja_cancelado"]);
    expect(CANCELLATION_MESSAGES).toEqual({
      ok: "Evento cancelado. Ingressos confirmados foram estornados e pendentes foram cancelados.",
      rascunho: "Apenas eventos publicados podem ser cancelados",
      ja_cancelado: "Este evento já foi cancelado",
    });
    expect(CANCELLATION_TEXTS).toEqual({
      cancelButton: "Cancelar evento",
      confirmQuestion: "Esta ação é irreversível. Confirmar cancelamento?",
      confirmButton: "Confirmar cancelamento",
      back: "Voltar",
      draft: "O cancelamento fica disponível depois que o evento for publicado.",
      cancelled: "Este evento foi cancelado.",
    });
    const draft = new EventNotPublishedError();
    expect([draft.code, draft.message]).toEqual(["rascunho", "Apenas eventos publicados podem ser cancelados"]);
    const again = new EventAlreadyCancelledError();
    expect([again.code, again.message]).toEqual(["ja_cancelado", "Este evento já foi cancelado"]);
  });

  it("resultado da query", () => {
    expect(cancellationResultFromQuery("ok")).toBe("ok");
    expect(cancellationResultFromQuery(["ja_cancelado", "x"])).toBe("ja_cancelado");
    expect(cancellationResultFromQuery("rascunho")).toBe("rascunho");
    expect(cancellationResultFromQuery("desconhecido")).toBeNull();
    expect(cancellationResultFromQuery(undefined)).toBeNull();
    expect(cancellationResultFromQuery([])).toBeNull();
  });

  it("etapa de confirmação", () => {
    expect(isConfirmStep("confirmar")).toBe(true);
    expect(isConfirmStep(["confirmar", "sim"])).toBe(true);
    expect(isConfirmStep("sim")).toBe(false);
    expect(isConfirmStep(undefined)).toBe(false);
  });

  it("erros repetíveis", () => {
    expect(MAX_CANCEL_ATTEMPTS).toBe(3);
    expect(isRetryableTransactionError(known("P2034"))).toBe(true);
    expect(isRetryableTransactionError(known("P2010", { code: "40P01" }))).toBe(true);
    expect(isRetryableTransactionError(known("P2010", { code: "40001" }))).toBe(true);
    expect(isRetryableTransactionError(known("P2010", { code: "23505" }))).toBe(false);
    expect(isRetryableTransactionError(new EventNotFoundError("evt_x"))).toBe(false);
    expect(isRetryableTransactionError(new Error("comum"))).toBe(false);
  });
});
