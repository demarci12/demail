import { beforeEach, expect, test, vi } from "vitest";
import { consensusVerify, enrichContacts } from "@/lib/enrichment/run";
import { workflowDb } from "./workflow-db";

const api = vi.hoisted(() => ({ canSeal:vi.fn(), findContact:vi.fn(), verifyEmail:vi.fn(), verifyTargets:vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({createAdminClient:()=>db.client}));
vi.mock("@/lib/crypto/secretbox", () => ({
  canSeal:api.canSeal,
  openFor:(purpose:string, key:string)=>{
    if (purpose!=="enrichment-key" || key==="bad") throw Error("unavailable");
    return "test-"+key;
  },
}));
vi.mock("@/lib/enrichment/adapters",()=>api);
vi.mock("@/lib/verify/run",()=>api);

let db:ReturnType<typeof workflowDb>;
const contact={id:"c",first_name:" Ada ",last_name:"Lee",email:"ada@EXAMPLE.ORG",verify_status:"risky"};
const enrich=()=>enrichContacts("org",["c"],["email","phone"]);
const verify=()=>consensusVerify("org",["c"]);
beforeEach(()=>{
  vi.resetAllMocks();
  api.canSeal.mockReturnValue(true);
  api.verifyEmail.mockResolvedValue("valid");
  db=workflowDb();
  Object.assign(db.rows,{
    "GET:enrichment_settings":[{enabled:true}],
    "GET:enrichment_providers":["a","b","missing","broken"].map(id=>({id,label:id,kind:id==="a"?"hunter":"custom"})),
    "GET:enrichment_credentials":["a","b","broken"].map(provider_id=>({provider_id,ciphertext:provider_id==="broken"?"bad":provider_id})),
    "GET:contacts":[contact], "POST:reserve_enrichment_call":true,
    "POST:set_contact_enrichment":2, "POST:set_contact_consensus":1,
  });
});

test("requires workspace opt-in and usable credentials before looking up contacts",async()=>{
  db.rows["GET:enrichment_settings"]=[];
  expect((await enrich()).message).toContain("is off");
  db.rows["GET:enrichment_settings"]=[{enabled:true}];
  api.canSeal.mockReturnValue(false);
  expect((await verify()).message).toContain("MAILBOX_ENCRYPTION_KEY");
  api.canSeal.mockReturnValue(true);
  db.rows["GET:enrichment_credentials"]=[{provider_id:"a",ciphertext:"key"}];
  expect((await verify()).message).toContain("at least two");
  db.rows["GET:enrichment_providers"]=[];
  expect((await enrich()).message).toContain("Add an enrichment provider");
  expect(db.all("GET:contacts")).toHaveLength(0);
});

test("limits the selection, charges each lookup and records only missing values with their source",async()=>{
  db.rows["GET:contacts"]=[contact,{...contact,id:"saved",phone:"123"},{...contact,id:"free",email:"a@gmail.com"},
    {...contact,id:"nameless",first_name:null,last_name:null}];
  db.rows["GET:contact_enrichment"]=[{contact_id:"saved",field:"email"}];
  api.findContact.mockResolvedValueOnce({email:"ada@example.org"}).mockResolvedValueOnce({phone:"+12025550123"});
  const result=await enrichContacts("org",Array.from({length:24},(_,i)=>String(i)),["email","phone"]);
  expect(result.message).toContain("Found 2 values for 1 of 4 contacts, skipped 3");
  const query=db.all("GET:contacts")[0].query;
  expect(query.get("organization_id")).toBe("eq.org");
  expect(query.get("id")?.split(",")).toHaveLength(20);
  expect(api.findContact).toHaveBeenCalledWith(expect.objectContaining({kind:"hunter"}),"test-a",
    {firstName:"Ada",lastName:"Lee",domain:"example.org",company:null});
  expect(db.all("POST:reserve_enrichment_call").map(c=>c.body)).toEqual([{p_org:"org"},{p_org:"org"}]);
  expect(db.all("POST:set_contact_enrichment")[0].body).toEqual({p_org:"org",p_results:[
    {id:"c",field:"email",value:"ada@example.org",source:"a"},{id:"c",field:"phone",value:"+12025550123",source:"b"},
  ]});
});

test("a failed reservation blocks paid calls for both paths",async()=>{
  db.failures.add("POST:reserve_enrichment_call");
  for (const run of [enrich,verify]) expect((await run()).message).toContain("daily call cap");
  expect(api.findContact).not.toHaveBeenCalled();
  expect(api.verifyEmail).not.toHaveBeenCalled();
});

test("requires two answers, skips invalid addresses and keeps the built-in risk floor",async()=>{
  db.rows["GET:contacts"]=[contact,{...contact,id:"bad",verify_status:"invalid"}];
  api.verifyEmail.mockRejectedValueOnce(Error("offline"));
  expect((await verify()).message).toContain("1 had fewer");
  expect(db.all("POST:set_contact_consensus")).toHaveLength(0);
  expect((await verify()).message).toContain("Stored 1 consensus");
  expect(api.verifyEmail).toHaveBeenCalledTimes(4);
  expect(db.all("POST:set_contact_consensus")[0].body).toEqual({p_org:"org",p_results:[
    {id:"c",email:contact.email,status:"risky",votes:2,catch_all:false},
  ]});
});

test("runs built-in checks before purchasing votes on fresh addresses",async()=>{
  const fresh={...contact,verify_status:null};
  db.rows["GET:contacts"]=[fresh];
  api.verifyTargets.mockImplementationOnce(()=>{db.rows["GET:contacts"]=[{...fresh,verify_status:"invalid"}];});
  await verify();
  expect(api.verifyTargets).toHaveBeenCalledWith([fresh]);
  expect(api.verifyEmail).not.toHaveBeenCalled();
});

test("uses a company hint for personal addresses and reports storage failures",async()=>{
  db.rows["GET:contacts"]=[{...contact,company:" Acme ",email:"ada@gmail.com"}];
  db.failures.add("POST:set_contact_enrichment");
  db.failures.add("POST:set_contact_consensus");
  api.findContact.mockResolvedValue({phone:"123"});
  expect((await enrich()).ok).toBe(false);
  expect(api.findContact).toHaveBeenCalledWith(expect.anything(),"test-b",expect.objectContaining({company:"Acme",domain:null}));
  expect((await verify()).ok).toBe(false);
});

test("unavailable lists and missing contacts never initiate paid requests",async()=>{
  db.failures.add("GET:contacts");
  db.failures.add("GET:contact_enrichment");
  expect((await enrich()).message).toContain("Used 0 provider calls");
  expect((await verify()).message).toContain("Used 0 provider calls");
  db.failures.add("GET:enrichment_credentials");
  expect((await enrich()).ok).toBe(false);
  db.failures.add("GET:enrichment_providers");
  expect((await verify()).ok).toBe(false);
  expect(db.all("POST:reserve_enrichment_call")).toHaveLength(0);
});

test("does not inflate missing storage counts and skips addresses without a domain or company",async()=>{
  db.rows["GET:contacts"]=[{...contact,email:"incomplete"}];
  expect((await enrich()).message).toContain("skipped 1");
  db.rows["GET:contacts"]=[contact];
  db.rows["POST:set_contact_enrichment"]=null;
  db.rows["POST:set_contact_consensus"]=null;
  api.findContact.mockResolvedValue({phone:"123"});
  expect((await enrich()).message).toContain("Found 0 values");
  expect((await verify()).message).toContain("Stored 0 consensus");
});
