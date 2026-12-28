import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as automation from "@/app/api/automations/hook/[id]/[secret]/route";
import * as booking from "@/app/api/webhooks/booking/[provider]/[token]/route";
import * as resend from "@/app/api/webhooks/resend/route";

const mock = vi.hoisted(() => ({ apply: vi.fn(), receive: vi.fn(), from: vi.fn(), address: vi.fn(), secret: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mock.from }) }));
vi.mock("@/lib/env", () => ({ webhookEnv: () => ({ RESEND_WEBHOOK_SECRET: mock.secret() }) }));
vi.mock("@/lib/sync/resend", () => ({ receiveResendReply: mock.receive, resendReceivingAddress: mock.address }));
vi.mock("@/lib/booking", async original => ({ ...await original<typeof import("@/lib/booking")>(), applyBookingEvent: mock.apply }));

const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const secret = "s".repeat(32);
const email = "test_one@example.org";
const request = (body: string, headers = {}) => new Request("https://example.org", { method: "POST", body, headers });
const insert = vi.fn().mockReturnThis();
const update = vi.fn().mockReturnThis();
const ilike = vi.fn().mockReturnThis();
function row(data: unknown, code?: string) {
  mock.from.mockReturnValueOnce({
    data, error: code ? { code } : null, insert, update, ilike,
    select() { return this; }, eq() { return this; }, maybeSingle() { return this; }, single() { return this; },
  });
}
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mock.secret.mockReturnValue("whsec_" + Buffer.from(secret).toString("base64"));
  mock.address.mockReturnValue(email);
});
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); mock.from.mockReset(); });

const hook = (body = JSON.stringify({ email }), key = secret, uuid = id) =>
  automation.POST(request(body), { params: Promise.resolve({ id: uuid, secret: key }) });
const active = { enabled: true, organization_id: "org", trigger_type: "inbound_webhook",
  hook_secret_hash: createHash("sha256").update(secret).digest("hex") };

test("automation hides missing, misconfigured and inactive hooks", async () => {
  for (const [key, uuid] of [["short",id], ["x".repeat(101),id], [secret,"bad"]])
    expect((await hook("",key,uuid)).status).toBe(404);
  expect(mock.from).not.toHaveBeenCalled();
  for (const data of [null, { hook_secret_hash: "ab" }, { ...active, enabled: false }, { ...active, trigger_type: "other" }]) {
    row(data);
    expect((await hook()).status).toBe(404);
  }
  row(active);
  expect((await hook("", "x".repeat(32))).status).toBe(404);
});
test("automation validates before writing and escapes literal email underscores", async () => {
  for (const body of ["x".repeat(4097), "{", "{}"]) {
    row(active);
    expect((await hook(body)).status).toBe(body.length > 4096 ? 413 : 400);
  }
  row(active); row({ id: "existing" }); row(null);
  expect((await hook()).status).toBe(202);
  expect(ilike).toHaveBeenCalledWith("email", "test\\_one@example.org");
  expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ contact_id: "existing", organization_id: "org", automation_id: id }));
});
test("automation reports failed creation or enqueue and links new contacts", async () => {
  row(active); row(null); row(null, "failed");
  expect((await hook()).status).toBe(500);
  expect(insert).toHaveBeenCalledWith({ email, first_name: null, last_name: null, company: null, organization_id: "org" });
  for (const code of ["failed", undefined]) {
    row(active); row(null); row({ id: "new" }); row(null, code);
    expect((await hook(JSON.stringify({ email: email.toUpperCase(), first_name: "Ana", last_name: "Lee", company: "Acme" }))).status).toBe(code ? 500 : 202);
    expect(insert).toHaveBeenLastCalledWith(expect.objectContaining({ contact_id: "new" }));
  }
});

const mac = (data: string) => createHmac("sha256", secret).update(data);
const book = (body: string, provider = "cal", token = secret, extra = {}) => {
  const t = Math.floor(Date.now()/1000);
  return booking.POST(request(body, {
    "x-cal-signature-256": mac(body).digest("hex"),
    "calendly-webhook-signature": "t="+t+",v1="+mac(t+"."+body).digest("hex"), ...extra,
  }), { params: Promise.resolve({ provider, token }) });
};
const link = { enabled: true, signing_secret: secret, organization_id: "org", id };
test("booking rejects invalid URLs, size, disabled links and bad signatures", async () => {
  expect(booking.GET().headers.get("allow")).toBe("POST");
  expect((await book("", "other")).status).toBe(404);
  expect((await book("", "cal", "short")).status).toBe(404);
  expect((await book("", "cal", secret, { "content-length": "300000" })).status).toBe(413);
  expect((await book("x".repeat(300000))).status).toBe(413);
  for (const data of [null, { enabled: false }]) { row(data); expect((await book("{}")).status).toBe(404); }
  row(link);
  expect((await book("{}", "cal", secret, { "x-cal-signature-256": "bad" })).status).toBe(401);
  row(link);
  expect((await book("{")).status).toBe(400);
  expect(update).not.toHaveBeenCalled();
});
test("booking acknowledges pings and distinguishes failed event writes", async () => {
  row(link); row(null);
  expect(await (await book("{}", "calendly")).json()).toEqual({ ok: true, ignored: true });
  expect(mock.apply).not.toHaveBeenCalled();
  for (const result of ["error", "created"]) {
    row(link); row(null); mock.apply.mockResolvedValueOnce(result);
    expect((await book(JSON.stringify({ triggerEvent: "BOOKING_CREATED", payload: { uid: id } }))).status).toBe(result === "error" ? 500 : 200);
    expect(mock.apply).toHaveBeenCalledWith(expect.anything(), "org", "cal", expect.objectContaining({ id }));
  }
});

