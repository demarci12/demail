import { beforeEach,expect,test,vi } from "vitest";
import { connectHubSpot, disconnectCrm, dismissSkippedReplies, retrySkippedReplies, saveCrmOptions, syncCrmNow } from "@/app/app/settings/crm/actions";
import { CrmError } from "@/lib/crm/hubspot";

const m=vi.hoisted(()=>({admin:vi.fn(),context:vi.fn(),rpc:vi.fn(),check:vi.fn(),portal:vi.fn(),seal:vi.fn(),audit:vi.fn(),sync:vi.fn()}));
vi.mock("@/lib/org",()=>({getOrgContext:m.context}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:m.admin}));
vi.mock("@/lib/crypto/secretbox",()=>({canSeal:m.seal,sealFor:()=>"sealed"}));
vi.mock("@/lib/crm/hubspot",async original=>({...await original<typeof import("@/lib/crm/hubspot")>(),checkToken:m.check,portalId:m.portal}));
vi.mock("@/lib/crm/run",()=>({runCrmTick:m.sync,crmBackoffMs:()=>120000}));
vi.mock("@/lib/audit",()=>({recordAudit:m.audit}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw new Error(decodeURIComponent(url));}}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));

const from=vi.fn();
const db={rpc:m.rpc,from};
const context={org:{id:"org"},user:{id:"actor"},canManage:true,canWrite:true,supabase:db};
const form=new FormData();
form.set("token","private-token");
const connect=()=>connectHubSpot("org",form);
const sync=()=>syncCrmNow("org");
const retry=()=>retrySkippedReplies("org");
const ok={data:[{}]};
const problem={error:{message:"private"}};
const active={data:{enabled:true,push_replies:true,consecutive_errors:0}};
function query(response:object) {
  const builder={...response,select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockReturnThis(),
    delete:vi.fn().mockReturnThis(),update:vi.fn().mockReturnThis()};
  from.mockReturnValueOnce(builder);
  return builder;
}
beforeEach(()=>{
  vi.resetAllMocks();
  m.context.mockResolvedValue(context);
  m.admin.mockReturnValue(db);
  m.seal.mockReturnValue(true);
  m.portal.mockResolvedValue("one");
  m.rpc.mockResolvedValue({error:null});
});

