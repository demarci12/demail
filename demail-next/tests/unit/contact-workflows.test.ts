import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as contacts from "@/app/app/contacts/actions";
import { importBatch,startImport } from "@/app/app/settings/data/actions";
import { VerificationWriteError } from "@/lib/verify/run";
import { workflowDb,id,other,form } from "./workflow-db";

const api=vi.hoisted(()=>({recordAudit:vi.fn(),findBlock:vi.fn(),blockAddresses:vi.fn(),verifyTargets:vi.fn(),applyRows:vi.fn()}));
vi.mock("@/lib/org",()=>({getOrgContext:()=>db.ctx}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
vi.mock("@/lib/i18n/server",()=>({getT:()=> (key:string)=>key}));
vi.mock("@/lib/suppress",()=>api);
vi.mock("@/lib/audit",()=>api);
vi.mock("@/lib/import/apply",()=>api);
vi.mock("@/lib/verify/run",async original=>({...await original<typeof import("@/lib/verify/run")>(),verifyTargets:api.verifyTargets}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(decodeURIComponent(url));}}));
let db:ReturnType<typeof workflowDb>;
const back=(promise:Promise<unknown>,message:string)=>expect(promise).rejects.toThrow(message);
const email="ana_1@example.org";
const input=()=>form({email,first_name:"Ana",timezone:"Europe/Budapest","custom:region":"West"});
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  db.ctx.org.id=id;
  db.rows["GET:contacts"]=[{id,email,custom_fields:{keep:"original"}}];
  db.rows["POST:contacts"]=[{id}];
  db.rows["POST:can_write_org"]=true;
});
afterEach(()=>{vi.restoreAllMocks();});

test("view-only roles cannot modify contacts, labels, suppressions or enrollments",async()=>{
  db.ctx.canManage=db.ctx.canWrite=false;
  for(const operation of [()=>contacts.createContact(input()),()=>contacts.updateContact(id,input()),()=>contacts.createLabel("",form()),
    ()=>contacts.setContactLabel(id,other,true),()=>contacts.allowEmails(id),()=>contacts.deleteContact(id),()=>contacts.stopEnrollment(id,other)])
    await back(operation(),"?error=");
  expect((await contacts.importLabel("New")).error).toBeTruthy();
  expect((await contacts.blockUnsubscribed([email])).error).toBeTruthy();
  expect((await contacts.verifyContacts([id])).error).toBeTruthy();
  expect((await contacts.verifyPendingContacts()).error).toBeTruthy();
  expect(db.calls).toEqual([]);
});

test("create and edit preserve suppressions and untouched custom fields",async()=>{
  api.findBlock.mockResolvedValue({kind:"domain"});
  await back(contacts.createContact(input()),"/app/contacts/"+id);
  expect(db.calls[0].body).toMatchObject({organization_id:id,email,subscribed:false,timezone:"Europe/Budapest"});
  await back(contacts.updateContact(id,input()),"saved=1");
  expect(db.all("PATCH:contacts")[0].body).toMatchObject({subscribed:false,custom_fields:{keep:"original",region:"West"}});
  await back(contacts.allowEmails(id),"whole company");
  expect(db.all("DELETE:suppressed_recipients")).toHaveLength(0);
  api.findBlock.mockResolvedValue(null);
  await back(contacts.allowEmails(id),"allowed=1");
  const removal=db.all("DELETE:suppressed_recipients")[0];
  expect(removal.query.get("organization_id")).toBe("eq."+id);
  expect(removal.query.get("email")).toBe("ilike.ana\\_1@example.org");
  expect(db.all("PATCH:campaign_contacts")).toHaveLength(0);
  await back(contacts.deleteContact(id),"/app/contacts");
});

