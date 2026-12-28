import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GET, POST } from "@/app/api/forms/[slug]/route";
import { FILE_MAX_BYTES } from "@/lib/forms/files";

const db = vi.hoisted(() => ({
  read: vi.fn(), rpc: vi.fn(), upload: vi.fn(), remove: vi.fn(), update: vi.fn().mockReturnThis(),
  captcha: vi.fn(), enabled: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select() { return this; }, eq() { return this; }, in() { return this; },
      maybeSingle: db.read, update: db.update,
    }),
    rpc: db.rpc, storage: { from: () => db },
  }),
}));
vi.mock("@/lib/forms/token", () => ({
  clientIp: () => "127.0.0.1", rateBucket: () => "bucket", verifyFillToken: (_: string, t: string) => t === "valid",
}));
vi.mock("@/lib/forms/turnstile", () => ({ verifyTurnstile: db.captcha }));
vi.mock("@/lib/env", () => ({ publicEnv: () => ({ NEXT_PUBLIC_APP_URL: "https://app.example.org" }), turnstileEnabled: db.enabled }));

const email = { key: "email", type: "email", maps_to: "email", required: true, label: "Email" };
const file = { key: "doc", type: "file", maps_to: "none", required: true, label: "Document" };
const form = { id: "form", fields: [email] };
const files = { ...form, fields: [email,file,{ ...file, key: "extra", required: false }] };
const slug = "form1234";
const base = "https://app.example.org/f/"+slug+"?";
function post(values: Record<string, string | File> | null = {}, length = "512", name = slug) {
  const data = new FormData();
  for (const [key,value] of Object.entries({ t: "valid", f_email: "a@example.org", ...values })) data.set(key, value);
  return POST(new NextRequest("https://untrusted.example.org", {
    method: "POST", body: values ? data : "invalid", headers: length ? { "content-length": length } : {},
  }), { params: Promise.resolve({ slug: name }) });
}
async function redirect(values: Record<string, string | File> | null, query: string) {
  const response = await post(values);
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe(base+query);
}
beforeEach(() => {
  vi.spyOn(console,"error").mockImplementation(() => {});
  db.read.mockReturnValue({ data: form });
  db.enabled.mockReturnValue(false);
});
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

test("form enforces method, slug, size and availability before submission", async () => {
  expect(GET().status).toBe(405);
  expect((await post({}, "32", "bad")).status).toBe(404);
  expect((await post({}, "")).status).toBe(411);
  for (const length of ["NaN","4000001","65537"]) expect((await post({},length)).status).toBe(413);
  db.read.mockReturnValueOnce({ data: null });
  await redirect({}, "error=closed");
  await redirect(null, "error=failed");
  await redirect({ website: "spam" }, "done=1");
  await redirect({ t: "" }, "error=expired");
  db.enabled.mockReturnValue(true);
  db.captcha.mockReturnValueOnce(false).mockReturnValue(true);
  await redirect({ embed: "1" }, "error=captcha&embed=1");
  db.read.mockReturnValueOnce({ data: { fields: [] } });
  await redirect({}, "error=failed");
  await redirect({ f_email: "bad" }, "error=invalid");
  expect(db.rpc).not.toHaveBeenCalled();
});
test("form maps RPC results and keeps embedded redirects local", async () => {
  db.rpc.mockReturnValueOnce({ error: {} }).mockReturnValueOnce({ data: null }).mockReturnValueOnce({ data: "rate_limited" }).mockReturnValue({ data: "ok" });
  await redirect({}, "error=failed");
  await redirect({}, "error=failed");
  await redirect({}, "error=rate");
  db.read.mockReturnValue({ data: { ...form, redirect_url: "https://example.org/thanks" } });
  await redirect({ embed: "1" }, "done=1&embed=1");
  expect((await post()).headers.get("location")).toBe("https://example.org/thanks");
  expect(db.rpc).toHaveBeenCalledWith("submit_form", expect.objectContaining({ p_form: "form", p_contact: expect.objectContaining({ email: "a@example.org" }) }));
});
const doc = new File(["hello world"], "hello.txt");
test("form checks required files, size and content before persistence", async () => {
  db.read.mockReturnValue({ data: files });
  await redirect({}, "error=invalid");
  await redirect({ f_doc: new File([], "empty") }, "error=invalid");
  await redirect({ f_doc: new File([new Uint8Array(FILE_MAX_BYTES+1)], "large") }, "error=filesize");
  await redirect({ f_doc: new File([new Uint8Array([0,1,2])], "fake.png") }, "error=filetype");
  expect(db.rpc).not.toHaveBeenCalled();
});
test("form rejects malformed RPC results, failed reservations and mismatched row counts", async () => {
  db.read.mockReturnValue({ data: files });
  for (const data of [null, "ok", [], {}, { status: "ok" }]) {
    db.rpc.mockReturnValueOnce({ data });
    await redirect({ f_doc: doc }, "error=failed");
  }
  db.rpc.mockReturnValueOnce({ error: {} });
  await redirect({ f_doc: doc }, "error=failed");
  db.rpc.mockReturnValueOnce({ data: { status: "closed" } });
  await redirect({ f_doc: doc }, "error=closed");
  expect(db.upload).not.toHaveBeenCalled();
});
test("partial uploads remove only stored files and successful uploads mark rows stored", async () => {
  db.read.mockReturnValue({ data: files });
  const first = { id: "1", path: "a" };
  db.rpc.mockReturnValueOnce({ data: { status: "ok", files: [first, { id: "2", path: "b" }] } })
    .mockReturnValueOnce({ data: { status: "ok", files: [first] } });
  db.upload.mockReturnValueOnce({}).mockReturnValueOnce({ error: {} }).mockReturnValueOnce({});
  await redirect({ f_doc: doc, f_extra: doc }, "error=failed");
  expect(db.update).toHaveBeenCalledWith({ status: "failed" });
  expect(db.remove).toHaveBeenCalledExactlyOnceWith(["a"]);
  await redirect({ f_doc: doc }, "done=1");
  expect(db.update).toHaveBeenLastCalledWith({ status: "stored" });
  expect(db.upload).toHaveBeenLastCalledWith("a", expect.any(Uint8Array), { contentType: "text/plain", upsert: false });
});
