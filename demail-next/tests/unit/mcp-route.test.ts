import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GET, POST } from "@/app/api/mcp/route";
import { generateKey, SCOPES } from "@/lib/api/keys";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError } from "@/lib/api/errors";
import { getContact } from "@/lib/api/contacts";
import { changeContactLabel } from "@/lib/api/labels";
import { enrollCampaignDraft, replaceCampaignSenders } from "@/lib/api/campaigns";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api/contacts", () => ({
  getContact: vi.fn(), createContact: () => ({}), updateContact: () => ({}),
  listContacts: () => [], exportContactsCsv: () => ({ csv: "" }),
}));
vi.mock("@/lib/api/campaigns", () => ({
  listCampaigns: () => [], listCampaignEnrollments: () => [], listCampaignSteps: () => [],
  listCampaignSendsNeedingReview: () => [], listCampaignSenders: () => [], listCampaignReplyThreads: () => [],
  getCampaign: () => ({}), getCampaignOutcomes: () => ({}), inspectCampaignLaunch: () => ({}),
  previewCampaignEmail: () => ({}), appendCampaignStep: () => ({}), createCampaignDraft: () => ({}),
  enrollCampaignDraft: vi.fn().mockResolvedValue({}), replaceCampaignSenders: vi.fn().mockResolvedValue({}),
  resolveCampaignSend: () => ({}), updateCampaignSettings: () => ({}),
}));
vi.mock("@/lib/api/labels", () => ({ changeContactLabel: vi.fn(), listLabels: () => [], createLabel: () => ({}) }));
vi.mock("@/lib/api/campaign-state", () => ({ transition: () => ({ status: 200, body: { status: "paused" } }) }));
vi.mock("@/lib/api/contact-import", async original => ({
  ...await original<typeof import("@/lib/api/contact-import")>(), importContactCsv: vi.fn().mockResolvedValue({ created: 1 }),
}));
vi.mock("@/lib/api/mailbox-readiness", () => ({ readMailboxReadiness: () => ({}) }));
vi.mock("@/lib/api/lead-readiness", () => ({ readLeadProviderReadiness: () => ({}) }));
vi.mock("@/lib/api/suppression", () => ({ listSuppression: () => [], suppressRecipient: () => ({}) }));
vi.mock("@/lib/api/mailboxes", () => ({ listMailboxes: () => [] }));
vi.mock("node:dns/promises", () => ({ resolveMx: async () => [] }));
vi.mock("@/lib/deliverability/dns", () => ({ checkDomain: async () => ({ spf: {}, dkim: {}, dmarc: {} }), checkPortalTxt: async () => "missing" }));
vi.mock("@/lib/env", () => ({ mailEnv: () => ({ MAILBOX_ENCRYPTION_KEY: "test-key" }) }));

