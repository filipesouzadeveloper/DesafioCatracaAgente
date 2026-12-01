// Interface pública do check-in (F06). A rota, a seção e os testes do F07 importam de "@/server/checkin".
export { checkInTicket } from "./service";
export type { CheckinInput } from "./service";
export {
  CHECKIN_MESSAGES,
  CHECKIN_RESULTS,
  MAX_CODE_INPUT,
  checkinResultFromQuery,
  normalizeTicketCode,
} from "./messages";
export type { CheckinResult } from "./messages";
