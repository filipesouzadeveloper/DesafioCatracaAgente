import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/server/auth/password";

describe("password", () => {
  it("gera hash diferente do texto e verifica corretamente", async () => {
    const hash = await hashPassword("Catraca@123");
    expect(hash).not.toBe("Catraca@123");
    expect(hash).toMatch(/^\$2[aby]\$10\$/);
    expect(await verifyPassword("Catraca@123", hash)).toBe(true);
    expect(await verifyPassword("errada", hash)).toBe(false);
  });
});
