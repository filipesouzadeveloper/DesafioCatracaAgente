import { NextResponse } from "next/server";

/**
 * Redirecionamento 303 (padrão PRG) com header Location RELATIVO.
 * Não usa NextResponse.redirect nem req.url: com `next start -H 0.0.0.0` o host sairia como 0.0.0.0.
 */
export function redirect303(path: string): NextResponse {
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new Error(`redirect303 aceita só caminho relativo: ${path}`);
  }
  return new NextResponse(null, { status: 303, headers: { Location: path } });
}

/** Caminho com query string, omitindo parâmetros vazios. */
export function withQuery(path: string, params: Record<string, string | null | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Só aceita retorno para caminho interno ("/x"), nunca "//host", "/\\host" ou URL absoluta. */
export function safeNext(next: unknown): string | null {
  if (typeof next !== "string" || next.length === 0 || next.length > 512) return null;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  if (/[\u0000-\u001f\u007f]/.test(next)) return null;
  return next;
}

/** Lê um formulário (urlencoded ou multipart) como mapa de strings; corpo inválido vira objeto vazio. */
export async function readForm(req: Request): Promise<Record<string, string>> {
  try {
    const form = await req.formData();
    const out: Record<string, string> = {};
    for (const [key, value] of form.entries()) {
      if (typeof value === "string") out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}
