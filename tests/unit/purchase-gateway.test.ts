import { afterEach, describe, expect, it, vi } from "vitest";
import { getGatewayDelayScale } from "@/server/gateway/config";
import { GATEWAY_RULES, decideGateway } from "@/server/gateway/simulator";

const MIN = () => 0;
const MAX = () => 1;
const ALMOST_MAX = () => 0.999999;

describe("gateway", () => {
  it.each([
    ["0001", "approved", 2_000, 4_500],
    ["0002", "declined", 2_000, 5_000],
    ["0003", "approved", 30_000, 40_000],
    ["0004", "declined", 30_000, 40_000],
    ["9999", "declined", 2_000, 5_000],
  ])("gateway: tabela de finais (%s → %s, %i–%i ms com escala 1)", (suffix, outcome, minMs, maxMs) => {
    const card = `400000000000${suffix}`;
    const low = decideGateway(card, { scale: 1, random: MIN });
    const high = decideGateway(card, { scale: 1, random: MAX });
    const almost = decideGateway(card, { scale: 1, random: ALMOST_MAX });
    expect(low).toEqual({ outcome, delayMs: minMs });
    expect(high).toEqual({ outcome, delayMs: maxMs });
    expect(almost.outcome).toBe(outcome);
    expect(almost.delayMs).toBeGreaterThanOrEqual(minMs);
    expect(almost.delayMs).toBeLessThanOrEqual(maxMs);
  });

  it("gateway: 0001 nunca passa de 4.500 ms com escala 1", () => {
    for (let i = 0; i < 10_000; i++) {
      const { outcome, delayMs } = decideGateway("4000000000000001", { scale: 1 });
      expect(outcome).toBe("approved");
      expect(delayMs).toBeGreaterThanOrEqual(2_000);
      expect(delayMs).toBeLessThanOrEqual(4_500);
    }
  });

  it("gateway: tabela exporta os quatro finais especiais", () => {
    expect(Object.keys(GATEWAY_RULES).sort()).toEqual(["0001", "0002", "0003", "0004"]);
  });

  it("gateway: escala", () => {
    expect(decideGateway("4000000000000004", { scale: 0.01, random: MAX })).toEqual({
      outcome: "declined",
      delayMs: 400,
    });
    expect(decideGateway("4000000000000001", { scale: 0.01, random: MIN }).delayMs).toBe(20);
    expect(decideGateway("4000000000000001", { scale: 0.01, random: MAX }).delayMs).toBe(45);
  });
});

describe("getGatewayDelayScale", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    [undefined, 1],
    ["1", 1],
    ["0.01", 0.01],
    ["abc", 1],
    ["0", 1],
    ["-1", 1],
  ])("gateway: leitura da escala (%j → %d)", (raw, expected) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(getGatewayDelayScale({ GATEWAY_DELAY_SCALE: raw })).toBe(expected);
  });

  it("avisa em log quando o valor é inválido", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    getGatewayDelayScale({ GATEWAY_DELAY_SCALE: "abc" });
    expect(warn).toHaveBeenCalledOnce();
  });
});
