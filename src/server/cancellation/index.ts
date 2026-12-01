// Interface pública do cancelamento de evento (F07). A rota e a seção importam de "@/server/cancellation".
export { cancelEvent, isRetryableTransactionError, MAX_CANCEL_ATTEMPTS } from "./service";
export type { CancelEventResult } from "./service";
export { EventAlreadyCancelledError, EventNotPublishedError } from "./errors";
export {
  CANCELLATION_MESSAGES,
  CANCELLATION_RESULTS,
  CANCELLATION_TEXTS,
  CONFIRM_STEP_VALUE,
  cancellationResultFromQuery,
  isConfirmStep,
} from "./messages";
export type { CancellationResult } from "./messages";
