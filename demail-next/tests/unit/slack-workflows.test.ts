import { beforeEach, expect, test, vi } from "vitest";
import * as settings from "@/app/app/settings/slack/actions";
import { decide, runSlackTick } from "@/lib/slack/run";
import { workflowDb, form } from "./workflow-db";

const api=vi.hoisted(()=>({canSeal:vi.fn(),sealFor:vi.fn(),openFor:vi.fn(),recordAudit:vi.fn(),postSlack:vi.fn(),sleep:vi.fn()}));
vi.mock("@/lib/org",()=>({getOrgContext:()=>db.ctx}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
vi.mock("@/lib/crypto/secretbox",()=>api);
vi.mock("@/lib/audit",()=>api);
vi.mock("@/lib/slack/post",()=>api);
vi.mock("@/lib/slack/message",()=>({slackMessage:()=>"fixture",testMessage:()=>"test"}));
vi.mock("node:timers/promises",()=>({setTimeout:api.sleep}));
vi.mock("@/lib/i18n/server",()=>({getT:()=> (key:string)=>key,getLocale:()=>"hu"}));
vi.mock("@/lib/env",()=>({publicEnv:()=>({NEXT_PUBLIC_APP_URL:"https://app.example.org/"})}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(decodeURIComponent(url));}}));
let db:ReturnType<typeof workflowDb>;
const back=(promise:Promise<unknown>,message:string)=>expect(promise).rejects.toThrow(message);
const url="https://hooks.slack.com/services/Fixture/Example/Unused";
const valid=()=>form({url,event:"reply",locale:"en"});
const connection={url_sealed:"protected",organization_id:"org",lease_token:"lease",locale:"hu"};
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  db.rows["POST:can_write_org"]=true;
  db.rows["GET:slack_connections"]=[connection];
  db.rows["POST:claim_slack_connections"]=[connection];
  api.canSeal.mockReturnValue(true);
  api.sealFor.mockReturnValue("protected");
  api.openFor.mockReturnValue(url);
  api.postSlack.mockResolvedValue({kind:"sent"});
});

test("requires both management and workspace write authorization before storing a URL",async()=>{
  db.ctx.canManage=false;
  await back(settings.connectSlack(valid()),"onlyManagers");
  db.ctx.canManage=true;
  db.rows["POST:can_write_org"]=false;
  await back(settings.connectSlack(valid()),"onlyManagers");
  db.rows["POST:can_write_org"]=true;
  await back(settings.connectSlack(form()),"errUrl");
  api.canSeal.mockReturnValueOnce(false);
  await back(settings.connectSlack(valid()),"errSetup");
  await back(settings.connectSlack(form({url})),"errEvents");
  await back(settings.saveSlackEvents(form()),"errEvents");
  expect(db.all("POST:slack_connections")).toHaveLength(0);
});

test("seals addresses, resets the previous lease and omits the webhook from audit",async()=>{
  await back(settings.connectSlack(valid()),"sl.connected");
  expect(api.sealFor).toHaveBeenCalledWith("slack-webhook",url);
  expect(db.all("POST:slack_connections")[0].body).toMatchObject({url_sealed:"protected",events:["reply"],locale:"en",organization_id:"org"});
  db.rows["PATCH:slack_connections"]=[connection];
  await back(settings.replaceSlackUrl(valid()),"sl.replaced");
  await back(settings.saveSlackEvents(form({event:"meeting"})),"sl.saved");
  const [reset,events]=db.all("PATCH:slack_connections");
  expect(reset.body).toMatchObject({lease_token:null,lease_until:null,last_error:null,paused_until:null,status:"active"});
  expect(events.body).toEqual({events:["meeting"],locale:"hu"});
  await back(settings.disconnectSlack(),"sl.disconnected");
  expect(JSON.stringify([api.recordAudit.mock.calls,db.calls])).not.toContain(url);
});

test("failed, duplicate or unmatched settings writes do not record a success",async()=>{
  db.errorCodes.set("POST:slack_connections","23505");
  await back(settings.connectSlack(valid()),"errExists");
  db.errorCodes.set("POST:slack_connections","42501");
  await back(settings.connectSlack(valid()),"errSave");
  await back(settings.saveSlackEvents(valid()),"errSave");
  await back(settings.replaceSlackUrl(valid()),"errSave");
  db.failures.add("DELETE:slack_connections");
  await back(settings.disconnectSlack(),"errSave");
  expect(api.recordAudit).not.toHaveBeenCalled();
});

