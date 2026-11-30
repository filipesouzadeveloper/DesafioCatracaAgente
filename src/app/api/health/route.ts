import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Etapa 1: responde se o servidor está no ar. A checagem do banco entra na Etapa 2.
export async function GET() {
  return NextResponse.json({ status: "ok" });
}
