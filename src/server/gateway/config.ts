/**
 * Escala dos atrasos do gateway simulado (`GATEWAY_DELAY_SCALE`).
 * Número finito e > 0; ausente ou inválido vale 1 (modo do avaliador), com aviso em log se inválido.
 */
export function getGatewayDelayScale(env: Record<string, string | undefined> = process.env): number {
  const raw = env.GATEWAY_DELAY_SCALE;
  if (raw === undefined || raw.trim() === "") return 1;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    console.warn(`GATEWAY_DELAY_SCALE inválido (${JSON.stringify(raw)}); usando 1`);
    return 1;
  }
  return value;
}
