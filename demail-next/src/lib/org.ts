import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cleanText, displayName } from "@/lib/input";
import { rights } from "@/lib/security/two-factor";
import { createClient } from "@/lib/supabase/server";

export const ORG_COOKIE = "demail_org";
export type Role = "owner" | "admin" | "member" | "viewer";

// The session user as the verified JWT states it; pages needing fresh Auth fields (pending email change) call getUser themselves.
export type SessionUser = { id: string; email: string | undefined; user_metadata: Record<string, unknown> };
export type Workspace = { id: string; name: string; is_agency: boolean; agency_id: string | null; via_agency: boolean };
// Resolves the signed-in user and current organization; the cookie is only a hint checked against my_workspaces.
export const getOrgContext = cache(async () => {
  const supabase = await createClient();
  // The workspace list is read under the caller's own JWT, so it can run alongside the user check instead of after it.
  const [{ data: auth }, { data: rows, error }, { data: security, error: securityError }] = await Promise.all([
    supabase.auth.getClaims(),
    supabase.rpc("my_workspaces"),
    supabase.from("workspace_security").select("organization_id").eq("require_two_factor", true),
  ]);
  const claims = auth?.claims;
  if (!claims?.sub) redirect("/login");
  const user: SessionUser = { id: claims.sub, email: typeof claims.email === "string" ? claims.email : undefined, user_metadata: (claims.user_metadata as Record<string, unknown> | undefined) ?? {} };
  if (error || securityError) throw new Error("Could not load workspaces.");
  if (!rows || rows.length === 0) redirect("/onboarding");
  const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name));
  const wanted = (await cookies()).get(ORG_COOKIE)?.value;
  const current = sorted.find((o) => o.id === wanted) ?? sorted[0];
  // A client workspace's name crosses tenants (set by the agency, seen by agency staff and client members), so it gets the name check.
  const orgs: Workspace[] = sorted.map(({ id, name, is_agency, agency_id, via_agency }) => ({
    id,
    name: via_agency || agency_id ? displayName(name, "Client workspace") : cleanText(name, 100) || "Workspace",
    is_agency,
    agency_id,
    via_agency,
  }));
  const org = orgs.find((o) => o.id === current.id)!;
  const role: Role = current.role;
  // Same rule as can_write_org: actions that use the service role skip the database rules, so a missing second step has to stop them here.
  return { supabase, user, org, orgs, role, ...rights(role, (security ?? []).some((s) => s.organization_id === org.id), claims.aal) };
});
export async function setOrgCookie(id: string) {
  (await cookies()).set(ORG_COOKIE, id, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
}

// Only same-site paths are accepted as a post-login destination.
export function safeNext(value: FormDataEntryValue | string | null | undefined, fallback = "/app") {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return fallback;
  if ([...value].some((char) => char === "\\" || char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return fallback;
  return value;
}
