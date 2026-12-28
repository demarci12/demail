import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MailAuthError } from "@/lib/mail/credentials";
import { runSendTick } from "@/lib/send/run";
import { UNKNOWN_CAMPAIGN_SEND } from "@/lib/send/recovery";

const mock = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), send: vi.fn(), tickets: vi.fn(), ceilings: vi.fn(), format: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => mock }));
vi.mock("@/lib/mail/send", () => ({ sendThrough: mock.send }));
vi.mock("@/lib/send/cold-feedback", () => ({ readColdCeilings: mock.ceilings }));
vi.mock("@/lib/env", () => ({
  serverEnv: () => ({ SEND_BATCH_SIZE: 10 }), publicEnv: () => ({ NEXT_PUBLIC_APP_URL: "https://app.example.org" }),
  unsubscribeTokenFormat: mock.format,
}));
vi.mock("@/lib/unsubscribe-tickets", () => ({ ticketUnsubscribeUrls: mock.tickets }));

vi.mock("@/lib/tracking/token", () => ({ clickUrl: () => "https://app.example.org/click", openUrl: () => "https://app.example.org/open" }));
vi.mock("@/lib/send/esp-lookup", () => ({ recipientEsp: async () => "microsoft" }));
vi.mock("@/lib/unsubscribe", async original => ({
  ...await original<typeof import("@/lib/unsubscribe")>(), unsubscribeUrls: () => links,
}));
const remove = vi.fn().mockReturnThis();
let expectedSends = 0;
const now = new Date("2026-01-05T10:00:00Z");
const tick = () => runSendTick(now);
const due = { attempts: 0, id: "due", campaign_id: "campaign", organization_id: "org", contact_id: "recipient", current_step: 1, next_send_at: now.toISOString() };
const campaign = { id: "campaign", organization_id: "org", daily_limit: null, send_days: 127, send_start: "08:00", send_end: "16:00", timezone: "UTC" };
const email = { id: "email", type: "email", position: 1, subject: "Hello", body_plain: "Hi" };
const next = { ...email, position: 3, id: "next" };
const contact = { id: "recipient", email: "a_b@example.org", subscribed: true, custom_fields: {} };
const box = { from_name: "Ana", id: "box", organization_id: "org", email: "a@example.org", provider: "google", mailbox_servers: null, daily_limit: 10, min_gap_seconds: 60 };
const problem = { code: "failure", message: "offline" };
const patch = vi.fn().mockReturnThis();
const insert = vi.fn().mockReturnThis();
const eq = vi.fn().mockReturnThis();
const ilike = vi.fn().mockReturnThis();
const data: Record<string,unknown> = {};
const faults = new Set<string>();
const messages: unknown[] = [];
const threads: unknown[] = [];
beforeEach(() => {
  expectedSends = 0;
  mock.tickets.mockReset();
  mock.ceilings.mockResolvedValue(new Map());
  mock.format.mockReturnValue("ticket");
  mock.send.mockReset();
  vi.spyOn(console,"error").mockImplementation(() => {});
  Object.assign(data,{
    reserve_campaign_send: true, claim_send_batch: [due], claim_due_enrollments: [], campaigns: campaign, contacts: contact,
    campaign_steps: [email], campaign_mailboxes: [], campaign_step_variants: [], dnsbl_pauses: [],
    campaign_policy_issue: null, campaign_permission_issue: null, suppressed_recipients: [], decide_branch: null,
    send_pool_state: [], count_sent_today: 0, campaign_contacts: null,
  });
  mock.rpc.mockImplementation(name => ({
    data: data[name], error: faults.has(name) ? problem : null,
  }));
  mock.from.mockImplementation(name => {
    const value = name === "messages" ? messages.shift() : name === "threads" ? threads.shift() : data[name];
    return {
      data: value, count: value === undefined ? null : Array.isArray(value) ? value.length : 0, error: faults.has(name) ? problem : null,
      single() { return this; }, delete: remove, update: patch, insert, eq, ilike, select() { return this; }, order() { return this; }, limit() { return this; },
      in() { return this; }, not() { return this; }, gte() { return this; }, maybeSingle() { return this; },
    };
  });
});
afterEach(() => {
  try { expect(mock.send).toHaveBeenCalledTimes(expectedSends); }
  finally { vi.restoreAllMocks(); vi.clearAllMocks(); faults.clear(); messages.length = 0; threads.length = 0; }
});

