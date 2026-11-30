import { requireOrganizer } from "@/server/auth/guards";

export const dynamic = "force-dynamic";

// Área do organizador provisória: a lista real de eventos chega na F02.
export default async function OrganizadorPage() {
  const user = await requireOrganizer("/organizador");
  return (
    <section>
      <h1>Meus eventos</h1>
      <p>Olá, {user.name}.</p>
      <p>Nenhum evento ainda.</p>
    </section>
  );
}
