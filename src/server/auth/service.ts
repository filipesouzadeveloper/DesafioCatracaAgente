import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { EmailInUseError, InvalidCredentialsError } from "../errors";
import { newId } from "../ids";
import { hashPassword, verifyPassword } from "./password";
import { normalizeEmail, parseRegisterInput } from "./schemas";
import type { SessionUser } from "./session";

const PUBLIC_USER = { id: true, name: true, email: true, role: true } as const;

// Hash de comparação quando o e-mail não existe (tempo de resposta parecido nos dois casos).
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword("senha-inexistente-catraca"));

/** Cadastra um participante. Sempre cria PARTICIPANT: qualquer campo de papel no input é ignorado. */
export async function registerParticipant(raw: Record<string, unknown>): Promise<SessionUser> {
  const input = parseRegisterInput(raw);
  const existing = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
  if (existing) throw new EmailInUseError();
  try {
    return await prisma.user.create({
      data: {
        id: newId("usr"),
        name: input.name,
        email: input.email,
        passwordHash: await hashPassword(input.password),
        role: "PARTICIPANT",
      },
      select: PUBLIC_USER,
    });
  } catch (error) {
    // Corrida entre dois cadastros com o mesmo e-mail: o índice único decide.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new EmailInUseError();
    }
    throw error;
  }
}

/** Confere e-mail e senha. Lança InvalidCredentialsError sem revelar qual dos dois está errado. */
export async function authenticate(email: unknown, password: unknown): Promise<SessionUser> {
  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
    throw new InvalidCredentialsError();
  }
  const user = await prisma.user.findUnique({
    where: { email: normalizeEmail(email) },
    select: { ...PUBLIC_USER, passwordHash: true },
  });
  const ok = await verifyPassword(password, user?.passwordHash ?? (await getDummyHash()));
  if (!user || !ok) throw new InvalidCredentialsError();
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}
