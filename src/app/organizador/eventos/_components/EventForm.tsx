import type { EventField } from "@/server/events/messages";
import { CAPACITY_MAX, NAME_MAX, VENUE_MAX } from "@/server/events/schemas";

export type EventFormValues = Record<EventField, string>;
export type EventFormError = { field: EventField; message: string } | null;

type Props = {
  action: string;
  values: EventFormValues;
  error?: EventFormError;
  submitLabel: string;
  /** Texto de apoio junto ao campo Lotação (ex.: "Vagas ocupadas: 2" na edição). */
  capacityHint?: string;
};

/** Mensagem de erro logo abaixo do campo, quando é ele que está inválido. */
function FieldError({ field, error }: { field: EventField; error?: EventFormError }) {
  if (!error || error.field !== field) return null;
  return (
    <span role="alert" id={`erro-${field}`}>
      {error.message}
    </span>
  );
}

/** Formulário de evento (criação e edição): HTML nativo, sem JS, com POST para `action` (PRG). */
export function EventForm({ action, values, error, submitLabel, capacityHint }: Props) {
  const invalid = (field: EventField) =>
    error?.field === field ? { "aria-invalid": true, "aria-describedby": `erro-${field}` } : {};
  return (
    <form method="post" action={action}>
      <p>
        <label>
          Nome{" "}
          <input name="name" type="text" required maxLength={NAME_MAX} defaultValue={values.name} {...invalid("name")} />
        </label>
        <br />
        <FieldError field="name" error={error} />
      </p>
      <p>
        <label>
          Data e hora de início{" "}
          <input name="startsAt" type="datetime-local" required defaultValue={values.startsAt} {...invalid("startsAt")} />
        </label>
        <br />
        <FieldError field="startsAt" error={error} />
      </p>
      <p>
        <label>
          Local{" "}
          <input name="venue" type="text" required maxLength={VENUE_MAX} defaultValue={values.venue} {...invalid("venue")} />
        </label>
        <br />
        <FieldError field="venue" error={error} />
      </p>
      <p>
        <label>
          Lotação{" "}
          <input
            name="capacity"
            type="number"
            required
            min={1}
            max={CAPACITY_MAX}
            step={1}
            defaultValue={values.capacity}
            {...invalid("capacity")}
          />
        </label>
        {capacityHint && <> {capacityHint}</>}
        <br />
        <FieldError field="capacity" error={error} />
      </p>
      <p>
        <label>
          Preço (R$){" "}
          <input
            name="price"
            type="text"
            inputMode="decimal"
            placeholder="150,00"
            required
            defaultValue={values.price}
            {...invalid("price")}
          />
        </label>
        <br />
        <FieldError field="price" error={error} />
      </p>
      <button type="submit">{submitLabel}</button>
    </form>
  );
}
