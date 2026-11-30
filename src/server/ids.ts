import { randomBytes } from "node:crypto";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567"; // base32 minúsculo (32 símbolos)
const ID_LENGTH = 12;

export type IdPrefix = "usr" | "ses" | "evt" | "tkt";

/** Gera um id legível no formato `<prefixo>_<12 caracteres base32>`, ex.: `evt_8f2kq3m7x2ab`. */
export function newId(prefix: IdPrefix): string {
  const bytes = randomBytes(ID_LENGTH);
  let suffix = "";
  for (const byte of bytes) {
    suffix += ALPHABET[byte & 31];
  }
  return `${prefix}_${suffix}`;
}