test("only a missing batch RPC falls back to the legacy claim", async () => {
  mock.rpc.mockResolvedValueOnce({ error: { code: "PGRST202" } });
  data.claim_due_enrollments = null;
  expect((await tick()).claimed).toBe(0);
  expect(mock.rpc).toHaveBeenLastCalledWith("claim_due_enrollments", { batch: 10 });
  faults.add("claim_send_batch");
  await expect(tick()).rejects.toThrow("offline");
  expect(mock.rpc).toHaveBeenCalledTimes(3);
});
test.each([
  ["campaigns","read the campaign"], ["dnsbl_pauses","domain pauses"], ["campaign_steps","campaign steps"],
  ["campaign_mailboxes","sender mailboxes"], ["campaign_policy_issue","campaign policy"], ["campaign_step_variants","campaign variants"],
  ["contacts","campaign contact"], ["suppressed_recipients","recipient suppression"], ["messages","previous send outcome"],
  ["campaign_permission_issue","campaign permission"],
])("stops on %s read errors before advancing or sending", async (table, reason) => {
  faults.add(table);
  await expect(tick()).rejects.toThrow(reason);
  expect(patch).not.toHaveBeenCalled();
});
test("skips unscheduled rows and caches a missing campaign while stopping only the claimed versions", async () => {
  data.claim_send_batch = [{ ...due, next_send_at: null }, due, { ...due, id: "second" }];
  data.campaigns = null;
  expect(await tick()).toMatchObject({ claimed: 3, stopped: 2 });
  expect(mock.from.mock.calls.filter(([name]) => name === "campaigns")).toHaveLength(1);
  expect(patch).toHaveBeenCalledTimes(2);
  expect(eq).toHaveBeenCalledWith("next_send_at",due.next_send_at);
  expect(eq).toHaveBeenCalledWith("organization_id","org");
  expect(eq).toHaveBeenCalledWith("current_step",1);
  expect(eq).toHaveBeenCalledWith("status","active");
  faults.add("campaign_contacts");
  await expect(tick()).rejects.toThrow("save campaign enrollment");
});
test("missing, unsubscribed, invalid and suppressed recipients are stopped before delivery", async () => {
  data.contacts = null;
  expect((await tick()).stopped).toBe(1);
  data.contacts = { ...contact, subscribed: false };
  data.campaign_steps = [];
  expect((await tick()).stopped).toBe(1);
  expect(ilike).not.toHaveBeenCalled();
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ status: "skipped", step_id: null }));
  data.contacts = { ...contact, verify_status: "invalid" };
  expect((await tick()).stopped).toBe(1);
  expect(patch).toHaveBeenLastCalledWith(expect.objectContaining({ error: "Invalid email address" }));
  data.contacts = contact;
  for (const expires_at of [null, "2099-01-01"]) {
    data.suppressed_recipients = [{ expires_at }];
    expect((await tick()).stopped).toBe(1);
  }
  expect(ilike).toHaveBeenCalledWith("email","a\\_b@example.org");
  data.suppressed_recipients = [{ expires_at: "2000-01-01" }];
  expect((await tick()).completed).toBe(1);
});
test("branch retries use separate backoffs for errors and pending decisions", async () => {
  data.campaign_steps = [{ ...email, type: "branch", yes_action: "next", no_action: "end" }, next];
  faults.add("decide_branch");
  expect((await tick()).deferred).toBe(1);
  expect(patch).toHaveBeenLastCalledWith({ next_send_at: "2026-01-05T10:15:00.000Z" });
  faults.clear();
  expect((await tick()).deferred).toBe(1);
  expect(patch).toHaveBeenLastCalledWith({ next_send_at: "2026-01-05T10:01:00.000Z" });
  data.decide_branch = true;
  expect((await tick()).branched).toBe(1);
  expect(patch).toHaveBeenLastCalledWith(expect.objectContaining({ current_step: 3, attempts: 0 }));
  data.decide_branch = false;
  expect(await tick()).toMatchObject({ branched: 1, completed: 1 });
});
test("wait steps schedule the next position or complete the sequence", async () => {
  data.campaign_steps = [{ ...email, type: "wait", wait_seconds: 90 }, next];
  expect((await tick()).waited).toBe(1);
  expect(patch).toHaveBeenLastCalledWith({ current_step: 3, attempts: 0, next_send_at: "2026-01-05T10:01:30.000Z" });
  data.campaign_steps = [{ ...email, type: "wait" }];
  expect(await tick()).toMatchObject({ waited: 1, completed: 1 });
});
test("retries reuse confirmed delivery and stop ambiguous outcomes for review", async () => {
  const prior = { status: "sent", mailbox_id: "original", sent_at: now.toISOString() };
  messages.push(prior,prior,{ status: "sending" });
  expect((await tick()).completed).toBe(1);
  data.campaign_steps = [email,next];
  expect((await tick()).completed).toBe(0);
  expect(patch).toHaveBeenLastCalledWith(expect.objectContaining({ current_step: 3, mailbox_id: "original", last_sent_at: prior.sent_at }));
  expect((await tick()).failed).toBe(1);
  expect(patch).toHaveBeenLastCalledWith({ status: "failed", next_send_at: null, error: UNKNOWN_CAMPAIGN_SEND });
});
test.each(["campaign_permission_issue","campaign_policy_issue"])("defers on %s", async name => {
  data[name] = "held";
  expect((await tick()).deferred).toBe(1);
  expect(patch).toHaveBeenLastCalledWith({ next_send_at: "2026-01-05T10:15:00.000Z", error: "held" });
});
test("respects schedule, campaign quota, pool and workspace limits", async () => {
  data.campaigns = { ...campaign, send_start: "13:00" };
  expect((await tick()).deferred).toBe(1);
  expect(patch).toHaveBeenLastCalledWith({ next_send_at: "2026-01-05T13:00:00.000Z" });
  data.campaigns = { ...campaign, daily_limit: 1 };
  messages.push(null,[{}]);
  expect((await tick()).deferred).toBe(1);
  expect(patch).toHaveBeenLastCalledWith({ next_send_at: "2026-01-05T10:15:00.000Z" });
  data.campaigns = campaign;
  for (const pool of [{ pool_left: 0 }, { pool_left: 3, cap_left: 0 }, null]) {
    if (!pool) faults.add("send_pool_state");
    data.send_pool_state = [pool];
    expect((await tick()).deferred).toBe(1);
    expect(patch).toHaveBeenLastCalledWith({ next_send_at: "2026-01-05T11:00:00.000Z" });
  }
});
test("a pinned follow-up never moves to a different mailbox when its sender is at capacity", async () => {
  data.campaign_mailboxes = [{ mailboxes: box }, { mailboxes: { ...box, id: "other" } }];
  data.count_sent_today = 10;
  messages.push(null,[{ mailbox_id: box.id, provider_thread_id: "thread", subject: "Hello" }],null);
  expect((await tick()).deferred).toBe(1);
  expect(patch).toHaveBeenLastCalledWith({ next_send_at: "2026-01-06T00:00:00.000Z" });
  expect(mock.rpc.mock.calls.filter(([name]) => name === "count_sent_today")).toEqual([["count_sent_today",{ p_mailbox: box.id }]]);
});
test("health pauses, blocked domains and missing unsubscribe tickets defer delivery", async () => {
  for (const mailbox_health of [{ band: "paused" }, [{ band: "paused" }]]) {
    data.campaign_mailboxes = [{ mailboxes: { ...box, mailbox_health } }];
    messages.push(null,[]);
    expect((await tick()).deferred).toBe(1);
  }
  data.campaign_mailboxes = [{ mailboxes: box }];
  data.dnsbl_pauses = [{ domain: "example.org" }];
  messages.push(null,[]);
  expect((await tick()).deferred).toBe(1);
  expect(mock.rpc.mock.calls.some(([name]) => name === "count_sent_today")).toBe(false);
  data.dnsbl_pauses = [];
  messages.push(null,[],null);
  expect((await tick()).deferred).toBe(1);
  expect(mock.rpc).toHaveBeenCalledWith("count_sent_today",{ p_mailbox: box.id });
});

