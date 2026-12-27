import { createClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { UniboxShell } from "@/app/app/unibox/shell";
import { listCampaignReplyThreads } from "@/lib/api/campaigns";
import { scopedDb } from "@/lib/api/scope";
import { replyFilters, replyQuery } from "@/lib/api/schemas";
import { openApiDocument } from "@/lib/api/openapi";
import { getOrgContext } from "@/lib/org";
import { getT, getLocale } from "@/lib/i18n/server";
import { translator } from "@/lib/i18n";
import { z } from "zod";

vi.mock("@/lib/org", () => ({ getOrgContext: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getT: vi.fn(), getLocale: vi.fn() }));
vi.mock("@/app/app/unibox/live", () => ({ UniboxLive: () => null }));
vi.mock("@/app/app/unibox/actions", () => ({ syncNow: vi.fn() }));
const campaign = "11111111-1111-4111-8111-111111111111";
const mailbox = "22222222-2222-4222-8222-222222222222";
const org = "33333333-3333-4333-8333-333333333333";
function fixture(rows: unknown[] = []) {
  const reads: URLSearchParams[] = [];
  const supabase = createClient("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      switch (url.pathname.split("/").pop()) {
        case "campaigns": return Response.json([{ id: campaign }]);
        case "mailboxes": return Response.json([{ id: mailbox, email: "sender@example.test", provider: "google", status: "active" }]);
        case "mailbox_servers": return Response.json([]);
        case "threads":
          reads.push(url.searchParams);
          if (init?.method === "HEAD") return new Response(null, { headers: { "content-range": "*/9" } });
          return Response.json(rows);
        default: throw Error("Unexpected request");
      }
    } },
  });
  return { supabase, reads };
}

test("unread navigation and badge stay within campaign, mailbox and unclassified intent", async () => {
  const { supabase, reads } = fixture();
  vi.mocked(getOrgContext).mockResolvedValue({ supabase, org: { id: org }, canWrite: false } as unknown as Awaited<ReturnType<typeof getOrgContext>>);
  vi.mocked(getT).mockResolvedValue(translator("en"));
  vi.mocked(getLocale).mockResolvedValue("en");
  const html = renderToStaticMarkup(await UniboxShell({ sp: { campaign, mailbox, unread: "1", intent: "unclassified" }, children: null }));
  expect(reads).toHaveLength(2);
  for (const params of reads) {
    expect(Object.fromEntries(params)).toMatchObject({ organization_id: "eq." + org, campaign_id: "eq." + campaign,
      mailbox_id: "eq." + mailbox, status: "eq.open", is_unread: "eq.true", intent: "is.null" });
  }
  expect(html).toContain("Unclassified");
  expect(html).toContain(">9</span>");
  expect(html).toContain("status=open&amp;mailbox=" + mailbox + "&amp;unread=1&amp;intent=unclassified");
});

test("REST and MCP agree on valid filters, false does not imply unread", () => {
  expect(replyQuery.parse({ unread_only: "false" })).toEqual({ unread_only: false });
  expect(replyQuery.safeParse({ unread_only: "yes" }).success).toBe(false);
  expect(replyQuery.safeParse({ intent: "wrong" }).success).toBe(false);
  expect(z.strictObject(replyFilters).safeParse({ unread_only: "true" }).success).toBe(false);
  const doc = openApiDocument("https://example.test");
  expect(doc.paths["/api/v1/campaigns/{id}/reply-threads"].get.parameters).toEqual(expect.arrayContaining(
    ["status", "intent", "unread_only"].map(name => expect.objectContaining({ name }))));
});

test("metadata filters remain scoped across equal timestamp cursor pages", async () => {
  const { supabase, reads } = fixture([mailbox, campaign].map(id => ({ id, last_message_at: "2026-01-03T11:00:00Z" })));
  const db = scopedDb(supabase, org);
  const filters = replyQuery.parse({ status: "archived", intent: "interested", unread_only: "true" });
  const result = await listCampaignReplyThreads(db, campaign, 1, undefined, filters);
  expect(result.pagination.has_more).toBe(true);
  await listCampaignReplyThreads(db, campaign, 1, result.pagination.next_cursor!, filters);
  expect(reads).toHaveLength(2);
  for (const params of reads) {
    expect(Object.fromEntries(params)).toMatchObject({ campaign_id: "eq." + campaign, organization_id: "eq." + org,
      status: "eq.archived", intent: "eq.interested", is_unread: "eq.true", limit: "2" });
    expect(params.get("select")).toBe("id,mailbox_id,last_message_at,status,intent,is_unread");
  }
  expect(reads[1].get("or")).toContain("id.lt." + mailbox);
  await listCampaignReplyThreads(db, campaign, 1, undefined, { intent: "unclassified", unread_only: false });
  expect(reads[2].get("intent")).toBe("is.null");
  expect(reads[2].has("is_unread")).toBe(false);
  expect(reads[2].has("status")).toBe(false);
});
