import { afterEach, describe, expect, it, vi } from "vitest";
import { isAuthorizedPartnerKey } from "@/server/partner/auth";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("isAuthorizedPartnerKey", () => {
  it("aceita a chave exata", () => {
    expect(isAuthorizedPartnerKey("k", "k")).toBe(true);
    expect(isAuthorizedPartnerKey("catraca-parceiro-dev", "catraca-parceiro-dev")).toBe(true);
  });

  it("recusa ausente, vazia e diferente", () => {
    const expected = "catraca-parceiro-dev";
    for (const provided of [
      null,
      undefined,
      "",
      "chave-errada",
      "catraca-parceiro-de",
      "catraca-parceiro-dev ",
      "catraca-parceiro-devx",
      "CATRACA-PARCEIRO-DEV",
      `Bearer ${expected}`,
    ]) {
      expect(isAuthorizedPartnerKey(provided, expected)).toBe(false);
    }
  });

  it("sem chave configurada recusa tudo e avisa uma vez", async () => {
    vi.resetModules();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { isAuthorizedPartnerKey: fresh } = await import("@/server/partner/auth");
    for (const expected of [undefined, ""]) {
      for (const provided of ["", "x"]) {
        expect(fresh(provided, expected)).toBe(false);
      }
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("[api-parceiros]");
  });

  it("lê o ambiente a cada chamada", () => {
    vi.stubEnv("PARTNER_API_KEY", "primeira");
    expect(isAuthorizedPartnerKey("primeira")).toBe(true);
    expect(isAuthorizedPartnerKey("segunda")).toBe(false);
    vi.stubEnv("PARTNER_API_KEY", "segunda");
    expect(isAuthorizedPartnerKey("primeira")).toBe(false);
    expect(isAuthorizedPartnerKey("segunda")).toBe(true);
  });
});
