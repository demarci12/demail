import type { SupabaseClient } from "@supabase/supabase-js";
import { overtureCategories } from "./overture-categories";
import { cleanHttpUrl, MAX_RESULTS, type Place, type PlaceProvider } from "./places";

type Row = { id: string; name: string; category: string; address: string | null; latitude: number; longitude: number; website: string | null; phone: string | null; email: string | null };

// Offered only once an import has filled the table, so the app also works before the table exists.
export async function overtureReady(admin: SupabaseClient): Promise<boolean> {
  const { data, error } = await admin.from("overture_places").select("id").limit(1);
  return !error && !!data?.length;
}

export function overturePlace(row: Row): Place {
  return {
    sourceId: `ov:${row.id}`.slice(0, 120),
    name: row.name,
    category: row.category.replaceAll("_", " "),
    address: row.address,
    latitude: row.latitude,
    longitude: row.longitude,
    website: cleanHttpUrl(row.website),
    phone: row.phone,
    email: row.email,
    categoryMatch: true,
  };
}

// Searches our own copy of the data, so no outside server is asked.
export function overtureProvider(admin: SupabaseClient): PlaceProvider {
  return {
    id: "overture",
    estimateCostCents: () => 0,
    async search(q) {
      const wanted = overtureCategories(q.category);
      if (!wanted) throw new Error("Unknown Overture category");
      const { data, error } = await admin.rpc("search_overture_places", {
        p_latitude: q.latitude, p_longitude: q.longitude, p_radius_m: q.radiusM, p_categories: wanted, p_limit: MAX_RESULTS,
      });
      if (error) throw new Error(`Overture search failed: ${error.message}`);
      return ((data ?? []) as Row[]).map(overturePlace);
    },
  };
}
