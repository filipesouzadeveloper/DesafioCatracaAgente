export type GatewayOutcome = "approved" | "declined";

export type GatewayRule = {
  outcome: GatewayOutcome;
  /** Faixa do atraso base, em ms, antes da escala. */
  minMs: number;
  maxMs: number;
};

const DEFAULT_RULE: GatewayRule = { outcome: "declined", minMs: 2_000, maxMs: 5_000 };

/** Tabela de finais do cartão (R08). Qualquer outro final usa `DEFAULT_RULE`. */
export const GATEWAY_RULES: Readonly<Record<string, GatewayRule>> = {
  "0001": { outcome: "approved", minMs: 2_000, maxMs: 4_500 },
  "0002": { outcome: "declined", minMs: 2_000, maxMs: 5_000 },
  "0003": { outcome: "approved", minMs: 30_000, maxMs: 40_000 },
  "0004": { outcome: "declined", minMs: 30_000, maxMs: 40_000 },
};

export function gatewayRuleFor(cardNumber: string): GatewayRule {
  return GATEWAY_RULES[cardNumber.slice(-4)] ?? DEFAULT_RULE;
}

export type GatewayDecision = { outcome: GatewayOutcome; delayMs: number };

/**
 * Decide o resultado e o atraso da resposta pelo final do cartão.
 * Atraso uniforme na faixa, multiplicado pela escala e arredondado para ms.
 * `random` devolve um número em [0, 1]; o padrão é `Math.random`.
 */
export function decideGateway(
  cardNumber: string,
  { scale, random = Math.random }: { scale: number; random?: () => number },
): GatewayDecision {
  const rule = gatewayRuleFor(cardNumber);
  const r = Math.min(Math.max(random(), 0), 1);
  const baseMs = rule.minMs + r * (rule.maxMs - rule.minMs);
  return { outcome: rule.outcome, delayMs: Math.round(baseMs * scale) };
}
