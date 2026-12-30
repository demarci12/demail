import { createClient } from "@supabase/supabase-js";
import { afterEach,beforeEach,expect,test,vi } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { crmBackoffMs,runCrmTick } from "@/lib/crm/run";
import { CrmError } from "@/lib/crm/hubspot";

const hub = vi.hoisted(()=>({note:vi.fn(),create:vi.fn(),search:vi.fn()}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:vi.fn()}));
vi.mock("@/lib/crypto/secretbox",()=>({openFor:()=>"private-token"}));
vi.mock("@/lib/crm/hubspot",async original=>({
  ...await original<typeof import("@/lib/crm/hubspot")>(),createNote:hub.note,createContact:hub.create,searchContactsSince:hub.search,
}));
const now="2026-03-01T10:00:00Z";
const conn={organization_id:"org",provider:"hubspot",pull_contacts:false,push_replies:true,consecutive_errors:0,
  lease_until:"2026-03-01T10:10:00Z",portal_id:"portal",pull_cursor:null};
const message={id:"m",thread_id:"t",from_email:"a@example.org",body_text:"reply",sent_at:now,created_at:now};
const contact={id:"c",email:"a@example.org",first_name:"Ana",last_name:null,company:null,phone:null,subscribed:true};
const skip={message_id:"m",attempts:2};
const incoming={id:"hub",properties:{email:contact.email,firstname:"Other",company:"Team",hs_email_optout:"true",lastmodifieddate:"500"}};
const refused = new CrmError("provider",422);
const calls:{key:string;url:URL;body:Record<string,unknown>}[]=[];
const rows:Record<string,unknown>={};
let fault:string;
let allow:number;
const all=(key:string)=>calls.filter(c=>c.key===key);
const saves=()=>all("PATCH:crm_connections").map(c=>c.body);
beforeEach(()=>{
  vi.resetAllMocks();
  vi.spyOn(console,"error").mockImplementation(()=>{});
  vi.spyOn(Date,"now").mockReturnValue(Date.parse(now));
  calls.length=0;
  allow=100;
  fault="";
  hub.create.mockResolvedValue("new-id");
  hub.search.mockResolvedValue({results:[incoming],after:null});
  Object.assign(rows,{
    claim_due_crm_syncs:[conn],crm_credentials:[{ciphertext:"sealed",updated_at:now}],crm_push_skips:[],
    crm_reply_page:[message],crm_apply_contacts:0,crm_update_link:true,crm_settle_reply:true,thread_messages:[message],
    threads:[{id:"t",contact_id:"c",subject:"Meeting",campaign_id:"campaign"}],campaigns:[{id:"campaign",name:"Event"}],
    contacts:[contact],crm_contact_links:[{contact_id:"c",external_id:"linked"}],
  });
  const client=createClient("https://db.example.org","mock",{auth:{persistSession:false},global:{fetch:async(input,init)=>{
    const url=new URL(String(input));
    const table=url.pathname.split("/").pop()!;
    const key=url.pathname.includes("/rpc/")||init?.method==="GET"?table:init?.method+":"+table;
    const body=JSON.parse(String(init?.body??"{}"));
    calls.push({key,body,url});
    if (key===fault || (fault==="lost" && key==="PATCH:crm_connections" && url.searchParams.get("organization_id")==="eq.org")) {
      return Response.json({code:"offline",message:"private response"},{status:400});
    }
    if(key==="crm_sync_allowed") return Response.json(allow-->0);
    if(key==="PATCH:crm_connections") return Response.json({organization_id:"org"});

    if(key in rows) return Response.json(rows[key]);
    return new Response(null,{status:204});
  }}});
  vi.mocked(createAdminClient).mockReturnValue(client as unknown as ReturnType<typeof createAdminClient>);
});
afterEach(()=>{ vi.restoreAllMocks(); });

test("checks live settings and saves each reply against the workspace lease",async()=>{
  expect(await runCrmTick({organizationId:"org"})).toMatchObject({claimed:1,pushed:1,failed:0});
  expect(calls[0].body).toEqual({batch:5,p_org:"org"});
  expect(all("crm_sync_allowed")[0].body).toEqual({p_org:"org",p_lease:conn.lease_until,p_credential_at:now,p_portal:"portal",p_push:true});
  expect(hub.note).toHaveBeenCalledWith("private-token","linked",expect.objectContaining({body:expect.stringContaining("Campaign: Event")}));
  expect(all("crm_settle_reply")[0].body).toEqual({p_org:"org",p_lease:conn.lease_until,p_message:"m",p_rejected:false});
  expect(all("PATCH:crm_connections")[0].url.searchParams.get("lease_until")).toBe("eq."+conn.lease_until);
  expect(saves()[0]).toMatchObject({lease_until:null,last_error:null,next_sync_at:"2026-03-01T10:15:00.000Z"});
});
test.each(["threads","contacts","campaigns","crm_contact_links","crm_reply_page","crm_push_skips","crm_credentials","crm_sync_allowed"])(
  "failed read of %s cannot advance the cursor or expose provider details",async key=>{
    fault=key;
    expect((await runCrmTick()).failed).toBe(1);
    expect(hub.note).not.toHaveBeenCalled();
    expect(all("crm_settle_reply")).toHaveLength(0);
    expect(saves()[0]).toMatchObject({consecutive_errors:1,next_sync_at:"2026-03-01T10:02:00.000Z"});
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("private");
  });
