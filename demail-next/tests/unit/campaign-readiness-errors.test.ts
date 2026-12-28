import { createClient } from "@supabase/supabase-js";
import { test, expect, vi } from "vitest";
import { scopedDb } from "@/lib/api/scope";
import { inspectCampaignLaunch } from "@/lib/api/campaigns";
import { inspectSequencePlan } from "@/lib/api/campaign-plan";
import { planCampaignSequence } from "@/lib/campaign-brief";
import { readCampaignPersonalization, readCampaignStructure } from "@/lib/api/campaign-readiness";
import { campaignMetadataWriteFail, transition } from "@/lib/api/campaign-state";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
const id = "11111111-1111-4111-8111-111111111111";
const step = { id, position: 0, name: null, type: "email", subject: "Hello", body_plain: "Thanks",
  body_html: null, campaign_step_variants: [] };
const failure = (code = "denied") => Response.json({ code, message: "Rejected" }, { status: 409 });
const rows = (items: unknown[], count: number | null = items.length) =>
  Response.json(items, { headers: count === null ? {} : { "content-range": "*/" + count } });
const mail = { mailboxes: { provider: "google", mailbox_servers: null, mailbox_health: null } };
type Route = "audience" | "campaign" | "policy" | "graph" | "copy" | "senders" | "active" | "merge" | "update";
function setup(overrides: Partial<Record<Route, () => Response>> = {}) {
  const calls: Route[] = [];
  const client = createClient("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      const respond = (name: Route, defaultValue: Response) => {
        calls.push(name);
        return overrides[name]?.() ?? defaultValue;
      };
      switch (url.pathname.split("/").pop()) {
        case "campaign_audience_readiness": return respond("audience", rows([{ enrolled: 1, active: 0, blocked_active: 0 }]));
        case "campaign_dispatch_control": return Response.json({ held: false });
        case "campaigns": return init?.method === "PATCH"
          ? respond("update", rows([])) : respond("campaign", rows([{ id, status: "paused" }]));
        case "campaign_policy_issue": return respond("policy", Response.json(null));
        case "campaign_steps": return respond(url.searchParams.get("select")?.includes("branch_condition") ? "graph" : "copy", rows([step]));
        case "campaign_mailboxes": return respond(url.searchParams.has("mailboxes.status") ? "active" : "senders", rows([mail]));
        case "campaign_missing_merge_fields": return respond("merge", rows([]));
        default: throw Error("Unexpected request");
      }
    } },
  });
  vi.mocked(createAdminClient).mockReturnValue(client as unknown as ReturnType<typeof createAdminClient>);
  return { db: scopedDb(client, id), calls };
}

test.each(["policy", "graph", "senders", "active"] as const)("failed %s reads cannot pass structural checks", async key => {
  const { db } = setup({ [key]: failure });
  await expect(readCampaignStructure(db, id)).rejects.toMatchObject({ status: 500 });
});

test.each(["graph", "senders", "active"] as const)("missing %s rows or counts remain incomplete", async key => {
  for (const result of [() => Response.json(null), () => rows([], null)]) {
    expect(await readCampaignStructure(setup({ [key]: result }).db, id)).toBeNull();
  }
});

test("inconsistent active and assigned sender counts fail closed", async () => {
  for (const active of [() => rows([mail, mail]), () => rows([], 1)]) {
    expect(await readCampaignStructure(setup({ active }).db, id)).toBeNull();
  }
  const { db } = setup({ active: () => rows([]), policy: () => Response.json("sender_dns_required") });
  expect((await readCampaignStructure(db, id))?.problems).toEqual([expect.stringContaining("SPF"), expect.stringContaining("Activate")]);
});

test("incomplete personalization and invalid totals never become clean previews", async () => {
  const copy = () => rows([{ ...step, body_plain: "{{first_name}}" }]);
  for (const merge of [() => Response.json(null), () => rows([{ total: 0 }]), () => rows([{ total: "bad" }])]) {
    expect(await readCampaignPersonalization(setup({ copy, merge }).db, id)).toBeNull();
  }
  for (const overrides of [{ copy: failure }, { copy, merge: failure }]) {
    await expect(readCampaignPersonalization(setup(overrides).db, id)).rejects.toMatchObject({ status: 500 });
  }
  const withClaims = () => rows([{ ...step, body_plain: "TODO 35% growth" }]);
  expect(await readCampaignPersonalization(setup({ copy: withClaims }).db, id)).toMatchObject({
    claims: [{ variant: "A", figure_count: 1 }], blanks: [{ variant: "A", placeholder_count: 1 }],
  });
});

test("a failed saved sequence read never recommends a blind append", async () => {
  const request = { locale: "en", goal: "meeting", campaign_id: id } as const;
  const answers = planCampaignSequence(request).fields.map(field => ({ field, value: "Hello" }));
  const { db } = setup({ campaign: () => rows([{ id, status: "draft" }]), copy: failure });
  await expect(inspectSequencePlan(db, { ...request, answers })).rejects.toMatchObject({ status: 500 });
});

test("resume rejects invalid identity, state, policy, partial reads and unfinished variants before any write", async () => {
  const { db, calls } = setup();
  await expect(transition(db, "invalid", "paused", "active")).rejects.toMatchObject({ status: 404 });
  expect(calls).toEqual([]);
  const cases: [Parameters<typeof setup>[0], number, string][] = [
    [{ campaign: failure }, 500, "processed"],
    [{ campaign: () => rows([{ status: "draft" }]) }, 409, "paused"],
    [{ graph: () => rows([], 1) }, 409, "incomplete"],
    [{ copy: () => rows([], 1) }, 409, "incomplete"],
    [{ policy: () => Response.json("workspace_paused") }, 409, "workspace"],
    [{ copy: () => rows([{ ...step, body_plain: "[insert offer]" }]) }, 409, "blanks"],
  ];
  for (const [options, status, message] of cases) {
    const state = setup(options);
    await expect(transition(state.db, id, "paused", "active")).rejects.toMatchObject({ status, message: expect.stringContaining(message) });
    expect(state.calls).not.toContain("update");
  }
});

test("write conflicts, deleted campaigns and failed status rechecks are distinct", async () => {
  expect(() => campaignMetadataWriteFail({ code: "other" })).toThrow("processed");
  for (const [db, status] of [
    [setup({ update: () => failure("PT409") }).db, 409],
    [setup({ update: failure }).db, 500],
    [setup({ campaign: () => rows([]) }).db, 404],
    [setup({ campaign: failure }).db, 500],
    [setup().db, 409],
  ] as const) {
    await expect(transition(db, id, "active", "paused")).rejects.toMatchObject({ status });
  }
  await expect(transition(setup().db, id, "paused", "active")).rejects.toThrow("resumed");
});

test("completed campaigns, inactive enrollments and unfinished copy never offer launch", async () => {
  const { db } = setup({ campaign: () => rows([{ id, status: "completed" }]), copy: () => rows([{ ...step, subject: "TODO" }]) });
  const result = await inspectCampaignLaunch(db, id, id);
  expect(result).toMatchObject({ status: "blocked", launch_handoff: null, sender_handoff: null });
  expect(result.problems).toEqual(expect.arrayContaining([
    expect.stringContaining("Completed"), expect.stringContaining("blanks"), expect.stringContaining("No enrolled"),
  ]));
  await expect(inspectCampaignLaunch(setup({ audience: failure }).db, id, id)).rejects.toMatchObject({ status: 500 });
});
