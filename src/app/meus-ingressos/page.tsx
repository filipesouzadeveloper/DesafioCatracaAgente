import { formatDateTime } from "@/lib/format";
import { requireParticipant } from "@/server/auth/guards";
import { prisma } from "@/server/db";
import { PURCHASE_SUCCESS_MESSAGE } from "@/server/storefront/messages";
import { listMyTickets } from "@/server/storefront/my-tickets";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** "Meus ingressos" (R09): ingressos do participante logado, do mais recente para o mais antigo, com o status atual. */
export default async function MeusIngressosPage({ searchParams }: Props) {
  const user = await requireParticipant("/meus-ingressos");
  const [tickets, query] = await Promise.all([listMyTickets(prisma, user.id), searchParams]);
  const ok = Array.isArray(query.ok) ? query.ok[0] : query.ok;

  return (
    <section>
      <h1>Meus ingressos</h1>
      {ok === "compra" && <p role="status">{PURCHASE_SUCCESS_MESSAGE}</p>}
      {tickets.length === 0 ? (
        <p>Você ainda não tem ingressos.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Evento</th>
              <th>Data</th>
              <th>Status</th>
              <th>Código</th>
            </tr>
          </thead>
          <tbody>
            {tickets.map((ticket) => (
              <tr key={ticket.id} data-codigo={ticket.code} data-status={ticket.status}>
                <td>{ticket.event.name}</td>
                <td>{formatDateTime(ticket.event.startsAt)}</td>
                <td>{ticket.statusLabel}</td>
                <td>{ticket.code}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