const links = { browser: "https://app.example.org/unsub", oneClick: "https://app.example.org/one" };
function ready(sends = 1) {
  expectedSends = sends;
  data.campaign_mailboxes = [{ mailboxes: box }];
  mock.tickets.mockResolvedValue(links);
  // Prior outcome, thread history, last mailbox delivery, reservation update.
  messages.push(null, [], null, { id: "stored" });
}
test("a stale lease or failed reservation prevents provider calls", async () => {
  ready(0);
  data.reserve_campaign_send = false;
  expect((await tick()).sent).toBe(0);
  expect(patch).not.toHaveBeenCalled();
  expect(mock.rpc).toHaveBeenCalledWith("reserve_campaign_send", expect.objectContaining({
    p_org: "org", p_enrollment: "due", p_lease: due.next_send_at, p_mailbox: box.id, p_recipient: contact.email,
  }));
  messages.length = 0;
  ready(0);
  faults.add("reserve_campaign_send");
  await expect(tick()).rejects.toThrow("reserve the campaign send");
});
test("mailbox authentication errors release only queued sends and disconnect the mailbox", async () => {
  ready();
  mock.send.mockRejectedValueOnce(new MailAuthError());
  expect((await tick()).deferred).toBe(1);
  expect(remove).toHaveBeenCalledOnce();
  expect(eq).toHaveBeenCalledWith("status","queued");
  expect(patch).toHaveBeenCalledWith({ status: "disconnected", last_error: "Reconnect this mailbox" });
  expect(patch).toHaveBeenLastCalledWith({ next_send_at: "2026-01-05T10:15:00.000Z" });
});
test("unexpected provider exceptions preserve the reservation", async () => {
  ready();
  mock.send.mockRejectedValueOnce(new Error("network"));
  await expect(tick()).rejects.toThrow("network");
  expect(remove).not.toHaveBeenCalled();
  expect(patch).not.toHaveBeenCalled();
});
test.each([undefined, 90000])("explicit retryable rejections release and respect retryAfterMs %s", async retryAfterMs => {
  ready();
  mock.send.mockResolvedValueOnce({ ok: false, rejected: true, retryable: true, retryAfterMs, message: "slow down" });
  expect((await tick()).deferred).toBe(1);
  expect(remove).toHaveBeenCalledOnce();
  expect(patch).toHaveBeenLastCalledWith({ attempts: 1, error: "slow down", next_send_at: new Date(now.getTime()+(retryAfterMs ?? 300000)).toISOString() });
});
test.each([
  { retryable: true, rejected: false, attempts: 0, error: UNKNOWN_CAMPAIGN_SEND },
  { retryable: true, rejected: true, attempts: 4, error: "rejected" },
  { retryable: false, rejected: true, attempts: 0, error: "rejected" },
])("terminal or uncertain provider outcomes remain recorded for review ($error)", async ({ retryable, rejected, attempts, error }) => {
  ready();
  data.claim_send_batch = [{ ...due, attempts }];
  mock.send.mockResolvedValueOnce({ ok: false, retryable, rejected, message: "rejected" });
  expect((await tick()).failed).toBe(1);
  expect(remove).not.toHaveBeenCalled();
  expect(patch).toHaveBeenCalledWith({ status: "failed", error });
  expect(patch).toHaveBeenLastCalledWith({ status: "failed", next_send_at: null, error });
});
test("an unrecorded acceptance never advances the enrollment", async () => {
  ready();
  messages.pop();
  mock.send.mockResolvedValueOnce({ ok: true, id: "provider" });
  await expect(tick()).rejects.toThrow("persist provider acceptance");
  expect(patch).toHaveBeenCalledOnce();
  expect(remove).not.toHaveBeenCalled();
});
test("accepted mail records the provider ID before completing and consumes the last pool slot", async () => {
  ready();
  data.claim_send_batch = [due, { ...due, id: "second" }];
  data.send_pool_state = [{ agency_id: "agency", pool_left: 1, cap_left: 2 }];
  mock.send.mockResolvedValueOnce({ ok: true, id: "provider" });
  expect(await tick()).toMatchObject({ sent: 1, completed: 1, deferred: 1 });
  expect(mock.send).toHaveBeenCalledWith(mock, expect.objectContaining({ id: box.id }), expect.objectContaining({
    from: "Ana <a@example.org>", to: contact.email, idempotencyKey: "due:1", subject: "Hello",
    unsubscribeUrl: links.browser, oneClickUrl: links.oneClick, text: expect.stringContaining(links.browser),
    html: expect.stringContaining("Unsubscribe"), messageId: expect.stringMatching(/@example\.org>$/),
  }));
  expect(patch).toHaveBeenNthCalledWith(1, expect.objectContaining({ status: "sent", provider_message_id: "provider" }));
  expect(patch).toHaveBeenNthCalledWith(2, expect.objectContaining({ status: "completed", mailbox_id: box.id }));
  expect(patch).toHaveBeenLastCalledWith({ next_send_at: "2026-01-05T11:00:00.000Z" });
});
test("a follow-up keeps the original subject, references and thread and records the outbound copy", async () => {
  ready();
  messages[1] = [{ subject: "Re: Re: Intro", mailbox_id: box.id, provider_thread_id: "thread", rfc_message_id: "<first>" }];
  threads.push({ id: "local" });
  data.campaigns = { ...campaign, track_clicks: true, track_opens: true };
  data.campaign_mailboxes = [{ mailboxes: { ...box, signature_html: "<p>Ana</p>", signature_plain: "Ana" } }];
  data.campaign_steps = [{ ...email, body_html: '<a href="https://example.org">Hello</a>' }];
  mock.send.mockResolvedValueOnce({ ok: true, id: "provider", providerThreadId: "thread", rfcMessageId: "<second>" });
  expect((await tick()).sent).toBe(1);
  const payload = mock.send.mock.calls[0][2];
  expect(payload).toMatchObject({ subject: "Re: Intro", thread: { references: ["<first>"], providerThreadId: "thread" } });
  expect(payload.html).toContain("https://app.example.org/click");
  expect(payload.html).toContain("https://app.example.org/open");
  expect(payload.html).toContain("<p>Ana</p>");
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ thread_id: "local", direction: "out", rfc_message_id: "<second>" }));
});
test("missing merge fields fail before reserving", async () => {
  ready(0);
  data.campaign_steps = [{ ...email, subject: "Hi {{first_name}}" }];
  expect((await tick()).failed).toBe(1);
  expect(patch).toHaveBeenLastCalledWith(expect.objectContaining({ status: "failed", error: expect.stringContaining("Missing merge field") }));
});

