import Link from "next/link";
import { formatBRL, formatDateTime } from "@/lib/format";
import { requireOrganizer } from "@/server/auth/guards";
import { eventManagePath } from "@/server/events/guards";
import { EVENT_STATUS_LABELS } from "@/server/events/messages";
import { listOwnerEvents } from "@/server/events/service";

export const dynamic = "force-dynamic";

/** "Meus eventos": só os eventos do organizador logado (R13), por data de início. */
export default async function OrganizadorPage() {
  const user = await requireOrganizer("/organizador");
  const events = await listOwnerEvents(user.id);
  return (
    <section>
      <h1>Meus eventos</h1>
      <p>
        <Link href="/organizador/eventos/novo">Novo evento</Link>
      </p>
      {events.length === 0 ? (
        <p>Nenhum evento ainda.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Nome</th>
              <th>Data</th>
              <th>Local</th>
              <th>Preço</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id}>
                <td>
                  <Link href={eventManagePath(event.id)}>{event.name}</Link>
                </td>
                <td>{formatDateTime(event.startsAt)}</td>
                <td>{event.venue}</td>
                <td>{formatBRL(event.priceCents)}</td>
                <td>{EVENT_STATUS_LABELS[event.status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
