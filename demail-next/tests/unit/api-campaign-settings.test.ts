import { createClient } from "@supabase/supabase-js";
import { describe, expect, test, vi } from "vitest";
import { POST } from "@/app/api/v1/campaigns/route";
import { PATCH } from "@/app/api/v1/campaigns/[id]/route";
import { generateKey } from "@/lib/api/keys";
import { openApiDocument } from "@/lib/api/openapi";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

const ORG = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";
const URL_BASE = "https://demail.test/api/v1/campaigns";
const KEY = generateKey();

function setup({ scope = "campaigns:write", role = "member", result = Response.json({ id: ID, status: "draft" }) } = {}) {
  const write = vi.fn<(url: URL, init: RequestInit | undefined) => void>();
  const mockFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    switch (url.pathname) {
      case "/rest/v1/api_keys": return Response.json([{ id: ID, organization_id: ORG, secret_hash: KEY.hash, scopes: [scope], created_by: ID }]);
      case "/rest/v1/organization_members": return Response.json([{ role }]);
      case "/rest/v1/organizations": return Response.json([{ agency_id: null }]);
      case "/rest/v1/rpc/api_rate_hit": return Response.json(1);
      case "/rest/v1/campaigns":
        write(url, init);
        return result;
      default: throw new Error(`Unexpected request ${url.pathname}`);
    }
  };
  const client = createClient("https://database.test", "test-key", { global: { fetch: mockFetch }, auth: { persistSession: false } });
  vi.mocked(createAdminClient).mockReturnValue(client as unknown as ReturnType<typeof createAdminClient>);
  return write;
}

function invoke(method: "POST" | "PATCH", body: unknown, id = ID) {
  const url = method === "POST" ? URL_BASE : `${URL_BASE}/${id}`;
  const request = new Request(url, { method, body: JSON.stringify(body), headers: { authorization: `Bearer ${KEY.token}` } });
  const params = Promise.resolve<Record<string, string>>(method === "POST" ? {} : { id });
  return (method === "POST" ? POST : PATCH)(request, { params });
}

describe("REST campaign settings", () => {
  test("creates a draft in the key's workspace, leaving optional fields to their defaults", async () => {
    const write = setup();
    const response = await invoke("POST", { name: "  Welcome  " });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ data: { id: ID, status: "draft" } });
    expect(write.mock.calls[0][1]).toMatchObject({ method: "POST", body: JSON.stringify({ name: "Welcome", organization_id: ORG }) });
  });

  test("only changes requested settings on the specified campaign in the key's workspace", async () => {
    const write = setup();
    const patch = { send_days: 0, send_start: "08:00", track_opens: false };
    expect((await invoke("PATCH", patch)).status).toBe(200);
    const [url, init] = write.mock.calls[0];
    expect(url.searchParams.get("id")).toBe(`eq.${ID}`);
    expect(url.searchParams.get("organization_id")).toBe(`eq.${ORG}`);
    expect(init).toMatchObject({ method: "PATCH", body: JSON.stringify(patch) });
  });

  test.each([
    ["POST", {}],
    ["POST", { name: "Draft", status: "active" }],
    ["PATCH", {}],
    ["PATCH", { daily_limit: 5 }],
    ["PATCH", { timezone: "invalid-timezone" }],
    ["PATCH", { send_start: "08:60" }],
    ["PATCH", { send_days: 128 }],
    ["PATCH", { send_start: "10:00", send_end: "09:00" }],
  ] as const)("rejects %s with invalid settings %o before a write", async (method, body) => {
    const write = setup();
    const response = await invoke(method, body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_request" } });
    expect(write).not.toHaveBeenCalled();
  });

  test("maps the database constraint for a single changed time bound to 400", async () => {
    setup({ result: Response.json({ code: "23514" }, { status: 400 }) });
    const response = await invoke("PATCH", { send_end: "06:00" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { message: "send_end must be later than send_start" } });
  });

  test("returns 404 when the workspace-scoped target does not exist", async () => {
    setup({ result: Response.json([]) });
    expect((await invoke("PATCH", { name: "Edited" })).status).toBe(404);
  });

  test.each([{ scope: "campaigns:read" }, { role: "viewer" }])("requires a live write key (%o)", async (key) => {
    const write = setup(key);
    expect((await invoke("POST", { name: "Draft" })).status).toBe(403);
    expect((await invoke("PATCH", { name: "Edited" })).status).toBe(403);
    expect(write).not.toHaveBeenCalled();
  });

  test("documents a required name on creation and optional metadata on edit", () => {
    const paths = openApiDocument("https://demail.test").paths;
    const create = paths["/api/v1/campaigns"].post;
    const edit = paths["/api/v1/campaigns/{id}"].patch;
    expect(create["x-scope"]).toBe("campaigns:write");
    expect(edit["x-scope"]).toBe("campaigns:write");
    expect(create.requestBody.content["application/json"].schema).toMatchObject({ required: ["name"], additionalProperties: false });
    expect(edit.requestBody.content["application/json"].schema.additionalProperties).toBe(false);
  });
});
