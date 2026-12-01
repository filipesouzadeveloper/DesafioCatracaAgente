// Catálogo do cancelamento de evento (F07): resultados, mensagens e textos da seção. Módulo puro.

/** Códigos de resultado, também usados na query string (`?cancelamento=<resultado>`). */
export const CANCELLATION_RESULTS = ["ok", "rascunho", "ja_cancelado"] as const;

export type CancellationResult = (typeof CANCELLATION_RESULTS)[number];

/** Mensagens exatas da faixa de resultado. */
export const CANCELLATION_MESSAGES: Readonly<Record<CancellationResult, string>> = {
  ok: "Evento cancelado. Ingressos confirmados foram estornados e pendentes foram cancelados.",
  rascunho: "Apenas eventos publicados podem ser cancelados",
  ja_cancelado: "Este evento já foi cancelado",
};

/** Textos fixos da seção "Cancelamento" da página de gestão. */
export const CANCELLATION_TEXTS = {
  cancelButton: "Cancelar evento",
  confirmQuestion: "Esta ação é irreversível. Confirmar cancelamento?",
  confirmButton: "Confirmar cancelamento",
  back: "Voltar",
  draft: "O cancelamento fica disponível depois que o evento for publicado.",
  cancelled: "Este evento foi cancelado.",
} as const;

/** Valor de `?cancelar=` que abre a etapa de confirmação. */
export const CONFIRM_STEP_VALUE = "confirmar";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function isCancellationResult(value: string): value is CancellationResult {
  return (CANCELLATION_RESULTS as readonly string[]).includes(value);
}

/** Lê o resultado vindo da query (primeiro valor); código desconhecido ou ausente → null. */
export function cancellationResultFromQuery(value: string | string[] | undefined): CancellationResult | null {
  const v = first(value);
  if (typeof v !== "string") return null;
  return isCancellationResult(v) ? v : null;
}

/** `?cancelar=confirmar` (primeiro valor) abre a confirmação; qualquer outro valor não. */
export function isConfirmStep(value: string | string[] | undefined): boolean {
  return first(value) === CONFIRM_STEP_VALUE;
}
