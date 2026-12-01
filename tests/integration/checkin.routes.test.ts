import { beforeEach, describe, expect, it } from "vitest";
import { GET as checkinGet, POST as checkinPost } from "@/app/organizador/eventos/[id]/checkin/route";
import { prisma } from "@/server/db";
import { newId } from "@/server/ids";
import { makeEvent, makeOrganizer, makeTicket, makeUser, resetDb } from "../helpers/db";
import { BASE, formRequest, getRequest, sessionFor } from "../helpers/events";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const ticketRow = (id: string) => prisma.ticket.findUniqueOrThrow({ where: { id } });

/** Organizador A (dono de um evento publicado), organizador B e participante, com tokens. */
async function setup() {
  const orgA = await makeOrganizer();
  const orgB = await makeOrganizer();
  const participant = await makeUser();
  const event = await makeEvent({ ownerId: orgA.id, capacity: 20 });
  return {
    event,
    tokenA: await sessionFor(orgA),
    tokenB: await sessionFor(orgB),
    tokenP: await sessionFor(participant),
  };
}

const post = (id: string, code: string, token?: string) =>
  checkinPost(formRequest(`/organizador/eventos/${id}/checkin`, { code }, token), ctx(id));
const get = (id: string, token?: string) => checkinGet(getRequest(`/organizador/eventos/${id}/checkin`, token), ctx(id));

describe("rota de check-in (PRG)", () => {
  beforeEach(resetDb);

  it("dono: 303 com o resultado", async () => {
    const { event, tokenA } = await setup();
    const confirmed = await makeTicket(event.id, { status: "confirmed" });
    const pending = await makeTicket(event.id, { status: "pending" });
    const managePath = `/organizador/eventos/${event.id}`;
    const cases: [string, string][] = [
      [` ${confirmed.code.toLowerCase()} `, "liberada"],
      [confirmed.code, "utilizado"],
      [pending.code, "nao_confirmado"],
      ["ZZZZZZZZ", "invalido"],
      ["", "vazio"],
      ["   ", "vazio"],
    ];
    for (const [code, result] of cases) {
      const res = await post(event.id, code, tokenA);
      expect(res.status, code).toBe(303);
      expect(res.headers.get("location"), code).toBe(`${managePath}?checkin=${result}`);
    }
    expect((await ticketRow(confirmed.id)).checkedIn).toBe(true);
  });

  it("dono: corpo sem o campo code vira vazio", async () => {
    const { event, tokenA } = await setup();
    const res = await checkinPost(formRequest(`/organizador/eventos/${event.id}/checkin`, {}, tokenA), ctx(event.id));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`/organizador/eventos/${event.id}?checkin=vazio`);
  });

  it("evento cancelado: 303 evento_cancelado", async () => {
    const { event, tokenA } = await setup();
    const ticket = await makeTicket(event.id, { status: "confirmed" });
    await prisma.event.update({ where: { id: event.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    const res = await post(event.id, ticket.code, tokenA);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`/organizador/eventos/${event.id}?checkin=evento_cancelado`);
    expect((await ticketRow(ticket.id)).checkedIn).toBe(false);
  });

  it("outro organizador: 404 sem marcar (CA09)", async () => {
    const { event, tokenB } = await setup();
    const ticket = await makeTicket(event.id, { status: "confirmed" });
    const res = await post(event.id, ticket.code, tokenB);
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await res.text()).toBe("Evento não encontrado");
    expect(await ticketRow(ticket.id)).toEqual(ticket);
  });

  it("participante e visitante", async () => {
    const { event, tokenP } = await setup();
    const ticket = await makeTicket(event.id, { status: "confirmed" });

    const visitor = await post(event.id, ticket.code);
    expect(visitor.status).toBe(303);
    expect(visitor.headers.get("location")).toBe(`/entrar?next=%2Forganizador%2Feventos%2F${event.id}`);

    const participant = await post(event.id, ticket.code, tokenP);
    expect(participant.status).toBe(403);
    expect(await participant.text()).toBe("Acesso restrito a organizadores");

    expect(await ticketRow(ticket.id)).toEqual(ticket);
  });

  it("evento inexistente", async () => {
    const { tokenA } = await setup();
    const id = newId("evt");
    const res = await post(id, "ZZZZZZZZ", tokenA);
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("Evento não encontrado");
  });

  it("GET na rota", async () => {
    const { event, tokenA, tokenB, tokenP } = await setup();

    const owner = await get(event.id, tokenA);
    expect(owner.status).toBe(303);
    expect(owner.headers.get("location")).toBe(`/organizador/eventos/${event.id}`);

    const other = await get(event.id, tokenB);
    expect(other.status).toBe(404);
    expect(other.headers.get("location")).toBeNull();
    expect(await other.text()).toBe("Evento não encontrado");

    const participant = await get(event.id, tokenP);
    expect(participant.status).toBe(403);
    expect(await participant.text()).toBe("Acesso restrito a organizadores");

    const visitor = await get(event.id);
    expect(visitor.status).toBe(303);
    expect(visitor.headers.get("location")).toBe(`/entrar?next=%2Forganizador%2Feventos%2F${event.id}`);
  });

  it("location sempre relativo", async () => {
    expect(BASE).toBe("http://0.0.0.0:3000");
    const { event, tokenA, tokenB, tokenP } = await setup();
    const ticket = await makeTicket(event.id, { status: "confirmed" });
    const responses = [
      await post(event.id, ticket.code, tokenA),
      await post(event.id, ticket.code, tokenA),
      await post(event.id, "", tokenA),
      await post(event.id, ticket.code),
      await post(event.id, ticket.code, tokenB),
      await post(event.id, ticket.code, tokenP),
      await get(event.id, tokenA),
      await get(event.id),
    ];
    for (const res of responses) {
      const location = res.headers.get("location");
      if (location === null) continue;
      expect(location.startsWith("/")).toBe(true);
      expect(location).not.toContain("://");
      expect(location).not.toContain("0.0.0.0");
    }
    expect(responses.filter((r) => r.headers.get("location") !== null)).toHaveLength(6);
  });
});
