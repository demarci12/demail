import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Database } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { ProviderError } from "@/lib/migrate/http";
import { openTool, runMigrateTick } from "@/lib/migrate/run";
import type { Session } from "@/lib/migrate/types";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/crypto/secretbox", () => ({
  openFor: (purpose: string, value: string) => {
    if (purpose !== "migration-key" || value !== "sealed") throw Error();
    return "test-key";
  },
}));

const email = "a@example.org";
const campaign = { id: "c", name: "One", status: "draft", leads: null } as const;
const stat = { email, steps: 1, replied: true, bounced: false, unsubscribed: false };
const empty = { items: [], next: null };
const now = Date.parse("2026-01-01T00:00:00Z");
const base = {
  id: "job", organization_id: "org", lease_token: "lease", status: "running",
  provider: "instantly", authorized: true, key_sealed: "sealed", attempts: 1,
  options: { blocklist: true }, progress: {}, preview: {},
};
const calls: { key: string; url: URL; body: Record<string, unknown> }[] = [];
const all = (key: string) => calls.filter(c => c.key === key);
const patches = () => all("PATCH").map(c => c.body);
const last = () => patches().at(-1);
let jobs: unknown[];
let session: Session;
let fault: string;
let stale: string;
const open = vi.fn(() => session);
const tick = () => runMigrateTick({ open });

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(now);
  vi.spyOn(console, "error").mockImplementation(() => {});
  open.mockClear();
  calls.length = 0;
  jobs = [base];
  fault = stale = "";
  session = {
    check: vi.fn(), campaigns: async () => [campaign], mailboxes: async () => [],
    countBatch: 1, leadCounts: async () => ({ c: 2.7 }), looseLeads: false,
    campaign: async id => ({
      id, name: "One", stopOnReply: true, trackOpens: false, trackClicks: false,
      schedule: null, dailyLimit: null, steps: [], notes: [], senders: [{ email, name: "" }],
    }),
    blocklist: async () => empty, leads: async () => empty,
  };
  const admin = createClient<Database>("https://db.example.org", "mock", {
    auth: { persistSession: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      const key = init?.method === "PATCH" ? "PATCH" : url.pathname.split("/").pop()!;
      const body = JSON.parse(String(init?.body ?? "{}"));
      calls.push({ key, url, body });
      if (fault === "missing-code" && key === "import_tool_blocklist") return Response.json({ message: "failed" }, { status: 400 });
      if (fault === "empty-history" && key === "tool_migration_leads") return new Response(null, { status: 204 });
      if (key === fault) return Response.json({ code: "offline" }, { status: 400 });
      if (key === "claim_tool_migration") return Response.json(jobs.splice(0, 1));
      if (key === "PATCH") return Response.json(key === stale ? [] : [{ id: "job" }]);
      if (key === "tool_migrations") return Response.json({ counts: { campaigns_skipped: 2 } });
      if (key === "tool_migration_leads") return Response.json([stat]);
      return Response.json(key !== stale);
    } },
  });
  vi.mocked(createAdminClient).mockReturnValue(admin);
});
afterEach(() => { vi.restoreAllMocks(); });

test("opens both connectors without contacting the provider", () => {
  expect(openTool("instantly", "test").looseLeads).toBe(true);
  expect(openTool("smartlead", "test").looseLeads).toBe(false);
});

test("respects a spent budget and surfaces claim failures", async () => {
  expect(await runMigrateTick({ budgetMs: 0 })).toEqual({ jobs: 0 });
  expect(calls).toHaveLength(0);
  fault = "claim_tool_migration";
  await expect(tick()).rejects.toThrow("Could not claim");
});

test("rejects revoked memberships, missing and unreadable credentials before opening a provider", async () => {
  jobs = [{ authorized: false }, { key_sealed: null }, { provider: "other" }, { key_sealed: "bad" }]
    .map(change => ({ ...base, ...change }));
  expect(await tick()).toEqual({ jobs: 4 });
  expect(open).not.toHaveBeenCalled();
  expect(patches().map(p => p.error)).toEqual(["member_gone", "key_missing", "key_missing", "key_missing"]);
  for (const { body, url } of all("PATCH")) {
    expect(body).toMatchObject({ status: "failed", lease_token: null, lease_until: null });
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ id: "eq.job", lease_token: "eq.lease", status: "eq.running" });
  }
});

