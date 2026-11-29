import { redirect } from "next/navigation";
import { getSession, type Session } from "@/server/auth";
import type { Role } from "@/server/store";
import { roleHome } from "@/i18n/routing";

/**
 * Server-side role guard used by the panel layouts.
 * Not signed in -> /login. Signed in with a different role -> own panel.
 * (Middleware cannot do this: the session cookie is HMAC-verified here,
 * in the Node runtime, not at the edge.)
 */
export async function requireRole(locale: string, role: Role): Promise<Session> {
  const session = await getSession();
  if (!session) redirect(`/${locale}/login`);
  if (session.role !== role) redirect(`/${locale}${roleHome[session.role]}`);
  return session;
}
