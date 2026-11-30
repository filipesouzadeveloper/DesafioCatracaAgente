// Interface pública do F03 (contrato de saída). F04–F07 importam de "@/server/purchase".
export { purchaseTicket } from "./service";
export type { PurchaseInput, PurchasedTicket } from "./service";
export { PurchaseError, InvalidCardError, EventNotAvailableError, SoldOutError, isPurchaseError } from "./errors";
export type { PurchaseErrorCode } from "./errors";
export { getTicket, listEventTickets, listUserTickets } from "./tickets";
export type { TicketView, UserTicketView } from "./tickets";
