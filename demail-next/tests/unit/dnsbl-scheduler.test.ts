import { beforeEach,expect,test,vi } from "vitest";
import { applyDnsblPauses,runDnsblChecks } from "@/lib/deliverability/dnsbl-run";
import { workflowDb } from "./workflow-db";

const api=vi.hoisted(()=>({dnsblZones:vi.fn(),queryList:vi.fn()}));
vi.mock("@/lib/deliverability/dnsbl",()=>api);
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
let db:ReturnType<typeof workflowDb>;
const target={domain:"example.org",organization_id:"org",kind:"sending"};
const stamp="2026-03-01T10:00:00Z";
const listed={...target,list:"first",status:"listed",listed_since:stamp};
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  api.dnsblZones.mockReturnValue(["first","second","third"]);
  api.queryList.mockImplementation(async (_domain,zone)=>({status:zone==="first"?"unknown":zone==="second"?"listed":"clean",answer:null}));
});

test("groups new sending-domain listings by workspace and skips active or manually resumed pauses",async()=>{
  db.rows["GET:dnsbl_settings"]=[{organization_id:"org"}];
  db.rows["GET:dnsbl_results"]=[listed,{...listed,list:"second",listed_since:null},
    {...listed,domain:"paused.org"},{...listed,domain:"resumed.org"}];
  db.rows["GET:dnsbl_pauses"]=[{...target,domain:"paused.org",active:true},{...target,domain:"resumed.org",resumed_at:stamp}];
  expect(await applyDnsblPauses(db.client,"org")).toBe(1);
  expect(db.calls[0].query.get("organization_id")).toBe("eq.org");
  expect(db.all("GET:dnsbl_results")[0].query.get("kind")).toBe("eq.sending");
  expect(db.all("POST:dnsbl_pauses")[0].body).toMatchObject({organization_id:"org",active:true,domain:"example.org",reason:"Listed on first, second"});
  db.failures.add("POST:dnsbl_pauses");
  expect(await applyDnsblPauses(db.client)).toBe(0);
});

test("shares resolver answers across workspaces while preserving separate listing timestamps",async()=>{
  db.rows["POST:dnsbl_due_targets"]=[target,{...target,organization_id:"other"}];
  db.rows["GET:dnsbl_results"]=[listed,{...listed,list:"second"}];
  expect(await runDnsblChecks()).toEqual({checked:2,paused:0});
  expect(api.queryList).toHaveBeenCalledTimes(3);
  const saves=db.all("POST:dnsbl_results");
  expect(saves.map(c=>(c.body as unknown as typeof listed[])[0].organization_id).sort()).toEqual(["org","other"]);
  expect(saves[0].body).toMatchObject([{listed_since:stamp,status:"unknown"},{listed_since:stamp,status:"listed"},{listed_since:null,status:"clean"}]);
  expect(db.all("DELETE:dnsbl_results").at(-1)?.query.get("checked_at")).toMatch(/^lt\./);
});

test("only counts persisted checks and distinguishes empty or unavailable settings",async()=>{
  db.rows["POST:dnsbl_due_targets"]=[target];
  db.failures.add("POST:dnsbl_results");
  db.rows["GET:dnsbl_results"]=null;
  db.rows["GET:dnsbl_settings"]=null;
  expect(await runDnsblChecks()).toEqual({checked:0,paused:0});
  db.rows["POST:dnsbl_due_targets"]=null;
  db.rows["GET:dnsbl_settings"]=[{organization_id:"org"}];
  db.rows["GET:dnsbl_pauses"]=null;
  expect(await runDnsblChecks()).toEqual({checked:0,paused:0});
  db.failures.add("GET:dnsbl_settings");
  await expect(runDnsblChecks()).rejects.toThrow("settings");
  db.failures.add("POST:dnsbl_due_targets");
  await expect(runDnsblChecks()).rejects.toThrow("targets");
});
