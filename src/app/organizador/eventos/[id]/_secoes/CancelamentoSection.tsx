import {
  CANCELLATION_MESSAGES,
  CANCELLATION_TEXTS,
  CONFIRM_STEP_VALUE,
  cancellationResultFromQuery,
  isConfirmStep,
} from "@/server/cancellation";
import { eventManagePath } from "@/server/events/guards";
import type { SectionProps } from "./types";

/**
 * Cancelamento (R11), sem JavaScript: em evento publicado, "Cancelar evento" (GET) recarrega a gestão com
 * ?cancelar=confirmar, que mostra a confirmação e o POST para /cancelar. A faixa de resultado vem de
 * ?cancelamento=. Cada texto é um único nó (sem mistura de texto e expressão) para o HTML ficar literal.
 */
export function CancelamentoSection({ event, searchParams }: SectionProps) {
  const managePath = eventManagePath(event.id);
  const result = cancellationResultFromQuery(searchParams.cancelamento);
  const confirming = event.status === "PUBLISHED" && isConfirmStep(searchParams.cancelar);

  return (
    <section id="cancelamento">
      <h2>Cancelamento</h2>
      {result && (
        <p role={result === "ok" ? "status" : "alert"} data-cancelamento-resultado={result}>
          {CANCELLATION_MESSAGES[result]}
        </p>
      )}
      {event.status === "DRAFT" && <p>{CANCELLATION_TEXTS.draft}</p>}
      {event.status === "CANCELLED" && <p>{CANCELLATION_TEXTS.cancelled}</p>}
      {event.status === "PUBLISHED" && !confirming && (
        <form method="get" action={managePath}>
          <input type="hidden" name="cancelar" value={CONFIRM_STEP_VALUE} />
          <button type="submit">{CANCELLATION_TEXTS.cancelButton}</button>
        </form>
      )}
      {confirming && (
        <>
          <p role="alert" data-cancelamento-confirmacao="">
            {CANCELLATION_TEXTS.confirmQuestion}
          </p>
          <form method="post" action={`${managePath}/cancelar`}>
            <button type="submit">{CANCELLATION_TEXTS.confirmButton}</button>
          </form>
          <a href={managePath}>{CANCELLATION_TEXTS.back}</a>
        </>
      )}
    </section>
  );
}
