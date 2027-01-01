import { beforeEach, expect, test, vi } from "vitest";
import * as settings from "@/app/app/settings/enrichment/actions";
import { workflowDb, id, other, form } from "./workflow-db";

const api=vi.hoisted(()=>({canSeal:vi.fn(),sealFor:vi.fn()}));
vi.mock("@/lib/org",()=>({getOrgContext:()=>db.ctx}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
vi.mock("@/lib/crypto/secretbox",()=>api);
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(decodeURIComponent(url));}}));
let db:ReturnType<typeof workflowDb>;
const back=(promise:Promise<unknown>,message:string)=>expect(promise).rejects.toThrow(message);
const provider=()=>form({role:"enrich",kind:"hunter",api_key:"test-key-1234"});
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  db.rows["POST:enrichment_providers"]=[{id}];
  api.canSeal.mockReturnValue(true);
  api.sealFor.mockReturnValue("protected");
});

test("settings require management rights and enforce the daily budget",async()=>{
  db.ctx.canManage=false;
  await back(settings.addProvider(provider()),"Only owners");
  db.ctx.canManage=true;
  const save=(daily_call_limit:string)=>settings.saveEnrichmentSettings(form({enabled:"on",daily_call_limit}));
  await back(save("5001"),"1 to 5000");
  await back(save("5000"),"Settings saved");
  expect(db.calls[0].body).toEqual({organization_id:"org",enabled:true,daily_call_limit:5000});
  db.failures.add("POST:enrichment_settings");
  await back(save("1"),"Could not save");
});

test("validates encryption, role, provider type, credentials and HTTPS endpoint",async()=>{
  const add=settings.addProvider;
  api.canSeal.mockReturnValueOnce(false);
  await back(add(provider()),"MAILBOX_ENCRYPTION_KEY");
  await back(add(form()),"Pick a list");
  await back(add(form({role:"verify"})),"provider type");
  await back(add(form({role:"enrich",kind:"apollo"})),"whole API key");
  await back(add(form({role:"verify",kind:"http",api_key:"fixture1"})),"base URL");
  expect(db.calls).toEqual([]);
});

test("blocks registration when usage is unavailable or the list is full",async()=>{
  db.failures.add("HEAD:enrichment_providers");
  await back(settings.addProvider(provider()),"check the provider limit");
  db.failures.clear();
  db.rows["HEAD:enrichment_providers"]=Array(10).fill({});
  await back(settings.addProvider(provider()),"at most 10");
  expect(db.all("POST:enrichment_providers")).toHaveLength(0);
  expect(api.sealFor).not.toHaveBeenCalled();
});

test("binds protected credentials to the inserted provider and rolls back failed key storage",async()=>{
  await back(settings.addProvider(provider()),"Provider added");
  expect(db.all("POST:enrichment_providers")[0].body).toMatchObject({label:"Hunter",organization_id:"org",position:0});
  expect(db.all("POST:enrichment_credentials")[0].body).toEqual({provider_id:id,organization_id:"org",ciphertext:"protected",key_hint:"1234"});
  expect(api.sealFor).toHaveBeenCalledWith("enrichment-key","test-key-1234");
  db.failures.add("POST:enrichment_credentials");
  await back(settings.addProvider(form({role:"verify",kind:"http",base_url:"https://api.example.org",label:"Partner",api_key:"test-key-1234"})),"Could not store");
  expect(Object.fromEntries(db.all("DELETE:enrichment_providers")[0].query)).toEqual({organization_id:"eq.org",id:"eq."+id});
  expect(JSON.stringify(db.calls)).not.toContain("test-key-1234");
  db.failures.add("POST:enrichment_providers");
  await back(settings.addProvider(provider()),"Could not add");
});

test("reorders only the chosen list, handles boundaries and toggles providers",async()=>{
  db.rows["GET:enrichment_providers"]=[{id,role:"verify",enabled:true},{id:other,role:"verify",enabled:false}];
  await back(settings.moveProvider(id,"up"),"unchanged");
  await back(settings.moveProvider(id,"down"),"Order saved");
  expect(db.all("PATCH:enrichment_providers").map(c=>[c.query.get("id"),c.body.position])).toEqual([["eq."+other,0],["eq."+id,1]]);
  await back(settings.toggleProvider(id),"turned off");
  await back(settings.toggleProvider(other),"turned on");
  await back(settings.removeProvider(id),"Provider removed");
  db.failures.add("PATCH:enrichment_providers");
  db.failures.add("DELETE:enrichment_providers");
  await back(settings.moveProvider(other,"up"),"Could not change");
  await back(settings.toggleProvider(id),"Could not update");
  await back(settings.removeProvider(id),"Could not remove");
});

test("invalid or missing providers cause no writes",async()=>{
  for(const key of ["bad",id]){
    await back(settings.moveProvider(key,"up"),"Unknown provider");
    await back(settings.toggleProvider(key),"Unknown provider");
  }
  await back(settings.removeProvider("bad"),"Unknown provider");
  expect(db.all("PATCH:enrichment_providers")).toHaveLength(0);
});

test("an unavailable ordering list does not rewrite provider positions",async()=>{
  let reads=0;
  Object.defineProperty(db.rows,"GET:enrichment_providers",{get:()=>++reads===1?[{id,role:"verify"}]:null});
  await back(settings.moveProvider(id,"up"),"unchanged");
  expect(db.all("PATCH:enrichment_providers")).toHaveLength(0);
});
