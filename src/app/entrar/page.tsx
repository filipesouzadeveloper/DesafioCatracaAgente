import { authErrorMessage } from "@/server/auth/messages";
import { safeNext } from "@/server/http";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function EntrarPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const error = authErrorMessage(first(params.erro));
  const next = safeNext(first(params.next));
  return (
    <section>
      <h1>Entrar</h1>
      {error && <p role="alert">{error}</p>}
      <form method="post" action="/api/auth/login">
        {next && <input type="hidden" name="next" value={next} />}
        <p>
          <label>
            E-mail <input name="email" type="email" required defaultValue={first(params.email)} />
          </label>
        </p>
        <p>
          <label>
            Senha <input name="password" type="password" required />
          </label>
        </p>
        <button type="submit">Entrar</button>
      </form>
    </section>
  );
}
