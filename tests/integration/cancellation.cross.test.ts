import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { CancelamentoSection } from "@/app/organizador/eventos/[id]/_secoes/CancelamentoSection";
import { POST as editPost } from "@/app/organizador/eventos/[id]/editar/route";
import { POST as publishPost } from "@/app/organizador/eventos/[id]/publicar/route";
import { GET as listPartnerEvents } from "@/app/api/partner/events/route";
import { POST as partnerPurchase } from "@/app/api/partner/events/[eventId]/purchases/route";
import { GET as partnerTicket } from "@/app/api/partner/tickets/[ticketId]/route";
import type { Event } from "@prisma/client";
import { cancelEvent } from "@/server/cancellation";
import { checkInTicket } from "@/server/checkin";
import { getEventDashboard } from "@/server/dashboard";
import { prisma } from "@/server/db";
import { applyDueGatewayResponses } from "@/server/gateway/worker";
import { EventNotAvailableError, purchaseTicket, type PurchaseInput } from "@/server/purchase";
import { getStorefrontEvent, listStorefrontEvents } from "@/server/storefront/catalog";
import { listMyTickets } from "@/server/storefront/my-tickets";
import { makeEvent, makeOrganizer, makeUser, resetDb } from "../helpers/db";
import { DAY_MS, formRequest, localInput, sessionFor } from "../helpers/events";
import { params, partnerGet, partnerPost, readJson } from "../helpers/partner";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const statusOf = async (id: string) => (await prisma.ticket.findUniqueOrThrow({ where: { id } })).status;
const future = () => new Date(Date.now() + 60 * 60 * 1000);

function buy(eventId: string, cardNumber: string, overrides: Partial<PurchaseInput> = {}) {
  return purchaseTicket({ eventId, buyerEmail: "cross.f07@teste.dev", cardNumber, channel: "partner", ...overrides });
}

/** Ingresso confirmado de verdade: compra aprovada + worker com um instante depois da resposta. */
async function confirmedTicket(eventId: string, overrides: Partial<PurchaseInput> = {}) {
  const ticket = await buy(eventId, "4000000000000001", overrides);
  await applyDueGatewayResponses(prisma, future());
  expect(await statusOf(ticket.id)).toBe("confirmed");
  return ticket;
}

async function apiTicket(ticketId: string) {
  return readJson(await partnerTicket(partnerGet(`/api/partner/tickets/${ticketId}`), params({ ticketId })));
}

describe("cancelamento e as outras features (F07, CF-14 a CF-18)", () => {
  beforeEach(resetDb);

  it("F02 recusa edição e publicação depois (CF-14, CA02)", async () => {
    const org = await makeOrganizer();
    const event = await makeEvent({ ownerId: org.id, capacity: 4, name: "Show Antes" });
    const token = await sessionFor(org);
    await cancelEvent(org.id, event.id);
    const before = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });

    const fields = { name: "Nome Novo", startsAt: localInput(40 * DAY_MS), venue: "Outro Bar", capacity: "50", price: "200,00" };
    const edit = await editPost(formRequest(`/organizador/eventos/${event.id}/editar`, fields, token), ctx(event.id));
    const publish = await publishPost(formRequest(`/organizador/eventos/${event.id}/publicar`, {}, token), ctx(event.id));
    for (const res of [edit, publish]) {
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toMatch(new RegExp(`^/organizador/eventos/${event.id}\\?erro=cancelado`));
    }
    expect(await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).toEqual(before);
  });

  it("compra e worker do F03 (CF-15)", async () => {
    const event = await makeEvent({ capacity: 5 });
    const confirmed = await confirmedTicket(event.id);
    const pending = await buy(event.id, "4000000000000003");
    expect(await statusOf(pending.id)).toBe("pending");

    expect(await cancelEvent(event.ownerId, event.id)).toEqual({ refunded: 1, cancelled: 1 });
    await expect(buy(event.id, "4000000000000001")).rejects.toBeInstanceOf(EventNotAvailableError);
    expect(await applyDueGatewayResponses(prisma, future())).toEqual({ confirmed: 0, declined: 0 });
    expect(await statusOf(pending.id)).toBe("cancelled");
    expect(await statusOf(confirmed.id)).toBe("refunded");
    expect(await prisma.ticket.count({ where: { eventId: event.id } })).toBe(2);
  });

  it("vitrine e Meus ingressos (CF-16)", async () => {
    const participant = await makeUser();
    const event = await makeEvent({ capacity: 5 });
    const ticket = await confirmedTicket(event.id, { channel: "web", userId: participant.id, buyerEmail: participant.email });
    expect((await listStorefrontEvents(prisma)).map((e) => e.id)).toContain(event.id);

    await cancelEvent(event.ownerId, event.id);
    expect((await listStorefrontEvents(prisma)).map((e) => e.id)).not.toContain(event.id);
    expect(await getStorefrontEvent(prisma, event.id)).toBeNull();
    const rows = await listMyTickets(prisma, participant.id);
    expect(rows).toEqual([expect.objectContaining({ id: ticket.id, status: "refunded", statusLabel: "estornado" })]);
  });

  it("API de parceiros (CF-17)", async () => {
    const event = await makeEvent({ capacity: 5 });
    const confirmed = await confirmedTicket(event.id);
    const pending = await buy(event.id, "4000000000000003");
    const listed = async () =>
      ((await readJson(await listPartnerEvents(partnerGet("/api/partner/events"), {}))).body as { id: string }[]).map((e) => e.id);
    expect(await listed()).toContain(event.id);

    await cancelEvent(event.ownerId, event.id);
    expect(await listed()).not.toContain(event.id);

    const purchase = await readJson(
      await partnerPurchase(
        partnerPost(`/api/partner/events/${event.id}/purchases`, { buyerEmail: "api@teste.dev", cardNumber: "4000000000000001" }),
        params({ eventId: event.id }),
      ),
    );
    expect(purchase.status).toBe(404);
    expect(purchase.body).toEqual({ error: "event_not_available" });

    expect(await apiTicket(confirmed.id)).toMatchObject({ status: 200, body: { status: "refunded" } });
    expect(await apiTicket(pending.id)).toMatchObject({ status: 200, body: { status: "cancelled" } });
  });

  it("check-in e painel (CF-18)", async () => {
    const event = await makeEvent({ capacity: 5 });
    const ticket = await confirmedTicket(event.id);

    await cancelEvent(event.ownerId, event.id);
    expect(await checkInTicket({ ownerId: event.ownerId, eventId: event.id, code: ticket.code })).toBe("evento_cancelado");
    expect(await getEventDashboard(event.id)).toEqual({
      confirmed: 0,
      pending: 0,
      checkedIn: 0,
      available: 0,
      revenueCents: 0,
      refunded: 1,
    });
  });

  it("check-in aparece na API (nota do project-state)", async () => {
    const event = await makeEvent({ capacity: 5 });
    const ticket = await confirmedTicket(event.id);
    expect((await apiTicket(ticket.id)).body).toMatchObject({ status: "confirmed", checkedIn: false });

    expect(await checkInTicket({ ownerId: event.ownerId, eventId: event.id, code: ticket.code })).toBe("liberada");
    expect((await apiTicket(ticket.id)).body).toMatchObject({ status: "confirmed", checkedIn: true });

    await cancelEvent(event.ownerId, event.id);
    expect((await apiTicket(ticket.id)).body).toMatchObject({ status: "refunded", checkedIn: true });
  });
});