test("stale worker cleanup cannot block another claimed workspace",async()=>{
  rows.claim_due_crm_syncs=[conn,{...conn,organization_id:"second",push_replies:false}];
  fault="lost";
  rows.crm_reply_page=[];
  expect(await runCrmTick()).toMatchObject({failed:1,claimed:2});
  expect(all("PATCH:crm_connections").at(-1)?.url.searchParams.get("organization_id")).toBe("eq.second");
});
test("stale links are repaired once and permanent rejection settles atomically",async()=>{
  hub.note.mockRejectedValue(refused);
  expect(await runCrmTick()).toMatchObject({skipped:1,pushed:0,failed:0});
  expect(hub.note.mock.calls.map(c=>c[1])).toEqual(["linked","new-id"]);
  expect(all("crm_update_link").map(c=>c.body.p_remove)).toEqual([true,false]);
  expect(all("crm_settle_reply")[0].body.p_rejected).toBe(true);
});
test("changed credentials between creating a contact and writing its note stop the push",async()=>{
  rows.crm_contact_links=[];
  allow=2;
  expect((await runCrmTick()).failed).toBe(1);
  expect(hub.create).toHaveBeenCalledTimes(1);
  expect(hub.note).not.toHaveBeenCalled();
  expect(all("crm_settle_reply")).toHaveLength(0);
});
test("requested retries survive lookup failures and clear only resolved messages",async()=>{
  rows.crm_push_skips=[skip];
  rows.crm_reply_page=[];
  fault="threads";
  expect((await runCrmTick()).failed).toBe(1);
  expect(all("DELETE:crm_push_skips")).toHaveLength(0);
  fault="";
  expect(await runCrmTick()).toMatchObject({pushed:1,resolved:1});
  expect(all("DELETE:crm_push_skips")[0].url.searchParams.get("message_id")).toBe("eq.m");
  hub.note.mockRejectedValue(refused);
  expect((await runCrmTick()).skipped).toBe(1);
  expect(all("PATCH:crm_push_skips")[0].body).toMatchObject({attempts:3,retry_requested:false});
  rows.thread_messages=[];
  expect((await runCrmTick()).resolved).toBe(0);
  expect(all("DELETE:crm_push_skips")).toHaveLength(2);
});
test("rate limits back off without dropping links or settling a reply",async()=>{
  hub.note.mockRejectedValue(new CrmError("rate",429));
  expect((await runCrmTick()).failed).toBe(1);
  expect(all("crm_update_link")).toHaveLength(0);
  expect(all("crm_settle_reply")).toHaveLength(0);
  expect(crmBackoffMs(12)).toBe(3600000);
});
test("pull preserves existing fields and honors opt-outs even when push fails",async()=>{
  rows.claim_due_crm_syncs=[{...conn,pull_contacts:true}];
  fault="crm_reply_page";
  expect(await runCrmTick()).toMatchObject({pulled:1,created:0,failed:1});
  expect(all("crm_apply_contacts")[0].body.p_rows).toMatchObject([{company:"Team",opted_out:true}]);
  expect(saves()[0]).toEqual({pull_cursor:500,pull_after:null});
});
test("new imports get a workspace label, while disabled pushes never read retries",async()=>{
  rows.claim_due_crm_syncs=[{...conn,pull_contacts:true,push_replies:false,label_id:"label"}];
  rows.crm_apply_contacts=1;
  expect(await runCrmTick()).toMatchObject({pulled:1,created:1,failed:0});
  expect(all("crm_apply_contacts")[0].body).toMatchObject({p_org:"org",p_lease:conn.lease_until,p_rows:[{opted_out:true}]});
  expect(all("crm_push_skips")).toHaveLength(0);
});

