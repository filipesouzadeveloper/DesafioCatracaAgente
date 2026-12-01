import { beforeEach, describe, expect, it } from "vitest";
import { GET as editGet, POST as editPost } from "@/app/organizador/eventos/[id]/editar/route";
import { GET as publishGet, POST as publishPost } from "@/app/organizador/eventos/[id]/publicar/route";
import { GET as createGet, POST as createPost } from "@/app/organizador/eventos/route";
import { prisma } from "@/server/db";
import { authorizeOwnedEventRequest } from "@/server/events/guards";
import { newId } from "@/server/ids";
import { makeEvent, makeOrganizer, makeTicket, makeUser, resetDb } from "../helpers/db";
import { DAY_MS, formRequest, getRequest, localInput, sessionFor, validEventFields } from "../helpers/events";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const row = (id: string) => prisma.event.findUniqueOrThrow({ where: { id } });
const enc = encodeURIComponent;

/** Organizador A (com evento), organizador B e participante, com tokens de sessão. */
async function setup(eventOverrides: Parameters<typeof makeEvent>[0] = {}) {
  const orgA = await makeOrganizer();
  const orgB = await makeOrganizer();
  const participant = await makeUser();
  const event = await makeEvent({ ownerId: orgA.id, status: "DRAFT", capacity: 2, ...eventOverrides });
  return {
    event,
    tokenA: await sessionFor(orgA),
    tokenB: await sessionFor(orgB),
    tokenP: await sessionFor(participant),
  };
}

const edit = (id: string, fields: Record<string, string>, token?: string) =>
  editPost(formRequest(`/organizador/eventos/${id}/editar`, fields, token), ctx(id));
const publish = (id: string, token?: string) =>
  publishPost(formRequest(`/organizador/eventos/${id}/publicar`, {}, token), ctx(id));

