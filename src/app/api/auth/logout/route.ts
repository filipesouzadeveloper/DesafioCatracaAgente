import type { NextRequest } from "next/server";
import { redirect303 } from "@/server/http";
import { destroySession, SESSION_COOKIE, sessionCookieOptions } from "@/server/auth/session";

export const dynamic = "force-dynamic";

/** POST: apaga a sessão no banco, expira o cookie e volta para a vitrine. */
export async function POST(req: NextRequest) {
  await destroySession(req.cookies.get(SESSION_COOKIE)?.value);
  const res = redirect303("/");
  res.cookies.set(SESSION_COOKIE, "", sessionCookieOptions(0));
  return res;
}
