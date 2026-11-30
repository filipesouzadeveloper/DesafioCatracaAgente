import { describe, expect, it } from "vitest";
import { ValidationError } from "@/server/errors";
import { parseRegisterInput } from "@/server/auth/schemas";

function errorOf(raw: Record<string, unknown>) {
  try {
    parseRegisterInput(raw);
  } catch (error) {
    return error as ValidationError;
  }
  throw new Error("esperava ValidationError");
}

describe("parseRegisterInput", () => {
  it("normaliza e-mail e nome", () => {
    expect(parseRegisterInput({ name: "  Ana  ", email: " Ana@Example.COM ", password: "segredo123" })).toEqual({
      name: "Ana",
      email: "ana@example.com",
      password: "segredo123",
    });
  });

  it("nome vazio → código nome e mensagem exata", () => {
    const e = errorOf({ name: "   ", email: "a@b.com", password: "segredo123" });
    expect(e).toBeInstanceOf(ValidationError);
    expect(e.code).toBe("nome");
    expect(e.message).toBe("Informe seu nome");
  });

  it("e-mail inválido → código email", () => {
    const e = errorOf({ name: "Ana", email: "nao-e-email", password: "segredo123" });
    expect(e.code).toBe("email");
    expect(e.message).toBe("Informe um e-mail válido");
  });

  it("senha de 7 caracteres → código senha_curta", () => {
    const e = errorOf({ name: "Ana", email: "a@b.com", password: "1234567" });
    expect(e.code).toBe("senha_curta");
    expect(e.message).toBe("A senha deve ter pelo menos 8 caracteres");
  });

  it("campos ausentes → primeiro campo na ordem nome, e-mail, senha", () => {
    expect(errorOf({}).code).toBe("nome");
    expect(errorOf({ name: "Ana" }).code).toBe("email");
    expect(errorOf({ name: "Ana", email: "a@b.com" }).code).toBe("senha_curta");
  });

  it("ignora campos extras como role", () => {
    const parsed = parseRegisterInput({ name: "Ana", email: "a@b.com", password: "segredo123", role: "ORGANIZER" });
    expect(parsed).not.toHaveProperty("role");
  });
});
