import { transition } from "@/lib/api/campaign-state";
import { inspectCampaignLaunch } from "@/lib/api/campaigns";
import { scopedDb } from "@/lib/api/scope";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { reviewCopy, reviewMergeFields, reviewPlaceholders } from "@/lib/campaign-copy-review";
import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { translator } from "@/lib/i18n";
import { launchCampaign } from "@/app/app/campaigns/actions";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/org", () => ({ getOrgContext: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getT: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Error(decodeURIComponent(url)); } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }));

const id = "11111111-1111-4111-8111-111111111111";
const variant = { id: "v", label: "B", subject: "TODO", body_plain: "Hello", active: true };
const step = { id: "s", name: null, subject: "Hello", body_plain: "Thanks", body_html: null, campaign_step_variants: [variant] };

test("incomplete copies cannot be mistaken for clean content", () => {
  const full = { data: [step], count: 1, error: null };
  expect(reviewPlaceholders(reviewCopy(full)!)).toEqual(["TODO"]);
  expect(reviewCopy({ ...full, count: null })).toBeNull();
  expect(reviewCopy({ ...full, data: [{ ...step, campaign_step_variants: null }] })).toBeNull();
  expect(reviewCopy({ ...full, data: [{ ...step, campaign_step_variants: [{ label: "B" }] }] })).toBeNull();
});

test("shared field sets cost one lookup per review and concurrency stays bounded", async () => {
  const checks = [[], ["b", "a"], ["a", "b", "b"], ...Array.from({ length: 10 }, (_, i) => [String(i)])].map(fields => ({ fields }));
  let pending = 0, peak = 0;
  const read = vi.fn(async (fields: string[]) => {
    peak = Math.max(peak, ++pending);
    await Promise.resolve();
    pending--;
    return [{ fields }];
  });
  const results = await reviewMergeFields(checks, read);
  expect(read).toHaveBeenCalledTimes(11);
  expect(peak).toBe(5);
  expect(results?.[0].rows).toEqual([]);
  expect(results?.[1].rows).toEqual(results?.[2].rows);
  expect(await reviewMergeFields(checks, async () => null)).toBeNull();
});

test.each([
  ["denied", "Could not load", 0],
  ["truncated", "Could not load", 0],
  ["empty", "Could not load", 0],
  ["unfinished", "TODO", 0],
  ["held", "across all workspaces", 0],
  ["unavailable", "Could not verify campaign sending", 0],
  ["inactive", "Campaign is active", 1],
] as const)("launch with %s copy makes only the expected status writes", async (mode, message, expected) => {
  let writes = 0;
  const client = createClient("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async (input, init) => {
      const table = new URL(String(input)).pathname.split("/").pop();
      if (init?.method === "PATCH") writes++;
      if (table === "campaign_dispatch_control") return Response.json({ held: mode === "unavailable" ? "false" : mode === "held" });
      if (table === "campaigns") return Response.json([{ id, status: "draft" }]);
      if (table === "campaign_policy_issue") return Response.json(null);
      const headers = { "content-range": "0-0/1" };
      if (table === "campaign_mailboxes") return Response.json([{ mailboxes: { provider: "google", mailbox_servers: null, mailbox_health: null } }], { headers });
      if (table !== "campaign_steps") throw Error("Unexpected read");
      if (mode === "denied") return Response.json({ message: "denied" }, { status: 403 });
      if (mode === "empty") return Response.json([], { headers: { "content-range": "*/0" } });
      if (mode === "truncated") headers["content-range"] = "0-0/2";
      return Response.json([{ ...step, campaign_step_variants: [{ ...variant, active: mode === "unfinished" }] }], { headers });
    } },
  });
  vi.mocked(createAdminClient).mockReturnValue(client as unknown as ReturnType<typeof createAdminClient>);
  vi.mocked(getOrgContext).mockResolvedValue({ supabase: client, org: { id }, user: { id }, canWrite: true } as unknown as Awaited<ReturnType<typeof getOrgContext>>);
  vi.mocked(getT).mockResolvedValue(translator("en"));
  await expect(launchCampaign(id)).rejects.toThrow(message);
  expect(writes).toBe(expected);
});

