import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as move from "@/app/app/settings/move/actions";
import * as brand from "@/app/app/settings/branding/actions";
import { ProviderError } from "@/lib/migrate/http";
import { workflowDb, id, form } from "./workflow-db";

const api=vi.hoisted(()=>({canSeal:vi.fn(),sealFor:vi.fn(),recordAudit:vi.fn(),check:vi.fn(),
  runMigrateTick:vi.fn(),after:vi.fn(),checkAndStorePortal:vi.fn()}));
vi.mock("@/lib/org",()=>({getOrgContext:()=>({...db.ctx,org:{id:"org",is_agency:true}})}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
vi.mock("@/lib/crypto/secretbox",()=>api);
vi.mock("@/lib/audit",()=>api);
vi.mock("@/lib/portal",()=>({appHost:()=>"app.example.org:443"}));
vi.mock("@/lib/deliverability/run",()=>api);
vi.mock("@/lib/migrate/run",()=>({openTool:()=>({check:api.check}),runMigrateTick:api.runMigrateTick}));
vi.mock("@/lib/i18n/server",()=>({getT:()=> (key:string)=>key}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
vi.mock("next/server",()=>({after:api.after}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(decodeURIComponent(url));}}));
let db:ReturnType<typeof workflowDb>;
const back=(promise:Promise<unknown>,message:string)=>expect(promise).rejects.toThrow(message);
const connect=()=>move.connectTool(form({tool:"instantly",key:"example-key-123"}));
const path="/app/settings/move";
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  db.rows["POST:can_write_org"]=true;
  db.rows["POST:create_tool_migration"]=id;
  api.canSeal.mockReturnValue(true);
  api.sealFor.mockReturnValue("protected");
});
afterEach(()=>{vi.restoreAllMocks();});

test("migration and branding require managers, and migrations recheck write permission",async()=>{
  db.ctx.canManage=false;
  await back(connect(),"onlyManagers");
  await back(brand.removeBranding(),"Only owners");
  db.ctx.canManage=true;
  db.rows["POST:can_write_org"]=false;
  await back(connect(),"onlyManagers");
  expect(api.check).not.toHaveBeenCalled();
});

test("checks access before sealing a migration key and schedules work after the response",async()=>{
  await back(move.connectTool(form()),"errTool");
  await back(move.connectTool(form({tool:"instantly"})),"errKey");
  api.canSeal.mockReturnValueOnce(false);
  await back(connect(),"errSetup");
  for(const [error,msg] of [[Error("private"),"errKey"],[new ProviderError("forbidden"),"err.forbidden"],
    [new ProviderError("rate"),"errDown"],[new ProviderError("not_found"),"errKey"]] as const){
    api.check.mockRejectedValueOnce(error);
    await back(connect(),msg);
  }
  expect(api.sealFor).not.toHaveBeenCalled();
  await back(connect(),path);
  expect(db.all("POST:create_tool_migration")[0].body).toEqual({p_org:"org",p_provider:"instantly",p_key:"protected",p_user:"actor"});
  expect(JSON.stringify(api.recordAudit.mock.calls)).not.toContain("example-key-123");
  expect(api.runMigrateTick).not.toHaveBeenCalled();
  const log=vi.spyOn(console,"error").mockImplementation(()=>{});
  api.runMigrateTick.mockRejectedValueOnce(Error("private"));
  await api.after.mock.calls[0][0]();
  expect(log).toHaveBeenCalledWith("tool migration kick failed");
  db.failures.add("POST:create_tool_migration");
  await back(connect(),"errSave");
  db.errorCodes.set("POST:create_tool_migration","23505");
  await back(connect(),"errOpen");
});