test("invalid inputs, missing contacts and persistence failures have distinct errors",async()=>{
  await back(contacts.createContact(form()),"Check the email");
  await back(contacts.updateContact(id,form({email,timezone:"bad"})),"Unknown timezone");
  await back(contacts.updateContact(id,form({email,"custom:x":"x".repeat(1001)})),"1,000");
  db.rows["POST:contacts"]=[];
  await back(contacts.createContact(input()),"Could not create");
  db.errorCodes.set("POST:contacts","23505");
  db.errorCodes.set("PATCH:contacts","23505");
  await back(contacts.createContact(input()),"already exists");
  await back(contacts.updateContact(id,input()),"already exists");
  db.errorCodes.set("PATCH:contacts","42501");
  await back(contacts.updateContact(id,input()),"Could not save");
  await back(contacts.allowEmails(id),"Could not save");
  db.failures.add("DELETE:suppressed_recipients");
  await back(contacts.allowEmails(id),"Could not save");
  db.rows["GET:contacts"]=[];
  await back(contacts.updateContact(id,input()),"Could not save");
  await back(contacts.allowEmails(id),"Could not save");
  db.failures.add("DELETE:contacts");
  await back(contacts.deleteContact(id),"Could not delete");
});

test("scopes labels and restricts return destinations",async()=>{
  await back(contacts.createLabel("https://example.org",form()),"/app/contacts");
  await back(contacts.createLabel("/app/contacts",form({name:"VIP"})),"/app/contacts");
  await contacts.setContactLabel(id,other,true);
  await contacts.setContactLabel(id,other,false);
  expect(db.all("POST:contact_labels")[0].body).toEqual({contact_id:id,organization_id:id,label_id:other});
  expect(db.all("DELETE:contact_labels")[0].query.get("label_id")).toBe("eq."+other);
  db.failures.add("POST:contact_labels");
  await back(contacts.setContactLabel(id,other,true),"Could not change");
  db.failures.add("POST:labels");
  for(const path of ["/app/contacts","/app/contacts?q=A"]) await back(contacts.createLabel(path,form({name:"VIP"})),"Could not create");
  expect(await contacts.importLabel(" ")).toEqual({});
  expect(await contacts.importLabel("VIP")).toHaveProperty("error");
  db.errorCodes.set("POST:labels","23505");
  expect(await contacts.importLabel("VIP")).toHaveProperty("error");
  db.rows["GET:labels"]=[{id}];
  expect(await contacts.importLabel("VIP")).toEqual({id});
});

test("deduplicates unsubscribed addresses and reports partial failures",async()=>{
  expect(await contacts.blockUnsubscribed([null])).toHaveProperty("error");
  api.blockAddresses.mockResolvedValueOnce({blocked:1}).mockResolvedValueOnce({blocked:0,failed:true});
  expect(await contacts.blockUnsubscribed([email,email.toUpperCase()])).toEqual({blocked:1});
  expect(api.blockAddresses.mock.calls[0][2]).toEqual([email]);
  expect(await contacts.blockUnsubscribed([email])).toHaveProperty("error");
});

test("verification reports saved progress after a write or count failure",async()=>{
  const counts={checked:1,invalid:0};
  expect(await contacts.verifyPendingContacts(other)).toHaveProperty("error");
  expect(await contacts.verifyContacts(["bad"])).toHaveProperty("error");
  expect(db.calls).toHaveLength(0);
  api.verifyTargets.mockResolvedValue(counts);
  expect(await contacts.verifyContacts([id])).toEqual(counts);
  db.rows["HEAD:contacts"]=[{}];
  expect(await contacts.verifyPendingContacts(id)).toEqual({...counts,remaining:1});
  db.failures.add("HEAD:contacts");
  expect(await contacts.verifyPendingContacts(id)).toMatchObject({...counts,error:expect.any(String)});
  api.verifyTargets.mockRejectedValueOnce(new VerificationWriteError(counts));
  expect(await contacts.verifyContacts([id])).toMatchObject({...counts,error:expect.any(String)});
  db.failures.add("GET:contacts");
  expect(await contacts.verifyContacts([id])).toMatchObject({checked:0,error:expect.any(String)});
  expect(await contacts.verifyPendingContacts()).toMatchObject({checked:0,error:expect.any(String)});
});

