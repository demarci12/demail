import "server-only";
import { GOOGLE_COST_CENTS } from "./places";

export function leadProviders(googleEnabled: boolean) {
  return {
    overpass: { configured: true, cost_confirmation_required: false },
    geoapify: { configured: Boolean(process.env.GEOAPIFY_API_KEY?.trim()), cost_confirmation_required: false },
    google: { enabled: googleEnabled, cost_confirmation_required: true, estimated_cost_cents: GOOGLE_COST_CENTS },
  };
}