test("starts only ready jobs with known campaigns and releases leases on cancellation",async()=>{
  await back(move.startMigration(form()),"errGone");
  db.rows["GET:tool_migrations"]=[{id,provider:"instantly",preview:{campaigns:[{id:"known"}]}}];
  await back(move.startMigration(form({id})),"errNothing");
  const input=form({id,campaigns:"on",campaign:"unknown"});
  await back(move.startMigration(input),"errNoCampaigns");
  input.append("campaign","known");
  await back(move.startMigration(input),"errSave");
  db.rows["PATCH:tool_migrations"]=[{id,provider:"instantly"}];
  await back(move.startMigration(input),path);
  const started=db.all("PATCH:tool_migrations")[1];
  expect(started.body).toMatchObject({status:"running",options:{campaign_ids:["known"],blocklist:false,leads:false}});
  expect(Object.fromEntries(started.query)).toMatchObject({organization_id:"eq.org",status:"eq.ready"});
  db.rows["GET:tool_migrations"]=[{id,preview:{}}];
  await back(move.startMigration(form({id,blocklist:"on"})),path);
  await back(move.cancelMigration(form({id})),path);
  expect(db.all("PATCH:tool_migrations").at(-1)?.body).toMatchObject({status:"canceled",lease_token:null,lease_until:null});
  db.rows["PATCH:tool_migrations"]=[];
  await back(move.cancelMigration(form()),path);
  expect(api.recordAudit).toHaveBeenCalledTimes(3);
  db.failures.add("PATCH:tool_migrations");
  await back(move.cancelMigration(form({id})),"errSave");
});

test("sender linking is scoped to the current workspace",async()=>{
  db.rows["POST:link_tool_senders"]=null;
  await back(move.linkSenders(),"mg.linked");
  expect(db.all("POST:link_tool_senders")[0].body).toEqual({p_org:"org"});
  db.failures.add("POST:link_tool_senders");
  await back(move.linkSenders(),"errSave");
});

test("requires a plain brand name, valid accent and HTTPS links",async()=>{
  const save=(logo_url:string)=>brand.saveBranding(form({brand_name:"Acme",accent_color:"#AA1122",logo_url}));
  await back(brand.saveBranding(form()),"brand name");
  await back(brand.saveBranding(form({brand_name:"Acme"})),"accent color");
  await back(save("http://example.org"),"Links must");
  await back(save("https://example.org"),"Branding saved");
  expect(db.calls[0].body).toMatchObject({brand_name:"Acme",accent_color:"#aa1122",support_url:null,organization_id:"org"});
  await back(brand.removeBranding(),"Branding removed");
  db.failures.add("POST:org_branding");
  db.failures.add("DELETE:org_branding");
  await back(save(""),"Could not save");
  await back(brand.removeBranding(),"Could not remove");
});

test("portal domains exclude the app host and verify only after the cooldown",async()=>{
  const hostname="portal.example.org";
  const add=()=>brand.addPortalDomain(form({hostname}));
  await back(brand.addPortalDomain(form()),"public hostname");
  await back(brand.addPortalDomain(form({hostname:"app.example.org"})),"main address");
  await back(add(),"Custom domain added");
  await back(brand.checkPortalDomain(),"Add a custom");
  db.rows["GET:portal_domains"]=[{hostname,last_checked_at:new Date().toISOString()}];
  await back(brand.checkPortalDomain(),"minute ago");
  expect(api.checkAndStorePortal).not.toHaveBeenCalled();
  db.rows["GET:portal_domains"]=[{hostname}];
  api.checkAndStorePortal.mockRejectedValueOnce(Error());
  await back(brand.checkPortalDomain(),"Could not check");
  for(const [result,message] of [["taken","Another agency"],["missing","not found yet"],["unreachable","Could not look up"],["verified","Custom domain verified"]]){
    api.checkAndStorePortal.mockResolvedValueOnce(result);
    await back(brand.checkPortalDomain(),message);
  }
  await back(brand.removePortalDomain(),"Custom domain removed");
  for(const method of ["GET","POST","DELETE"]) db.failures.add(method+":portal_domains");
  await back(add(),"Could not add");
  db.errorCodes.set("POST:portal_domains","23505");
  await back(add(),"already has");
  await back(brand.checkPortalDomain(),"Could not load");
  await back(brand.removePortalDomain(),"Could not remove");
});
