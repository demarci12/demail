import { createClient } from "@supabase/supabase-js";
import { afterEach, expect, test, vi } from "vitest";
import * as contacts from "@/app/api/v1/contacts/route";
import * as contact from "@/app/api/v1/contacts/[id]/route";
import * as labels from "@/app/api/v1/labels/route";
import * as suppression from "@/app/api/v1/suppression/route";
import * as boxes from "@/app/api/v1/mailboxes/route";
import * as plan from "@/app/api/v1/mailboxes/plan/route";
import * as mailbox from "@/app/api/v1/mailboxes/readiness/route";
import * as leads from "@/app/api/v1/leads/readiness/route";
import * as openApi from "@/app/api/v1/openapi.json/route";
import * as campaigns from "@/app/api/v1/campaigns/route";
import * as campaign from "@/app/api/v1/campaigns/[id]/route";
import * as inspect from "@/app/api/v1/campaigns/[id]/readiness/route";
import * as replies from "@/app/api/v1/campaigns/[id]/reply-threads/route";
import * as pause from "@/app/api/v1/campaigns/[id]/pause/route";
import * as resume from "@/app/api/v1/campaigns/[id]/resume/route";
import * as importStatus from "@/app/api/v1/contact-imports/[id]/route";
import * as resolve from "@/app/api/v1/campaigns/[id]/send-review/[messageId]/route";
import { createAdminClient } from "@/lib/supabase/admin";
import { bearerToken, isScope, generateKey, SCOPES } from "@/lib/api/keys";
import { encodeCursor } from "@/lib/api/pagination";
import { exportContactsCsv } from "@/lib/api/contacts";
import * as operations from "@/lib/api/campaigns";
import { changeContactLabel } from "@/lib/api/labels";
import { mailboxReadiness } from "@/lib/api/mailbox-readiness";
import { scopedDb } from "@/lib/api/scope";
import { importContactCsv, prepareContactCsv } from "@/lib/api/contact-import";

const config = vi.hoisted(() => ({ enabled: false }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/env", () => ({
  oauthProviders: () => ({ google: config.enabled, microsoft: config.enabled }),
  mailEnv: () => ({ MAILBOX_ENCRYPTION_KEY: config.enabled ? "test-key" : undefined }),
  webhookEnv: () => ({}),
}));
vi.mock("@/lib/leads/providers", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/leads/providers")>(), readGooglePlacesKey: async () => "mock",
}));
vi.mock("node:dns/promises", () => ({ resolveMx: async () => [] }));
vi.mock("@/lib/deliverability/dns", () => ({
  checkDomain: async () => ({ spf: {}, dkim: {}, dmarc: {} }), checkPortalTxt: async () => "missing",
}));
afterEach(() => { config.enabled = false; vi.unstubAllEnvs(); });
const org = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const key = generateKey();
const email = "person@example.com";
const cursor = encodeCursor({ t: "2026-01-01T00:00:00Z", id });
const failure = () => Response.json({ code: "23505", message: "private diagnostic" }, { status: 409 });

function fixture(reply: (url: URL, init?: RequestInit) => Response) {
  const calls: { url: URL; body: Record<string, unknown> }[] = [];
  const client = createClient("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      switch (url.pathname.split("/").pop()) {
        case "api_keys": return Response.json([{ id, organization_id: org, created_by: id, scopes: SCOPES, secret_hash: key.hash }]);
        case "organization_members": return Response.json([{ role: "member" }]);
        case "api_rate_hit": return Response.json(1);
        default:
          calls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
          return reply(url, init);
      }
    } },
  });
  vi.mocked(createAdminClient).mockReturnValue(client as unknown as ReturnType<typeof createAdminClient>);
  return { calls, db: scopedDb(client, org) };
}
function call(handler: typeof contacts.GET, method = "GET", body?: unknown, params: Record<string,string> = { id }, query = "") {
  return handler(new Request("https://demail.example.test/api/v1/test" + query, {
    method, headers: { authorization: "Bearer " + key.token }, body: JSON.stringify(body),
  }), { params: Promise.resolve(params) });
}

