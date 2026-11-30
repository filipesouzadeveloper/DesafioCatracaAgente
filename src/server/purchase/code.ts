import { randomBytes } from "node:crypto";

/** Alfabeto oficial dos códigos de ingresso: sem 0, O, 1, I (caracteres ambíguos). 32 símbolos. */
export const TICKET_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const TICKET_CODE_LENGTH = 8;
export const TICKET_CODE_PATTERN = new RegExp(`^[${TICKET_CODE_ALPHABET}]{${TICKET_CODE_LENGTH}}$`);
/** Tentativas de inserção com códigos novos antes de desistir (colisão no índice único). */
export const MAX_CODE_ATTEMPTS = 5;

/** Gera um código de 8 caracteres. `byte & 31` não tem viés porque 256 é múltiplo de 32. */
export function generateTicketCode(): string {
  const bytes = randomBytes(TICKET_CODE_LENGTH);
  let code = "";
  for (const byte of bytes) {
    code += TICKET_CODE_ALPHABET[byte & 31];
  }
  return code;
}
