// Required by the pilot application on top of the existing 009500 production schema.
// Only probe the columns. Never select customer rows or log response bodies.
const required = [
  ["009600", "delivery_events", "confirmed_hard_bounce"],
  ["009600", "mailbox_health", "hard_bounces_7d"],
  ["009700", "contacts", "import_origin"],
  ["009800", "workspace_security", "campaign_hold,campaign_countries,require_campaign_dns"],
  ["009800", "contact_permission_events", "decision,country,evidence"],
  ["009900", "pilot_feedback", "order_id,answer,created_at"],
  ["20261229130855", "contact_import_checkpoints", "organization_id,actor,next_batch"],
  ["20261229203312", "crm_connections", "push_cursor_id,pull_after"],
] as const;

export async function assertProductionSchema() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key || !URL.canParse(url)) {
    throw new Error("Cannot verify the production schema. Check the Supabase URL and server key.");
  }
  const base = new URL(url);
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash) {
    throw new Error("Production schema checks require an HTTPS Supabase URL without credentials or query parameters.");
  }
  const headers: Record<string, string> = { apikey: key };
  if (!key.startsWith("sb_secret_")) headers.Authorization = "Bearer " + key;

  const checks = await Promise.all(required.map(async ([version, table, columns]) => {
    const endpoint = new URL("rest/v1/" + table, base.href.replace(/\/?$/, "/"));
    endpoint.searchParams.set("select", columns);
    endpoint.searchParams.set("limit", "1");
    try {
      const response = await fetch(endpoint, {
        method: "HEAD", headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
      });
      if (response.ok && response.headers.has("content-range")) return null;
      return version + " " + table + " (HTTP " + response.status + ")";
    } catch {
      return version + " " + table + " (connection failed)";
    }
  }));
  const failed = checks.filter(Boolean);
  if (failed.length) {
    throw new Error("Production schema verification failed for " + failed.join(", ") +
      ". Check migrations, REST schema cache and project configuration. See docs/port-map/FIRST_SALE_RELEASE_RUN.md.");
  }
}
