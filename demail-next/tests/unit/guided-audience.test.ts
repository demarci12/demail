import { createClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { createGuidedCampaign, previewGuidedAudience } from "@/app/app/campaigns/actions";
import { guidedAudience } from "@/lib/guided-audience";
import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { translator } from "@/lib/i18n";

vi.mock("@/lib/org", () => ({ getOrgContext: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getT: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Error(decodeURIComponent(url)); } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const org = "11111111-1111-4111-8111-111111111111";
const id = "22222222-2222-4222-8222-222222222222";
const members = Array.from({ length: 1001 }, (_, i) => ({
  id: "33333333-3333-4333-8333-" + String(i).padStart(12, "0"), email: "member" + i + "@example.test",
}));
const rules = { match: "all", conditions: [{ field: "company", op: "equals", value: "Sample" }] };
function fixture(options: { total?: number; rows?: typeof members; rules?: unknown; writer?: boolean; missingLabel?: boolean; deleted?: boolean; denied?: boolean; skip?: boolean } = {}) {
  const calls: { table: string; url: URL; body: Record<string, unknown>; method?: string }[] = [];
  const supabase = createClient("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      const table = url.pathname.split("/").pop()!;
      calls.push({ table, url, method: init?.method, body: JSON.parse(String(init?.body ?? "{}")) });
      switch (table) {
        case "mailboxes": return Response.json([{ id, provider: "google", mailbox_servers: null }]);
        case "labels": return Response.json(options.missingLabel || (options.deleted && calls.some(c => c.table === 'contacts_search')) ? [] : [{ id }]);
        case "segments": return options.denied ? Response.json({}, { status: 403 }) : Response.json([{ rules: options.rules ?? rules }]);
        case "contacts_search": case "contacts": {
          const offset = Number(url.searchParams.get("offset"));
          const rows = options.rows ?? members;
          const page = rows.slice(offset, offset + Number(url.searchParams.get("limit")));
          return Response.json(page, { headers: { "content-range": "*/" + (options.total ?? rows.length) } });
        }
        case "campaigns": return Response.json(init?.method === "POST" ? { id } : []);
        case "replace_campaign_senders": case "append_campaign_step": return Response.json(null);
        case "enroll_contacts": return Response.json(options.skip ? 0 : JSON.parse(String(init?.body)).p_contact_ids.length);
        default: throw Error("Unexpected request");
      }
    } },
  });
  const ctx = { supabase, org: { id: org }, canWrite: options.writer ?? true } as unknown as Awaited<ReturnType<typeof getOrgContext>>;
  vi.mocked(getOrgContext).mockResolvedValue(ctx);
  vi.mocked(getT).mockResolvedValue(translator("en"));
  return { db: ctx.supabase, calls };
}
function form(fingerprint: string) {
  const fields = new FormData();
  fields.set("name", "Pilot");
  fields.set("mailbox", id);
  fields.set("timezone", "Europe/Budapest");
  fields.set("audience", "all");
  fields.set("audience_fingerprint", fingerprint);
  fields.set("emails", JSON.stringify([{ subject: "Hello", body: "May we discuss this?", waitDays: 0 },
    { subject: "Checking in", body: "Is there a better time?", waitDays: 3 }]));
  return fields;
}

test("segment rules are resolved once and every page stays scoped, subscribed and ordered", async () => {
  const { calls } = fixture();
  const result = await previewGuidedAudience("segment:" + id);
  expect(result).toMatchObject({ status: "ready", count: 1001 });
  expect(Object.keys(result).sort()).toEqual(["count", "fingerprint", "status"]);
  expect(calls.map(c => c.table)).toEqual(["segments", "contacts_search", "contacts_search"]);
  expect(calls[0].url.searchParams.get("organization_id")).toBe("eq." + org);
  for (const call of calls.slice(1)) {
    expect(call.body).toMatchObject({ p_org: org, p_rules: rules });
    expect(Object.fromEntries(call.url.searchParams)).toMatchObject({ order: "id.asc", subscribed: "eq.true" });
  }
  expect(calls[2].url.searchParams.get("offset")).toBe("1000");
});

