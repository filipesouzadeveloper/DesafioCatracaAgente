import { z } from "zod";
import { normalizeEmail } from "@/server/auth/schemas";

/** Corpos maiores que isto são recusados sem interpretar. */
export const MAX_BODY_BYTES = 16384;

const purchaseBodySchema = z.object({
  buyerEmail: z.string().transform(normalizeEmail).pipe(z.string().min(1).max(254).email()),
  cardNumber: z.string().regex(/^[0-9]{16}$/),
});

export type PartnerPurchaseBody = z.infer<typeof purchaseBodySchema>;

export type ParsedPurchaseBody = { ok: true; value: PartnerPurchaseBody } | { ok: false };

/**
 * Valida o corpo cru da compra do parceiro: tamanho, JSON, objeto, e-mail (normalizado) e cartão
 * de exatamente 16 dígitos. Campos extras são ignorados. Não chama o serviço de compra.
 */
export function parsePartnerPurchaseBody(text: string): ParsedPurchaseBody {
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) return { ok: false };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false };
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return { ok: false };
  const result = purchaseBodySchema.safeParse(raw);
  return result.success ? { ok: true, value: result.data } : { ok: false };
}