test("all collection pages pin the tenant and keep cursor filters, including empty and failed reads", async () => {
  for (const get of [contacts.GET, labels.GET, suppression.GET, boxes.GET, campaigns.GET]) {
    const { calls } = fixture(() => Response.json(null));
    expect((await call(get)).status).toBe(200);
    const query = "?limit=4&cursor=" + cursor + (get === contacts.GET ? "&email=Person%40example.com" : "");
    const response = await call(get, "GET", undefined, {}, query);
    expect(response.status).toBe(200);
    const params = calls.at(-1)!.url.searchParams;
    expect(params.get("organization_id")).toBe("eq." + org);
    expect(params.get("or")).toContain(id);
    if (get === contacts.GET) expect(params.get("email")).toBe("eq." + email);
    fixture(failure);
    expect((await call(get)).status).toBe(409);
  }
});

test("recipient writes normalize fields and keep ownership server-side", async () => {
  for (const [post, input] of [[contacts.POST, { email, custom_fields: { region: "HU" } }],
    [labels.POST, { name: "Pilot" }], [suppression.POST, { email }], [suppression.POST, { email, reason: "Request" }]] as const) {
    const { calls } = fixture(() => Response.json({ id }));
    expect((await call(post, "POST", { ...input, organization_id: id })).status).toBe(201);
    expect(calls[0].body).toMatchObject({ organization_id: org, ...input });
    if (post === suppression.POST) expect(calls[0].body.source).toBe("manual");
    fixture(failure);
    expect((await call(post, "POST", input)).status).toBe(409);
  }
});

test("contact details, edits, deletion and export distinguish absent, invalid and failed reads", async () => {
  for (const [handler, method, data, status] of [[contact.GET,"GET",undefined,200],
    [contact.PATCH,"PATCH",{ company: "Example" },200],[contact.DELETE,"DELETE",undefined,204]] as const) {
    const { calls } = fixture(() => Response.json([{ id, email }]));
    expect((await call(handler, method, data)).status).toBe(status);
    expect(calls[0].url.searchParams.get("id")).toBe("eq." + id);
    for (const params of [{} as Record<string, string>, { id: "bad" }]) expect((await call(handler, method, data, params)).status).toBe(404);
    for (const value of [[], null]) {
      fixture(() => Response.json(value));
      expect((await call(handler, method, data)).status).toBe(404);
    }
    fixture(failure);
    expect((await call(handler, method, data)).status).toBe(409);
  }
  const { db } = fixture(() => Response.json([{ id, email }]));
  expect((await exportContactsCsv(db, 10, cursor)).csv).toContain(email);
});

test("mailbox readiness separates operator setup, consent, paused health and paged candidates", async () => {
  const base = { id, provider: "smtp", status: "active", email, reply_to: null, last_synced_at: null,
    mailbox_servers: { smtp_host: "smtp.resend.com", imap_host: null }, mailbox_health: null };
  vi.stubEnv("RESEND_INBOUND_ADDRESS", undefined);
  fixture(() => Response.json([]));
  expect(await (await call(mailbox.GET)).json()).toMatchObject({
    connection_handoff: { path: null, action: "ask_instance_operator_to_enable_mailbox_connections" },
  });
  config.enabled = true;
  fixture(() => Response.json([base]));
  const incompatible = await (await call(mailbox.GET)).json();
  expect(incompatible.connection_methods).toHaveLength(3);
  expect(incompatible).toMatchObject({ campaign_sender_available: false, connection_handoff: { path: "/app/mailboxes" },
    reply_sync_evidence: { resend_setup_issue: "operator_configuration_required" } });
  const google = { ...base, provider: "google", mailbox_servers: null };
  fixture(() => Response.json([{ ...google, mailbox_health: { band: "paused" } }]));
  expect(await (await call(mailbox.GET)).json()).toMatchObject({ campaign_sender_issue: "health_paused",
    connection_handoff: { path: "/app/deliverability" } });
  fixture(url => Response.json(url.searchParams.get("offset") === "100" ? [google] : Array(100).fill(base)));
  expect(await (await call(mailbox.GET)).json()).toMatchObject({ campaign_sender_id: id, campaign_sender_available: true, connection_handoff: null });
  fixture(() => Response.json([base, google]));
  const listed = await (await call(boxes.GET)).json();
  expect(listed.data.map((m: {campaign_sender_available: boolean}) => m.campaign_sender_available)).toEqual([false,true]);
  expect(JSON.stringify(listed)).not.toContain("smtp.resend.com");
  for (const at of [0,1,2]) {
    let n = 0;
    fixture(() => n++ === at ? failure() : Response.json(null));
    expect((await call(mailbox.GET)).status).toBe(409);
  }
});

