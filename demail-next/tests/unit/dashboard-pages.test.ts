import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { renderToReadableStream } from "react-dom/server";
import { translator } from "@/lib/i18n";
import { workflowDb, id, other } from "./workflow-db";

vi.mock("@/lib/org", async original => ({
  ...await original<typeof import("@/lib/org")>(), getOrgContext: async () => ({
    ...db.ctx, org, orgs: [org], role: db.ctx.canWrite ? "owner" : "viewer", confirmed: true,
    user: { id: other, email: "member@example.org", user_metadata: {} },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));
vi.mock("@/lib/i18n/server", () => ({ getLocale: async () => language, getT: async () => translator(language) }));
vi.mock("next/headers", () => ({ cookies: async () => new Map(), headers: async () => new Headers() }));
vi.mock("next/navigation", async original => ({
  ...await original<typeof import("next/navigation")>(), useRouter: () => ({}), usePathname: () => "/app",
}));

const org = { id: "org", name: "Pilot workspace", is_agency: true, via_agency: false, agency_id: null };
let db: ReturnType<typeof workflowDb>;
let language: "en" | "hu";
const network = vi.fn(() => { throw Error("Unexpected network access"); });
beforeEach(() => {
  language = "en";
  db = workflowDb();
  vi.stubGlobal("fetch", network.mockClear());
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.example.org");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.org");
  vi.spyOn(db.client.auth, "getUser").mockResolvedValue({
    data: { user: { id: other, email: "member@example.org", user_metadata: {}, app_metadata: {}, aud: "authenticated", created_at: "2026-03-01" } }, error: null,
  });
  Object.assign(db.rows, {
    "GET:pipelines": [{ id, name: "Sales" }],
    "GET:pipeline_stages": [{ id: other, pipeline_id: id, name: "New opportunity", color: "#0284c7", position: 1 }],
    "GET:campaigns": [{ id, name: "Spring outreach", status: "draft", timezone: "UTC", send_days: 62, send_start: "09:00", send_end: "16:00", created_at: "2026-03-01" }],
    "GET:contacts": [{ id, first_name: "Ana", last_name: "Example", email: "ana@example.org", company: "Pilot", custom_fields: {}, subscribed: true, created_at: "2026-03-01" }],
    "GET:campaign_dispatch_control": [{ held: true }],
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  expect(network).not.toHaveBeenCalled();
});

const pages = {
  "agency": () => import("@/app/app/agency/page"),
  "analytics": () => import("@/app/app/analytics/page"),
  "automations": () => import("@/app/app/automations/page"),
  "campaigns/[id]": () => import("@/app/app/campaigns/[id]/page"),
  "campaigns/guided": () => import("@/app/app/campaigns/guided/page"),
  "campaigns/new": () => import("@/app/app/campaigns/new/page"),
  "campaigns": () => import("@/app/app/campaigns/page"),
  "contacts/[id]": () => import("@/app/app/contacts/[id]/page"),
  "contacts/import": () => import("@/app/app/contacts/import/page"),
  "contacts/new": () => import("@/app/app/contacts/new/page"),
  "contacts": () => import("@/app/app/contacts/page"),
  "deals/meetings/new": () => import("@/app/app/deals/meetings/new/page"),
  "deals/meetings": () => import("@/app/app/deals/meetings/page"),
  "deals/new": () => import("@/app/app/deals/new/page"),
  "deals": () => import("@/app/app/deals/page"),
  "deals/stages": () => import("@/app/app/deals/stages/page"),
  "deals/tasks": () => import("@/app/app/deals/tasks/page"),
  "deliverability": () => import("@/app/app/deliverability/page"),
  "forms": () => import("@/app/app/forms/page"),
  "leads": () => import("@/app/app/leads/page"),
  "mailboxes/connect/smtp": () => import("@/app/app/mailboxes/connect/smtp/page"),
  "mailboxes/import": () => import("@/app/app/mailboxes/import/page"),
  "mailboxes": () => import("@/app/app/mailboxes/page"),
  "mailboxes/plan": () => import("@/app/app/mailboxes/plan/page"),
  "notifications": () => import("@/app/app/notifications/page"),
  ".": () => import("@/app/app/page"),
  "segments/new": () => import("@/app/app/segments/new/page"),
  "segments": () => import("@/app/app/segments/page"),
  "settings/ai": () => import("@/app/app/settings/ai/page"),
  "settings/api": () => import("@/app/app/settings/api/page"),
  "settings/audit": () => import("@/app/app/settings/audit/page"),
  "settings/billing": () => import("@/app/app/settings/billing/page"),
  "settings/branding": () => import("@/app/app/settings/branding/page"),
  "settings/crm": () => import("@/app/app/settings/crm/page"),
  "settings/data": () => import("@/app/app/settings/data/page"),
  "settings/enrichment": () => import("@/app/app/settings/enrichment/page"),
  "settings/health": () => import("@/app/app/settings/health/page"),
  "settings/members": () => import("@/app/app/settings/members/page"),
  "settings/move": () => import("@/app/app/settings/move/page"),
  "settings/profile": () => import("@/app/app/settings/profile/page"),
  "settings/security": () => import("@/app/app/settings/security/page"),
  "settings/slack": () => import("@/app/app/settings/slack/page"),
  "settings/webhooks": () => import("@/app/app/settings/webhooks/page"),
  "settings/workspace": () => import("@/app/app/settings/workspace/page"),
  "suppression": () => import("@/app/app/suppression/page"),
  "templates/new": () => import("@/app/app/templates/new/page"),
  "templates": () => import("@/app/app/templates/page"),
  "unibox/compose": () => import("@/app/app/unibox/compose/page"),
  "unibox": () => import("@/app/app/unibox/page"),
  "website": () => import("@/app/app/website/page"),
} as const;
type Page = keyof typeof pages;
const detailPages = { ...pages,
  "automations/[id]": () => import("@/app/app/automations/[id]/page"),
  "forms/[id]/submissions": () => import("@/app/app/forms/[id]/submissions/page"),
};
async function render(route: keyof typeof detailPages, searchParams: Record<string,string> = {}) {
  const page = (await detailPages[route]()).default;
  const props = { params: Promise.resolve({ id }), searchParams: Promise.resolve(searchParams) };
  const view = await page(props);
  const errors: unknown[] = [];
  const stream = await renderToReadableStream(view, { onError: e => { errors.push(e); } });
  await stream.allReady;
  const html = await new Response(stream).text();
  if (errors.length) throw errors[0];
  return html;
}

// Stable page-specific landmarks for a workspace with no connected providers.
const landmarks: Record<Page, string> = {
  ".": "Connect a mailbox", agency: "How access works", analytics: "Whole workspace",
  automations: "0 total", campaigns: "Spring outreach", "campaigns/[id]": "Spring outreach",
  "campaigns/guided": "Guided campaign", "campaigns/new": "New campaign",
  contacts: "ana@example.org", "contacts/[id]": "ana@example.org", "contacts/new": "Add contact",
  "contacts/import": "Upload an Excel or CSV file", deals: "Open pipeline", "deals/new": "Deal name",
  "deals/stages": "Pipeline stages", "deals/tasks": "No tasks", "deals/meetings": "Next 7 days",
  "deals/meetings/new": "Date and time", deliverability: "Bands and DNS checks",
  forms: "0 published", leads: "Find local businesses", mailboxes: "0 senders",
  "mailboxes/connect/smtp": "Connect SMTP and IMAP", "mailboxes/import": "Import mailboxes",
  "mailboxes/plan": "Preview addresses", notifications: "No notifications yet",
  segments: "No segments yet", "segments/new": "Contacts match",
  "settings/ai": "AI is off", "settings/api": "Keys", "settings/audit": "Sensitive actions",
  "settings/billing": "Demail Outreach", "settings/branding": "Custom domain", "settings/crm": "HubSpot",
  "settings/data": "Download everything", "settings/enrichment": "Enrichment is off",
  "settings/health": "whether the scheduler", "settings/members": "Invite someone",
  "settings/move": "Instantly", "settings/profile": "member@example.org",
  "settings/security": "Campaign controls", "settings/slack": "Get your Slack address",
  "settings/webhooks": "Endpoints", "settings/workspace": "Pilot workspace",
  suppression: "never receive campaign email", templates: "0 templates", "templates/new": "Insert field",
  unibox: "0 unread", "unibox/compose": "Connect an active mailbox", website: "0 views",
};

test.each(Object.keys(pages) as Page[])("renders the workspace view for %s", async route => {
  const html = await render(route);
  expect(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").includes(landmarks[route]), landmarks[route]).toBe(true);
  expect(html).not.toMatch(/NaN|Invalid Date|NEXT_REDIRECT/);
  expect(db.calls.filter(c => /^(PATCH|DELETE):/.test(c.key))).toEqual([]);
});

test("campaign editor renders step branches, merge previews and variant performance for the selected workspace", async () => {
  const stats = { step_id: other, mailbox_id: id, sent: 20, opened: 10, clicked: 2, replied: 1, bounced: 0 };
  Object.assign(db.rows, {
    "GET:campaign_steps": [
      { id: other, type: "email", position: 0, name: "First note", subject: "Hello {{first_name}}", body_plain: "Meet our team", promote_min_sample: 30 },
      { id: "delay", type: "wait", position: 1, wait_seconds: 7200 },
      { id: "visit", type: "branch", position: 2, branch_condition: "visited_site", branch_tracker_id: id, branch_path: "/pricing", yes_action: "step", yes_step_id: "end", no_action: "next" },
      { id: "end", type: "branch", position: 3, branch_condition: "always", yes_action: "end", no_action: "end" },
    ],
    "GET:site_trackers": [{ id, name: "Pilot website" }],
    "GET:campaign_branch_results": [{ step_id: "visit", outcome: "yes" }],
    "GET:campaign_step_variants": [{ id, step_id: other, label: "B", active: true, subject: "Another subject", body_plain: "Meet our team" }],
    "GET:mailboxes": [{ id, email: "sender@example.org", provider: "google", status: "active", mailbox_servers: null, mailbox_health: null }],
    "GET:campaign_mailboxes": [{ mailbox_id: id }],
    "POST:campaign_engagement": [stats],
    "POST:campaign_message_stats": [{ ...stats, variant_id: null }, { ...stats, variant_id: id }],
  });
  const html = await render("campaigns/[id]");
  for (const text of ["First note", "Hello Ana", "Another subject", "Pilot website", "/pricing", "sender@example.org", "50%"]) {
    expect(html.includes(text), text).toBe(true);
  }
  expect(db.all("POST:evaluate_step_promotion")[0].body).toEqual({ p_step: other });
  expect(Object.fromEntries(db.all("GET:campaign_steps")[0].query)).toMatchObject({ organization_id: "eq.org", campaign_id: "eq." + id });
});

test("viewers see campaign review but cannot change delivery settings or order a plan", async () => {
  db.ctx.canManage = db.ctx.canWrite = false;
  const html = await render("campaigns/[id]");
  expect(html).toContain('href="/app/campaigns/' + id + '/review"');
  expect(html).toContain("<fieldset disabled");
  await expect(render("settings/billing")).rejects.toThrow("NEXT_REDIRECT");
  await expect(render("deals/stages")).rejects.toThrow("NEXT_REDIRECT");
  expect(db.all("POST:outreach_orders")).toHaveLength(0);
});

test("active campaigns explain editing restrictions in Hungarian", async () => {
  language = "hu";
  db.rows["GET:campaigns"] = [{ id, status: "active", name: "Pilot", timezone: "UTC", send_days: 62, send_start: "09:00", send_end: "16:00" }];
  const html = await render("campaigns/[id]");
  expect(html).toContain("Szüneteltetés");
  expect(html).toContain("A lépések módosításához szüneteltesse a kampányt.");
});

test.each(["contacts/[id]", "campaigns/[id]"] as const)("returns not found when %s is unavailable", async route => {
  db.rows["GET:contacts"] = db.rows["GET:campaigns"] = [];
  await expect(render(route)).rejects.toThrow(/404/);
});

test("migration preview, active work and completion show the right operator controls", async () => {
  const job = {
    id, provider: "instantly", options: { campaign_ids: [other], campaigns: true, leads: true },
    preview: {
      campaigns: [{ id: other, name: "Pilot series", leads: 14, status: "paused" }],
      mailboxes: [{ email: "missing@example.org", name: "Team", kind: "google" }], blocklist: 3,
    },
    counts: { campaigns: 1, contacts: 14 }, progress: { phase: "leads", i: 0 },
  };
  db.rows["GET:tool_migrations"] = [{ ...job, status: "ready" }];
  const ready = await render("settings/move");
  expect(ready).toContain("Pilot series");
  expect(ready).toContain("Start the move");
  db.rows["GET:tool_migrations"] = [{ ...job, status: "running" }];
  const running = await render("settings/move");
  expect(running).toContain("Moving from Instantly");
  expect(running).not.toContain("Start the move");
  db.rows["GET:tool_migrations"] = [{ ...job, status: "done" }];
  db.rows["GET:tool_migration_campaigns"] = [{ id, campaign_id: other, name: "Pilot series", senders: ["missing@example.org"], notes: [] }];
  const done = await render("settings/move");
  expect(done).toContain("Move from Instantly finished");
  expect(done).toContain("missing@example.org");
  expect(done).toContain("/app/campaigns/" + other);
  expect(db.all("GET:tool_migration_campaigns")[0].query.get("organization_id")).toBe("eq.org");
});

test("mailboxes distinguish send-only SMTP from connected inboxes and surface paused domains", async () => {
  const sender = { id, provider: "smtp", email: "sales@example.org", status: "active", timezone: "UTC",
    warmup_enabled: false, warmup_start: "08:00", warmup_end: "16:00", send_start: "09:00", send_end: "17:00",
    daily_limit: 25, min_gap_seconds: 45, send_days: 62, warmup_language: "en" };
  const time = "2026-03-01T10:00:00Z";
  Object.assign(db.rows, {
    "GET:mailboxes": [sender, { ...sender, provider: "google", id: other, email: "team@example.org", warmup_enabled: true, warmup_started_at: time }],
    "GET:mailbox_servers": [{ mailbox_id: id, smtp_host: "smtp.example.org", imap_host: null }],
    "GET:mailbox_health": [{ mailbox_id: other, band: "paused", sent_7d: 100, bounces_7d: 10, hard_bounces_7d: 3, complaints_7d: 0 }],
    "GET:mailbox_health_events": [{ mailbox_id: other, to_band: "paused", created_at: time }],
    "GET:warmup_messages": [{ sender_mailbox_id: other, placement: "inbox", sent_at: time }],
    "GET:dnsbl_results": [{ domain: "example.org", list: "Sample list", kind: "domain", status: "listed", checked_at: time }],
    "GET:dnsbl_pauses": [{ domain: "example.org", active: true, paused_at: time }],
  });
  const boxes = await render("mailboxes");
  expect(boxes).toContain("sales@example.org");
  expect(boxes).toContain("team@example.org");
  expect(boxes).toContain("Needs IMAP");
  const health = await render("deliverability");
  expect(health).toContain("Sample list");
  expect(health).toContain("Cold sending from its mailboxes is paused");
  expect(health).toContain("team@example.org");
});

test("automation branches and run history remain visible to viewers without edit controls", async () => {
  const graph = { version: 1, trigger: { type: "contact_created" }, start: "split", nodes: [
    { id: "split", kind: "condition", test: { type: "random_split", percent: 50 }, yes: "delay", no: null },
    { id: "delay", kind: "wait", minutes: 5, next: null },
  ] };
  db.rows["GET:automations"] = [{ id, name: "Welcome flow", enabled: true, graph, trigger_type: graph.trigger.type, max_runs_per_contact_per_day: 2 }];
  db.rows["GET:automation_runs"] = [{ id: other, contact_id: id, created_at: "2026-03-01", status: "failed", error: "Stopped early", log: [{ node: "split", note: "Selected delay" }] }];
  const editor = await render("automations/[id]");
  expect(editor).toContain('name="name"');
  expect(editor).toContain("50%");
  db.ctx.canWrite = false;
  const viewer = await render("automations/[id]");
  expect(viewer).toContain("Welcome flow");
  expect(viewer).toContain("Selected delay");
  expect(viewer).not.toContain('name="name"');
});

test("submission history escapes and limits visitor answers, showing stored files once", async () => {
  db.rows["GET:forms"] = [{ id, name: "Demo request", fields: [] }];
  db.rows["GET:form_submissions"] = [{ id: other, contact_id: id, created_at: "2026-03-01", consented: true,
    answers: { consent: true, note: "<script>visitor</script>", long: "x".repeat(301), upload: "untrusted path" } }];
  db.rows["GET:form_files"] = [{ id, submission_id: other, field_key: "upload", original_name: "sample.pdf", size_bytes: 4096, content_type: "application/pdf" }];
  const html = await render("forms/[id]/submissions", { page: "-4" });
  expect(html).toContain("&lt;script&gt;visitor");
  expect(html).toContain("x".repeat(300) + "...");
  expect(html).toContain("ana@example.org");
  expect(html).toContain("sample.pdf");
  expect(html).not.toContain("untrusted path");
  expect(db.all("GET:form_submissions")[0].query.get("offset")).toBe("0");
});
