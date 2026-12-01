import { createHash, timingSafeEqual } from "node:crypto";

/** Nome do cabeçalho da chave de parceiro (os cabeçalhos HTTP não diferenciam maiúsculas). */
export const PARTNER_KEY_HEADER = "x-api-key";

let missingKeyWarned = false;

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Confere a chave recebida contra a configurada, em tempo constante.
 * Compara os SHA-256 (32 bytes cada), o que também esconde o tamanho da chave.
 * Ausente, vazia ou diferente → false. Sem chave configurada, recusa tudo (fail closed).
 * A chave esperada é lida do ambiente a cada chamada.
 */
export function isAuthorizedPartnerKey(
  provided: string | null | undefined,
  expected: string | undefined = process.env.PARTNER_API_KEY,
): boolean {
  if (!expected) {
    if (!missingKeyWarned) {
      missingKeyWarned = true;
      console.warn("[api-parceiros] PARTNER_API_KEY não configurada: todas as requisições serão recusadas com 401");
    }
    return false;
  }
  if (!provided) return false;
  return timingSafeEqual(digest(provided), digest(expected));
}