test("provider planning and lead checks stay read-only", async () => {
  const { calls } = fixture(() => Response.json([]));
  const result = await call(plan.POST, "POST", { domain: "example.com", names: ["sales"] });
  expect(await result.json()).toMatchObject({ purchase_enabled: false, inventory: [{ state: "unconfigured" }] });
  expect(calls[0].url.searchParams.get("organization_id")).toBe("eq." + org);
  expect(await (await call(leads.GET)).json()).toMatchObject({ daily_search_limit: 30, google_daily_limit: 20 });
  fixture(() => Response.json([{ google_enabled: true, google_daily_limit: 5, daily_search_limit: 7 }]));
  expect(await (await call(leads.GET)).json()).toMatchObject({ daily_search_limit: 7, google_daily_limit: 5, providers: { google: { configured: true } } });
  fixture(failure);
  expect((await call(leads.GET)).status).toBe(409);
});

test("the public contract only exposes validated revisions", () => {
  for (const [sha, git, expected] of [["bad", "abcdef123", null], ["", "abcdef123", "abcdef123"], ["012345678", "", "012345678"], ["", "", null]]) {
    vi.stubEnv("DEMAIL_RELEASE_SHA", sha!);
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", git!);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", sha ? "https://example.test" : "");
    expect(openApi.GET().headers.get("x-demail-revision")).toBe(expected);
  }
});

test("campaign routes reject incomplete context and missing records", async () => {
  fixture(() => Response.json([]));
  for (const params of [{} as Record<string, string>, { id }]) {
    for (const get of [campaign.GET, inspect.GET, replies.GET]) expect((await call(get, "GET", undefined, params)).status).toBe(404);
    expect((await call(campaign.PATCH, "PATCH", { name: "Pilot" }, params)).status).toBe(404);
    for (const post of [pause.POST, resume.POST]) expect((await call(post, "POST", {}, params)).status).toBe(404);
  }
  expect((await call(resolve.POST, "POST", {}, { id, messageId: "bad" })).status).toBe(404);
  expect((await call(replies.GET, "GET", undefined, { id }, "?limit=10")).status).toBe(404);
});

test("CSV import reports opt-outs and rejects broken or incomplete batch responses", async () => {
  const empty = prepareContactCsv("email,unsubscribed\na@example.com,true");
  const { db, calls } = fixture(() => Response.json([{ created: 1, updated: 0, skipped: 0 }]));
  expect(await importContactCsv(db, empty)).toMatchObject({ created: 0, suppressed: 1 });
  expect(calls).toEqual([]);
  const prepared = prepareContactCsv("email,company,extra\na@example.com,Team,North\nb@example.com,Short");
  expect(await importContactCsv(db, prepared)).toMatchObject({ created: 1, invalid: 1 });
  for (const reply of [failure, () => Response.json([])]) {
    await expect(importContactCsv(fixture(reply).db, prepared)).rejects.toMatchObject({ status: expect.any(Number) });
  }
});

test("auth and mailbox setup distinguish unknown scopes and inactive connections", () => {
  expect(bearerToken(null)).toBeNull();
  expect(isScope(null)).toBe(false);
  expect(isScope("contacts:unknown")).toBe(false);
  expect(isScope("contacts:write")).toBe(true);
  expect(mailboxReadiness(false, true)).toMatchObject({ state: "no_active_mailbox", next_action: "review_mailboxes" });
});