test("every stale CRM form fails before accessing credentials or a provider",async()=>{
  for (const action of [connectHubSpot,saveCrmOptions,syncCrmNow,retrySkippedReplies,dismissSkippedReplies,disconnectCrm]) {
    await expect(action("stale",form)).rejects.toThrow("original workspace");
  }
  m.context.mockResolvedValue({...context,canManage:false,canWrite:false});
  await expect(connect()).rejects.toThrow("Only owners");
  await expect(sync()).rejects.toThrow("write access");
  expect(m.admin).not.toHaveBeenCalled();
  expect(m.check).not.toHaveBeenCalled();
});
test("invalid setup and provider errors leave the connection untouched",async()=>{
  m.seal.mockReturnValueOnce(false);
  await expect(connect()).rejects.toThrow("MAILBOX_ENCRYPTION_KEY");
  for(const token of [null,"short","a".repeat(501),"private token"]){
    const invalid=new FormData();
    if(token) invalid.set("token",token);
    await expect(connectHubSpot("org",invalid)).rejects.toThrow("whole private app token");
  }
  m.check.mockRejectedValueOnce(new CrmError("auth")).mockRejectedValueOnce(new Error("private"));
  await expect(connect()).rejects.toThrow("refused the token");
  await expect(connect()).rejects.toThrow("did not answer");
  expect(m.rpc).not.toHaveBeenCalled();
});
test("only sealed credentials reach the atomic configure call and failed changes are not audited as successful",async()=>{
  for(const [code,error] of [["PT409","sync is running"],["PT422","existing connection"],["other","Could not save"]]){
    m.rpc.mockResolvedValueOnce({error:{code}});
    await expect(connect()).rejects.toThrow(error);
  }
  m.rpc.mockResolvedValueOnce(problem);
  await expect(disconnectCrm("org")).rejects.toThrow("Could not disconnect");
  expect(m.audit).not.toHaveBeenCalled();
  await expect(connect()).rejects.toThrow("HubSpot connected");
  expect(m.rpc).toHaveBeenLastCalledWith("crm_configure_hubspot",{p_org:"org",p_actor:"actor",p_disconnect:false,p_portal:"one",p_ciphertext:"sealed",p_hint:"oken"});
  await expect(disconnectCrm("org")).rejects.toThrow("HubSpot disconnected");
  expect(m.rpc).toHaveBeenLastCalledWith("crm_configure_hubspot",expect.objectContaining({p_disconnect:true,p_ciphertext:null}));
  expect(m.audit).toHaveBeenCalledTimes(2);
  expect(JSON.stringify([m.rpc.mock.calls,m.audit.mock.calls])).not.toContain("private-token");
});
test("options reject foreign labels and apply workspace-scoped flags",async()=>{
  const flags=new FormData();
  const save=()=>saveCrmOptions("org",flags);
  query(problem);
  await expect(save()).rejects.toThrow("Could not save");
  query({data:[]});
  await expect(save()).rejects.toThrow("Connect HubSpot");
  flags.set("label_id","invalid");
  await expect(save()).rejects.toThrow("Pick a label");
  const id=crypto.randomUUID();
  flags.set("label_id",id);
  flags.set("enabled","on");
  query({data:null});
  await expect(save()).rejects.toThrow("Pick a label");
  query({data:{id}});
  const write=query(ok);
  await expect(save()).rejects.toThrow("options saved");
  expect(write.update).toHaveBeenCalledWith({enabled:true,pull_contacts:false,push_replies:false,label_id:id});
  expect(write.eq).toHaveBeenCalledWith("organization_id","org");
});
test("retry and dismissal distinguish disabled push, empty selections and failed writes",async()=>{
  for(const response of [{data:null},{data:{enabled:true,push_replies:false}}]){
    query(response);
    await expect(retry()).rejects.toThrow("Turn on");
  }
  query(active);query(problem);
  await expect(retry()).rejects.toThrow("Could not mark");
  query(active);query({data:[]});
  await expect(retry()).rejects.toThrow("Nothing to retry");
  query(active);query(ok);query(problem);
  await expect(retry()).rejects.toThrow("Could not schedule");
  query(active);query(ok);query(ok);
  await expect(retry()).rejects.toThrow("will be retried");
  query(problem);query(ok);
  await expect(dismissSkippedReplies("org")).rejects.toThrow("Could not dismiss");
  await expect(dismissSkippedReplies("org")).rejects.toThrow("dismissed");
});
test("manual sync respects throttling, scoped execution and truthful outcomes",async()=>{
  query({data:null});query({data:{enabled:false}});
  await expect(sync()).rejects.toThrow("Connect HubSpot");
  await expect(sync()).rejects.toThrow("turned off");
  query({data:{...active.data,last_synced_at:new Date().toISOString()}});
  query({data:{...active.data,consecutive_errors:1,next_sync_at:new Date(Date.now()+120000).toISOString()}});
  await expect(sync()).rejects.toThrow("Synced a moment ago");
  await expect(sync()).rejects.toThrow("Tried a moment ago");
  query(active);query(problem);
  await expect(sync()).rejects.toThrow("Could not start");
  m.sync.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({claimed:0}).mockResolvedValueOnce({claimed:1,failed:1});
  for(const message of ["Could not run","already running","Sync failed"]){
    query(active);query(ok);
    if(message==="Sync failed") query({data:null});
    await expect(sync()).rejects.toThrow(message);
  }
  for(const n of [0,1]){
    query(active);query(ok);
    m.sync.mockResolvedValueOnce({claimed:1,failed:0,skipped:n,resolved:n,pulled:2,pushed:1,created:0});
    await expect(sync()).rejects.toThrow("2 HubSpot contacts read");
  }
  expect(m.sync).toHaveBeenLastCalledWith({organizationId:"org"});
});