test("the mailbox window, reduced ceiling and doubled throttled gap all restrict sending", async () => {
  for (const send_days of [0,127]) {
    data.campaign_mailboxes = [{ mailboxes: { ...box, send_days, send_start: "12:00", send_end: "13:00", timezone: "UTC", send_window_enabled: true } }];
    messages.push(null,[]);
    expect((await tick()).deferred).toBe(1);
  }
  data.campaign_mailboxes = [{ mailboxes: { ...box, mailbox_health: { band: "throttled" } } }];
  mock.ceilings.mockResolvedValue(new Map([[box.id, 4]]));
  data.count_sent_today = 2;
  messages.push(null,[],null);
  expect((await tick()).deferred).toBe(1);
  data.count_sent_today = 1;
  messages.push(null,[],{ sent_at: "2026-01-05T09:58:30Z" });
  expect((await tick()).deferred).toBe(1);
  expect(patch).toHaveBeenLastCalledWith({ next_send_at: "2026-01-05T10:00:30.000Z" });
});
test("disabled days defer a day and missing history never starts a fresh thread", async () => {
  data.campaigns = { ...campaign, send_days: 0 };
  expect((await tick()).deferred).toBe(1);
  expect(patch).toHaveBeenLastCalledWith({ next_send_at: "2026-01-06T10:00:00.000Z" });
  data.campaigns = { ...campaign, skip_holidays: true };
  data.contacts = { ...contact, custom_fields: { country: "US" } };
  data.suppressed_recipients = null;
  expect((await tick()).deferred).toBe(1);
  expect(patch).toHaveBeenLastCalledWith({ next_send_at: "2026-01-05T10:15:00.000Z" });
});
test("count errors prevent scheduling against unknown mailbox capacity", async () => {
  ready(0);
  data.count_sent_today = null;
  await expect(tick()).rejects.toThrow("mailbox send history");
});
test("promoted copy, provider matching and plain sender address survive reservation", async () => {
  ready();
  mock.format.mockReturnValue("legacy");
  data.campaigns = { ...campaign, esp_matching: true };
  data.campaign_mailboxes = [{ mailboxes: box }, { mailboxes: { ...box, from_name: "", id: "ms", provider: "microsoft" } }];
  messages.splice(3,0,null);
  data.campaign_steps = [{ ...email, promoted_label: "C" }];
  data.campaign_step_variants = ["B","C"].map(label => ({ label, id: label, step_id: email.id, subject: label, body_plain: "Version "+label }));
  mock.send.mockResolvedValue({ ok: true, id: "message" });
  expect((await tick()).sent).toBe(1);
  expect(mock.send.mock.calls[0][2]).toMatchObject({ subject: "C", text: expect.stringContaining("Version C"), from: box.email, messageId: undefined });
  expect(mock.rpc).toHaveBeenCalledWith("reserve_campaign_send", expect.objectContaining({ p_variant: "C", p_mailbox: "ms" }));
});
test.each([true,false])("inbox thread creation after acceptance cannot trigger another send (created %s)", async created => {
  ready();
  data.campaign_mailboxes = [{ mailboxes: { ...box, signature_html: "Ana" } }];
  data.campaign_steps = [{ ...email, body_html: "<p>Hello</p>" }];
  threads.push(null,created ? { id: "thread" } : null);
  faults.add("thread_messages");
  mock.send.mockResolvedValue({ ok: true, id: "message", providerThreadId: "provider-thread" });
  expect((await tick()).sent).toBe(1);
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ provider_thread_id: "provider-thread", is_unread: false }));
  expect(console.error).toHaveBeenCalledWith(created ? "thread message insert failed after send" : "thread insert failed after send", expect.objectContaining({ enrollment: due.id }));
  expect(mock.send.mock.calls[0][2].html).toContain("<p>Hello</p>Ana");
});
test.each([true,false])("storage failure after rejection stops progression (retryable %s)", async retryable => {
  ready();
  mock.send.mockImplementationOnce(() => {
    faults.add("messages");
    return { ok: false, message: "rejected", retryable, rejected: true };
  });
  await expect(tick()).rejects.toThrow(retryable ? "release the rejected send" : "record the send failure");
  expect(mock.from).not.toHaveBeenCalledWith("campaign_contacts");
});

test("an unavailable campaign count blocks delivery even when the mailbox is available", async () => {
  data.campaigns = { ...campaign, daily_limit: 2 };
  messages.push(null, undefined);
  await expect(tick()).rejects.toThrow("read the campaign send count");
  expect(patch).not.toHaveBeenCalled();
});
test.each([true,false])("sticky sender selection is independent of assignment order (first %s)", async first => {
  ready();
  const other = { mailboxes: { ...box, id: "other" } };
  const sender = { mailboxes: box };
  data.campaign_mailboxes = first ? [sender,other] : [other,sender];
  data.claim_send_batch = [{ ...due, mailbox_id: box.id }];
  data.campaign_step_variants = null;
  messages.splice(3,0,null);
  mock.send.mockResolvedValueOnce({ ok: true, id: "accepted" });
  expect((await tick()).sent).toBe(1);
  expect(mock.send.mock.calls[0][1].id).toBe(box.id);
});
