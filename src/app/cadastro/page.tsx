import { authErrorMessage } from "@/server/auth/messages";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function CadastroPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const error = authErrorMessage(first(params.erro));
  return (
    <section>
      <h1>Criar conta</h1>
      {error && <p role="alert">{error}</p>}
      <form method="post" action="/api/auth/register">
        <p>
          <label>
            Nome <input name="name" type="text" required maxLength={100} defaultValue={first(params.nome)} />
          </label>
        </p>
        <p>
          <label>
            E-mail <input name="email" type="email" required maxLength={254} defaultValue={first(params.email)} />
          </label>
        </p>
        <p>
          <label>
            Senha <input name="password" type="password" required minLength={8} maxLength={72} />
          </label>
        </p>
        <button type="submit">Criar conta</button>
      </form>
    </section>
  );
}
