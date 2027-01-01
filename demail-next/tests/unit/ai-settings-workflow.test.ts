import { afterEach,beforeEach,expect,test,vi } from "vitest";
import * as ai from "@/app/app/settings/ai/actions";
import { workflowDb,form } from "./workflow-db";
const api=vi.hoisted(()=>({canSeal:vi.fn(),sealFor:vi.fn(),aiCall:vi.fn(),aiErrorMessage:()=>"Unavailable",generateWarmupThread:vi.fn(),recordAudit:vi.fn()}));
vi.mock("@/lib/org",()=>({getOrgContext:()=>db.ctx}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
vi.mock("@/lib/crypto/secretbox",()=>api);
vi.mock("@/lib/ai/run",()=>api);
vi.mock("@/lib/warmup/generate",()=>api);
vi.mock("@/lib/audit",()=>api);
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(decodeURIComponent(url));}}));
let db:ReturnType<typeof workflowDb>;
const back=(promise:Promise<unknown>,message:string)=>expect(promise).rejects.toThrow(message);
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  api.canSeal.mockReturnValue(true);
  api.sealFor.mockReturnValue("protected");
});
afterEach(()=>vi.unstubAllEnvs());

test("requires a manager and validates the endpoint and budget",async()=>{
  db.ctx.canManage=false;
  await back(ai.testAi(),"Only owners");
  db.ctx.canManage=true;
  await back(ai.saveAiSettings(form()),"Check the fields");
  await back(ai.saveAiSettings(form({base_url:"http://example.org",daily_call_limit:"2"})),"https");
  expect(db.calls).toHaveLength(0);
  db.failures.add("POST:ai_settings");
  await back(ai.saveAiSettings(form({daily_call_limit:"1"})),"Could not save");
});

test("records classification opt-in time once and clears it when disabled",async()=>{
  const save=()=>ai.saveAiSettings(form({enabled:"on",model:"fixture",base_url:"https://api.example.org/v1",daily_call_limit:"20",classify_replies:"on"}));
  await back(save(),"settings saved");
  expect(db.calls.at(-1)?.body.classify_enabled_at).toBeTruthy();
  const stamp="2026-03-01T00:00:00Z";
  db.rows["GET:ai_settings"]=[{classify_replies:true,classify_enabled_at:stamp}];
  await back(save(),"settings saved");
  expect(db.calls.at(-1)?.body).toMatchObject({organization_id:"org",classify_enabled_at:stamp,daily_call_limit:20});
  db.rows["GET:ai_settings"]=[{classify_replies:true,classify_enabled_at:null}];
  await back(save(),"settings saved");
  expect(db.calls.at(-1)?.body.classify_enabled_at).toBeTruthy();
  await back(ai.saveAiSettings(form({daily_call_limit:"1"})),"settings saved");
  expect(db.calls.at(-1)?.body.classify_enabled_at).toBeNull();
});

test("stores sealed keys and only audits successful changes",async()=>{
  const save=()=>ai.saveAiKey(form({api_key:"fixture-1234"}));
  api.canSeal.mockReturnValueOnce(false);
  await back(save(),"MAILBOX_ENCRYPTION_KEY");
  await back(ai.saveAiKey(form()),"whole API key");
  await back(save(),"key saved");
  expect(db.calls[0].body).toEqual({organization_id:"org",key_hint:"1234",ciphertext:"protected"});
  await back(ai.removeAiKey(),"key removed");
  db.failures.add("POST:ai_credentials");
  db.failures.add("DELETE:ai_credentials");
  await back(save(),"Could not store");
  await back(ai.removeAiKey(),"Could not remove");
  expect(api.recordAudit).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(api.recordAudit.mock.calls)).not.toContain("fixture-1234");
});

test("provider probes and optional generated content surface failures without private diagnostics",async()=>{
  api.aiCall.mockRejectedValueOnce(Error("private"));
  await back(ai.testAi(),"Unavailable");
  await back(ai.testAi(),"provider answered");
  vi.stubEnv("WARMUP_GENERATED_CONTENT","false");
  await back(ai.addWarmupThread(),"is off");
  expect(api.generateWarmupThread).not.toHaveBeenCalled();
  vi.stubEnv("WARMUP_GENERATED_CONTENT","true");
  api.generateWarmupThread.mockRejectedValueOnce(Error()).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await back(ai.addWarmupThread(),"Unavailable");
  await back(ai.addWarmupThread(),"No new thread");
  await back(ai.addWarmupThread(),"Reviewed thread");
});
