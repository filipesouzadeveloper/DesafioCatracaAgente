import { CHECKIN_MESSAGES, MAX_CODE_INPUT, checkinResultFromQuery } from "@/server/checkin";
import { eventManagePath } from "@/server/events/guards";
import type { SectionProps } from "./types";

/**
 * Check-in (R10): faixa com o último resultado (vindo de ?checkin=) e o formulário, sempre vazio.
 * Continua disponível em evento cancelado (a validação responde "Evento cancelado").
 */
export function CheckinSection({ event, searchParams }: SectionProps) {
  const result = checkinResultFromQuery(searchParams.checkin);
  return (
    <section id="checkin">
      <h2>Check-in</h2>
      {result && (
        <p role="status" data-checkin-resultado={result}>
          {CHECKIN_MESSAGES[result]}
        </p>
      )}
      <form method="post" action={`${eventManagePath(event.id)}/checkin`}>
        <label htmlFor="checkin-code">Código do ingresso</label>
        <input id="checkin-code" name="code" type="text" autoComplete="off" maxLength={MAX_CODE_INPUT} />
        <button type="submit">Validar</button>
      </form>
    </section>
  );
}
