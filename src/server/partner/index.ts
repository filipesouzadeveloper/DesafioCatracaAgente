// Interface pública da API de parceiros (F05). As rotas em src/app/api/partner importam só daqui.
export { partnerRoute, partnerJson, partnerError, mapPurchaseError, PARTNER_ERROR_STATUS } from "./http";
export type { PartnerErrorCode } from "./http";
export { parsePartnerPurchaseBody, MAX_BODY_BYTES } from "./schemas";
export type { PartnerPurchaseBody, ParsedPurchaseBody } from "./schemas";
export { listEventsForSale, purchaseAsPartner, getPartnerTicket } from "./service";
export type { PartnerEvent, PartnerPurchase, PartnerTicket } from "./service";
