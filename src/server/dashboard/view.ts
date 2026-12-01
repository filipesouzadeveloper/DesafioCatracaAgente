// Apresentação do painel (R12): rótulos e valores formatados, na ordem do PRD. Módulo puro.
import { formatBRL } from "@/lib/format";
import type { EventDashboard } from "./service";

export type DashboardKey = "confirmados" | "pendentes" | "checkins" | "vagas" | "receita" | "estornados";

export type DashboardRow = { key: DashboardKey; label: string; value: string };

/** Rótulos exibidos, na ordem do PRD. */
export const DASHBOARD_LABELS: Readonly<Record<DashboardKey, string>> = {
  confirmados: "Confirmados",
  pendentes: "Pendentes",
  checkins: "Check-ins",
  vagas: "Vagas disponíveis",
  receita: "Receita",
  estornados: "Estornados",
};

/** Seis linhas na ordem do PRD; inteiros como texto simples e receita com `formatBRL`. */
export function toDashboardRows(d: EventDashboard): DashboardRow[] {
  const values: Record<DashboardKey, string> = {
    confirmados: String(d.confirmed),
    pendentes: String(d.pending),
    checkins: String(d.checkedIn),
    vagas: String(d.available),
    receita: formatBRL(d.revenueCents),
    estornados: String(d.refunded),
  };
  return (Object.keys(DASHBOARD_LABELS) as DashboardKey[]).map((key) => ({
    key,
    label: DASHBOARD_LABELS[key],
    value: values[key],
  }));
}
