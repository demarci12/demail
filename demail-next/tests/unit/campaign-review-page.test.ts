import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import CampaignReviewPage from "@/app/app/campaigns/[id]/review/page";
import { audienceReview, audienceSummary } from "@/lib/campaign-audience";
import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { translator } from "@/lib/i18n";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/org", () => ({ getOrgContext: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getT: vi.fn() }));
vi.mock("@/app/app/campaigns/actions", () => ({ launchCampaign: vi.fn() }));

const reasons = ["permission_required", "invalid address", "country_excluded", "permission_withdrawn",
  "unsubscribed", "suppressed", "workspace_paused", "unknown_detail"];
const contacts = (total: number) => Array.from({ length: Math.min(total, 20) }, (_, n) => ({
  contact_id: String(n), email: "contact" + n + "@example.test", reason: reasons[n % reasons.length], total,
}));

async function render(active: number, rows: unknown[], locale: "en" | "hu" = "en", held: boolean | null = false) {
  const supabase = createClient("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async input => {
      const table = new URL(String(input)).pathname.split("/").pop();
      const counted = (data: unknown[]) => Response.json(data, { headers: { "content-range": "*/" + data.length } });
      switch (table) {
        case "campaign_dispatch_control": return Response.json({ held });
        case "campaigns": return counted([{ id: "c", name: "Pilot", status: "draft" }]);
        case "campaign_contacts": return new Response(null, { headers: { "content-range": "*/" + active } });
        case "campaign_policy_issue": return Response.json(null);
        case "campaign_blocked_enrollments": return Response.json(rows);
        case "campaign_steps": case "campaign_mailboxes": case "mailboxes":
        case "mailbox_servers": case "sending_domains": return counted([]);
        default: throw Error("Unexpected request");
      }
    } },
  });
  vi.mocked(createAdminClient).mockReturnValue(supabase as unknown as ReturnType<typeof createAdminClient>);
  vi.mocked(getOrgContext).mockResolvedValue({ supabase, org: { id: "org" }, canWrite: false } as unknown as Awaited<ReturnType<typeof getOrgContext>>);
  vi.mocked(getT).mockResolvedValue(translator(locale));
  return renderToStaticMarkup(await CampaignReviewPage({ params: Promise.resolve({ id: "c" }), searchParams: Promise.resolve({}) }));
}

test("review distinguishes a bounded sample from the full blocked audience", async () => {
  const html = await render(30, contacts(23));
  expect(html).toContain("7 of 30 active contacts");
  expect(html).toContain('href="/app/mailboxes"');
  expect(html).toContain("Showing 20 of 23 blocked contacts");
  expect(html).toContain('href="#blocked-contacts"');
  expect(html).toContain('id="blocked-contacts"');
  expect(html).toContain("Permission withdrawn");
  expect(html).toContain("Invalid email address");
  expect(html).not.toContain("unknown_detail");
  expect(html).not.toContain("All active contacts are blocked");
});

test("Hungarian review flags an entirely blocked list and localizes the reasons", async () => {
  const html = await render(8, contacts(8), "hu");
  expect(html).toContain("Minden aktív névjegy ki van zárva");
  expect(html).toContain("Érvénytelen e-mail-cím");
  expect(html).toContain("Engedély visszavonva");
  expect(html).not.toContain("unknown_detail");
});

test("missing, inconsistent or duplicate examples cannot pass review", async () => {
  const [first, second] = contacts(2);
  expect(await render(4, [first])).toContain("Could not load all campaign checks");
  expect(audienceReview(4, [first, first])).toBeNull();
  expect(audienceReview(4, [first, { ...second, total: 3 }])).toBeNull();
  expect(audienceReview(1, [first, second])).toBeNull();
  expect(audienceReview(0, [])?.state).toBe("no_active_contacts");
  expect(audienceSummary([{ enrolled: 5, active: 3, blocked_active: 0 }])?.state).toBe("clear");
});

test("review explains a global hold separately from workspace issues", async () => {
  expect(await render(1, [], "en", true)).toContain("across all workspaces");
  expect(await render(1, [], "hu", true)).toContain("minden munkaterületen");
  expect(await render(1, [], "en", null)).toContain("Could not verify campaign sending");
  expect(await render(1, [])).not.toContain("across all workspaces");
});
