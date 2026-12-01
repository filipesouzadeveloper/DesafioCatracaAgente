import { getPartnerTicket, partnerError, partnerJson, partnerRoute } from "@/server/partner";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ ticketId: string }> };

/** GET /api/partner/tickets/{ticketId}: ingresso de qualquer canal (F05-CA06). */
export const GET = partnerRoute<Ctx>(async (_req, { params }) => {
  const { ticketId } = await params;
  const ticket = await getPartnerTicket(ticketId);
  return ticket ? partnerJson(ticket, 200) : partnerError("ticket_not_found");
});
