import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { runPurchaseCli } from "@/server/purchase/cli";
import { makeEvent, makeUser, resetDb } from "../helpers/db";

async function run(...argv: string[]) {
  const result = await runPurchaseCli(argv);
  expect(result.stdout).not.toContain("\n");
  return { ...result, json: JSON.parse(result.stdout) as Record<string, unknown> & { ok: boolean } };
}

describe("utilitário de compra (scripts/compra.ts)", () => {
  beforeEach(resetDb);

  it("cli: comprar, ingresso, vagas", async () => {
    const event = await makeEvent({ capacity: 2, priceCents: 10_000 });
    const user = await makeUser();

    const bought = await run(
      "comprar", "--evento", event.id, "--email", "Ana@Exemplo.com", "--cartao", "4000000000000003",
      "--canal", "web", "--participante", user.id,
    );
    expect(bought.exitCode).toBe(0);
    expect(bought.json.ok).toBe(true);
    expect(typeof bought.json.elapsedMs).toBe("number");
    const ticket = bought.json.ticket as Record<string, unknown>;
    expect(ticket).toMatchObject({
      status: "pending",
      eventId: event.id,
      pricePaidCents: 10_000,
      channel: "web",
      buyerEmail: "ana@exemplo.com",
      userId: user.id,
    });
    expect(ticket.id).toMatch(/^tkt_[a-z2-7]{12}$/);
    expect(ticket.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
    expect(typeof ticket.createdAt).toBe("string");

    // Canal padrão: partner.
    const partner = await run("comprar", "--evento", event.id, "--email", "b@exemplo.com", "--cartao", "4000000000000001");
    expect((partner.json.ticket as Record<string, unknown>).channel).toBe("partner");

    const shown = await run("ingresso", "--id", String(ticket.id));
    expect(shown.exitCode).toBe(0);
    expect(shown.json.ticket).toMatchObject({
      id: ticket.id,
      code: ticket.code,
      status: "pending",
      checkedIn: false,
      channel: "web",
      userId: user.id,
      gatewayOutcome: "approved",
    });
    const shownTicket = shown.json.ticket as Record<string, unknown>;
    expect(typeof shownTicket.gatewayRespondAt).toBe("string");
    expect(typeof shownTicket.updatedAt).toBe("string");

    const seats = await run("vagas", "--evento", event.id);
    expect(seats.exitCode).toBe(0);
    expect(seats.stdout).toBe(JSON.stringify({ ok: true, eventId: event.id, capacity: 2, occupied: 2, available: 0 }));
  });

  it("cli: erros de domínio", async () => {
    const full = await makeEvent({ capacity: 1 });
    await run("comprar", "--evento", full.id, "--email", "a@exemplo.com", "--cartao", "4000000000000003");

    const soldOut = await run("comprar", "--evento", full.id, "--email", "b@exemplo.com", "--cartao", "4000000000000001");
    expect(soldOut).toMatchObject({ exitCode: 2, stdout: '{"ok":false,"error":"sold_out"}' });

    for (const card of ["400000000000001", "40000000000000011", "400000000000000A", "4000 0000 0000 0001"]) {
      const invalid = await run("comprar", "--evento", full.id, "--email", "c@exemplo.com", "--cartao", card);
      expect(invalid).toMatchObject({ exitCode: 2, stdout: '{"ok":false,"error":"invalid_card"}' });
    }
    const invalidFirst = await run("comprar", "--evento", "evt_inexistente0", "--email", "c@exemplo.com", "--cartao", "123");
    expect(invalidFirst).toMatchObject({ exitCode: 2, stdout: '{"ok":false,"error":"invalid_card"}' });

    const draft = await makeEvent({ status: "DRAFT" });
    for (const eventId of ["evt_inexistente0", draft.id]) {
      const na = await run("comprar", "--evento", eventId, "--email", "d@exemplo.com", "--cartao", "4000000000000001");
      expect(na).toMatchObject({ exitCode: 2, stdout: '{"ok":false,"error":"event_not_available"}' });
    }

    expect(await run("ingresso", "--id", "tkt_naoexiste00")).toMatchObject({
      exitCode: 2,
      stdout: '{"ok":false,"error":"ticket_not_found"}',
    });
    expect(await run("vagas", "--evento", "evt_inexistente0")).toMatchObject({
      exitCode: 2,
      stdout: '{"ok":false,"error":"event_not_found"}',
    });
    expect(await run("rajada", "--evento", "evt_inexistente0")).toMatchObject({
      exitCode: 2,
      stdout: '{"ok":false,"error":"event_not_found"}',
    });
    expect(await prisma.ticket.count({ where: { eventId: full.id } })).toBe(1);
  });

  it("cli: rajada", { timeout: 60_000 }, async () => {
    const event = await makeEvent({ capacity: 5 });
    const result = await run("rajada", "--evento", event.id, "--compras", "30");
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(
      JSON.stringify({ ok: true, eventId: event.id, compras: 30, sucesso: 5, sold_out: 25, outros: 0, capacity: 5, occupied: 5 }),
    );
    const emails = (await prisma.ticket.findMany({ where: { eventId: event.id } })).map((t) => t.buyerEmail);
    expect(emails.every((e) => /^rajada\+\d+@teste\.dev$/.test(e))).toBe(true);
  });

  it("cli: uso incorreto", async () => {
    const event = await makeEvent();
    const cases: string[][] = [
      ["desconhecido"],
      [],
      ["comprar", "--email", "a@exemplo.com", "--cartao", "4000000000000001"],
      ["vagas"],
      ["ingresso"],
      ["comprar", "--evento", event.id, "--email", "a@exemplo.com", "--cartao", "4000000000000001", "--canal", "balcao"],
      ["rajada", "--evento", event.id, "--compras", "0"],
      ["rajada", "--evento", event.id, "--compras", "201"],
      ["vagas", "--evento"],
    ];
    for (const argv of cases) {
      const result = await run(...argv);
      expect(result.exitCode, argv.join(" ")).toBe(1);
      expect(result.json.ok).toBe(false);
      expect(result.json.error).toBe("uso");
      expect(typeof result.json.message).toBe("string");
    }
    expect(await prisma.ticket.count()).toBe(0);
  });
});
