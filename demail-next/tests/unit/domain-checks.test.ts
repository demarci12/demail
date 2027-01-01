import { beforeEach,expect,test,vi } from "vitest";
import { checkDomain,checkPortalTxt,recordsToPublish } from "@/lib/deliverability/dns";
import { checkAndStorePortal,runDomainChecks } from "@/lib/deliverability/run";
import { workflowDb } from "./workflow-db";

const dns=vi.hoisted(()=>({resolveTxt:vi.fn(),resolveCname:vi.fn()}));
vi.mock("node:dns/promises",()=>dns);
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
let db:ReturnType<typeof workflowDb>;
const hostname="team.example.org";
const portal={hostname,organization_id:"org",verify_token:"proof",verified_at:null,updated_at:"2026-10-25T00:00:00Z"};
const key="PATCH:portal_domains";
const check=()=>checkAndStorePortal(db.client,portal);
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  db.rows[key]=[{organization_id:"org"}];
  dns.resolveTxt.mockResolvedValue([["demail-verify=","proof"]]);
  dns.resolveCname.mockRejectedValue({code:"ENODATA"});
});

test("scheduled checks join TXT chunks and preserve existing verification dates",async()=>{
  db.rows["GET:sending_domains"]=[{id:"s",organization_id:"org",domain:"example.org",provider_hint:"google"}];
  db.rows["GET:portal_domains"]=[{...portal,verified_at:portal.updated_at}];
  dns.resolveTxt.mockResolvedValueOnce([["v=spf1 ","include:_spf.google.com ~all"]])
    .mockResolvedValueOnce([["v=DMARC1; p=reject"]]).mockResolvedValueOnce([["v=DKIM1"]]);
  expect(await runDomainChecks()).toEqual({checked:1,portals:1});
  expect(db.all("PATCH:sending_domains")[0].body).toMatchObject({spf_status:"pass",dkim_status:"pass",dmarc_status:"pass"});
  expect(dns.resolveTxt).toHaveBeenCalledWith("_demail."+hostname);
  expect(db.all(key)[0].body.verified_at).toBe(portal.updated_at);
});

test.each([
  ["ENODATA","missing"],["ENOTFOUND","missing"],["SERVFAIL","unreachable"],
])("DNS %s only clears ownership for definitive absence",async(code,status)=>{
  dns.resolveTxt.mockRejectedValueOnce({code});
  expect(await check()).toBe(status);
  expect(db.all(key)[0].body).toEqual({last_checked_at:expect.any(String),...(status==="missing"?{verified_at:null}:{})});
});

test("refuses stale verification and stale resolver errors after replacement",async()=>{
  db.rows[key]=[];
  await expect(check()).rejects.toThrow("could not store");
  dns.resolveTxt.mockRejectedValueOnce({code:"SERVFAIL"});
  await expect(check()).rejects.toThrow("could not store");
  for(const call of db.all(key)) expect(Object.fromEntries(call.query)).toMatchObject({
    organization_id:"eq.org",hostname:"eq."+hostname,updated_at:"eq."+portal.updated_at});
});

test("unique conflicts clear only the same claim, and failed retries surface",async()=>{
  db.errorCodes.set(key,"23505");
  await expect(check()).rejects.toThrow("could not store");
  vi.spyOn(db.errorCodes,"get").mockImplementationOnce(()=>{db.errorCodes.clear();return "23505";});
  expect(await check()).toBe("taken");
  expect(db.all(key).at(-1)?.body.verified_at).toBeNull();
  expect(db.all(key).at(-1)?.query.toString()).toBe(db.all(key)[0].query.toString());
  expect(await check()).toBe("verified");
});

test("failed portal checks are excluded from totals and sending list errors surface",async()=>{
  db.rows["GET:portal_domains"]=[portal];
  db.failures.add(key);
  expect(await runDomainChecks()).toEqual({checked:0,portals:0});
  db.failures.add("GET:portal_domains");
  const log=vi.spyOn(console,"error").mockImplementation(()=>{});
  expect(await runDomainChecks()).toEqual({checked:0,portals:0});
  expect(log).toHaveBeenCalledWith("could not list portal domains");
  log.mockRestore();
  db.failures.add("GET:sending_domains");
  await expect(runDomainChecks()).rejects.toThrow("list sending domains");
});

test("distinguishes resolver failures, conflicting SPF, redirects and missing policy",async()=>{
  for(const [answers,status] of [
    [[], "missing"],[[["v=spf1 ~all"],["v=spf1 -all"]],"fail"],
    [[["v=spf1 redirect=example.org"]],"unknown"],[[["v=spf1 -all"]],"fail"],
  ] as const){
    dns.resolveTxt.mockResolvedValueOnce(answers).mockResolvedValueOnce([["v=DMARC1"]]);
    expect(await checkDomain(hostname,"google","custom",true)).toMatchObject({
      spf:{status},dkim:{status:"unknown"},dmarc:{status:"fail"}});
  }
  expect(dns.resolveCname).toHaveBeenCalledTimes(4);
  dns.resolveTxt.mockRejectedValue({code:"SERVFAIL"});
  expect(await checkDomain(hostname,"other",null)).toMatchObject({spf:{status:"unknown"},dmarc:{status:"unknown"}});
  dns.resolveTxt.mockRejectedValue({code:"ENOTFOUND"});
  dns.resolveCname.mockResolvedValue(["key.example.org"]);
  expect(await checkDomain(hostname,"microsoft",null)).toMatchObject({dkim:{status:"pass"},dmarc:{status:"missing"}});
});

test("unanswered portal lookups expire without revoking ownership",async()=>{
  vi.useFakeTimers();
  try {
    dns.resolveTxt.mockReturnValueOnce(new Promise(()=>{}));
    const result=checkPortalTxt(hostname,"proof");
    await vi.advanceTimersByTimeAsync(4000);
    expect(await result).toBe("error");
  } finally { vi.useRealTimers(); }
});

test("first provider setup suggests a single provider-specific SPF record",()=>{
  expect(recordsToPublish(hostname,"microsoft","owner@example.org").spf).toMatchObject({
    note:"dns.spf.new",value:"v=spf1 include:spf.protection.outlook.com ~all"});
});
