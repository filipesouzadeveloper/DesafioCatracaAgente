import { describe, expect, it } from "vitest";
import { redirect303, safeNext, withQuery } from "@/server/http";

describe("safeNext", () => {
  it("aceita caminhos internos", () => {
    expect(safeNext("/eventos/evt_1")).toBe("/eventos/evt_1");
    expect(safeNext("/organizador?x=1")).toBe("/organizador?x=1");
  });

  it("rejeita destinos externos ou malformados", () => {
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "evil", "", null, undefined, 42, "/a\nb"]) {
      expect(safeNext(bad)).toBeNull();
    }
  });
});

describe("redirect303", () => {
  it("usa status 303 e Location relativo", () => {
    const res = redirect303("/organizador");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/organizador");
  });

  it("recusa URL absoluta", () => {
    expect(() => redirect303("http://0.0.0.0:3000/")).toThrow();
    expect(() => redirect303("//evil.com")).toThrow();
  });
});

describe("withQuery", () => {
  it("omite parâmetros vazios e codifica valores", () => {
    expect(withQuery("/cadastro", { erro: "email", email: "a@b.com", nome: "" })).toBe(
      "/cadastro?erro=email&email=a%40b.com",
    );
    expect(withQuery("/entrar", {})).toBe("/entrar");
  });
});
