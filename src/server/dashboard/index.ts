// Interface pública do painel (F06). A seção e os testes do F07 importam de "@/server/dashboard".
export { getEventDashboard } from "./service";
export type { EventDashboard } from "./service";
export { DASHBOARD_LABELS, toDashboardRows } from "./view";
export type { DashboardKey, DashboardRow } from "./view";
