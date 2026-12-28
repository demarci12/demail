import { createClient } from "@supabase/supabase-js";
import { afterEach, expect, test, vi } from "vitest";
import { api } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { generateKey } from "@/lib/api/keys";
import { canonicalJson } from "@/lib/api/idempotency";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
const key = generateKey();
const id = "11111111-1111-4111-8111-111111111111";
const params = { params: Promise.resolve({}) };
const ok = api("contacts:read", async () => ({ status: 204 }));
const invalid = api("contacts:write", async () => { throw new ApiError(400, "invalid_request", "Fix input"); });
const write = api("contacts:write", async () => ({ status: 204 }));
const auth = { authorization: "Bearer " + key.token };
function request(body = "{}", extras: Record<string,string> = {}) {
  return new Request("https://demail.example.test/api/fixture", {
    method: "POST", headers: { ...auth, "idempotency-key": "repeat", ...extras }, body,
  });
}
function setup(fail = "", role = "member") {
  const calls: string[] = [];
  let record: Record<string, unknown> | null = null;
  const client = createClient("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async (input, init) => {
      const table = new URL(String(input)).pathname.split("/").pop();
      const stage = table === "api_idempotency" ? String(init?.method) : String(table);
      calls.push(stage);
      if (stage === fail) return Response.json({ code: "private" }, { status: 403 });
      switch (stage) {
        case "api_keys": return Response.json([{ id, organization_id: id, created_by: id, scopes: ["contacts:write"], secret_hash: key.hash }]);
        case "organization_members": return Response.json([{ role }]);
        case "api_rate_hit": return Response.json(1);
        case "POST":
          if (record || fail === "vanish" || fail === "GET") return Response.json([]);
          record = JSON.parse(String(init?.body));
          return Response.json([{ key_id: id }]);
        case "GET": return Response.json(record ? [record] : []);
        case "PATCH":
          record = JSON.parse(String(init?.body));
          return Response.json({ key_id: id });
        case "DELETE":
          record = null;
          return new Response(null, { status: 204 });
        default: throw Error("Unexpected request");
      }
    } },
  });
  vi.mocked(createAdminClient).mockReturnValue(client as unknown as ReturnType<typeof createAdminClient>);
  return calls;
}
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

test("unauthorized, oversized and malformed JSON requests never claim a write", async () => {
  const calls = setup();
  expect((await ok(new Request("https://example.test"), params)).status).toBe(401);
  expect(calls).toEqual([]);
  for (const r of [request("{"), request("{}", { "content-length": "100001" }), request("ő".repeat(50001))]) {
    expect((await write(r, params)).status).toBe(400);
  }
  const rpc = api(null, async () => ({ status: 200 }), { rpcPost: true });
  expect(await (await rpc(request("{"), params)).json()).toMatchObject({ error: { code: -32700 } });
  expect(calls).not.toContain("POST");
});

test("replay of a completed no-content mutation has no body and honors the configured limit", async () => {
  vi.stubEnv("API_RATE_LIMIT_PER_MINUTE", "12");
  const calls = setup();
  expect((await write(request(), params)).status).toBe(204);
  const retry = await write(request(), params);
  expect(retry.status).toBe(204);
  expect(retry.headers.get("idempotent-replay")).toBe("true");
  expect(retry.headers.get("x-ratelimit-remaining")).toBe("11");
  expect(await retry.text()).toBe("");
  expect(calls.filter(c => c === "PATCH")).toHaveLength(1);
  expect(canonicalJson({ z: [null, { b: 2, a: 1 }], a: false })).toBe('{"a":false,"z":[null,{"a":1,"b":2}]}');
});

test("failed membership and idempotency reads are distinct from a missing claim", async () => {
  for (const stage of ["organization_members", "organizations", "api_rate_hit", "POST", "GET", "PATCH", "DELETE", "vanish"]) {
    setup(stage, stage === "organizations" ? "viewer" : "member");
    const result = await (stage === "DELETE" ? invalid : write)(request(), params);
    expect(result.status, stage).toBe(stage === "vanish" ? 409 : 500);
    expect(await result.text()).not.toContain("private");
  }
  const calls = setup();
  expect((await invalid(request(), params)).status).toBe(400);
  expect(calls).toContain("DELETE");
});

test("unexpected errors retain the claim and hide the original diagnostic", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  for (const failure of [Error("private"), "private", new ApiError(500, "internal", "Server error")]) {
    const calls = setup();
    const handler = api("contacts:write", async () => { throw failure; });
    const result = await handler(request(), params);
    expect(result.status).toBe(500);
    expect(await result.text()).not.toContain("private");
    expect(calls).not.toContain("DELETE");
    expect((await handler(request(), params)).status).toBe(409);
  }
  expect(JSON.stringify(log.mock.calls)).not.toContain("private");
});

test("nested write helpers reject a read scope and unrelated write scopes", async () => {
  for (const scope of ["contacts:read", "labels:write"] as const) {
    const calls = setup();
    const handler = api(null, ctx => ctx.runWrite(scope, "k", "update", {}, async () => ({ status: 200 })), { rpcPost: true });
    expect((await handler(request(), params)).status).toBe(403);
    expect(calls).not.toContain("POST");
  }
});

test("failed stream cancellation cannot replace the oversized request response", async () => {
  const calls = setup();
  const cancel = vi.fn(async () => { throw Error("disconnected"); });
  const body = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array(100001)); },
    cancel,
  });
  const init: RequestInit & { duplex: "half" } = { method: "POST", headers: auth, body, duplex: "half" };
  const response = await write(new Request("https://demail.example.test/api/fixture", init), params);
  expect(response.status).toBe(400);
  expect(cancel).toHaveBeenCalledOnce();
  expect(calls).not.toContain("POST");
});
