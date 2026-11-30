import { describe, expect, it } from "vitest";
import { newId } from "@/server/ids";

describe("newId", () => {
  it("usa o prefixo e 12 caracteres base32 minúsculos", () => {
    expect(newId("evt")).toMatch(/^evt_[a-z2-7]{12}$/);
    expect(newId("tkt")).toMatch(/^tkt_[a-z2-7]{12}$/);
    expect(newId("usr")).toMatch(/^usr_[a-z2-7]{12}$/);
    expect(newId("ses")).toMatch(/^ses_[a-z2-7]{12}$/);
  });

  it("não repete em 10.000 gerações", () => {
    const ids = new Set(Array.from({ length: 10_000 }, () => newId("evt")));
    expect(ids.size).toBe(10_000);
  });
});
