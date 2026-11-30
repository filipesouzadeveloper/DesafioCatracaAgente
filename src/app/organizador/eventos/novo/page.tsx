import { requireOrganizer } from "@/server/auth/guards";
import { EventForm } from "../_components/EventForm";
import { echoedValues, first, formErrorFrom, type SearchParams } from "../_components/form-state";

export const dynamic = "force-dynamic";

/** Criação de evento: o evento nasce como rascunho; erros voltam com ?erro= e os valores digitados. */
export default async function NovoEventoPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireOrganizer("/organizador/eventos/novo");
  const params = await searchParams;
  return (
    <section>
      <h1>Novo evento</h1>
      <EventForm
        action="/organizador/eventos"
        values={echoedValues(params)}
        error={formErrorFrom(first(params.erro))}
        submitLabel="Criar evento"
      />
    </section>
  );
}
