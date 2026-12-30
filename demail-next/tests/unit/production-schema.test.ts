import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { assertProductionSchema } from "../../scripts/production-schema";

const ok = () => new Response(null, { headers: { "content-range": "0-0/*" } });
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_mock");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("checks all eight pilot projections without requesting rows or following redirects", async () => {
  const request = vi.fn<typeof fetch>(async () => ok());
  vi.stubGlobal("fetch", request);
  await assertProductionSchema();
  expect(request.mock.calls.map(([url, options]) => {
    expect(options).toMatchObject({ method: "HEAD", redirect: "error", cache: "no-store" });
    const headers = new Headers(options?.headers);
    expect(headers.get("apikey")).toBe("sb_secret_mock");
    expect(headers.has("authorization")).toBe(false);
    const endpoint = new URL(String(url));
    expect(endpoint.origin).toBe("https://db.example.test");
    return [endpoint.pathname, endpoint.searchParams.get("select")];
  })).toEqual([
    ["/rest/v1/delivery_events", "confirmed_hard_bounce"],
    ["/rest/v1/mailbox_health", "hard_bounces_7d"],
    ["/rest/v1/contacts", "import_origin"],
    ["/rest/v1/workspace_security", "campaign_hold,campaign_countries,require_campaign_dns"],
    ["/rest/v1/contact_permission_events", "decision,country,evidence"],
    ["/rest/v1/pilot_feedback", "order_id,answer,created_at"],
    ["/rest/v1/contact_import_checkpoints", "organization_id,actor,next_batch"],
    ["/rest/v1/crm_connections", "push_cursor_id,pull_after"],
  ]);
});

test.each(["http://db.test", "https://user@db.test", "https://db.test/?token=example", ""])(
  "rejects unsafe configuration before contacting %s", async url => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
    await expect(assertProductionSchema()).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

test("fails closed on missing columns, malformed success or network failure without leaking details", async () => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => ok())
    .mockResolvedValueOnce(new Response("private response", { status: 400 }))
    .mockResolvedValueOnce(new Response(null))
    .mockRejectedValueOnce(new Error("private diagnostic")));
  const error = await assertProductionSchema().then(() => "", e => e.message);
  expect(error).toContain("009600 delivery_events (HTTP 400)");
  expect(error).toContain("009600 mailbox_health (HTTP 200)");
  expect(error).toContain("009700 contacts (connection failed)");
  expect(error).not.toMatch(/private|sb_secret|pilot_feedback/);
});
