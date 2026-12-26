import { createClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { GET } from "@/app/api/v1/campaigns/route";
import { POST } from "@/app/api/mcp/route";
import { generateKey } from "@/lib/api/keys";
import { translator } from "@/lib/i18n";
import { campaignSenderHandoff, campaignSenderIssues } from "@/lib/send/provider-policy";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

const org = "11111111-1111-4111-8111-111111111111";
const key = generateKey();
const campaigns = ["active", "paused", "draft", "active", "completed", "draft"].map((status, index) => ({
  id: "22222222-2222-4222-8222-22222222222" + index, status, created_at: "2026-01-01T00:00:00Z",
}));
const links = [
  { campaign_id: campaigns[0].id, mailboxes: { provider: "smtp", mailbox_servers: { smtp_host: "smtp.resend.com" } } },
  { campaign_id: campaigns[2].id, mailboxes: { provider: "google", mailbox_servers: null, mailbox_health: [{ band: "paused" }] } },
  { campaign_id: campaigns[3].id, mailboxes: { provider: "microsoft", mailbox_servers: null, mailbox_health: null } },
];

function setup(scope = "campaigns:read", total = links.length) {
  const reads: { url: URL; method?: string }[] = [];
  const client = createClient("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      switch (url.pathname) {
        case "/rest/v1/api_keys": return Response.json([{ id: org, organization_id: org, secret_hash: key.hash, scopes: [scope], created_by: org }]);
        case "/rest/v1/organization_members": return Response.json([{ role: "member" }]);
        case "/rest/v1/rpc/api_rate_hit": return Response.json(1);
        case "/rest/v1/campaigns":
          reads.push({ url, method: init?.method });
          return Response.json(campaigns);
        case "/rest/v1/campaign_mailboxes":
          reads.push({ url, method: init?.method });
          return Response.json(links, { headers: { "content-range": "0-2/" + total } });
        default: throw Error("Unexpected request " + url.pathname);
      }
    } },
  });
  vi.mocked(createAdminClient).mockReturnValue(client as unknown as ReturnType<typeof createAdminClient>);
  return reads;
}
const headers = { authorization: "Bearer " + key.token, "content-type": "application/json" };
const route = { params: Promise.resolve({}) };
const rest = (params = "") => GET(new Request("https://example.test/api/v1/campaigns?limit=5" + params, { headers }), route);
const mcp = (filters = {}) => POST(new Request("https://example.test/api/mcp", {
  method: "POST", headers, body: JSON.stringify({
    jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_campaigns", arguments: { limit: 5, ...filters } },
  }),
}), route);

test("REST and MCP agree on scoped sender handoffs and do not load hidden or completed rows", async () => {
  const reads = setup();
  const page = await (await rest()).json();
  const result = await (await mcp()).json();
  expect(result.result.structuredContent).toEqual(page);
  expect(page.pagination.has_more).toBe(true);
  expect(page.data).toHaveLength(5);
  expect(page.data[0]).toMatchObject({ sender_issue: "replace_provider", sender_handoff: {
    select_workspace_id: org, action: "review_before_pause", path: "/app/campaigns/" + campaigns[0].id, resume_with: "list_campaigns",
  } });
  expect(page.data[1]).toMatchObject({ sender_issue: "no_active_sender", sender_handoff: {
    action: "review_assignments", path: "/app/campaigns/" + campaigns[1].id + "#campaign-senders",
  } });
  expect(page.data[2]).toMatchObject({ sender_issue: "health_paused", sender_handoff: { path: "/app/deliverability" } });
  for (const row of page.data.slice(3)) expect(row).toMatchObject({ sender_issue: null, sender_handoff: null });
  expect(JSON.stringify(result)).not.toContain("smtp.resend.com");
  expect(reads).toHaveLength(4);
  for (const { url, method } of reads) {
    expect(method).toBe("GET");
    expect(url.searchParams.get("organization_id")).toBe("eq." + org);
    if (url.pathname.endsWith("campaign_mailboxes")) {
      expect(url.searchParams.get("campaign_id")).toBe("in.(" + campaigns.slice(0,4).map(c => c.id).join(",") + ")");
      expect(url.searchParams.get("mailboxes.status")).toBe("eq.active");
    }
  }
});

test("incomplete results require a settings check rather than a replacement", async () => {
  setup("campaigns:read", 4);
  const page = await (await rest()).json();
  for (const row of page.data.slice(0,4)) expect(row).toMatchObject({
    sender_issue: "check_settings", sender_handoff: { action: "check_mailbox_settings", path: "/app/mailboxes" },
  });
});

test("unrelated scopes cannot inspect assignments", async () => {
  const reads = setup("contacts:read");
  expect((await rest()).status).toBe(403);
  expect((await (await mcp()).json()).error.code).toBe(-32000);
  expect(reads).toEqual([]);
});

test("unexpected assignment IDs fail only their own batch", async () => {
  const ids = Array.from({ length: 101 }, (_, n) => String(n));
  const result = await campaignSenderIssues(ids, async batch => batch.length === 100
    ? { data: [links[0]], count: 1, error: null } : { data: [], count: 0, error: null });
  expect(result.get("99")).toBe("check_settings");
  expect(result.get("100")).toBe("no_active_sender");
});

test("all handoff labels are translated and completed campaigns have no action", () => {
  for (const reason of ["health_paused", "no_active_sender", "replace_provider", "check_settings"] as const) {
    expect(campaignSenderHandoff(org, campaigns[4], reason)).toBeNull();
    for (const c of campaigns.slice(0,2)) {
      const handoff = campaignSenderHandoff(org, c, reason)!;
      const label = `cp.sender.${handoff.action}` as const;
      expect(translator("hu")(label)).not.toEqual(translator("en")(label));
    }
  }
});

test("both clients apply literal search and status on the database page before computing sender issues", async () => {
  const reads = setup();
  const first = await (await rest()).json();
  const filters = { status: "paused", query: "  Pilot (A)*_%  ", cursor: first.pagination.next_cursor };
  expect((await rest("&" + new URLSearchParams(filters))).status).toBe(200);
  expect((await (await mcp(filters)).json()).result.structuredContent.data).toHaveLength(5);
  for (const { url } of [reads[2], reads[4]]) {
    expect(url.searchParams.get("status")).toBe("eq.paused");
    expect(url.searchParams.get("name")).toBe("imatch.***=Pilot (A)*_%");
    expect(url.searchParams.get("or")).toContain(campaigns[4].id);
    expect(url.searchParams.get("organization_id")).toBe("eq." + org);
  }
});

test.each<Record<string, string>>([{ status: "cancelled" }, { query: "a".repeat(101) }, { query: "a\0b" }])(
  "invalid filters stop before reading campaigns", async filters => {
    const reads = setup();
    expect((await rest("&" + new URLSearchParams(filters))).status).toBe(400);
    expect((await (await mcp(filters)).json()).error.code).toBe(-32602);
    expect(reads).toEqual([]);
  });