test("stops only a still-active enrollment for the selected contact",async()=>{
  await back(contacts.stopEnrollment("bad",other),"/app/contacts");
  await back(contacts.stopEnrollment(id,other),"Could not stop");
  expect(api.recordAudit).not.toHaveBeenCalled();
  db.rows["PATCH:campaign_contacts"]=[{campaign_id:"campaign"}];
  await back(contacts.stopEnrollment(id,other),"saved=1");
  const call=db.calls.at(-1)!;
  expect(call.body).toEqual({status:"stopped",next_send_at:null,stopped_reason:"manual"});
  expect(Object.fromEntries(call.query)).toMatchObject({id:"eq."+other,contact_id:"eq."+id,status:"eq.active",organization_id:"eq."+id});
  expect(api.recordAudit.mock.calls[0][0].targetId).toBe("campaign");
});

test("workspace imports recheck permissions per batch and pass dry-run mode to storage",async()=>{
  const batch={kind:"blocked",workspace:id,rows:[{email}],check:true};
  expect(await startImport(id,[])).toEqual({error:"im.errBatch"});
  expect(await startImport(other,["contacts"])).toEqual({error:"im.errWorkspace"});
  expect(await importBatch(null)).toEqual({error:"im.errBatch"});
  expect(await importBatch({...batch,rows:[{}]})).toEqual({error:"im.errBatch"});
  expect(await startImport(id,["blocks"])).toEqual({});
  expect(api.recordAudit).toHaveBeenCalledOnce();
  api.applyRows.mockResolvedValue({added:1,existing:0,skipped:0});
  expect(await importBatch(batch)).toMatchObject({counts:{added:1}});
  expect(api.applyRows.mock.calls[0][0]).toMatchObject({orgId:id,userId:"actor",dry:true});
  db.rows["POST:can_write_org"]=false;
  expect(await importBatch({...batch,check:false})).toEqual({error:"im.errRole"});
  expect(api.applyRows).toHaveBeenCalledOnce();
  db.rows["POST:can_write_org"]=true;
  vi.spyOn(console,"error").mockImplementation(()=>{});
  for(const err of [Error("private"),"unknown"]){
    api.applyRows.mockRejectedValueOnce(err);
    expect(await importBatch(batch)).toEqual({error:"im.errServer"});
  }
});

test("contact imports validate source metadata and retain partial counts when label assignment fails",async()=>{
  const rows=[{email},{email:"invalid"}];
  expect(await contacts.importContacts(rows,undefined,{source:"",permission:"review"})).toHaveProperty("error");
  expect(await contacts.importContacts(rows,"bad")).toHaveProperty("error");
  expect(await contacts.importContacts(null)).toHaveProperty("error");
  const batch={created:1,updated:0,skipped:0};
  db.rows["POST:import_contact_batch_with_origin"]=[batch];
  expect(await contacts.importContacts(rows,other,{source:"Event",permission:"review"})).toEqual({...batch,invalid:1});
  expect(db.all("POST:contact_labels")[0].body).toEqual([{organization_id:id,contact_id:id,label_id:other}]);
  db.rows["POST:import_contact_batch"]=[batch];
  db.failures.add("POST:contact_labels");
  expect(await contacts.importContacts(rows,other)).toMatchObject({created:1,error:expect.stringContaining("labelled")});
  db.failures.add("GET:contacts");
  expect(await contacts.importContacts(rows,other)).toMatchObject({created:1,error:expect.stringContaining("labelled")});
  db.failures.add("POST:import_contact_batch");
  expect(await contacts.importContacts(rows)).toMatchObject({created:0,error:expect.stringContaining("database error")});
});
