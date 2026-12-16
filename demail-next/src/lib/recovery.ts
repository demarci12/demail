import "server-only";
import { createClient } from "@/lib/supabase/server";

const RESET_WINDOW_SECONDS = 30 * 60;
// Only a session that a reset link opened in the last half hour may set a password without the current one.
export async function recoverySession() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) return { supabase, ok: false };
  const entry = (claims.amr ?? []).find((a) => typeof a === "object" && a.method === "recovery");
  const fresh = !!entry && typeof entry === "object" && Date.now() / 1000 - entry.timestamp < RESET_WINDOW_SECONDS;
  return { supabase, ok: fresh };
}
