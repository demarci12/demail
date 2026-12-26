import { renderToStaticMarkup } from "react-dom/server";
import AnalyticsPage from "@/app/app/analytics/page";
import { getOrgContext } from "@/lib/org";
import { translator } from "@/lib/i18n";
import { createClient } from "@supabase/supabase-js";
import { afterEach, expect, test, vi } from "vitest";
import { analyticsRange, loadWorkspaceAnalytics } from "@/lib/analytics";
import { loadClientReport } from "@/lib/client-reports";
import type { Database } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("@/lib/org", () => ({ getOrgContext: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getLocale: () => "en", getT: () => translator("en") }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
const org = "org";
const campaign = "campaign";
const at = "2026-03-08T19:00:00.000Z";
const link = { id: "link", organization_id: org, campaign_id: campaign, title: "Test", expires_at: null };
const reply = (thread_id: string, intent: string, campaign_id = campaign) => ({
  thread_id, sent_at: at, from_name: "Hidden", from_email: "hidden@example.test", subject: "Private subject",
  threads: { campaign_id, intent },
});

function setup(meetingStatus = 200) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(at));
  const reads: URL[] = [];
  const db = createClient<Database>("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async input => {
      const url = new URL(String(input));
      reads.push(url);
      const offset = Number(url.searchParams.get("offset"));
      switch (url.pathname) {
        case "/rest/v1/campaigns": return Response.json([{ id: campaign, name: "Example", status: "active", track_opens: true }]);
        case "/rest/v1/mailbox_health": return Response.json([{ band: "healthy" }]);
        case "/rest/v1/thread_messages": return Response.json(offset
          ? [reply("b", "meeting"), reply("c", "question"), reply("x", "interested", "unrelated")]
          : Array(1000).fill(reply("a", "interested")));
        case "/rest/v1/messages": return Response.json([{ id: "m", campaign_id: campaign, sent_at: at }]);
        case "/rest/v1/tracking_events":
        case "/rest/v1/delivery_events": return Response.json([]);
        case "/rest/v1/meetings": return new Response(null, { status: meetingStatus, headers: { "content-range": "*/2" } });
        default: throw Error("Unexpected request " + url.pathname);
      }
    } },
  });
  vi.mocked(createAdminClient).mockReturnValue(db);
  return { db, reads };
}
afterEach(() => vi.useRealTimers());

test("one scoped reply query per page, independent of how many threads replied", async () => {
  const { db, reads } = setup();
  const report = await loadWorkspaceAnalytics(db, org, 7, campaign);
  expect(report).toMatchObject({ replied: 3, positive: 2, partial: false, health: { healthy: 1 } });
  expect(report.daily.at(-1)?.replies).toBe(3);
  expect(report.recent.map(r => r.threadId)).toEqual(["a","b","c"]);
  expect(report.recent[0].from).toBe("Hidden");
  const queries = reads.filter(r => r.pathname.endsWith("/thread_messages"));
  expect(queries).toHaveLength(2);
  expect(reads.every(r => r.searchParams.get("organization_id") === "eq.org")).toBe(true);
  for (const { searchParams: params } of queries) {
    expect(params.get("threads.campaign_id")).toBe("eq.campaign");
    expect(params.get("threads.organization_id")).toBe("eq.org");
    expect(params.get("order")).toBe("sent_at.desc,id.asc");
    expect(params.getAll("sent_at")).toEqual(["gte.2026-03-02T00:00:00.000Z", "lte." + at]);
    expect(params.get("kind")).toBe("eq.reply");
    expect(params.get("direction")).toBe("eq.in");
  }
});

test("shared reports only request aggregate inputs and omit reply content", async () => {
  const { reads } = setup();
  const report = await loadClientReport(link, "30d");
  expect(report).toMatchObject({ positive: 2, replied: 3, meetings: 2 });
  expect(JSON.stringify(report)).not.toMatch(/hidden|subject|thread_id|from_email/i);
  expect(reads.some(url => url.pathname.endsWith("/mailbox_health"))).toBe(false);
  for (const url of reads) {
    expect(url.searchParams.get("select")).not.toMatch(/from_email|from_name|subject|body_text/);
    expect(url.searchParams.get("organization_id")).toBe("eq.org");
  }
});

test("a failed meeting read does not appear as zero bookings", async () => {
  setup(403);
  expect((await loadClientReport(link, "7d")).meetings).toBeNull();
});

test.each(["constructor", "toString", "", ["7d"], null, "365d"])("unsupported range %j uses 30 days", input => {
  expect(analyticsRange(input)).toBe("30d");
  expect(analyticsRange("90d")).toBe("90d");
});

test("a missing selected campaign never falls back to workspace-wide analytics", async () => {
  const { db, reads } = setup();
  vi.mocked(getOrgContext).mockResolvedValue({ org: { id: org }, supabase: db } as unknown as Awaited<ReturnType<typeof getOrgContext>>);
  const html = renderToStaticMarkup(await AnalyticsPage({ searchParams: Promise.resolve({ campaign: "missing" }) }));
  expect(html).toContain(translator("en")("an.scopeUnavailable"));
  expect(html).toContain('href="/app/analytics"');
  expect(reads.map(r => r.pathname)).toEqual(["/rest/v1/campaigns"]);
});
