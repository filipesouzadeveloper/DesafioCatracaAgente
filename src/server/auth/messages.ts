// Códigos de erro usados em ?erro= nas páginas de cadastro e login, e suas mensagens exatas (PRD).
export const AUTH_ERROR_MESSAGES = {
  email_em_uso: "E-mail já cadastrado",
  nome: "Informe seu nome",
  nome_longo: "O nome deve ter no máximo 100 caracteres",
  email: "Informe um e-mail válido",
  senha_curta: "A senha deve ter pelo menos 8 caracteres",
  senha_longa: "A senha deve ter no máximo 72 caracteres",
  credenciais: "E-mail ou senha inválidos",
} as const;

export type AuthErrorCode = keyof typeof AUTH_ERROR_MESSAGES;

export function authErrorMessage(code: string | undefined | null): string | null {
  if (!code || !(code in AUTH_ERROR_MESSAGES)) return null;
  return AUTH_ERROR_MESSAGES[code as AuthErrorCode];
}
