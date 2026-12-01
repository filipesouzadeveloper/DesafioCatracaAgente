import { beforeEach, describe, expect, it } from "vitest";
import { GET, POST } from "@/app/eventos/[id]/comprar/route";
import { prisma } from "@/server/db";
import { makeEvent, makeOrganizer, makeTicket, makeUser, resetDb } from "../helpers/db";
import { BASE, formRequest, getRequest, sessionFor } from "../helpers/events";

const VALID_CARD = "4000000000000001";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const buy = (id: string, fields: Record<string, string>, token?: string) =>
  POST(formRequest(`/eventos/${id}/comprar`, fields, token), ctx(id));
const ticketCount = () => prisma.ticket.count();

function expectRelative(location: string | null) {
  expect(location).not.toBeNull();
  expect(location).not.toContain("0.0.0.0");
  expect(location).not.toContain("http");
  expect(location!.startsWith("/")).toBe(true);
}

describe("POST /eventos/{id}/comprar", () => {
  beforeEach(resetDb);

  it("rota: visitante vai para o login (CA02)", async () => {
    const event = await makeEvent();
    for (const token of [undefined, "sessao-expirada-ou-forjada"]) {
      const res = await buy(event.id, { cardNumber: VALID_CARD }, token);
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toBe(`/entrar?next=%2Feventos%2F${event.id}`);
    }
    expect(await ticketCount()).toBe(0);
  });

  it("rota: sessão expirada é tratada como visitante", async () => {
    const event = await makeEvent();
    const user = await makeUser();
    const token = await sessionFor(user);
    await prisma.session.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await buy(event.id, { cardNumber: VALID_CARD }, token);
    expect(res.headers.get("location")).toBe(`/entrar?next=%2Feventos%2F${event.id}`);
    expect(await ticketCount()).toBe(0);
  });

  it("rota: organizador não compra", async () => {
    const organizer = await makeOrganizer();
    const event = await makeEvent({ ownerId: organizer.id });
    const res = await buy(event.id, { cardNumber: VALID_CARD }, await sessionFor(organizer));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`/eventos/${event.id}?erro=apenas_participantes`);
    expect(await ticketCount()).toBe(0);
  });

  it("rota: compra aceita (CA03), com campos forjados ignorados", async () => {
    const event = await makeEvent({ priceCents: 10_000 });
    const user = await makeUser({ email: "ana.rota@teste.dev" });
    const other = await makeUser();
    const res = await buy(
      event.id,
      { cardNumber: ` ${VALID_CARD} `, buyerEmail: "forjado@teste.dev", channel: "partner", userId: other.id },
      await sessionFor(user),
    );
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/meus-ingressos?ok=compra");

    const tickets = await prisma.ticket.findMany();
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({
      eventId: event.id,
      status: "pending",
      channel: "web",
      userId: user.id,
      buyerEmail: "ana.rota@teste.dev",
      pricePaidCents: 10_000,
    });
  });

  it("rota: cartão com espaços nas pontas é aceito (premissa 8)", async () => {
    const event = await makeEvent({ capacity: 5 });
    const token = await sessionFor(await makeUser());
    for (const cardNumber of [` ${VALID_CARD} `, `   ${VALID_CARD}`, `${VALID_CARD}  `]) {
      const res = await buy(event.id, { cardNumber }, token);
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toBe("/meus-ingressos?ok=compra");
    }
    expect(await prisma.ticket.count({ where: { eventId: event.id, channel: "web" } })).toBe(3);

    for (const cardNumber of ["4000 0000 0000 0001", " 4000-0000-0000-0001 "]) {
      const res = await buy(event.id, { cardNumber }, token);
      expect(res.headers.get("location")).toBe(`/eventos/${event.id}?erro=invalid_card`);
    }
    expect(await ticketCount()).toBe(3);
  });

  it("rota: Location relativo com req.url em 0.0.0.0", async () => {
    expect(BASE).toContain("0.0.0.0");
    const event = await makeEvent({ capacity: 1 });
    const participant = await makeUser();
    const organizer = await makeOrganizer();
    const responses = [
      await buy(event.id, { cardNumber: VALID_CARD }),
      await buy(event.id, { cardNumber: VALID_CARD }, await sessionFor(organizer)),
      await buy(event.id, { cardNumber: "123" }, await sessionFor(participant)),
      await buy(event.id, { cardNumber: VALID_CARD }, await sessionFor(participant)),
      await buy(event.id, { cardNumber: VALID_CARD }, await sessionFor(participant)),
      await GET(getRequest(`/eventos/${event.id}/comprar`), ctx(event.id)),
    ];
    for (const res of responses) {
      expect(res.status).toBe(303);
      expectRelative(res.headers.get("location"));
    }
  });

  it("rota: cartão inválido (CA06)", async () => {
    const event = await makeEvent();
    const token = await sessionFor(await makeUser());
    const cards = ["400000000000001", "40000000000000011", "400000000000000A", "4000-0000-0000-0001", "", "4000 0000 0000 0001"];
    for (const cardNumber of cards) {
      const res = await buy(event.id, { cardNumber }, token);
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toBe(`/eventos/${event.id}?erro=invalid_card`);
    }
    const missing = await buy(event.id, {}, token);
    expect(missing.headers.get("location")).toBe(`/eventos/${event.id}?erro=invalid_card`);
    expect(await ticketCount()).toBe(0);
  });

  it("rota: esgotado (CA05)", async () => {
    const event = await makeEvent({ capacity: 1 });
    await makeTicket(event.id, { status: "pending" });
    const res = await buy(event.id, { cardNumber: VALID_CARD }, await sessionFor(await makeUser()));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`/eventos/${event.id}?erro=sold_out`);
    expect(await ticketCount()).toBe(1);
  });

  it("rota: evento indisponível (rascunho, cancelado, inexistente)", async () => {
    const draft = await makeEvent({ status: "DRAFT" });
    const cancelled = await makeEvent({ status: "CANCELLED" });
    const token = await sessionFor(await makeUser());
    for (const id of [draft.id, cancelled.id, "evt_naoexiste0000"]) {
      const res = await buy(id, { cardNumber: VALID_CARD }, token);
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toBe(`/eventos/${id}?erro=event_not_available`);
    }
    expect(await ticketCount()).toBe(0);
  });

  it("rota: falha inesperada do domínio vira falha_compra", async () => {
    const event = await makeEvent();
    const user = await makeUser({ email: "" });
    const res = await buy(event.id, { cardNumber: VALID_CARD }, await sessionFor(user));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`/eventos/${event.id}?erro=falha_compra`);
    expect(await ticketCount()).toBe(0);
  });

  it("rota: id com caracteres especiais é codificado no Location", async () => {
    const id = "evt/../x?y";
    const res = await buy(id, { cardNumber: VALID_CARD });
    expect(res.headers.get("location")).toBe(`/entrar?next=%2Feventos%2Fevt%252F..%252Fx%253Fy`);
  });
});

describe("GET /eventos/{id}/comprar", () => {
  beforeEach(resetDb);

  it("rota: GET volta ao evento", async () => {
    const event = await makeEvent();
    const res = await GET(getRequest(`/eventos/${event.id}/comprar`), ctx(event.id));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`/eventos/${event.id}`);
  });
});
