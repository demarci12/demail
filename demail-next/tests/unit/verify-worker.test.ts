import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { verifyEmails } from "@/lib/verify/check";
import { runVerifyTick, verifyTargets } from "@/lib/verify/run";

const { mx, v4, v6, rpc } = vi.hoisted(() => ({ mx:vi.fn(), v4:vi.fn(), v6:vi.fn(), rpc:vi.fn() }));
vi.mock("node:dns/promises", () => ({ resolveMx:mx, resolve4:v4, resolve6:v6 }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));

beforeEach(() => {
  vi.resetAllMocks();
  mx.mockResolvedValue([{exchange:"mail.example.org", priority:10}]);
  v4.mockResolvedValue([]);
  v6.mockResolvedValue([]);
});
afterEach(() => vi.useRealTimers());

test("normalizes the lookup key, skips invalid syntax and disposable domains, and preserves result order", async () => {
  vi.useFakeTimers();
  const results = await verifyEmails(["a@EXAMPLE.org","bad","b@mailinator.com","info@example.org"]);
  expect(results.map(r => r.status)).toEqual(["valid","invalid","invalid","risky"]);
  expect(mx.mock.calls).toEqual([["example.org"]]);
  expect(vi.getTimerCount()).toBe(0);
});

test("null MX refuses mail, absent MX falls back to address records and DNS errors stay inconclusive", async () => {
  for (const exchange of ["","."]) {
    mx.mockResolvedValueOnce([{exchange,priority:0}]);
    expect(await verifyEmails(["a@example.org"])).toMatchObject([{status:"invalid",reason:"no_mail_server"}]);
  }
  expect(v4).not.toHaveBeenCalled();
  mx.mockRejectedValueOnce({code:"ENODATA"});
  v4.mockRejectedValueOnce({code:"ENOTFOUND"});
  v6.mockResolvedValueOnce(["::1"]);
  expect((await verifyEmails(["a@example.org"]))[0].status).toBe("valid");
  mx.mockResolvedValue([]);
  expect((await verifyEmails(["a@example.org"]))[0].status).toBe("invalid");
  v4.mockRejectedValueOnce(new Error());
  expect((await verifyEmails(["a@example.org"]))[0].status).toBe("unknown");
  mx.mockRejectedValueOnce(new Error());
  expect((await verifyEmails(["a@example.org"]))[0].reason).toBe("dns_unavailable");
});

test("times out stalled DNS and clears timers", async () => {
  vi.useFakeTimers();
  mx.mockReturnValueOnce(new Promise(() => {}));
  const pending = verifyEmails(["a@example.org"]);
  await vi.advanceTimersByTimeAsync(4000);
  expect(await pending).toMatchObject([{status:"unknown"}]);
  expect(vi.getTimerCount()).toBe(0);
});

const target = {id:"one",organization_id:"org1",email:"a@example.org"};
test("counts only stored invalid and checked results, scoped by workspace and original address", async () => {
  rpc.mockResolvedValueOnce({data:[target,{...target,id:"two",email:"bad"},{...target,organization_id:"org2",id:"three",email:"bad2"}]})
    .mockResolvedValueOnce({data:0}).mockResolvedValueOnce({data:1}).mockResolvedValueOnce({data:1});
  expect(await runVerifyTick()).toEqual({checked:2,invalid:1});
  expect(rpc.mock.calls[0]).toEqual(["contacts_to_verify",{p_limit:200}]);
  expect(rpc.mock.calls.slice(1).map(([,args]) => [args.p_org,args.p_results[0].email])).toEqual([
    ["org1","bad"],["org1",target.email],["org2","bad2"],
  ]);
});

test("empty queues avoid writes and failed reads or invalid database counts never report success", async () => {
  expect(await verifyTargets([])).toEqual({checked:0,invalid:0});
  rpc.mockResolvedValueOnce({data:null});
  expect(await runVerifyTick(1)).toEqual({checked:0,invalid:0});
  rpc.mockResolvedValueOnce({error:{}});
  await expect(runVerifyTick()).rejects.toThrow("read the verification queue");
  for (const reply of [{error:{}},{data:null},{data:1.5},{data:-1},{data:2}]) {
    rpc.mockResolvedValueOnce(reply);
    await expect(verifyTargets([target])).rejects.toThrow("store verification");
  }
});

test("partial failures retain accepted counts for the dashboard", async () => {
  rpc.mockResolvedValueOnce({data:1}).mockResolvedValueOnce({error:{}});
  await expect(verifyTargets([{...target,id:"two",email:"bad"},target])).rejects.toMatchObject({saved:{checked:1,invalid:1}});
});

test("slow DNS saves completed batches within the tick budget without marking untouched contacts", async () => {
  vi.useFakeTimers();
  const targets = Array.from({length:200}, (_,i) => ({...target,id:String(i),email:"a@domain"+i+".org"}));
  rpc.mockResolvedValueOnce({data:targets}).mockResolvedValue({data:8});
  mx.mockImplementation(() => new Promise(() => {}));
  const result = runVerifyTick();
  await vi.advanceTimersByTimeAsync(36_000);
  expect(await result).toEqual({checked:72,invalid:0});
  expect(mx).toHaveBeenCalledTimes(72);
  expect(rpc).toHaveBeenCalledTimes(10);
  expect(vi.getTimerCount()).toBe(0);
});

test("lookups for the same host are reused across persisted batches", async () => {
  rpc.mockResolvedValueOnce({data:Array.from({length:9},(_,i)=>({...target,id:String(i)}))})
    .mockResolvedValueOnce({data:8}).mockResolvedValueOnce({data:1});
  expect(await runVerifyTick()).toEqual({checked:9,invalid:0});
  expect(mx).toHaveBeenCalledTimes(1);
});