test("label association errors and missing IDs do not silently succeed", async () => {
  const absent = fixture(failure);
  for (const pair of [[undefined, id], [id, undefined]] as const) {
    await expect(changeContactLabel(absent.db, pair[0]!, pair[1]!, true)).rejects.toMatchObject({ status: 404 });
  }
  expect(absent.calls).toEqual([]);
  for (const table of ["contacts", "labels", "contact_labels"]) {
    const { db } = fixture(url => url.pathname.endsWith("/" + table) ? Response.json({ code: "denied" }, { status: 403 }) : Response.json([{ id }]));
    for (const assign of [true, false]) await expect(changeContactLabel(db, id, id, assign)).rejects.toMatchObject({ status: 500 });
  }
});

test("CSV row limits, ambiguous headers, invalid addresses and provenance", async () => {
  for (const input of ["first,last\na,b", "email,mail\na,b", "email,company\n",
    "email,company\n" + "person@example.com,Team\n".repeat(501), 'email,company\nperson@example.com,"open']) {
    expect(() => prepareContactCsv(input)).toThrow();
  }
  const input = ["email,company,phone,custom", "bad,Team,1,value",
    [email, "x".repeat(201), 1, "value"].join(","),
    ["b@example.com", "Team", "x".repeat(201), "value"].join(","),
    ["c@example.com", "Team", 1, "x".repeat(1001)].join(","),
    "d@example.com,Team,1,value"].join("\n");
  const prepared = prepareContactCsv(input);
  expect(prepared.invalid).toBe(4);
  const { db, calls } = fixture(() => Response.json([{ created: 1, updated: 0, skipped: 0 }]));
  await importContactCsv(db, prepared, { source: "Pilot", permission: "review" });
  expect(calls[0].body).toMatchObject({ p_org: org, p_origin: { source: "Pilot" } });
});

const dbError = (code: string) => Response.json({ code, message: "private diagnostic" }, { status: 400 });
const sentAt = "2026-01-01T00:00:00Z";
const receipt = { outcome: "sent", reference: "receipt", sent_at: sentAt, rfc_message_id: "sent-1" };

test("campaign resolution sends only the allowed provider evidence to the workspace RPC", async () => {
  for (const evidence of [receipt, { outcome: "not_sent", reference: "absent" }]) {
    const { calls } = fixture(() => Response.json(null));
    const r = await call(resolve.POST, "POST", evidence, { id, messageId: org });
    expect(r.status).toBe(200);
    expect(calls[0].body).toMatchObject({ p_org: org, p_campaign: id, p_message: org, p_outcome: evidence.outcome });
    if (evidence.outcome === "sent") expect(calls[0].body).toMatchObject({ p_sent_at: sentAt, p_rfc_message_id: "sent-1" });
    else expect(calls[0].body).not.toHaveProperty("p_sent_at");
  }
  for (const status of [400, 403, 404, 409, 500]) {
    fixture(() => dbError("PT" + status));
    const r = await call(resolve.POST, "POST", receipt, { id, messageId: org });
    expect(r.status).toBe(status);
    expect(await r.text()).not.toContain("private diagnostic");
  }
});

test("draft writes report a missing campaign, conflicting state and storage failure", async () => {
  for (const status of [404, 409, 500]) {
    const { db } = fixture(() => dbError("PT" + status));
    for (const run of [() => operations.appendCampaignStep(db, id, "wait", { amount: 1, unit: "days" }),
      () => operations.enrollCampaignDraft(db, id, [id]), () => operations.replaceCampaignSenders(db, id, [])]) {
      await expect(run()).rejects.toMatchObject({ status });
    }
  }
  const { db } = fixture(failure);
  await expect(operations.appendCampaignStep(db, id, "email", {})).rejects.toMatchObject({ status: 400 });
  await expect(operations.replaceCampaignSenders(db, id, [id])).rejects.toMatchObject({ status: 409 });
  await expect(operations.createCampaignDraft(db, { name: "Pilot" })).rejects.toMatchObject({ status: 409 });
  await expect(operations.getCampaign(db, id)).rejects.toMatchObject({ status: 409 });
});