test("settings test updates only the address it tested and handles pauses or revoked endpoints",async()=>{
  db.rows["GET:slack_connections"]=[];
  await back(settings.testSlack(),"errSave");
  db.rows["GET:slack_connections"]=[{...connection,last_error:"rate_limited",paused_until:new Date(Date.now()+60000).toISOString()}];
  await back(settings.testSlack(),"errLimited");
  db.rows["GET:slack_connections"]=[{...connection,locale:"unknown"}];
  api.openFor.mockImplementationOnce(()=>{throw Error();});
  await back(settings.testSlack(),"unreadable");
  expect(api.postSlack).not.toHaveBeenCalled();
  db.rows["GET:slack_connections"]=[connection];
  await back(settings.testSlack(),"sl.tested");
  db.rows["GET:slack_connections"]=[{...connection,locale:"unknown"}];
  for(const result of [{kind:"revoked",error:"gone"},{kind:"limited",wait:20},{kind:"unknown"}]){
    api.postSlack.mockResolvedValueOnce(result);
    await back(settings.testSlack(),"?error=");
  }
  expect(db.all("PATCH:slack_connections").map(c=>c.body.last_error)).toEqual([null,"gone","rate_limited"]);
  for(const c of db.all("PATCH:slack_connections")) expect(c.query.get("url_sealed")).toBe("eq.protected");
});

test("spaces posts and releases the matching lease after revocation",async()=>{
  db.rows["POST:next_slack_delivery"]=[{id:"job",attempts:1}];
  api.postSlack.mockResolvedValueOnce({kind:"sent"}).mockResolvedValueOnce({kind:"revoked",error:"gone"});
  expect(await runSlackTick()).toEqual({workspaces:1,sent:1,retried:0,failed:1,revoked:1});
  expect(api.sleep).toHaveBeenCalledExactlyOnceWith(1100);
  expect(db.all("POST:finish_slack_delivery")[1].body).toMatchObject({p_id:"job",p_outcome:"revoked",p_token:"lease"});
  expect(db.all("PATCH:slack_connections")[0].query.get("lease_token")).toBe("eq.lease");
});

test("respects rate limits and pauses unreadable endpoints before delivery",async()=>{
  db.rows["POST:claim_slack_connections"]=[{...connection,locale:"other"}];
  db.rows["POST:next_slack_delivery"]=[{id:"job",attempts:2}];
  api.postSlack.mockResolvedValueOnce({kind:"limited",wait:42});
  expect(await runSlackTick()).toMatchObject({retried:1});
  expect(db.all("POST:finish_slack_delivery")[0].body).toMatchObject({p_wait:42,p_pause:42});
  api.openFor.mockImplementationOnce(()=>{throw Error();});
  await runSlackTick();
  expect(db.all("PATCH:slack_connections")[1].body.last_error).toBe("unreadable");
  expect(api.postSlack).toHaveBeenCalledOnce();
});

test("empty queues and failed claims or writes never strand a claimed lease",async()=>{
  db.rows["POST:claim_slack_connections"]=null;
  expect(await runSlackTick()).toMatchObject({workspaces:0});
  db.rows["POST:claim_slack_connections"]=[connection];
  expect(await runSlackTick()).toMatchObject({sent:0});
  db.rows["POST:next_slack_delivery"]=[{id:"job",attempts:1}];
  db.failures.add("POST:finish_slack_delivery");
  await expect(runSlackTick()).rejects.toThrow("workspace run failed");
  db.failures.add("POST:next_slack_delivery");
  await expect(runSlackTick()).rejects.toThrow("workspace run failed");
  expect(db.all("PATCH:slack_connections")).toHaveLength(3);
  db.failures.add("POST:claim_slack_connections");
  await expect(runSlackTick()).rejects.toThrow("Could not claim");
});

test("limits retries to known failures and never repeats ambiguous deliveries",()=>{
  expect(decide({kind:"unavailable"},3)).toMatchObject({outcome:"retry",wait:1800});
  expect(decide({kind:"unavailable"},5)).toMatchObject({outcome:"failed",wait:0});
  expect(decide({kind:"limited",wait:60},5)).toMatchObject({outcome:"failed",pause:60});
  expect(decide({kind:"unknown"},1)).toMatchObject({outcome:"failed",error:"unknown"});
  expect(decide({kind:"rejected",error:"invalid"},1)).toMatchObject({outcome:"failed",error:"invalid"});
});
