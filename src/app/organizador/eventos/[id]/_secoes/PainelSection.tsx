import { getEventDashboard, toDashboardRows } from "@/server/dashboard";
import type { SectionProps } from "./types";

/** Painel (R12): os seis números, calculados a cada carregamento (a página é force-dynamic). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function PainelSection({ event, searchParams }: SectionProps) {
  const rows = toDashboardRows(await getEventDashboard(event.id));
  return (
    <section id="painel">
      <h2>Painel</h2>
      <dl>
        {rows.map((row) => (
          <div key={row.key}>
            <dt>{row.label}</dt>
            <dd data-metrica={row.key}>{`${row.value}`}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
