import { notFound } from "next/navigation";
import { formatBRL, formatDateTime } from "@/lib/format";
import { getCurrentUser } from "@/server/auth/guards";
import { prisma } from "@/server/db";
import { getStorefrontEvent, purchaseModeFor } from "@/server/storefront/catalog";
import { storefrontEventPath } from "@/server/storefront/http";
import { ORGANIZER_NOTICE, SOLD_OUT_TEXT, storefrontErrorMessage } from "@/server/storefront/messages";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/**
 * Página do evento na vitrine. Só eventos publicados; rascunho, cancelado ou inexistente → 404 "Evento indisponível".
 * Seção de compra: esgotado (para todos) → aviso para organizador → formulário.
 */
export default async function EventoPage({ params, searchParams }: Props) {
  const { id } = await params;
  const event = await getStorefrontEvent(prisma, id);
  if (!event) notFound();

  const [user, query] = await Promise.all([getCurrentUser(), searchParams]);
  const errorMessage = storefrontErrorMessage(first(query.erro));
  const mode = purchaseModeFor({ availableSeats: event.availableSeats, role: user?.role ?? null });

  return (
    <section>
      <h1>{event.name}</h1>
      <p>{`Data: ${formatDateTime(event.startsAt)}`}</p>
      <p>{`Local: ${event.venue}`}</p>
      <p>{`Preço: ${formatBRL(event.priceCents)}`}</p>
      <p>{`Vagas disponíveis: ${event.availableSeats}`}</p>
      {errorMessage && <p role="alert">{errorMessage}</p>}

      <section id="compra">
        {mode === "sold_out" && <p>{SOLD_OUT_TEXT}</p>}
        {mode === "organizer" && <p>{ORGANIZER_NOTICE}</p>}
        {mode === "form" && (
          <form method="post" action={`${storefrontEventPath(event.id)}/comprar`}>
            <label htmlFor="cardNumber">Número do cartão</label>{" "}
            <input id="cardNumber" name="cardNumber" type="text" inputMode="numeric" autoComplete="cc-number" />{" "}
            <button type="submit">Comprar ingresso</button>
          </form>
        )}
      </section>
    </section>
  );
}
