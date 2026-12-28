import { createClient } from "@supabase/supabase-js";
import { afterEach, expect, test, vi } from "vitest";
import { GET } from "@/app/api/poller/mailboxes/route";
import { POST } from "@/app/api/poller/wake/route";
import { createAdminClient } from "@/lib/supabase/admin";

const { sync, servers, resolve } = vi.hoisted(() => ({ sync: vi.fn(), servers: vi.fn(), resolve: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/sync/run", () => ({ runSyncTick: sync }));
vi.mock("@/lib/mail/smtp/config", () => ({ loadServers: servers }));
vi.mock("@/lib/mail/smtp/hosts", () => ({ resolvePublicHost: resolve }));
const token = "local-poller-fixture".repeat(2);
const id = "11111111-1111-4111-8111-111111111111";
const org = "22222222-2222-4222-8222-222222222222";
const mailbox = { id, organization_id: org };
function request(body?: string, authorized = true) {
  return new Request("https://demail.example.test", { method: body ? "POST" : "GET",
    headers: authorized ? { authorization: "Bearer " + token } : {}, body });
}
function fixture(data: unknown) {
  vi.stubEnv("POLLER_TOKEN", token);
  const calls: URL[] = [];
  const client = createClient("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async input => {
      const url = new URL(String(input));
      calls.push(url);
      return Response.json(data);
    } },
  });
  vi.mocked(createAdminClient).mockReturnValue(client as unknown as ReturnType<typeof createAdminClient>);
  return calls;
}
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

test("poller endpoints fail before opening credentials or syncing without a valid token", async () => {
  for (const secret of [undefined, "short", "wrong".repeat(8), token]) {
    vi.stubEnv("POLLER_TOKEN", secret);
    expect((await GET(request(undefined, secret !== token))).status).toBe(401);
    expect((await POST(request("{}", secret !== token))).status).toBe(401);
  }
  expect(createAdminClient).not.toHaveBeenCalled();
  expect(sync).not.toHaveBeenCalled();
});

test("poller inventory skips inaccessible accounts and binds the lookup to the owning workspace", async () => {
  fixture(null);
  expect(await (await GET(request())).json()).toEqual({ mailboxes: [] });
  const calls = fixture([mailbox, { ...mailbox, id: "missing" }, { ...mailbox, id: "unavailable" }]);
  const imap = { host: "imap.example.test", port: 993, security: "ssl", username: "test", password: "fixture" };
  servers.mockResolvedValueOnce({ imap }).mockResolvedValueOnce({}).mockRejectedValueOnce(Error("offline"));
  resolve.mockResolvedValueOnce("192.0.2.1");
  const response = await GET(request());
  expect(calls[0].searchParams.get("provider")).toBe("eq.smtp");
  expect(calls[0].searchParams.get("status")).toBe("eq.active");
  expect(servers).toHaveBeenCalledWith(expect.anything(), id, org);
  expect(resolve).toHaveBeenCalledExactlyOnceWith(imap.host);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ mailboxes: [{ id, ...imap, ip: "192.0.2.1" }] });
});

test("wake validates mailbox ID and uses the stored organization for both the update and sync", async () => {
  const calls = fixture([]);
  for (const body of ["{", "{}"]) expect((await POST(request(body))).status).toBe(400);
  expect(calls).toEqual([]);
  const wake = () => POST(request(JSON.stringify({ mailbox_id: id, organization_id: id })));
  expect((await wake()).status).toBe(404);
  const reads = fixture([mailbox]);
  sync.mockResolvedValueOnce({ synced: 1 }).mockRejectedValueOnce(Error("private"));
  expect(await (await wake()).json()).toEqual({ synced: 1 });
  expect(reads[1].searchParams.get("organization_id")).toBe("eq." + org);
  expect(reads[1].searchParams.get("mailbox_id")).toBe("eq." + id);
  expect(sync).toHaveBeenCalledWith({ organizationId: org, viaPoller: true });
  const failed = await wake();
  expect(failed.status).toBe(500);
  expect(await failed.json()).toEqual({ error: "sync_failed" });
});
