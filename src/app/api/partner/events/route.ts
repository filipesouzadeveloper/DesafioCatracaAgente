import { listEventsForSale, partnerJson, partnerRoute } from "@/server/partner";

export const dynamic = "force-dynamic";

/** GET /api/partner/events: eventos à venda com as vagas disponíveis (F05-CA02). */
export const GET = partnerRoute(async () => partnerJson(await listEventsForSale(), 200));
