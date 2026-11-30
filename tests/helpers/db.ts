// Apoio aos testes de integração: limpeza do banco e fábricas reaproveitáveis pelas features.
import type { EventStatus, Prisma, TicketChannel, TicketStatus, UserRole } from "@prisma/client";
import { prisma } from "@/server/db";
import { newId } from "@/server/ids";
import { generateTicketCode } from "@/server/purchase/code";

export async function resetDb(): Promise<void> {
  await prisma.$executeRawUnsafe(
    "TRUNCATE TABLE tickets, events, sessions, users RESTART IDENTITY CASCADE",
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

export async function makeUser(overrides: Partial<Prisma.UserUncheckedCreateInput> = {}) {
  const id = overrides.id ?? newId("usr");
  return prisma.user.create({
    data: {
      id,
      name: "Usuário Teste",
      email: `${id}@teste.dev`,
      passwordHash: "hash-de-teste",
      role: "PARTICIPANT" satisfies UserRole,
      ...overrides,
    },
  });
}

export async function makeOrganizer(overrides: Partial<Prisma.UserUncheckedCreateInput> = {}) {
  return makeUser({ name: "Organizador Teste", role: "ORGANIZER", ...overrides });
}

export async function makeEvent(
  overrides: Partial<Prisma.EventUncheckedCreateInput> & { status?: EventStatus } = {},
) {
  const ownerId = overrides.ownerId ?? (await makeOrganizer()).id;
  return prisma.event.create({
    data: {
      id: newId("evt"),
      name: "Evento Teste",
      venue: "Bar do Teste",
      startsAt: new Date(Date.now() + 30 * DAY_MS),
      capacity: 5,
      priceCents: 10_000,
      status: "PUBLISHED",
      ...overrides,
      ownerId,
    },
  });
}

/** Apelido mantido por compatibilidade: o gerador oficial é `generateTicketCode` (F03). */
export const randomCode = generateTicketCode;

export async function makeTicket(
  eventId: string,
  overrides: Partial<Prisma.TicketUncheckedCreateInput> & {
    status?: TicketStatus;
    channel?: TicketChannel;
  } = {},
) {
  return prisma.ticket.create({
    data: {
      id: newId("tkt"),
      code: generateTicketCode(),
      status: "pending",
      pricePaidCents: 10_000,
      channel: "partner",
      buyerEmail: "comprador@teste.dev",
      gatewayOutcome: "approved",
      gatewayRespondAt: new Date(Date.now() + 60 * 60 * 1000),
      ...overrides,
      eventId,
    },
  });
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