describe("rotas de eventos do organizador", () => {
  beforeEach(resetDb);

  it("criar: 303 para a gestão com ok=criado", async () => {
    const org = await makeOrganizer();
    const res = await createPost(formRequest("/organizador/eventos", validEventFields(), await sessionFor(org)));
    expect(res.status).toBe(303);
    const location = res.headers.get("location") ?? "";
    expect(location).toMatch(/^\/organizador\/eventos\/evt_[a-z2-7]{12}\?ok=criado$/);
    const id = location.split("/").pop()!.split("?")[0];
    expect(await row(id)).toMatchObject({ status: "DRAFT", ownerId: org.id, priceCents: 10000, capacity: 2 });
  });

  it("criar: erro volta ao formulário com os valores", async () => {
    const org = await makeOrganizer();
    const fields = validEventFields({ name: "Show do Contrato", venue: "Bar do Avaliador", price: "150.00" });
    const res = await createPost(formRequest("/organizador/eventos", fields, await sessionFor(org)));
    expect(res.status).toBe(303);
    const location = res.headers.get("location") ?? "";
    expect(location.startsWith("/organizador/eventos/novo?erro=preco&")).toBe(true);
    const query = new URLSearchParams(location.split("?")[1]);
    expect(Object.fromEntries(query)).toEqual({ erro: "preco", ...fields });
    expect(await prisma.event.count()).toBe(0);
  });

  it("criar: eco truncado a 200 caracteres", async () => {
    const org = await makeOrganizer();
    const res = await createPost(
      formRequest("/organizador/eventos", validEventFields({ name: "x".repeat(500) }), await sessionFor(org)),
    );
    const query = new URLSearchParams((res.headers.get("location") ?? "").split("?")[1]);
    expect(query.get("erro")).toBe("nome");
    expect(query.get("name")).toBe("x".repeat(200));
  });

  it("criar: visitante e participante", async () => {
    const participant = await makeUser();
    const visitor = await createPost(formRequest("/organizador/eventos", validEventFields()));
    expect(visitor.status).toBe(303);
    expect(visitor.headers.get("location")).toBe("/entrar?next=%2Forganizador%2Feventos%2Fnovo");

    const denied = await createPost(formRequest("/organizador/eventos", validEventFields(), await sessionFor(participant)));
    expect(denied.status).toBe(403);
    expect(await denied.text()).toBe("Acesso restrito a organizadores");
    expect(await prisma.event.count()).toBe(0);
  });

  it("editar: sucesso", async () => {
    const { event, tokenA } = await setup();
    const res = await edit(event.id, validEventFields({ name: "Editado", capacity: "4", price: "150,00" }), tokenA);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`/organizador/eventos/${event.id}?ok=atualizado`);
    expect(await row(event.id)).toMatchObject({ name: "Editado", capacity: 4, priceCents: 15000 });
  });

  it("editar: lotação abaixo das ocupadas", async () => {
    const { event, tokenA } = await setup();
    await makeTicket(event.id, { status: "pending" });
    await makeTicket(event.id, { status: "confirmed" });
    const fields = validEventFields({ capacity: "1" });
    const res = await edit(event.id, fields, tokenA);
    expect(res.status).toBe(303);
    const location = res.headers.get("location") ?? "";
    expect(location.startsWith(`/organizador/eventos/${event.id}?erro=lotacao_ocupadas&ocupadas=2&`)).toBe(true);
    expect(new URLSearchParams(location.split("?")[1]).get("capacity")).toBe("1");
    expect((await row(event.id)).capacity).toBe(2);
  });

  it("editar: campo inválido volta com o código e os valores", async () => {
    const { event, tokenA } = await setup();
    const yesterday = localInput(-DAY_MS);
    const res = await edit(event.id, validEventFields({ startsAt: yesterday }), tokenA);
    const location = res.headers.get("location") ?? "";
    expect(location.startsWith(`/organizador/eventos/${event.id}?erro=data_passada&`)).toBe(true);
    expect(new URLSearchParams(location.split("?")[1]).get("startsAt")).toBe(yesterday);
    expect((await row(event.id)).startsAt).toEqual(event.startsAt);
  });

  it("editar: forjada por outro organizador", async () => {
    const { event, tokenB } = await setup();
    const before = await row(event.id);
    const res = await edit(event.id, validEventFields({ name: "Hackeado", capacity: "999" }), tokenB);
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
    expect(await res.text()).toBe("Evento não encontrado");
    expect(await row(event.id)).toEqual(before);

    const missing = await edit(newId("evt"), validEventFields(), tokenB);
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe("Evento não encontrado");
  });

  it("editar e publicar: evento cancelado", async () => {
    const { event, tokenA } = await setup({ status: "CANCELLED", cancelledAt: new Date() });
    const before = await row(event.id);
    const expected = `/organizador/eventos/${event.id}?erro=cancelado`;

    const valid = await edit(event.id, validEventFields({ capacity: "10" }), tokenA);
    expect([valid.status, valid.headers.get("location")]).toEqual([303, expected]);
    const invalid = await edit(
      event.id,
      { name: "", startsAt: localInput(-DAY_MS), venue: "", capacity: "0", price: "abc" },
      tokenA,
    );
    expect([invalid.status, invalid.headers.get("location")]).toEqual([303, expected]);
    const published = await publish(event.id, tokenA);
    expect([published.status, published.headers.get("location")]).toEqual([303, expected]);

    expect(await row(event.id)).toEqual(before);
  });

  it("publicar: sucesso, repetição e outro dono", async () => {
    const { event, tokenA, tokenB } = await setup();

    const ofB = await publish(event.id, tokenB);
    expect(ofB.status).toBe(404);
    expect(await ofB.text()).toBe("Evento não encontrado");
    expect((await row(event.id)).status).toBe("DRAFT");

    const first = await publish(event.id, tokenA);
    expect([first.status, first.headers.get("location")]).toEqual([303, `/organizador/eventos/${event.id}?ok=publicado`]);
    const afterFirst = await row(event.id);
    expect(afterFirst.status).toBe("PUBLISHED");
    expect(afterFirst.publishedAt).toBeInstanceOf(Date);

    const again = await publish(event.id, tokenA);
    expect([again.status, again.headers.get("location")]).toEqual([303, `/organizador/eventos/${event.id}?erro=ja_publicado`]);
    expect((await row(event.id)).publishedAt).toEqual(afterFirst.publishedAt);
  });

  it("publicar e editar: participante e visitante", async () => {
    const { event, tokenP } = await setup();
    const before = await row(event.id);
    for (const res of [await publish(event.id, tokenP), await edit(event.id, validEventFields(), tokenP)]) {
      expect(res.status).toBe(403);
      expect(await res.text()).toBe("Acesso restrito a organizadores");
    }
    const loginPath = `/entrar?next=${enc(`/organizador/eventos/${event.id}`)}`;
    for (const res of [await publish(event.id), await edit(event.id, validEventFields())]) {
      expect([res.status, res.headers.get("location")]).toEqual([303, loginPath]);
    }
    expect(await row(event.id)).toEqual(before);
  });

  it("GET nas rotas", async () => {
    const { event, tokenA, tokenB, tokenP } = await setup();
    const managePath = `/organizador/eventos/${event.id}`;
    const loginPath = `/entrar?next=${enc(managePath)}`;

    // criação
    const createOwner = await createGet(getRequest("/organizador/eventos", tokenA));
    expect([createOwner.status, createOwner.headers.get("location")]).toEqual([303, "/organizador"]);
    expect((await createGet(getRequest("/organizador/eventos", tokenP))).status).toBe(403);
    const createVisitor = await createGet(getRequest("/organizador/eventos"));
    expect([createVisitor.status, createVisitor.headers.get("location")]).toEqual([
      303,
      "/entrar?next=%2Forganizador%2Feventos%2Fnovo",
    ]);

    // edição e publicação
    for (const [handler, suffix] of [
      [editGet, "editar"],
      [publishGet, "publicar"],
    ] as const) {
      const path = `${managePath}/${suffix}`;
      const owner = await handler(getRequest(path, tokenA), ctx(event.id));
      expect([owner.status, owner.headers.get("location")]).toEqual([303, managePath]);

      const other = await handler(getRequest(path, tokenB), ctx(event.id));
      expect(other.status).toBe(404);
      expect(await other.text()).toBe("Evento não encontrado");

      const participant = await handler(getRequest(path, tokenP), ctx(event.id));
      expect(participant.status).toBe(403);
      expect(await participant.text()).toBe("Acesso restrito a organizadores");

      const visitor = await handler(getRequest(path), ctx(event.id));
      expect([visitor.status, visitor.headers.get("location")]).toEqual([303, loginPath]);
    }
    expect((await row(event.id)).status).toBe("DRAFT");
  });

  it("authorizeOwnedEventRequest: dono, outro organizador, participante e visitante", async () => {
    const { event, tokenA, tokenB, tokenP } = await setup();
    const path = `/organizador/eventos/${event.id}/qualquer`;

    const owner = await authorizeOwnedEventRequest(getRequest(path, tokenA), event.id);
    expect(owner.response).toBeUndefined();
    expect(owner.event?.id).toBe(event.id);

    const other = await authorizeOwnedEventRequest(getRequest(path, tokenB), event.id);
    expect(other.response?.status).toBe(404);
    expect(other.response?.headers.get("content-type")).toBe("text/plain; charset=utf-8");

    expect((await authorizeOwnedEventRequest(getRequest(path, tokenP), event.id)).response?.status).toBe(403);
    const visitor = await authorizeOwnedEventRequest(getRequest(path), event.id);
    expect(visitor.response?.headers.get("location")).toBe(`/entrar?next=${enc(`/organizador/eventos/${event.id}`)}`);
  });

  it("location sempre relativo", async () => {
    const { event, tokenA } = await setup();
    const cancelled = await makeEvent({ ownerId: event.ownerId, status: "CANCELLED", cancelledAt: new Date() });
    const responses = [
      await createPost(formRequest("/organizador/eventos", validEventFields(), tokenA)),
      await createPost(formRequest("/organizador/eventos", validEventFields({ price: "150.00" }), tokenA)),
      await edit(event.id, validEventFields({ capacity: "3" }), tokenA),
      await edit(event.id, validEventFields({ capacity: "0" }), tokenA),
      await edit(cancelled.id, validEventFields(), tokenA),
      await publish(event.id, tokenA),
      await publish(event.id),
      await createPost(formRequest("/organizador/eventos", validEventFields())),
    ];
    for (const res of responses) {
      const location = res.headers.get("location") ?? "";
      expect(res.status).toBe(303);
      expect(location.startsWith("/")).toBe(true);
      expect(location).not.toContain("://");
      expect(location).not.toContain("0.0.0.0");
    }
  });
});
