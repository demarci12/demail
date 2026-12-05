import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canSeal, openFor } from "@/lib/crypto/secretbox";
import { GOOGLE_COST_CENTS } from "./places";

export async function readGooglePlacesKey(db: SupabaseClient, orgId: string): Promise<string | null> {
  if (!canSeal()) return null;
  const { data } = await db.from("lead_credentials").select("ciphertext").eq("organization_id", orgId).maybeSingle();
  try {
    return data ? openFor("leads-key", data.ciphertext) : null;
  } catch {
    return null;
  }
}

export function leadProviders(googleEnabled: boolean) {
  return {
    overpass: { configured: true, cost_confirmation_required: false },
    geoapify: { configured: Boolean(process.env.GEOAPIFY_API_KEY?.trim()), cost_confirmation_required: false },
    google: { enabled: googleEnabled, cost_confirmation_required: true, estimated_cost_cents: GOOGLE_COST_CENTS },
  };
}
