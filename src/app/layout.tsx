import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { getCurrentUser } from "@/server/auth/guards";

// O cabeçalho lê a sessão no banco a cada requisição.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Catraca",
  description: "Ingressos para eventos pequenos",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  return (
    <html lang="pt-BR">
      <body>
        <header>
          <nav>
            <Link href="/">Catraca</Link>
            {user ? (
              <>
                {" | "}
                {user.role === "PARTICIPANT" ? (
                  <Link href="/meus-ingressos">Meus ingressos</Link>
                ) : (
                  <Link href="/organizador">Meus eventos</Link>
                )}
                {" | "}
                <span>{user.name}</span>{" "}
                <form method="post" action="/api/auth/logout" style={{ display: "inline" }}>
                  <button type="submit">Sair</button>
                </form>
              </>
            ) : (
              <>
                {" | "}
                <Link href="/entrar">Entrar</Link>
                {" | "}
                <Link href="/cadastro">Criar conta</Link>
              </>
            )}
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