test("label selection does not fall back to all and read-only users get no results", async () => {
  const { calls } = fixture({ rows: [] });
  expect(await previewGuidedAudience("label:" + id)).toEqual({ status: "empty" });
  expect(calls[0].url.searchParams.get("organization_id")).toBe("eq." + org);
  expect(calls[1].body).toMatchObject({ p_org: org, p_rules: { conditions: [{ field: "label", op: "has", value: id }] } });
  const viewer = fixture({ writer: false });
  expect(await previewGuidedAudience("all")).toEqual({ status: "invalid" });
  expect(viewer.calls).toEqual([]);
});

test("invalid or unfiltered segments, over-limit, duplicate and incomplete results fail closed", async () => {
  for (const saved of [{}, { match: "all", conditions: [] }, { ...rules, conditions: [{ field: "unknown" }] }]) {
    const { db, calls } = fixture({ rules: saved });
    expect(await guidedAudience(db, org, "segment:" + id)).toEqual({ status: "invalid" });
    expect(calls).toHaveLength(1);
  }
  expect(await previewGuidedAudience("bad")).toEqual({ status: "invalid" });
  fixture({ total: 50001 });
  expect(await previewGuidedAudience("all")).toEqual({ status: "too_large" });
  for (const rows of [[members[0], members[0]], [members[1]]]) {
    fixture({ rows, total: 2 });
    expect(await previewGuidedAudience("all")).toEqual({ status: "unavailable" });
  }
});

test("even a same-count address change prevents draft creation before any write", async () => {
  fixture({ rows: [members[0]] });
  const checked = await previewGuidedAudience("all");
  if (checked.status !== "ready") throw Error("Expected preview");
  const { calls } = fixture({ rows: [{ ...members[0], email: "changed@example.test" }] });
  expect(await createGuidedCampaign(form(checked.fingerprint))).toContain("audience changed");
  expect(calls.every(c => c.method === "GET")).toBe(true);
});

test("a confirmed audience creates the draft sequence and enrolls exact batches without activating it", async () => {
  const { calls } = fixture();
  const preview = await previewGuidedAudience("all");
  if (preview.status !== "ready") throw Error("Expected preview");
  await expect(createGuidedCampaign(form(preview.fingerprint))).rejects.toThrow("/review?created=1");
  const writes = calls.filter(c => c.method === "POST");
  expect(writes.map(c => c.table)).toEqual(["campaigns", "replace_campaign_senders", "append_campaign_step",
    "append_campaign_step", "append_campaign_step", "enroll_contacts", "enroll_contacts"]);
  expect(writes[0].body).not.toHaveProperty("status");
  expect(writes[3].body.p_wait_seconds).toBe(259200);
  expect(writes.slice(-2).flatMap(c => c.body.p_contact_ids)).toEqual(members.map(m => m.id));
});

test("deleted exclusion labels never expand the selected audience", async () => {
  const { calls } = fixture({ rules: { match: "all", conditions: [{ field: "label", op: "not_has", value: id }] }, missingLabel: true });
  expect(await previewGuidedAudience("segment:" + id)).toEqual({ status: "invalid" });
  expect(calls.map(c => c.table)).toEqual(["segments", "labels"]);
  expect(calls[1].url.searchParams.get("organization_id")).toBe("eq." + org);
});

test("suppression skips require attention on the saved draft", async () => {
  fixture({ rows: [members[0]], skip: true });
  const result = await previewGuidedAudience("all");
  if (result.status !== "ready") throw Error("Expected preview");
  await expect(createGuidedCampaign(form(result.fingerprint))).rejects.toThrow("/review?created=1&skipped=1");
});

test("a disappearing label, denied segment or unknown selection cannot widen the audience", async () => {
  expect(await guidedAudience(fixture({ deleted: true }).db, org, "label:" + id)).toEqual({ status: "invalid" });
  expect(await guidedAudience(fixture({ denied: true }).db, org, "segment:" + id)).toEqual({ status: "unavailable" });
  expect(await guidedAudience(fixture().db, org, "other:" + id)).toEqual({ status: "invalid" });
});
