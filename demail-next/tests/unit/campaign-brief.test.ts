import { createClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { POST as mcp } from "@/app/api/mcp/route";
import { POST as rest } from "@/app/api/v1/campaigns/plan/route";
import { briefFields, campaignBrief, fillBrief, planCampaignSequence } from "@/lib/campaign-brief";
import { campaignTemplates } from "@/lib/campaign-templates";
import { parseStepFields } from "@/lib/campaign-step-fields";
import { generateKey } from "@/lib/api/keys";
import { createAdminClient } from "@/lib/supabase/admin";
import { openApiDocument } from "@/lib/api/openapi";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

for (const locale of ["en", "hu"] as const) {
  for (const goal of ["meeting", "intro", "followup"] as const) {
    test(`${locale} ${goal} plans every wait and email from verified answers`, () => {
      const first = planCampaignSequence({ locale, goal });
      expect(first.status).toBe("needs_input");
      expect(first.missing.length).toBeGreaterThan(0);
      expect(first.steps).toEqual([]);
      const answers = first.fields.map(field => ({ field, value: "Sample $&" }));
      const plan = planCampaignSequence(campaignBrief.parse({ locale, goal, answers }));
      expect(plan.status).toBe("review_copy");
      expect(plan.steps.map(s => s.type)).toEqual(goal === "meeting" ? ["email", "wait", "email", "wait", "email"] : ["email", "wait", "email"]);
      for (const s of plan.steps) {
        expect(parseStepFields(s.type === "wait" ? "wait" : "email", s.step)).toBeTruthy();
      }
      const template = campaignTemplates(locale).find(t => t.id === goal)!;
      expect(plan.sample_previews.map(p => p.wait_days)).toEqual(template.emails.map(e => e.waitDays));
      expect(plan.sample_previews.every(p => p.body?.includes("Sample $&"))).toBe(true);
      expect(plan.sample_previews[0].body).toContain("Alex");
      expect(JSON.stringify(plan.steps)).toContain("{{first_name|");
      expect(planCampaignSequence({ locale, goal })).toEqual(first);
    });
  }
}

test("guided answers replace literal blanks while preserving edits and merge fallbacks", () => {
  const emails = [{ waitDays: 2, subject: "My [topic]", body: "Edited {{company|[topic]}} [topic]" }];
  expect(briefFields(emails)).toEqual(["[topic]"]);
  expect(fillBrief(emails, new Map([["[topic]", "$1"]]))).toEqual([{ waitDays: 2, subject: "My $1", body: "Edited {{company|[topic]}} $1" }]);
  const answer = { field: "[topic]", value: "Services" };
  for (const answers of [[answer, answer], [{ ...answer, field: "not a field" }], ...["TODO","[blank]","{{name}}","new\nline"].map(value => [{ ...answer, value }])]) {
    expect(campaignBrief.safeParse({ locale: "en", goal: "followup", answers }).success).toBe(false);
  }
});

const key = generateKey();
const org = "11111111-1111-4111-8111-111111111111";
function setup(scope: string) {
  const other: string[] = [];
  const db = createClient("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async input => {
      const path = new URL(String(input)).pathname;
      switch (path) {
        case "/rest/v1/api_keys": return Response.json([{ id: org, organization_id: org, secret_hash: key.hash, scopes: [scope], created_by: org }]);
        case "/rest/v1/organization_members": return Response.json([{ role: "member" }]);
        case "/rest/v1/rpc/api_rate_hit": return Response.json(1);
        default: other.push(path); throw Error("Unexpected request");
      }
    } },
  });
  vi.mocked(createAdminClient).mockReturnValue(db as unknown as ReturnType<typeof createAdminClient>);
  return other;
}
const send = (rpc: boolean, value: unknown) => (rpc ? mcp : rest)(new Request("https://example.test/api/" + (rpc ? "mcp" : "v1/campaigns/plan"), {
  method: "POST", headers: { authorization: "Bearer " + key.token, "content-type": "application/json", "idempotency-key": "test-key" },
  body: JSON.stringify(rpc ? { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "plan_campaign_sequence", arguments: value } } : value),
}), { params: Promise.resolve({}) });

test("REST and MCP return the same read-only plan without storing the brief or accessing contacts", async () => {
  const other = setup("campaigns:read");
  const input = { locale: "hu", goal: "meeting" };
  const page = await (await send(false, input)).json();
  expect(page.status).toBe("needs_input");
  expect((await (await send(true, input)).json()).result.structuredContent).toEqual(page);
  expect(other).toEqual([]);
  expect(openApiDocument("https://example.test").paths["/api/v1/campaigns/plan"].post["x-scope"]).toBe("campaigns:read");
  expect((await send(false, { ...input, launch: true })).status).toBe(400);
  setup("contacts:read");
  expect((await send(false, input)).status).toBe(403);
  expect((await (await send(true, input)).json()).error.code).toBe(-32000);
});