test("failed, empty, expired and malformed claims cannot dispatch",async()=>{
  fault="claim_due_crm_syncs";
  await expect(runCrmTick()).rejects.toThrow("claim_due_crm_syncs");
  fault="";
  rows.claim_due_crm_syncs=null;
  expect((await runCrmTick()).claimed).toBe(0);
  rows.claim_due_crm_syncs=[{...conn,lease_until:null}];
  expect((await runCrmTick()).failed).toBe(1);
  rows.claim_due_crm_syncs=[conn];
  for (const failed of [false,true]) {
    fault=failed?"PATCH:crm_connections":"";
    vi.mocked(Date.now).mockReturnValueOnce(0).mockReturnValue(46000);
    expect((await runCrmTick()).failed).toBe(Number(failed));
    expect(saves().at(-1)).toEqual({lease_until:null});
  }
  expect(hub.note).not.toHaveBeenCalled();
});
test("failed page writes and missing contacts differ from valid empty pages",async()=>{
  rows.claim_due_crm_syncs=[{...conn,pull_contacts:true,push_replies:false,pull_cursor:500}];
  fault="crm_apply_contacts";
  expect((await runCrmTick()).failed).toBe(1);
  expect(saves()[0]).not.toHaveProperty("pull_cursor");
  fault="";
  hub.search.mockResolvedValueOnce({results:[{id:"bad",properties:{}},{id:"ok",properties:{email:contact.email}}],after:null});
  expect((await runCrmTick()).pulled).toBe(1);
  expect(all("crm_apply_contacts").at(-1)?.body.p_rows).toMatchObject([{first_name:null}]);
  expect(saves().at(-1)).not.toHaveProperty("pull_cursor");
});
test("five full same-time pages resume without skipping the rest of the millisecond",async()=>{
  rows.claim_due_crm_syncs=[{...conn,pull_contacts:true,push_replies:false,pull_cursor:500}];
  hub.search.mockResolvedValue({results:Array(100).fill(incoming),after:"next"});
  expect((await runCrmTick()).pulled).toBe(500);
  expect(hub.search).toHaveBeenCalledTimes(5);
  expect(saves()[0]).toEqual({pull_cursor:500,pull_after:"next"});
  expect(saves()[1]).toMatchObject({next_sync_at:"2026-03-01T10:01:00.000Z"});
});
test("a genuinely missing thread is settled without a note and missing campaign names are safe",async()=>{
  rows.threads=[];
  expect((await runCrmTick()).pushed).toBe(0);
  expect(all("crm_settle_reply")).toHaveLength(1);
  rows.campaigns=[];
  for(const campaign_id of [null,"deleted"]){
    rows.threads=[{id:"t",contact_id:"c",campaign_id}];
    expect((await runCrmTick()).pushed).toBe(1);
    expect(hub.note.mock.calls.at(-1)?.[2].body).toContain("Campaign: none");
  }
});
test("database rejection of contact links or settlement fails the sync",async()=>{
  rows.crm_contact_links=[];
  rows.crm_update_link=false;
  expect((await runCrmTick()).failed).toBe(1);
  expect(hub.note).not.toHaveBeenCalled();
  rows.crm_update_link=true;
  rows.crm_settle_reply=false;
  expect((await runCrmTick()).failed).toBe(1);
  expect(hub.note).toHaveBeenCalledTimes(1);
});
test("retry queue errors and transient provider failures never silently dismiss a reply",async()=>{
  rows.crm_push_skips=[skip];
  for(const key of ["thread_messages","DELETE:crm_push_skips","PATCH:crm_push_skips",""]){
    fault=key;
    if(key.startsWith("PATCH")) hub.create.mockRejectedValueOnce(refused);
    if(key.startsWith("PATCH")) hub.note.mockRejectedValueOnce(refused);
    if(!key) hub.note.mockRejectedValueOnce(new CrmError("rate",429));
    expect((await runCrmTick()).failed).toBe(1);
  }
  expect(all("crm_settle_reply")).toHaveLength(0);
});
test("time budget leaves both retry and normal replies pending",async()=>{
  rows.crm_push_skips=[skip];
  vi.mocked(Date.now).mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValue(46000);
  expect((await runCrmTick()).pushed).toBe(0);
  expect(all("DELETE:crm_push_skips")).toHaveLength(0);
  expect(all("crm_settle_reply")).toHaveLength(0);
});

test("continued searches reuse the original timestamp and clear stale or completed paging state",async()=>{
  rows.claim_due_crm_syncs=[{...conn,pull_contacts:true,push_replies:false,pull_cursor:500,pull_after:"next"}];
  hub.search.mockRejectedValueOnce(new CrmError("provider",400));
  expect((await runCrmTick()).failed).toBe(1);
  expect(saves()[0]).toEqual({pull_after:null});
  expect((await runCrmTick()).pulled).toBe(1);
  expect(hub.search).toHaveBeenLastCalledWith("private-token",500,"next");
  expect(saves()[2]).toEqual({pull_cursor:500,pull_after:null});
  hub.search.mockRejectedValueOnce(new CrmError("rate",429));
  expect((await runCrmTick()).failed).toBe(1);
  expect(saves().at(-1)).not.toHaveProperty("pull_after");
});
