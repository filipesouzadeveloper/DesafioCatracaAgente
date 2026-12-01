import { mapPurchaseError, parsePartnerPurchaseBody, partnerError, partnerJson, partnerRoute, purchaseAsPartner } from "@/server/partner";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ eventId: string }> };

/**
 * POST /api/partner/events/{eventId}/purchases. Ordem dos erros: chave (401, no partnerRoute)
 * → corpo (422) → evento (404) → vaga (409). A vaga é decidida só pelo purchaseTicket (R07).
 */
export const POST = partnerRoute<Ctx>(async (req, { params }) => {
  const body = parsePartnerPurchaseBody(await req.text());
  if (!body.ok) return partnerError("invalid_request");

  const { eventId } = await params;
  try {
    return partnerJson(await purchaseAsPartner(eventId, body.value), 202);
  } catch (err) {
    const code = mapPurchaseError(err);
    if (code === "internal_error") throw err; // o partnerRoute registra e responde 500
    return partnerError(code);
  }
});
