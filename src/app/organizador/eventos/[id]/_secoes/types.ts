import type { Event } from "@prisma/client";

/** Props das áreas reservadas da página de gestão (F06 e F07 preenchem cada uma no seu arquivo). */
export type SectionProps = {
  event: Event;
  /** Query string inteira da página; F06/F07 usam parâmetros fora dos reservados pelo F02. */
  searchParams: Record<string, string | string[] | undefined>;
};