function signed(body: string, extra = {}) {
  const t = String(Math.floor(Date.now()/1000));
  return resend.POST(request(body, { "svix-id": id, "svix-timestamp": t,
    "svix-signature": "v1,"+mac(id+"."+t+"."+body).digest("base64"), ...extra }));
}
const send = (type: string, data: unknown) => signed(JSON.stringify({ type: "email."+type, data }));
test("Resend validates configuration, timestamps, signatures and JSON before storage", async () => {
  mock.secret.mockReturnValueOnce(undefined);
  expect((await signed("{}")).status).toBe(503);
  expect((await resend.POST(request(""))).status).toBe(401);
  for (const headers of [{ "svix-timestamp": "" }, { "svix-timestamp": "invalid" }, { "svix-timestamp": "1" },
    { "svix-signature": "" }, { "svix-signature": "v2,a v1, v1,abcd v1,"+Buffer.alloc(32).toString("base64") }])
    expect((await signed("{}", headers)).status).toBe(401);
  expect((await signed("{")).status).toBe(400);
  expect((await signed("null")).status).toBe(200);
  expect((await send("bounced", {})).status).toBe(200);
  expect(mock.from).not.toHaveBeenCalled();
});
test("Resend routes only matching inbound mail and requests retries on failure", async () => {
  const valid = { email_id: id, to: [email.toUpperCase()] };
  mock.address.mockReturnValueOnce(null);
  for (const data of [valid, {}, { email_id: "bad" }, { email_id: id }, { email_id: id, to: [null, "other@example.org"] }])
    expect((await send("received", data)).status).toBe(200);
  expect(mock.receive).not.toHaveBeenCalled();
  mock.receive.mockRejectedValueOnce(new Error("offline"));
  expect((await send("received", valid)).status).toBe(500);
  expect((await send("received", valid)).status).toBe(200);
  expect(mock.receive).toHaveBeenCalledWith(expect.anything(), id, email);
});
const message = { id, organization_id: "org", contact_id: "contact", campaign_id: "campaign" };
const complaint = () => send("complained", { email_id: id });
test("delivery failures distinguish missing records, write failures and replay", async () => {
  row(null);
  expect((await complaint()).status).toBe(200);
  for (let i=0; i<4; i++) {
    for (const data of [message, { email }, null].slice(0,i)) row(data);
    row(null,"failed");
    expect((await complaint()).status).toBe(500);
  }
  expect(update).not.toHaveBeenCalled();
  row(message); row(null); row(null); row(null);
  expect((await complaint()).status).toBe(200);
  row(message); row({ email }); row(null,"23505"); row(null,"23505"); row(null);
  expect((await complaint()).status).toBe(200);
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ stopped_reason: "complained" }));
});
test("only a confirmed single-recipient hard bounce suppresses delivery", async () => {
  const hard = { message: "550 5.1.1 user unknown", type: "Permanent" };
  for (const [to, bounce] of [[undefined, hard], [[email,email], hard], [[1],hard], [["other"],hard],
    [[email], undefined], [[email], { ...hard, type: "Transient" }], [[email], { type: "Permanent", message: "policy" }]]) {
    row(message); row({ email }); row(null);
    expect((await send("bounced", { email_id: id, to, bounce })).status).toBe(200);
    expect(insert).toHaveBeenLastCalledWith(expect.objectContaining({ confirmed_hard_bounce: false }));
  }
  expect(update).not.toHaveBeenCalled();
  row(message); row({ email }); row(null); row(null); row(null);
  expect((await send("bounced", { email_id: id, to: [email], bounce: { message: hard.message } })).status).toBe(200);
  expect(insert).toHaveBeenLastCalledWith(expect.objectContaining({ email, source: "bounce" }));
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ stopped_reason: "bounced" }));
});
