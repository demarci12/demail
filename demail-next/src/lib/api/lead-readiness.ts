import { LEAD_CATEGORY_OPTIONS, MAX_RADIUS_M } from "@/lib/leads/places";
import { leadProviders } from "@/lib/leads/providers";
import { dbFail } from "./handler";
import type { ScopedDb } from "./scope";

export async function readLeadProviderReadiness(db: ScopedDb) {
  const { data: settings, error } = await db.leadSettings();
  if (error) dbFail(error);
  const providers = leadProviders(settings?.google_enabled ?? false);
  const googleConfigured = providers.google.enabled && await db.hasUsableGooglePlacesKey();
  return {
    basis: "stored_configuration",
    providers: { ...providers, google: { ...providers.google, configured: googleConfigured } },
    categories: LEAD_CATEGORY_OPTIONS.map(([id, label]) => ({ id, label })),
    custom_category_formats: { overpass: "osm_tag", geoapify: null, google: "business_description" },
    radius_m: { min: 100, max: MAX_RADIUS_M },
    daily_search_limit: settings?.daily_search_limit ?? 30,
    google_daily_limit: settings?.google_daily_limit ?? 20,
    setup_path: "/app/leads",
  };
}
