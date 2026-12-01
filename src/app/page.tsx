import Link from "next/link";
import { formatBRL, formatDateTime } from "@/lib/format";
import { prisma } from "@/server/db";
import { listStorefrontEvents } from "@/server/storefront/catalog";
import { storefrontEventPath } from "@/server/storefront/http";
import { SOLD_OUT_TEXT } from "@/server/storefront/messages";

export const dynamic = "force-dynamic";

/** Vitrine pública (R02, R05): só eventos publicados, por data de início, com as vagas disponíveis. */
export default async function HomePage() {
  const events = await listStorefrontEvents(prisma);
  return (
    <section>
      <h1>Eventos à venda</h1>
      {events.length === 0 ? (
        <p>Nenhum evento à venda no momento.</p>
      ) : (
        <ul>
          {events.map((event) => (
            <li key={event.id} data-evento={event.id} data-vagas={event.availableSeats}>
              <Link href={storefrontEventPath(event.id)}>{event.name}</Link>{" "}
              <span>{`Data: ${formatDateTime(event.startsAt)}`}</span>{" "}
              <span>{`Local: ${event.venue}`}</span>{" "}
              <span>{`Preço: ${formatBRL(event.priceCents)}`}</span>{" "}
              <span>{`Vagas disponíveis: ${event.availableSeats}`}</span>
              {event.availableSeats === 0 && (
                <>
                  {" "}
                  <strong>{SOLD_OUT_TEXT}</strong>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