test("campaign outcome windows and email previews handle missing and inaccessible records", async () => {
  const range = (db: ReturnType<typeof scopedDb>) => operations.getCampaignOutcomes(db, id, sentAt, "2026-02-01T00:00:00Z");
  const { db, calls } = fixture(() => Response.json([{ id, subject: null, body_html: null, body_plain: null }]));
  expect(await range(db)).toMatchObject({ window: { from_inclusive: sentAt, timezone: "UTC" } });
  expect(calls[0].body).toMatchObject({ p_org: org, p_campaign: id });
  expect(await operations.previewCampaignEmail(db, id, id)).toMatchObject({ data: { contact_id: null, subject: "" } });
  await expect(range(fixture(() => dbError("PT400")).db)).rejects.toMatchObject({ status: 400 });
  for (const status of [404, 500]) {
    const reply = () => status === 404 ? Response.json([]) : dbError("unavailable");
    const inaccessible = fixture(reply).db;
    await expect(range(inaccessible)).rejects.toMatchObject({ status });
    await expect(operations.previewCampaignEmail(inaccessible, id, id)).rejects.toMatchObject({ status });
    const missingContact = fixture(url => url.pathname.endsWith("/contacts") ? reply() : Response.json([{ id }])).db;
    await expect(operations.previewCampaignEmail(missingContact, id, id, id)).rejects.toMatchObject({ status });
  }
});

test("paged campaign subresources verify workspace ownership before scrolling", async () => {
  const row = { id, position: 2, mailbox_id: id, mailboxes: { status: "active" }, created_at: sentAt, last_message_at: sentAt };
  const page = (reply: () => Response) => fixture(url => url.pathname.endsWith("/campaigns") ? Response.json([{ id }]) : reply());
  const { db, calls } = page(() => Response.json([row, { ...row, position: 3, id: org, mailbox_id: org }]));
  expect(await operations.listCampaignSteps(db, id, 1, 0)).toMatchObject({ next_after_position: 2 });
  expect(await operations.listCampaignSenders(db, id, 1, org)).toMatchObject({ next_after_mailbox_id: id, data: [{ mailbox_id: id, status: "active" }] });
  for (const list of [operations.listCampaignEnrollments, operations.listCampaignSendsNeedingReview, operations.listCampaignReplyThreads]) {
    expect(await list(db, id, 1, cursor)).toMatchObject({ pagination: { has_more: true, next_cursor: cursor } });
  }
  expect(calls.every(c => c.url.searchParams.get("organization_id") === "eq." + org)).toBe(true);
  for (const list of [operations.listCampaignSteps, operations.listCampaignSenders, operations.listCampaignEnrollments,
    operations.listCampaignSendsNeedingReview, operations.listCampaignReplyThreads]) {
    expect(await list(page(() => Response.json(null)).db, id, 1)).toMatchObject({ data: [] });
    await expect(list(page(failure).db, id, 1)).rejects.toMatchObject({ status: 409 });
  }
});

test("import inspection scopes by workspace and job, exposing only committed counts", async () => {
  const counts = { id, created:2, updated:1, blocked:0, skipped:0, tagged:1 };
  const {calls} = fixture(() => Response.json([{ ...counts, next_batch:1, hashes:["private"], actor:org, touched_at:"now" }]));
  for (const params of [{},{id:"bad"}] as Record<string,string>[]) expect((await call(importStatus.GET,"GET",undefined,params)).status).toBe(404);
  expect(calls).toHaveLength(0);
  const response = await call(importStatus.GET);
  expect(await response.json()).toEqual({...counts,status:"completed",completed_batches:1,total_batches:1,last_checkpoint:"now"});
  expect(calls[0].url.searchParams.get("organization_id")).toBe("eq."+org);
  expect(calls[0].url.searchParams.get("id")).toBe("eq."+id);
  fixture(() => Response.json([]));
  expect((await call(importStatus.GET)).status).toBe(404);
  fixture(failure);
  expect((await call(importStatus.GET)).status).toBe(409);
});