test("REST and MCP review rejects inconsistent audience counts and exposes only aggregate merge warnings", async () => {
  const valid = { enrolled: 4, active: 3, blocked_active: 1 };
  let audience = [valid];
  let held: boolean | null = false;
  let reads = 0;
  const client = createClient("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async input => {
      const headers = { "content-range": "0-0/1" };
      const table = new URL(String(input)).pathname.split("/").pop();
      switch (table) {
        case "campaign_dispatch_control": return Response.json({ held });
        case "campaigns": return Response.json([{ id, status: "draft" }]);
        case "campaign_policy_issue": return Response.json(null);
        case "campaign_audience_readiness": return Response.json(audience);
        case "campaign_mailboxes": return Response.json([{ mailboxes: { provider: "google", mailbox_servers: null, mailbox_health: null } }], { headers });
        case "campaign_steps": return Response.json([{ ...step, position: 1, type: "email", subject: "{{first_name}}",
          campaign_step_variants: [{ ...variant, subject: "{{first_name}}" }] }], { headers });
        case "campaign_missing_merge_fields":
          reads++;
          return Response.json([{ email: "private@example.test", total: 1, missing: ["first_name"] }]);
        default: throw Error("Unexpected read");
      }
    } },
  });
  vi.mocked(createAdminClient).mockReturnValue(client as unknown as ReturnType<typeof createAdminClient>);
  const inspect = () => inspectCampaignLaunch(scopedDb(client, id), id, id);
  const review = await inspect();
  expect(reads).toBe(1);
  expect(review).toMatchObject({ status: "checks_passed", eligible_active_enrollments: 2,
    personalization_warnings: [{ variant: "A" }, { variant: "B" }] });
  expect(JSON.stringify(review)).not.toContain("private@example.test");
  expect(review).toMatchObject({ audience_state: "partially_blocked",
    audience_handoff: { select_workspace_id: id, path: `/app/campaigns/${id}/review#blocked-contacts`, retry_tool: "inspect_campaign_launch" } });
  held = true;
  expect(await inspect()).toMatchObject({ status: "blocked", dispatch_status: "held", launch_handoff: null });
  held = null;
  expect(await inspect()).toMatchObject({ status: "incomplete", dispatch_status: "unavailable", launch_handoff: null });
  held = false;
  audience = [{ ...valid, blocked_active: valid.active }];
  expect(await inspect()).toMatchObject({ audience_state: "all_blocked", launch_handoff: null, eligible_active_enrollments: 0 });
  audience = [{ ...valid, blocked_active: 0 }];
  expect(await inspect()).toMatchObject({ audience_state: "clear", audience_handoff: null });
  for (audience of [[], [valid, valid], [{ ...valid, active: 5 }], [{ ...valid, blocked_active: 4 }], [{ ...valid, active: -1 }]]) {
    expect(await inspect()).toMatchObject({ status: "incomplete", launch_handoff: null });
  }
});

test("resume rechecks dispatch after authorization and pause remains available during an outage", async () => {
  let held: boolean | null = true;
  let visible = false;
  let controls = 0;
  const writes: string[] = [];
  const client = createClient("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async (input, init) => {
      const headers = { "content-range": "0-0/1" };
      const url = new URL(String(input));
      switch (url.pathname.split("/").pop()) {
        case "campaigns":
          if (init?.method === "PATCH") writes.push(JSON.parse(String(init.body)).status);
          return Response.json(visible ? [{ id, status: "paused" }] : []);
        case "campaign_dispatch_control":
          controls++;
          return held === null ? Response.json({ message: "private details" }, { status: 403 }) : Response.json({ held });
        case "campaign_policy_issue": return Response.json(null);
        case "campaign_mailboxes": return Response.json([{ mailboxes: { provider: "google", mailbox_servers: null, mailbox_health: null } }], { headers });
        case "campaign_steps": return Response.json([{ ...step, position: 1, type: "email", campaign_step_variants: [] }], { headers });
        default: throw Error("Unexpected read");
      }
    } },
  });
  vi.mocked(createAdminClient).mockReturnValue(client as unknown as ReturnType<typeof createAdminClient>);
  const db = scopedDb(client, id);
  const resume = () => transition(db, id, "paused", "active");
  await expect(resume()).rejects.toMatchObject({ status: 404 });
  expect(controls).toBe(0);
  visible = true;
  await expect(resume()).rejects.toMatchObject({ status: 409, message: expect.stringContaining("across all workspaces") });
  held = null;
  await expect(resume()).rejects.toMatchObject({ status: 409, message: expect.stringContaining("Could not verify") });
  expect(writes).toEqual([]);
  await transition(db, id, "active", "paused");
  expect(controls).toBe(2);
  held = false;
  await resume();
  expect(writes).toEqual(["paused", "active"]);
});
