// Catálogo de resultados do check-in (R10) e normalização do código digitado. Módulo puro.

/** Códigos de resultado, também usados na query string (`?checkin=<resultado>`). */
export const CHECKIN_RESULTS = [
  "liberada",
  "utilizado",
  "nao_confirmado",
  "evento_cancelado",
  "invalido",
  "vazio",
] as const;

export type CheckinResult = (typeof CHECKIN_RESULTS)[number];

/** Mensagens exatas exibidas ao organizador. */
export const CHECKIN_MESSAGES: Readonly<Record<CheckinResult, string>> = {
  liberada: "Entrada liberada",
  utilizado: "Ingresso já utilizado",
  nao_confirmado: "Ingresso não confirmado",
  evento_cancelado: "Evento cancelado",
  invalido: "Ingresso inválido para este evento",
  vazio: "Informe o código do ingresso",
};

/** Tamanho máximo aceito do código normalizado; acima disso é inválido sem consulta (códigos têm 8). */
export const MAX_CODE_INPUT = 64;

/** Remove todo espaço em branco (pontas e meio) e converte para maiúsculas; não string vira vazio. */
export function normalizeTicketCode(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, "").toUpperCase();
}

function isCheckinResult(value: string): value is CheckinResult {
  return (CHECKIN_RESULTS as readonly string[]).includes(value);
}

/** Lê o resultado vindo da query (primeiro valor); código desconhecido ou ausente → null. */
export function checkinResultFromQuery(value: string | string[] | undefined): CheckinResult | null {
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first !== "string") return null;
  return isCheckinResult(first) ? first : null;
}
