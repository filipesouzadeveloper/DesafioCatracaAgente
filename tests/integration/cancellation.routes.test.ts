import { beforeEach, describe, expect, it } from "vitest";
import { GET as cancelGet, POST as cancelPost } from "@/app/organizador/eventos/[id]/cancelar/route";
import { prisma } from "@/server/db";
import { newId } from "@/server/ids";
import { makeEvent, makeOrganizer, makeTicket, makeUser, resetDb } from "../helpers/db";
import { BASE, formRequest, getRequest, sessionFor } from "../helpers/events";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const eventRow = (id: string) => prisma.event.findUniqueOrThrow({ where: { id } });
const ticketRows = (eventId: string) => prisma.ticket.findMany({ where: { eventId }, orderBy: { id: "asc" } });
const managePath = (id: string) => `/organizador/eventos/${id}`;
const loginPath = (id: string) => `/entrar?next=${encodeURIComponent(managePath(id))}`;

const cancel = (id: string, token?: string) => cancelPost(formRequest(`${managePath(id)}/cancelar`, {}, token), ctx(id));
const cancelViaGet = (id: string, token?: string) => cancelGet(getRequest(`${managePath(id)}/cancelar`, token), ctx(id));

/** Organizador A (com evento publicado e ingressos), organizador B e participante, com sessões. */
async function setup(status: "PUBLISHED" | "DRAFT" = "PUBLISHED") {
  const orgA = await makeOrganizer();
  const orgB = await makeOrganizer();
  const participant = await makeUser();
  const event = await makeEvent({ ownerId: orgA.id, status });
  await makeTicket(event.id, { status: "confirmed" });
  await makeTicket(event.id, { status: "pending" });
  return {
    event,
    tokenA: await sessionFor(orgA),
    tokenB: await sessionFor(orgB),
    tokenP: await sessionFor(participant),
  };
}

describe("rota de cancelamento (F07)", () => {
  beforeEach(resetDb);

  it("dono: 303 ok", async () => {
    const { event, tokenA } = await setup();
    const res = await cancel(event.id, tokenA);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`${managePath(event.id)}?cancelamento=ok`);
    expect((await eventRow(event.id)).status).toBe("CANCELLED");
    expect((await ticketRows(event.id)).map((t) => t.status).sort()).toEqual(["cancelled", "refunded"]);
  });

  it("rascunho: 303 rascunho", async () => {
    const { event, tokenA } = await setup("DRAFT");
    const res = await cancel(event.id, tokenA);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`${managePath(event.id)}?cancelamento=rascunho`);
    expect((await eventRow(event.id)).status).toBe("DRAFT");
  });

  it("já cancelado: 303 ja_cancelado", async () => {
    const { event, tokenA } = await setup();
    await cancel(event.id, tokenA);
    const before = await eventRow(event.id);
    const res = await cancel(event.id, tokenA);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`${managePath(event.id)}?cancelamento=ja_cancelado`);
    expect(await eventRow(event.id)).toEqual(before);
  });

  it("outro organizador: 404 (CA06)", async () => {
    const { event, tokenB } = await setup();
    const tickets = await ticketRows(event.id);
    const res = await cancel(event.id, tokenB);
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await res.text()).toBe("Evento não encontrado");
    expect((await eventRow(event.id)).status).toBe("PUBLISHED");
    expect(await ticketRows(event.id)).toEqual(tickets);
  });

  it("participante e visitante", async () => {
    const { event, tokenP } = await setup();
    const before = await eventRow(event.id);
    const tickets = await ticketRows(event.id);

    const asParticipant = await cancel(event.id, tokenP);
    expect(asParticipant.status).toBe(403);
    expect(await asParticipant.text()).toBe("Acesso restrito a organizadores");

    const asVisitor = await cancel(event.id);
    expect(asVisitor.status).toBe(303);
    expect(asVisitor.headers.get("location")).toBe(loginPath(event.id));

    expect(await eventRow(event.id)).toEqual(before);
    expect(await ticketRows(event.id)).toEqual(tickets);
  });

  it("evento inexistente", async () => {
    const { tokenA } = await setup();
    const res = await cancel(newId("evt"), tokenA);
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("Evento não encontrado");
  });

  it("GET na rota", async () => {
    const { event, tokenA, tokenB, tokenP } = await setup();
    const owner = await cancelViaGet(event.id, tokenA);
    expect(owner.status).toBe(303);
    expect(owner.headers.get("location")).toBe(managePath(event.id));

    const other = await cancelViaGet(event.id, tokenB);
    expect(other.status).toBe(404);
    expect(await other.text()).toBe("Evento não encontrado");

    expect((await cancelViaGet(event.id, tokenP)).status).toBe(403);

    const visitor = await cancelViaGet(event.id);
    expect(visitor.status).toBe(303);
    expect(visitor.headers.get("location")).toBe(loginPath(event.id));

    // GET nunca cancela.
    expect((await eventRow(event.id)).status).toBe("PUBLISHED");
  });

  it("location sempre relativo", async () => {
    expect(BASE).toBe("http://0.0.0.0:3000");
    const { event, tokenA } = await setup();
    const draft = await makeEvent({ ownerId: (await eventRow(event.id)).ownerId, status: "DRAFT" });
    const responses = [
      await cancel(event.id),
      await cancelViaGet(event.id),
      await cancelViaGet(event.id, tokenA),
      await cancel(draft.id, tokenA),
      await cancel(event.id, tokenA),
      await cancel(event.id, tokenA),
    ];
    for (const res of responses) {
      expect(res.status).toBe(303);
      const location = res.headers.get("location") ?? "";
      expect(location.startsWith("/")).toBe(true);
      expect(location).not.toContain("://");
      expect(location).not.toContain("0.0.0.0");
    }
  });
});