test("checkpoints preview pages, tolerates unavailable counts and releases the ready preview", async () => {
  jobs = [{ ...base, status: "scanning" }];
  session.campaigns = async () => [campaign, { ...campaign, id: "b" }];
  session.mailboxes = async () => [{ email, name: " Alice ", kind: "smtp" }];
  session.leadCounts = async ([id]) => {
    if (id === "b") throw new ProviderError("bad");
    return { c: 2.7 };
  };
  session.blocklist = async cursor => ({ items: [{ value: email, domain: false }], next: cursor ? null : "more" });
  await tick();
  expect(open).toHaveBeenCalledWith("instantly", "test-key", { deadline: now + 20000 });
  expect(patches().map(p => p.progress)).toEqual([
    { phase: "mailboxes" }, { phase: "counts", i: 0 }, { phase: "counts", i: 1 },
    { phase: "blocklist", page: null }, { phase: "blocklist", page: "more" }, {},
  ]);
  expect(last()).toMatchObject({ status: "ready", lease_token: null, attempts: 0, preview: {
    campaigns: [{ leads: 2 }, { leads: null }], mailboxes: [{ name: "Alice" }], blocklist: 2, blocklist_more: false,
  } });
});

test("resumes a capped blocklist preview without requesting another page", async () => {
  jobs = [{ ...base, status: "scanning", progress: { phase: "counts" }, preview: { blocklist: 9999 } }];
  session.blocklist = async () => ({ items: [{ value: email, domain: false }], next: "more" });
  await tick();
  expect(last()).toMatchObject({ status: "ready", preview: { blocklist: 10000, blocklist_more: true } });
});

test("a reclaimed final blocklist checkpoint only retries completion, including index zero", async () => {
  session.blocklist = vi.fn(async (cursor) => ({
    items: [{ value: "@Example.org", domain: false }], next: cursor ? null : "more",
  }));
  stale = "PATCH";
  await tick();
  const pages = all("import_tool_blocklist");
  expect(pages).toHaveLength(2);
  expect(pages[1].body).toMatchObject({ p_migration: "job", p_token: "lease",
    p_rows: [{ value: "example.org", domain: true }], p_progress: { phase: "blocklist", i: 0 } });
  stale = "";
  jobs = [{ ...base, progress: pages[1].body.p_progress, lease_token: "new" }];
  await tick();
  expect(session.blocklist).toHaveBeenCalledTimes(2);
  expect(all("import_tool_blocklist")).toHaveLength(2);
  expect(last()).toMatchObject({ status: "done", error: null });
});

const selected = { campaigns: true, leads: true, campaign_ids: ["c"] };
const preview = { campaigns: [campaign], mailboxes: [{ email, name: "Alice" }] };

test("imports suppressions before drafts and statistics before leads, scoped to the job and workspace", async () => {
  jobs = [{ ...base, options: { ...selected, blocklist: true }, preview }];
  session.stats = async (_, cursor) => ({ items: [stat, { ...stat, email: "x".repeat(321) }], next: cursor ? null : "more" });
  const lookups: unknown[] = [];
  session.leads = async (_, cursor, lookup) => {
    lookups.push(await lookup([]), await lookup([email]));
    return { items: [
      { email, first_name: " Ana ", last_name: "", company: "", phone: "", custom: {}, state: "held" },
    ], next: cursor ? null : "rest" };
  };
  await tick();
  expect(calls.map(c => c.key)).toEqual([
    "claim_tool_migration", "import_tool_blocklist", "import_tool_campaign",
    "save_tool_lead_stats", "save_tool_lead_stats", "tool_migration_leads", "import_tool_leads",
    "tool_migration_leads", "import_tool_leads", "PATCH", "claim_tool_migration",
  ]);
  expect(all("save_tool_lead_stats")[0].body.p_rows).toEqual([stat]);
  expect(lookups).toEqual([new Map(), new Map([[email, stat]]), new Map(), new Map([[email, stat]])]);
  expect(Object.fromEntries(all("tool_migration_leads")[0].url.searchParams)).toMatchObject({
    migration_id: "eq.job", organization_id: "eq.org", source_id: "eq.c",
  });
  expect(all("import_tool_leads")[0].body).toMatchObject({
    p_source: "c", p_rows: [{ email, first_name: "Ana", state: "held" }],
    p_progress: { phase: "leads", i: 0, page: "rest", stats: true },
  });
  expect(last()).toMatchObject({ status: "done" });
});

test("skips refused drafts and missing contact history without treating leads as new", async () => {
  jobs = [{ ...base, options: selected, preview }];
  session.campaign = async () => { throw new ProviderError("not_found"); };
  session.stats = async () => { throw new ProviderError("bad"); };
  session.leads = vi.fn();
  await tick();
  expect(session.leads).not.toHaveBeenCalled();
  expect(patches()[0].counts).toEqual({ campaigns_skipped: 3 });
  expect(patches()[1].counts).toMatchObject({ lead_lists_skipped: 1 });
  expect(last()).toMatchObject({ status: "done" });
});

test("never imports loose leads from a truncated preview or partial selection", async () => {
  session.looseLeads = true;
  const ids: (string | null)[] = [];
  session.leads = async id => { ids.push(id); throw new ProviderError("bad"); };
  const options = { ...selected, campaigns: false };
  jobs = [{ ...base, options, preview: { ...preview, truncated: true } },
    { ...base, options, preview: { campaigns: [campaign, { ...campaign, id: "b" }] } },
    { ...base, options, preview }];
  await tick();
  expect(ids).toEqual(["c", "c", "c", null]);
  expect(patches().at(-2)?.counts).toEqual({ campaigns_skipped: 2 });
});

