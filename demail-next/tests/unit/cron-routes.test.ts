import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as send from "@/app/api/cron/send/route";
import * as sync from "@/app/api/cron/sync/route";
import * as warmup from "@/app/api/cron/warmup/route";
import * as ai from "@/app/api/cron/ai/route";
import * as forms from "@/app/api/cron/forms/route";
import * as webhooks from "@/app/api/cron/webhooks/route";
import * as automations from "@/app/api/cron/automations/route";
import * as crm from "@/app/api/cron/crm/route";
import * as dnsbl from "@/app/api/cron/dnsbl/route";
import * as domains from "@/app/api/cron/domains/route";
import * as verify from "@/app/api/cron/verify/route";
import * as tick from "@/app/api/cron/tick/route";

const { beat, run } = vi.hoisted(() => ({
  beat: vi.fn(),
  run: vi.fn(async (name: string) => ({ job: name })),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: beat }) }));
vi.mock("@/lib/send/run", () => ({ runSendTick: () => run("send") }));
vi.mock("@/lib/sync/run", () => ({ runSyncTick: () => run("sync") }));
vi.mock("@/lib/warmup/run", () => ({ runWarmupTick: () => run("warmup") }));
vi.mock("@/lib/ai/classify", () => ({ runAiTick: () => run("ai") }));
vi.mock("@/lib/forms/run", () => ({ runFormsTick: () => run("forms") }));
vi.mock("@/lib/webhooks/run", () => ({ runWebhooks: () => run("webhooks") }));
vi.mock("@/lib/automations/engine", () => ({ runAutomations: () => run("automations") }));
vi.mock("@/lib/crm/run", () => ({ runCrmTick: () => run("crm") }));
vi.mock("@/lib/deliverability/dnsbl-run", () => ({ runDnsblChecks: () => run("dnsbl") }));
vi.mock("@/lib/deliverability/run", () => ({ runDomainChecks: () => run("domains") }));
vi.mock("@/lib/verify/run", () => ({ runVerifyTick: () => run("verify") }));
vi.mock("@/lib/migrate/run", () => ({ runMigrateTick: () => run("migrate") }));
vi.mock("@/lib/research/run", () => ({ runResearchTick: () => run("research") }));
vi.mock("@/lib/slack/run", () => ({ runSlackTick: () => run("slack") }));
const routes = { send, sync, warmup, ai, forms, webhooks, automations, crm, dnsbl, domains, verify, tick };
const secret = "local-credential-for-fixtures";
function request(method: string, authorized = true) {
  return new Request("https://demail.example.test", { method, headers: authorized ? { authorization: "Bearer " + secret } : {} });
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", secret);
  vi.spyOn(console, "error").mockImplementation(() => {});
  run.mockClear();
  beat.mockReset();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

for (const [name, route] of Object.entries(routes)) {
  test(name + " rejects unsigned requests before executing any worker", async () => {
    expect((await route.POST(request("POST", false))).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "another-local-fixture");
    expect((await route.GET(request("GET"))).status).toBe(401);
    vi.stubEnv("CRON_SECRET", undefined);
    expect((await route.GET(request("GET"))).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
    expect(beat).not.toHaveBeenCalled();
  });
  if (name === "tick") continue;
  test(name + " records results, tolerates heartbeat failure and redacts worker errors", async () => {
    beat.mockRejectedValueOnce(Error("offline"));
    expect(await (await route.GET(request("GET"))).json()).toEqual({ job: name });
    expect(beat).toHaveBeenCalledWith("record_cron_heartbeat", { p_job: name, p_ms: expect.any(Number), p_ok: true });
    for (const reason of [Error("private diagnostic"), "private diagnostic"]) {
      run.mockRejectedValueOnce(reason);
      const response = await route.POST(request("POST"));
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: name + "_failed" });
      expect(beat).toHaveBeenLastCalledWith("record_cron_heartbeat", expect.objectContaining({ p_job: name, p_ok: false }));
    }
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("private diagnostic");
  });
}

test("combined scheduler isolates lane failures and preserves all ten results", async () => {
  run.mockRejectedValueOnce(Error("private diagnostic")).mockRejectedValueOnce("private diagnostic");
  const response = await tick.POST(request("POST"));
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(Object.keys(result)).toHaveLength(10);
  expect(result).toMatchObject({ send: { error: "failed" }, sync: { error: "failed" }, research: { job: "research" } });
  expect(beat).toHaveBeenCalledTimes(10);
  expect(beat.mock.calls.filter(([, params]) => !params.p_ok)).toHaveLength(2);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("private diagnostic");
});
