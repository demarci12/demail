import { beforeEach, expect, test, vi } from "vitest";
import * as boxes from "@/app/app/mailboxes/actions";
import { workflowDb, form, id, other } from "./workflow-db";

const api = vi.hoisted(() => ({ audit: vi.fn(), token: vi.fn(), revoke: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Error(decodeURIComponent(url)); } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "hu" }) }) }));
vi.mock("@/lib/org", () => ({ getOrgContext: async () => db.ctx }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("@/lib/mail/credentials", () => ({ readRefreshToken: api.token }));
vi.mock("@/lib/mail/oauth", () => ({ revokeGoogle: api.revoke }));
vi.mock("@/lib/i18n/server", () => ({ getT: async () => (key: string) => key }));
vi.mock("@/lib/env", () => ({ publicEnv: () => ({ NEXT_PUBLIC_APP_URL: "https://app.example.org" }) }));
vi.mock("@/lib/audit", () => ({ recordAudit: api.audit }));

let db: ReturnType<typeof workflowDb>;
const box = { id, provider: "google", status: "active", warmup_enabled: false, warmup_started_at: null, mailbox_servers: null };
const sender = { email: "Sales@example.org", from_name: " Pilot ", daily_limit: "30", min_gap_seconds: "60", status: "active" };
const patches = () => db.all("PATCH:mailboxes").map(c => c.body);
beforeEach(() => {
  vi.resetAllMocks();
  db = workflowDb();
  db.rows["GET:mailboxes"] = [box];
});

test("non-managers cannot change senders, limits, warmup or invitations", async () => {
  db.ctx.canManage = false;
  for (const action of [
    () => boxes.addMailbox(form(sender)), () => boxes.deleteMailbox(id), () => boxes.setMailboxStatus(id,"paused"),
    () => boxes.warmAllMailboxes(), () => boxes.setWarmup(id,true), () => boxes.setWarmupLanguage(id,form()),
    () => boxes.setWarmupWindow(id,form()), () => boxes.setWarmupFilterTag(id,false,form()),
    () => boxes.setSendingLimits(id,form()), () => boxes.revokeConnectLink(id),
  ]) await expect(action()).rejects.toThrow("error=");
  expect(await boxes.createConnectLink({}, form())).toHaveProperty("error");
  expect(db.calls).toHaveLength(0);
  expect(api.token).not.toHaveBeenCalled();
});

test("normalizes senders, scopes status updates and only revokes after a successful deletion", async () => {
  await expect(boxes.addMailbox(form({ ...sender, from_name: "<b>Joe</b>" }))).rejects.toThrow("sender name");
  await expect(boxes.addMailbox(form(sender))).rejects.toThrow(/^\/app\/mailboxes$/);
  expect(db.all("POST:mailboxes")[0].body).toMatchObject({ organization_id: "org", email: "sales@example.org", from_name: "Pilot" });
  await boxes.setMailboxStatus(id, "paused");
  expect(patches()).toEqual([{ status: "paused" }]);
  api.token.mockResolvedValue("mock-token");
  db.failures.add("DELETE:mailboxes");
  await expect(boxes.deleteMailbox(id)).rejects.toThrow("Could not remove");
  expect(api.revoke).not.toHaveBeenCalled();
  db.failures.clear();
  await expect(boxes.deleteMailbox(id)).rejects.toThrow("Could not remove");
  expect(api.revoke).not.toHaveBeenCalled();
  expect(api.audit).toHaveBeenCalledTimes(1);
  db.rows["DELETE:mailboxes"] = [{ id }];
  await boxes.deleteMailbox(id);
  expect(db.all("DELETE:mailboxes").at(-1)?.query.get("provider")).toBe("eq.google");
  expect(api.revoke).toHaveBeenCalledWith("mock-token");
  expect(api.audit.mock.calls.map(([entry]) => entry.action)).toEqual(["mailbox.added","mailbox.removed"]);
  for (const call of db.calls.slice(1)) expect(Object.fromEntries(call.query)).toMatchObject({ organization_id: "eq.org", id: "eq." + id });
});

test("unavailable mailbox records never trigger privileged reads, deletion or revocation", async () => {
  await expect(boxes.deleteMailbox(other)).rejects.toThrow("Could not remove");
  db.failures.add("GET:mailboxes");
  await expect(boxes.deleteMailbox(id)).rejects.toThrow("Could not remove");
  expect(db.all("DELETE:mailboxes")).toHaveLength(0);
  expect(api.token).not.toHaveBeenCalled();
  expect(api.revoke).not.toHaveBeenCalled();
  expect(api.audit).not.toHaveBeenCalled();
});

test("bulk warmup requires two active compatible accounts and only starts eligible ones", async () => {
  const smtp = { ...box, id: other, provider: "smtp" };
  db.rows["GET:mailboxes"] = [box, smtp];
  await expect(boxes.setWarmup(other,true)).rejects.toThrow("mb.whyNoImap");
  await expect(boxes.warmAllMailboxes()).rejects.toThrow("mb.warmAllDone");
  expect(patches()).toEqual([]);
  db.rows["GET:mailboxes"] = [box, { ...smtp, mailbox_servers: [{ imap_host: "mail.example.org" }], warmup_enabled: true }];
  await expect(boxes.warmAllMailboxes()).rejects.toThrow("mb.warmAllDone");
  expect(patches()).toEqual([
    { warmup_enabled: true, warmup_disabled_at: null, warmup_started_at: expect.any(String) },
    { warmup_language: "hu" },
  ]);
  expect(db.all("PATCH:mailboxes").every(c => c.query.get("id") === "eq." + id)).toBe(true);
});

test("short pauses preserve the ramp while long pauses restart it without replacing the language", async () => {
  await boxes.setWarmup(id,false);
  for (const days of [1,8]) {
    db.rows["GET:mailboxes"] = [{ ...box, warmup_started_at: "2025-01-01", warmup_disabled_at: new Date(Date.now() - days*86400000).toISOString() }];
    await expect(boxes.setWarmup(id,true)).rejects.toThrow("mb.whyAlone");
  }
  expect(patches()).toEqual([
    { warmup_enabled: false, warmup_disabled_at: expect.any(String) },
    { warmup_enabled: true, warmup_disabled_at: null },
    { warmup_enabled: true, warmup_disabled_at: null, warmup_started_at: expect.any(String) },
  ]);
});

test("checks warmup timezone, language, hours and filter tag retention", async () => {
  const window = { warmup_start: "08:00", warmup_end: "16:00", timezone: "Europe/Budapest" };
  await expect(boxes.setWarmupWindow(id,form({ ...window, timezone: "Unknown" }))).rejects.toThrow("Unknown timezone");
  await expect(boxes.setWarmupWindow(id,form({ ...window, warmup_end: "07:00" }))).rejects.toThrow("workday");
  await boxes.setWarmupWindow(id,form(window));
  await boxes.setWarmupLanguage(id,form({ warmup_language: "en" }));
  await expect(boxes.setWarmupLanguage(id,form({ warmup_language: "other" }))).rejects.toThrow("mb.languageFailed");
  await boxes.setWarmupFilterTag(id,true,form({ warmup_filter_tag: "ProjectOne" }));
  db.rows["GET:mailboxes"] = [{ ...box, warmup_filter_tag: "ProjectOne" }];
  await boxes.setWarmupFilterTag(id,false,form());
  expect(patches()).toEqual([window, { warmup_language: "en" },
    { warmup_filter_tag_enabled: true, warmup_filter_tag: "ProjectOne" },
    { warmup_filter_tag_enabled: false, warmup_filter_tag: "ProjectOne" }]);
});

test("applies weekday masks and starts a ramp only on the first enable", async () => {
  const input = { ...sender, ramp_enabled: "on", ramp_start: "5", ramp_step: "2", send_window_enabled: "on", send_start: "08:00", send_end: "16:00" };
  await expect(boxes.setSendingLimits(id,form(input))).rejects.toThrow("sending day");
  const values = form({ ...input, send_days: "1" });
  values.append("send_days","5");
  await boxes.setSendingLimits(id,values);
  db.rows["GET:mailboxes"] = [{ ...box, ramp_enabled: true }];
  await boxes.setSendingLimits(id,values);
  expect(patches()[0]).toMatchObject({ send_days: 34, ramp_started_at: expect.any(String), daily_limit: 30 });
  expect(patches()[1]).not.toHaveProperty("ramp_started_at");
  expect(api.audit).toHaveBeenCalledTimes(2);
});

test("bounds connect link lifetime and scopes revocation to the workspace", async () => {
  expect(await boxes.createConnectLink({}, form({ days: "31" }))).toHaveProperty("error");
  db.rows["POST:create_connect_link"] = "mock-link";
  expect(await boxes.createConnectLink({}, form({ label: "Pilot" }))).toEqual({ link: "https://app.example.org/connect/mock-link" });
  expect(db.all("POST:create_connect_link")[0].body).toMatchObject({ p_org: "org", p_days: 7, p_max_uses: 1 });
  await expect(boxes.revokeConnectLink(id)).rejects.toThrow("revoked");
  expect(Object.fromEntries(db.all("DELETE:mailbox_connect_links")[0].query)).toMatchObject({ organization_id: "eq.org", id: "eq." + id });
});