test("handles empty selections and standalone loose leads", async () => {
  jobs = [{ ...base, options: {} }, { ...base, options: { leads: true } }];
  session.looseLeads = true;
  session.leads = async (_, __, lookup) => { await lookup([email]); return empty; };
  await tick();
  expect(all("tool_migration_leads")).toHaveLength(0);
  expect(all("import_tool_leads")[0].body.p_source).toBe("");
  expect(patches().map(p => p.status)).toEqual(["done", "done"]);
});

test("does not settle after another worker takes over", async () => {
  stale = "import_tool_blocklist";
  await tick();
  expect(patches()).toEqual([]);
});

test.each([
  ["key", "key"], ["forbidden", "forbidden"], ["bad", "bad_reply"], ["unavailable", "unavailable"],
] as const)("settles %s after repeated failure", async (kind, error) => {
  jobs = [{ ...base, attempts: 20 }];
  session.blocklist = async () => { throw new ProviderError(kind); };
  await tick();
  expect(last()).toMatchObject({ status: "failed", error });
});

test.each([
  ["rate", 92000, 92000], ["deadline", 0, 0], ["unavailable", 0, 30000],
] as const)("resets attempt budget after progress on %s", async (kind, wait, delay) => {
  jobs = [{ ...base, attempts: 20 }];
  session.blocklist = async cursor => {
    if (cursor) throw new ProviderError(kind, wait);
    return { ...empty, next: "more" };
  };
  await tick();
  expect(last()).toEqual({ lease_token: null, lease_until: null, next_run_at: new Date(now + delay).toISOString() });
});

test("releases a finished time slice after saving the current page", async () => {
  session.blocklist = async () => {
    vi.mocked(Date.now).mockReturnValue(now + 40000);
    return { ...empty, next: "more" };
  };
  await tick();
  expect(all("claim_tool_migration")).toHaveLength(1);
  expect(last()?.next_run_at).toBe(new Date(now + 40000).toISOString());
});

test("backs off database failures and stops retrying after five attempts", async () => {
  jobs = [{ ...base, attempts: 2 }, { ...base, attempts: 5 }];
  fault = "import_tool_blocklist";
  await tick();
  expect(patches()[0].next_run_at).toBe(new Date(now + 60000).toISOString());
  expect(last()).toMatchObject({ status: "failed", error: "internal" });
});

test("a failed skip or history read cannot advance a lead checkpoint", async () => {
  const job = { ...base, attempts: 5, preview, options: { ...selected, campaigns: false } };
  jobs = [job];
  session.leads = async () => { throw new ProviderError("bad"); };
  fault = "tool_migrations";
  await tick();
  jobs = [job];
  session.leads = async (_, __, lookup) => { await lookup([email]); return empty; };
  fault = "tool_migration_leads";
  await tick();
  expect(patches().map(p => p.error)).toEqual(["internal", "internal"]);
  expect(all("import_tool_leads")).toHaveLength(0);
});

test("a failed preview save and release leave recovery to lease expiry", async () => {
  jobs = [{ ...base, status: "scanning" }];
  fault = "PATCH";
  await tick();
  expect(all("PATCH")).toHaveLength(2);
  expect(last()?.next_run_at).toBe(new Date(now + 30000).toISOString());
});

test("uses the built-in connector for a completed selection without any provider request", async () => {
  jobs = [{ ...base, options: {} }];
  expect(await runMigrateTick()).toEqual({ jobs: 1 });
  expect(last()).toMatchObject({ status: "done" });
});

test("can finish a standalone exclusion list immediately", async () => {
  await tick();
  expect(patches()).toHaveLength(1);
  expect(last()).toMatchObject({ status: "done" });
});

test("handles a missing mailbox name and absent lead history", async () => {
  jobs = [{ ...base, options: selected, preview: { campaigns: [campaign] } }];
  fault = "empty-history";
  let found: unknown;
  session.leads = async (_, __, lookup) => { found = await lookup([email]); return empty; };
  await tick();
  expect(found).toEqual(new Map());
  expect(all("import_tool_campaign")[0].body.p_campaign).toMatchObject({ senders: [email] });
  expect(last()).toMatchObject({ status: "done" });
});

test("unknown errors and missing database codes still produce a bounded retry", async () => {
  fault = "missing-code";
  await tick();
  expect(console.error).toHaveBeenCalledWith("tool migration step failed", "Could not save imported data (unknown)");
  jobs = [base];
  session.blocklist = () => Promise.reject("private value");
  await tick();
  expect(console.error).toHaveBeenLastCalledWith("tool migration step failed", "unknown error");
  expect(patches().map(p => p.next_run_at)).toEqual(Array(2).fill(new Date(now + 30000).toISOString()));
});
