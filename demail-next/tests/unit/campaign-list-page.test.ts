import { createClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import CampaignsPage from "@/app/app/campaigns/page";
import { getOrgContext } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import { translator } from "@/lib/i18n";

vi.mock("@/lib/org", () => ({ getOrgContext: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getT: vi.fn(), getLocale: vi.fn() }));
vi.mock("@/app/app/advisor-card", () => ({ AdvisorFlag: () => null }));

const created_at = "2026-01-01T00:00:00Z";
const org = "11111111-1111-4111-8111-111111111111";
const drafts = Array.from({ length: 53 }, (_, n) => ({
  id: String(n), name: "Pilot " + n, created_at, status: "draft",
}));

async function render(searchParams: Record<string, string>, locale: "hu" | "en" = "en") {
  const reads: URL[] = [];
  const supabase = createClient("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async input => {
      const url = new URL(String(input));
      reads.push(url);
      const json = (rows: unknown[]) => Response.json(rows, { headers: { "content-range": "*/" + rows.length } });
      switch (url.pathname) {
        case "/rest/v1/campaigns": return json(drafts);
        case "/rest/v1/workspace_security": return json([]);
        case "/rest/v1/campaign_mailboxes": return json([
          { campaign_id: "0", mailboxes: { provider: "google", mailbox_servers: null, mailbox_health: null } },
        ].filter(row => url.searchParams.get("campaign_id")?.includes("(" + row.campaign_id + ",")));
        case "/rest/v1/campaign_steps": return json([{
          campaign_id: "52", subject: "Hello", body_plain: "Hello",
          campaign_step_variants: [{ active: true, subject: "TODO", body_plain: "Example" }],
        }]);
        default: throw Error(url.pathname);
      }
    } },
  });
  vi.mocked(getOrgContext).mockResolvedValue({ supabase, org: { id: org }, canWrite: false } as unknown as Awaited<ReturnType<typeof getOrgContext>>);
  vi.mocked(getT).mockResolvedValue(translator(locale));
  vi.mocked(getLocale).mockResolvedValue(locale);
  const html = renderToStaticMarkup(await CampaignsPage({ searchParams: Promise.resolve(searchParams) }));
  return { html, reads };
}

test("filters issues before pagination, preserves search and limits copy checks to visible drafts", async () => {
  const { html, reads } = await render({ status: "draft", q: "Pilot", sender: "issues", page: "2" });
  expect(html).toContain("Page 2 of 2");
  expect(html).toContain("Pilot 51");
  expect(html).toContain("Pilot 52");
  expect(html).not.toContain("Pilot 50");
  expect(html).toContain("/app/campaigns/51#campaign-senders");
  expect(html).toContain("status=draft&amp;q=Pilot&amp;sender=issues");
  expect(html).toContain(translator("en")("cp.blanks"));
  expect(reads.every(r => r.searchParams.get("organization_id") === "eq." + org)).toBe(true);
  expect(reads.find(r => r.pathname.endsWith("/campaign_steps"))?.searchParams.get("campaign_id")).toBe("in.(51,52)");
});
test("empty Hungarian results retain a way to clear the filter", async () => {
  const { html, reads } = await render({ q: "absent", sender: "issues" }, "hu");
  expect(html).toContain(translator("hu")("cp.sender.none"));
  expect(html).toContain(translator("hu")("cp.sender.clear"));
  expect(html).toContain('href="/app/campaigns?q=absent"');
  expect(reads).toHaveLength(2);
});