const url = "https://app.example.org/api/mcp";
const route = { params: Promise.resolve({}) };
const key = generateKey();
const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const email = "test@example.org";
let scopes: readonly string[];
const claimed: string[] = [];
beforeEach(() => {
  scopes = SCOPES;
  claimed.length = 0;
  const client = createClient("https://db.example.org", "mock", {
    auth: { persistSession: false },
    global: { fetch: async (input, init) => {
      switch (new URL(String(input)).pathname.split("/").pop()) {
        case "api_keys": return Response.json([{ id, organization_id: id, created_by: id, scopes, secret_hash: key.hash }]);
        case "organization_members": return Response.json([{ role: "member" }]);
        case "api_rate_hit": return Response.json(1);
        case "filtered_contact_label": {
          const params = JSON.parse(String(init?.body));
          expect(params.p_org).toBe(id);
          expect(params.p_rules.conditions[0]).toMatchObject({ field: "company", value: "Team" });
          return Response.json({ matched: 3, selected: 3, would_change: 2, changed: params.p_preview ? 2 : 0, preview_id: "a".repeat(64) });
        }
        case "contact_import_checkpoints": return Response.json([{ id, next_batch: 1, hashes: ["private", "private"] }]);
        case "mailboxes": return Response.json([]);
        case "api_idempotency":
          if (init?.method === "POST") claimed.push(JSON.parse(String(init.body)).idem_key);
          return Response.json(init?.method === "GET" ? [] : [{ key_id: id }]);
        default: throw new Error("unexpected query");
      }
    } },
  });
  vi.mocked(createAdminClient).mockReturnValue(client as unknown as ReturnType<typeof createAdminClient>);
});
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });
function post(body: unknown) {
  return POST(new Request(url, { method: "POST", headers: {
    authorization: "Bearer "+key.token, "content-type": "application/json; charset=utf-8",
    origin: new URL(url).origin, "mcp-protocol-version": "2025-11-25",
  }, body: JSON.stringify(body) }), route);
}
async function rpc(method: string, params?: unknown) {
  return (await post({ jsonrpc: "2.0", id: 17, method, params })).json();
}
const call = (name: string, args?: unknown) => rpc("tools/call", { name, arguments: args });
test("MCP transport and JSON-RPC envelope reject malformed requests", async () => {
  expect(GET(new Request(url)).status).toBe(405);
  expect(GET(new Request(url, { headers: { "mcp-protocol-version": "old" } })).status).toBe(400);
  expect((await POST(new Request(url, { headers: { origin: "https://other.example.org" } }),route)).status).toBe(403);
  expect((await POST(new Request(url),route)).status).toBe(415);
  expect((await post({})).status).toBe(400);
  expect((await post({ jsonrpc: "2.0", method: "ping" })).status).toBe(400);
  expect((await post({ jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
  expect(await rpc("ping")).toMatchObject({ id: 17, result: {} });
  expect((await rpc("unknown")).error.code).toBe(-32601);
  expect((await rpc("initialize")).error.code).toBe(-32602);
  expect((await rpc("initialize",{ protocolVersion: "2025-03-26" })).result.protocolVersion).toBe("2025-03-26");
  expect((await rpc("initialize",{ protocolVersion: "unknown" })).result.protocolVersion).toBe("2025-11-25");
  expect((await call("get_contact",{})).error.code).toBe(-32602);
});
test("MCP scopes filter tools and keep the RPC ID on personalized preview denials", async () => {
  scopes = ["campaigns:read"];
  const list = (await rpc("tools/list")).result.tools.map((tool: { name: string }) => tool.name);
  expect(list).toContain("preview_campaign_email");
  expect(list).not.toContain("get_contact");
  expect((await call("get_contact",{ id })).error.code).toBe(-32000);
  expect(await call("preview_campaign_email",{ id, step_id: id, contact_id: id })).toMatchObject({ id: 17, error: { code: -32000 } });
  expect((await call("preview_campaign_email",{ id, step_id: id })).result).toBeDefined();
});
test("MCP returns expected tool errors and redacts unexpected errors", async () => {
  const log = vi.spyOn(console,"error").mockImplementation(() => {});
  vi.mocked(getContact).mockRejectedValueOnce(new ApiError(404,"not_found","Missing"));
  expect((await call("get_contact",{ id })).result).toMatchObject({ isError: true, content: [{ text: "Missing" }] });
  for (const error of [new Error("private"), "private"]) {
    vi.mocked(getContact).mockRejectedValueOnce(error);
    expect((await call("get_contact",{ id })).error).toEqual({ code: -32603, message: "Internal error" });
  }
  expect(JSON.stringify(log.mock.calls)).not.toContain("private");
});
const ids = [id.toUpperCase(),id];
const assignment = { contact_id: id, label_id: id };
const csv = "email\n"+email;
const filtered = { filters: { company: "Team" }, operation: "add", label_id: id };
const reads = {
  preview_filtered_label: filtered,
  get_contact_import: { id },
  preview_contacts_csv: { csv },
  lead_provider_readiness: {}, mailbox_readiness: {}, plan_mailboxes: { domain: "example.org", names: ["ana"] },
  plan_campaign_sequence: { locale: "en", goal: "meeting" }, inspect_campaign_launch: { id },
  list_campaign_steps: { id }, preview_campaign_email: { id, step_id: id, contact_id: id },
  list_campaign_sends_needing_review: { id }, list_campaign_enrollments: { id }, list_campaign_senders: { id },
  get_campaign_outcomes: { id, from: "2026-01-01", until: "2026-02-01" }, list_campaign_reply_threads: { id },
  get_campaign: { id }, get_contact: { id }, list_campaigns: undefined, list_contacts: undefined,
  export_contacts_csv: undefined, list_mailboxes: undefined, list_suppression: {}, list_labels: {},
};
const writes = {
  apply_filtered_label: { ...filtered, preview_id: "a".repeat(64) },
  enroll_campaign_contacts: { id, contact_ids: ids }, replace_campaign_senders: { id, mailbox_ids: ids },
  resolve_campaign_send: { id, message_id: id, operator_confirmed: true, evidence: {
    outcome: "sent", reference: "ref", rfc_message_id: "id", sent_at: "2026-01-01T00:00:00Z",
  } },
  append_campaign_step: { id, type: "wait", step: { amount: 1, unit: "days" } },
  create_campaign_draft: { campaign: { name: "Pilot" } }, update_campaign_settings: { id, settings: { name: "Pilot" } },
  pause_campaign: { id }, import_contacts_csv: { csv }, create_contact: { contact: { email } },
  suppress_recipient: { recipient: { email } }, create_label: { label: { name: "Pilot" } },
  update_contact: { id, contact: { first_name: "Ana" } }, assign_contact_label: assignment, remove_contact_label: assignment,
};
test("every advertised tool accepts a valid call, returns consistent content and claims writes exactly once", async () => {
  vi.mocked(getContact).mockResolvedValueOnce({ data: { id } } as unknown as Awaited<ReturnType<typeof getContact>>);
  const names = (await rpc("tools/list")).result.tools.map((tool: { name: string }) => tool.name);
  expect(names.sort()).toEqual(Object.keys({ ...reads, ...writes }).sort());
  for (const [name,args] of Object.entries({ ...reads, ...writes })) {
    const response = await call(name, name in writes ? { ...args, idempotency_key: name } : args);
    expect(response, name).toMatchObject({ id: 17, result: { content: [{ type: "text" }] } });
    expect(response.result.isError,name).toBeUndefined();
    expect(JSON.parse(response.result.content[0].text), name).toEqual(response.result.structuredContent);
  }
  expect(claimed).toEqual(Object.keys(writes));
  expect(enrollCampaignDraft).toHaveBeenCalledWith(expect.anything(),id,[id]);
  expect(replaceCampaignSenders).toHaveBeenCalledWith(expect.anything(),id,[id]);
  expect(changeContactLabel).toHaveBeenNthCalledWith(1,expect.anything(),id,id,true);
  expect(changeContactLabel).toHaveBeenNthCalledWith(2,expect.anything(),id,id,false);
  expect((await call("import_contacts_csv",{ csv, origin: { source: "Pilot", permission: "review" }, idempotency_key: "origin" })).result.isError).toBeUndefined();
  for (const name of ["list_contacts","list_campaigns","list_labels","export_contacts_csv"])
    expect((await call(name,{ limit: 1 })).result.structuredContent).toBeDefined();
});

test("CSV previews require import scope and reject mapping drift before claiming a write", async () => {
  const input = { csv: "Recipient,Name\nperson@example.org,Anna Kovacs", targets: ["email","full_name"] };
  scopes = ["contacts:read"];
  expect((await call("preview_contacts_csv", input)).error.code).toBe(-32000);
  scopes = ["contacts:write"];
  const preview = (await call("preview_contacts_csv", input)).result.structuredContent;
  expect(preview).toMatchObject({ columns: input.targets, eligible_before_workspace_checks: 1 });
  expect(JSON.stringify(preview)).not.toContain("person@example.org");
  const args = { ...input, idempotency_key: "write", preview_id: preview.preview_id };
  for (const change of [{ preview_id: undefined }, { duplicate_policy: "last" }, { csv: input.csv+"!" }, { targets: ["email","ignore"] }, { origin: { source: "Pilot", permission: "review" } }]) {
    expect((await call("import_contacts_csv", { ...args, ...change })).result.isError).toBe(true);
  }
  expect(claimed).toEqual([]);
  expect((await call("import_contacts_csv", args)).result.structuredContent).toEqual({ data: { created: 1 } });
  expect(claimed).toEqual(["write"]);
});

test("filtered labels require write scope, a nonempty filter and an exact preview on apply", async () => {
  scopes = ["contacts:read"];
  expect((await call("preview_filtered_label", filtered)).error.code).toBe(-32000);
  scopes = ["contacts:write"];
  expect((await call("preview_filtered_label", { ...filtered, filters: {} })).error.code).toBe(-32602);
  expect((await call("apply_filtered_label", { ...filtered, idempotency_key: "change" })).error.code).toBe(-32602);
  const review = (await call("preview_filtered_label", filtered)).result.structuredContent;
  expect(review).toMatchObject({matched:3, selected:3, would_change:2, changed:0});
  expect(claimed).toEqual([]);
  const applied = await call("apply_filtered_label",{ ...filtered, preview_id:review.preview_id, idempotency_key:"change" });
  expect(applied.result.structuredContent.changed).toBe(2);
  expect(claimed).toEqual(["change"]);
});

test("dashboard import progress requires contact read and excludes file fingerprints", async () => {
  scopes = ["campaigns:read"];
  expect((await call("get_contact_import",{id})).error.code).toBe(-32000);
  scopes = ["contacts:read"];
  const result = await call("get_contact_import",{id});
  expect(result.result.structuredContent).toMatchObject({status:"incomplete",completed_batches:1,total_batches:2});
  expect(JSON.stringify(result)).not.toContain("private");
});
