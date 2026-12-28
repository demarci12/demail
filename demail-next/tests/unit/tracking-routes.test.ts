import { NextRequest } from "next/server";
import { afterEach, expect, test, vi } from "vitest";
import * as open from "@/app/api/t/o/[token]/route";
import * as click from "@/app/api/t/c/[token]/route";
import * as visit from "@/app/api/w/v/route";
import * as unsubscribe from "@/app/api/unsubscribe/[token]/route";
import { createAdminClient } from "@/lib/supabase/admin";

const { record, own, remove, rpc } = vi.hoisted(() => ({
  record: vi.fn(), own: vi.fn(), remove: vi.fn(), rpc: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({ rpc })) }));
vi.mock("@/lib/tracking/record", () => ({ recordHit: record }));
vi.mock("@/lib/tracking/token", () => ({
  isOwnReader: own,
  verifyOpen: (token: string) => token === "good" ? { messageId: "message" } : null,
  verifyClick: (token: string) => token ? { url: token, messageId: "message" } : null,
}));
vi.mock("@/lib/website/token", () => ({
  siteBucket: () => "bucket",
  verifyVisitMatch: (m: string) => m ? { messageId: "message", clickId: m === "click" ? "click" : null } : null,
}));
vi.mock("@/lib/unsubscribe-apply", () => ({ applyUnsubscribe: remove }));
const origin = "https://example.com";
const ctx = (token: string) => ({ params: Promise.resolve({ token }) });
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

test("open pixel always has the same headers and only verified links record activity", async () => {
  const request = new NextRequest(origin);
  const pixel = await open.GET(request, ctx("good"));
  const head = await open.HEAD(new NextRequest(origin, { method: "HEAD" }), ctx("bad"));
  expect(pixel.headers.get("content-type")).toBe("image/gif");
  expect(pixel.headers.get("cache-control")).toContain("no-store");
  expect(head.headers.get("content-length")).toBe(String((await pixel.arrayBuffer()).byteLength));
  expect(head.body).toBeNull();
  expect(record).toHaveBeenCalledExactlyOnceWith(request, "message", "open", null);
});

test("click handler validates destinations before recording and tolerates missing verdicts", async () => {
  for (const token of ["", "not a URL", "ftp://example.com"]) {
    expect((await click.GET(new NextRequest(origin), ctx(token))).status).toBe(404);
  }
  expect(record).not.toHaveBeenCalled();
  for (const url of ["https://example.com/a","http://example.com/b"]) {
    const response = await click.GET(new NextRequest(origin), ctx(url));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(url);
  }
});

test("one-click acknowledgement distinguishes rejection from a temporary failure", async () => {
  remove.mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockRejectedValueOnce(Error("offline"));
  const send = () => unsubscribe.POST(new Request(origin, { method: "POST" }), ctx("ticket"));
  expect((await send()).status).toBe(200);
  expect((await send()).status).toBe(400);
  const failed = await send();
  expect(failed.status).toBe(503);
  expect(failed.headers.get("retry-after")).toBe("60");
  expect(await failed.json()).toEqual({ unsubscribed: false });
});

const view = { k: "a".repeat(24), v: "11111111-1111-4111-8111-111111111111", p: "/about" };
function track(body: unknown, changes: Record<string,string | null> = {}) {
  const headers = new Headers({ "content-length": "128", origin, "user-agent": "Mozilla/5.0" });
  for (const [k,v] of Object.entries(changes)) if (v === null) headers.delete(k); else headers.set(k,v);
  return visit.POST(new NextRequest(origin, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }));
}

test("site views reject invalid HTTP envelopes and silently ignore private or malformed traffic", async () => {
  expect(visit.GET().status).toBe(405);
  expect((await track(view, { "content-length": null })).status).toBe(411);
  for (const length of ["bad", "4097"]) expect((await track(view, { "content-length": length })).status).toBe(413);
  for (const value of [null, "null", "invalid", "ftp://example.com", "http://localhost", "http://example.com"]) {
    expect((await track({}, { origin: value })).status).toBe(204);
  }
  for (const userAgent of [null, "", "Googlebot"]) expect((await track({}, { "user-agent": userAgent })).status).toBe(204);
  expect((await track(view, { "sec-gpc": "1" })).status).toBe(204);
  own.mockResolvedValueOnce(true);
  expect((await track(view)).status).toBe(204);
  for (const body of [null, [], 1, "{", "a".repeat(4097), {}, { ...view, k: "x" }, { ...view, v: "x" }, { ...view, p: null }]) {
    expect((await track(body)).status).toBe(204);
  }
  expect(createAdminClient).not.toHaveBeenCalled();
});

test("visit match, referral, consent and write failures use the same opaque response", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: {} }).mockRejectedValueOnce(Error("private"));
  for (const body of [view, { ...view, m: "message" }, { ...view, m: "click", r: "example.org", c: true }]) {
    expect((await track(body)).status).toBe(204);
  }
  expect(rpc).toHaveBeenNthCalledWith(1, "record_site_view", expect.objectContaining({ p_message: null, p_consented: false }));
  expect(rpc).toHaveBeenNthCalledWith(2, "record_site_view", expect.objectContaining({ p_message: "message" }));
  expect(rpc).toHaveBeenNthCalledWith(3, "record_site_view_for_click", expect.objectContaining({ p_click: "click", p_consented: true }));
  expect(log).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(log.mock.calls)).not.toContain("private");
});
