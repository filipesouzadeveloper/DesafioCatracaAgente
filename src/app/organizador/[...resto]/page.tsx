import { notFound } from "next/navigation";
import { requireOrganizer } from "@/server/auth/guards";

export const dynamic = "force-dynamic";

/**
 * Qualquer caminho inexistente sob /organizador continua atrás do guard de papel:
 * visitante → /entrar?next=%2Forganizador; participante → 403; organizador → 404.
 */
export default async function OrganizadorCatchAll() {
  await requireOrganizer("/organizador");
  notFound();
}
