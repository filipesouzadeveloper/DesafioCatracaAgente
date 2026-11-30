import { z } from "zod";
import { ValidationError } from "../errors";
import { AUTH_ERROR_MESSAGES as M, type AuthErrorCode } from "./messages";

/** Normalização única de e-mail: sem espaços nas pontas e em minúsculas. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const nameField = z
  .string({ required_error: M.nome, invalid_type_error: M.nome })
  .trim()
  .min(1, M.nome)
  .max(100, M.nome_longo);

const emailField = z
  .string({ required_error: M.email, invalid_type_error: M.email })
  .transform(normalizeEmail)
  .pipe(z.string().min(1, M.email).max(254, M.email).email(M.email));

const passwordField = z
  .string({ required_error: M.senha_curta, invalid_type_error: M.senha_curta })
  .min(8, M.senha_curta)
  .max(72, M.senha_longa);

export const registerSchema = z.object({
  name: nameField,
  email: emailField,
  password: passwordField,
});

export type RegisterInput = z.infer<typeof registerSchema>;

const MESSAGE_TO_CODE = new Map<string, AuthErrorCode>(
  Object.entries(M).map(([code, message]) => [message, code as AuthErrorCode]),
);

const FIELD_ORDER = ["name", "email", "password"] as const;

/** Valida o cadastro; em caso de erro lança ValidationError com o código do primeiro campo inválido. */
export function parseRegisterInput(raw: Record<string, unknown>): RegisterInput {
  const result = registerSchema.safeParse(raw);
  if (result.success) return result.data;

  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0]);
    fields[field] ??= issue.message;
  }
  const firstField = FIELD_ORDER.find((f) => fields[f]) ?? Object.keys(fields)[0];
  const message = fields[firstField];
  throw new ValidationError(fields, MESSAGE_TO_CODE.get(message) ?? "validation");
}
