import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as register } from "@/app/api/auth/register/route";
import { prisma } from "@/server/db";
import { authorizeRequest } from "@/server/auth/guards";
import { hashPassword } from "@/server/auth/password";
import { createSession, SESSION_COOKIE } from "@/server/auth/session";
import { makeOrganizer, makeUser, resetDb } from "../helpers/db";

// Simula o host que o Next enxerga com `next start -H 0.0.0.0`.
const BASE = "http://0.0.0.0:3000";

function formRequest(path: string, fields: Record<string, string>, cookie?: string) {
  return new NextRequest(`${BASE}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      ...(cookie ? { cookie: `${SESSION_COOKIE}=${cookie}` } : {}),
    },
  });
}

function sessionCookie(res: Response) {
  return res.headers.get("set-cookie") ?? "";
}

async function seedAccounts() {
  const passwordHash = await hashPassword("Catraca@123");
  await makeOrganizer({ email: "orga@catraca.dev", passwordHash });
  await makeUser({ email: "participante@catraca.dev", passwordHash });
}

describe("rotas de autenticação", () => {
  beforeEach(resetDb);

  it("register: 303 para /, cookie HttpOnly e usuário PARTICIPANT", async () => {
    const res = await register(formRequest("/api/auth/register", { name: "Ana", email: "Ana@Example.com", password: "segredo123" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/");
    expect(sessionCookie(res)).toMatch(new RegExp(`^${SESSION_COOKIE}=[^;]+;.*HttpOnly`, "i"));
    expect(sessionCookie(res)).toMatch(/Max-Age=604800/);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "ana@example.com" } });
    expect(user.role).toBe("PARTICIPANT");
  });

  it("register ignora role=ORGANIZER", async () => {
    await register(formRequest("/api/auth/register", { name: "Fake", email: "fake@example.com", password: "segredo123", role: "ORGANIZER" }));
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "fake@example.com" } });
    expect(user.role).toBe("PARTICIPANT");
  });

  it("register duplicado: 303 para /cadastro?erro=email_em_uso, sem cookie", async () => {
    await register(formRequest("/api/auth/register", { name: "Ana", email: "ana@example.com", password: "segredo123" }));
    const res = await register(formRequest("/api/auth/register", { name: "Outra", email: "ANA@example.com", password: "segredo123" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/cadastro?erro=email_em_uso&nome=Outra&email=ana%40example.com");
    expect(sessionCookie(res)).toBe("");
    expect(await prisma.user.count()).toBe(1);
  });

  it("register com senha curta: erro=senha_curta", async () => {
    const res = await register(formRequest("/api/auth/register", { name: "Bia", email: "bia@example.com", password: "1234567" }));
    expect(res.headers.get("location")).toMatch(/^\/cadastro\?erro=senha_curta/);
  });

  it("login do organizador: 303 para /organizador com cookie", async () => {
    await seedAccounts();
    const res = await login(formRequest("/api/auth/login", { email: "orga@catraca.dev", password: "Catraca@123", next: "/eventos/x" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/organizador");
    expect(sessionCookie(res)).toContain(`${SESSION_COOKIE}=`);
  });

  it("login do participante respeita next interno e descarta next externo", async () => {
    await seedAccounts();
    const ok = await login(formRequest("/api/auth/login", { email: "participante@catraca.dev", password: "Catraca@123", next: "/eventos/x" }));
    expect(ok.headers.get("location")).toBe("/eventos/x");
    const evil = await login(formRequest("/api/auth/login", { email: "participante@catraca.dev", password: "Catraca@123", next: "//evil.com" }));
    expect(evil.headers.get("location")).toBe("/");
  });

  it("login inválido: 303 para /entrar?erro=credenciais, sem cookie", async () => {
    await seedAccounts();
    const res = await login(formRequest("/api/auth/login", { email: "orga@catraca.dev", password: "errada" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/entrar?erro=credenciais&email=orga%40catraca.dev");
    expect(sessionCookie(res)).toBe("");
  });

  it("logout apaga a sessão no banco e expira o cookie", async () => {
    await seedAccounts();
    const orga = await prisma.user.findUniqueOrThrow({ where: { email: "orga@catraca.dev" } });
    const { token } = await createSession(orga.id);
    const res = await logout(formRequest("/api/auth/logout", {}, token));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/");
    expect(sessionCookie(res)).toMatch(/Max-Age=0/);
    expect(await prisma.session.count({ where: { userId: orga.id } })).toBe(0);
  });

  it("location sempre relativo, mesmo com req.url em 0.0.0.0", async () => {
    await seedAccounts();
    const orga = await prisma.user.findUniqueOrThrow({ where: { email: "orga@catraca.dev" } });
    const { token } = await createSession(orga.id);
    const responses = [
      await register(formRequest("/api/auth/register", { name: "Ana", email: "ana@example.com", password: "segredo123" })),
      await register(formRequest("/api/auth/register", { name: "Ana", email: "ana@example.com", password: "segredo123" })),
      await login(formRequest("/api/auth/login", { email: "orga@catraca.dev", password: "Catraca@123" })),
      await login(formRequest("/api/auth/login", { email: "participante@catraca.dev", password: "Catraca@123" })),
      await login(formRequest("/api/auth/login", { email: "orga@catraca.dev", password: "errada" })),
      await logout(formRequest("/api/auth/logout", {}, token)),
    ];
    const locations = responses.map((r) => r.headers.get("location") ?? "");
    expect(locations[2]).toBe("/organizador");
    for (const location of locations) {
      expect(location.startsWith("/")).toBe(true);
      expect(location).not.toContain("://");
      expect(location).not.toContain("0.0.0.0");
    }
  });
});

describe("authorizeRequest", () => {
  beforeEach(resetDb);

  const requestWith = (token?: string) =>
    new NextRequest(`${BASE}/api/qualquer`, { headers: token ? { cookie: `${SESSION_COOKIE}=${token}` } : {} });

  it("visitante → 303 para /entrar (com next)", async () => {
    const result = await authorizeRequest(requestWith(), "ORGANIZER", "/organizador");
    expect(result.response?.status).toBe(303);
    expect(result.response?.headers.get("location")).toBe("/entrar?next=%2Forganizador");
  });

  it("participante em rota de organizador → 403 com a mensagem", async () => {
    const p = await makeUser();
    const { token } = await createSession(p.id);
    const result = await authorizeRequest(requestWith(token), "ORGANIZER");
    expect(result.response?.status).toBe(403);
    expect(await result.response?.text()).toBe("Acesso restrito a organizadores");
  });

  it("organizador em rota de organizador → usuário", async () => {
    const o = await makeOrganizer();
    const { token } = await createSession(o.id);
    const result = await authorizeRequest(requestWith(token), "ORGANIZER");
    expect(result.user).toMatchObject({ id: o.id, role: "ORGANIZER" });
    expect(result.response).toBeUndefined();
  });
});