describe("seção de cancelamento na página de gestão (F07)", () => {
  beforeEach(resetDb);

  // O Vitest compila JSX no modo clássico (React.createElement); o Next usa o automático.
  (globalThis as { React?: typeof React }).React = React;
  const render = (event: Event, searchParams: Record<string, string | string[] | undefined> = {}) =>
    renderToStaticMarkup(React.createElement(CancelamentoSection, { event, searchParams }));

  it("publicado: botão GET para a confirmação, sem POST", async () => {
    const event = await makeEvent();
    const html = render(event);
    expect(html).toContain('<section id="cancelamento"><h2>Cancelamento</h2>');
    expect(html).toContain(`<form action="/organizador/eventos/${event.id}" method="get">`);
    expect(html).toContain('<input type="hidden" name="cancelar" value="confirmar"/>');
    expect(html).toContain('<button type="submit">Cancelar evento</button>');
    expect(html).not.toContain("data-cancelamento-confirmacao");
    expect(html).not.toContain(`action="/organizador/eventos/${event.id}/cancelar"`);
  });

  it("publicado com ?cancelar=confirmar: confirmação e POST", async () => {
    const event = await makeEvent();
    const html = render(event, { cancelar: "confirmar" });
    expect(html).toContain('<p role="alert" data-cancelamento-confirmacao="">Esta ação é irreversível. Confirmar cancelamento?</p>');
    expect(html).toContain(`<form action="/organizador/eventos/${event.id}/cancelar" method="post">`);
    expect(html).toContain('<button type="submit">Confirmar cancelamento</button>');
    expect(html).toContain(`<a href="/organizador/eventos/${event.id}">Voltar</a>`);
    expect(html).not.toContain("Cancelar evento</button>");
  });

  it("rascunho e cancelado: texto, sem formulário; faixas de resultado", async () => {
    const draft = await makeEvent({ status: "DRAFT" });
    const draftHtml = render(draft, { cancelar: "confirmar", cancelamento: "rascunho" });
    expect(draftHtml).toContain(
      '<p role="alert" data-cancelamento-resultado="rascunho">Apenas eventos publicados podem ser cancelados</p><p>O cancelamento fica disponível depois que o evento for publicado.</p>',
    );
    expect(draftHtml).not.toContain("<form");

    const cancelled = await makeEvent({ status: "CANCELLED", cancelledAt: new Date() });
    const okHtml = render(cancelled, { cancelamento: "ok", cancelar: "confirmar" });
    expect(okHtml).toContain(
      '<p role="status" data-cancelamento-resultado="ok">Evento cancelado. Ingressos confirmados foram estornados e pendentes foram cancelados.</p><p>Este evento foi cancelado.</p>',
    );
    expect(okHtml).not.toContain("<form");
    expect(okHtml).not.toContain("data-cancelamento-confirmacao");
    expect(render(cancelled, { cancelamento: "ja_cancelado" })).toContain(
      '<p role="alert" data-cancelamento-resultado="ja_cancelado">Este evento já foi cancelado</p>',
    );
    expect(render(cancelled, { cancelamento: "desconhecido" })).not.toContain("data-cancelamento-resultado");
  });
});
