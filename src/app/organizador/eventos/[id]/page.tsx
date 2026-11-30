import { formatBRL, formatDateTime } from "@/lib/format";
import { toLocalInputValue } from "@/lib/time";
import { prisma } from "@/server/db";
import { eventManagePath, requireOwnedEvent } from "@/server/events/guards";
import { EVENT_STATUS_LABELS, eventErrorMessage, eventSuccessMessage } from "@/server/events/messages";
import { formatPriceInput } from "@/server/events/schemas";
import { isEventEditable } from "@/server/events/service";
import { countOccupiedSeats } from "@/server/seats";
import { EventForm, type EventFormValues } from "../_components/EventForm";
import { echoedValues, first, formErrorFrom, isFieldError, parseCount, type SearchParams } from "../_components/form-state";
import { CancelamentoSection } from "./_secoes/CancelamentoSection";
import { CheckinSection } from "./_secoes/CheckinSection";
import { PainelSection } from "./_secoes/PainelSection";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> };

/**
 * Gestão do evento (R04), restrita ao dono: outro organizador ou id inexistente → 404 "Evento não encontrado".
 * Formulário de edição e "Publicar" só aparecem se o evento puder ser editado (não cancelado).
 */
export default async function GestaoEventoPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { event } = await requireOwnedEvent(id);
  const query = await searchParams;

  const managePath = eventManagePath(event.id);
  const editable = isEventEditable(event.status);
  const occupied = await countOccupiedSeats(prisma, event.id);

  const okMessage = eventSuccessMessage(first(query.ok));
  const errorCode = first(query.erro);
  const fieldError = isFieldError(errorCode);
  const formError = formErrorFrom(errorCode, parseCount(first(query.ocupadas)) ?? occupied);
  const generalError = fieldError ? null : eventErrorMessage(errorCode);

  const values: EventFormValues = fieldError
    ? echoedValues(query)
    : {
        name: event.name,
        startsAt: toLocalInputValue(event.startsAt),
        venue: event.venue,
        capacity: String(event.capacity),
        price: formatPriceInput(event.priceCents),
      };

  return (
    <>
      <section>
        <h1>{event.name}</h1>
        <p>{`Status: ${EVENT_STATUS_LABELS[event.status]}`}</p>
        <p>{`Início: ${formatDateTime(event.startsAt)}`}</p>
        <p>{`Local: ${event.venue}`}</p>
        <p>{`Preço: ${formatBRL(event.priceCents)} · Lotação: ${event.capacity}`}</p>
        {okMessage && <p role="status">{okMessage}</p>}
        {generalError && <p role="alert">{generalError}</p>}
      </section>

      {editable ? (
        <>
          <section id="edicao">
            <h2>Editar evento</h2>
            <EventForm
              action={`${managePath}/editar`}
              values={values}
              error={formError}
              submitLabel="Salvar alterações"
              capacityHint={`Vagas ocupadas: ${occupied}`}
            />
          </section>
          {event.status === "DRAFT" && (
            <section id="publicacao">
              <h2>Publicação</h2>
              <p>O evento está em rascunho e ainda não aparece na vitrine.</p>
              <form method="post" action={`${managePath}/publicar`}>
                <button type="submit">Publicar</button>
              </form>
            </section>
          )}
        </>
      ) : (
        <p>Este evento foi cancelado e não pode mais ser editado.</p>
      )}

      <CheckinSection event={event} searchParams={query} />
      <PainelSection event={event} searchParams={query} />
      <CancelamentoSection event={event} searchParams={query} />
    </>
  );
}
