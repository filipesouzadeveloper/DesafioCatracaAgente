import Link from "next/link";
import { EVENT_UNAVAILABLE_TEXT } from "@/server/storefront/messages";

/** 404 da vitrine: evento rascunho, cancelado ou inexistente, sem nenhum dado do evento. */
export default function EventoIndisponivel() {
  return (
    <section>
      <h1>{EVENT_UNAVAILABLE_TEXT}</h1>
      <p>
        <Link href="/">Ver os eventos à venda</Link>
      </p>
    </section>
  );
}
