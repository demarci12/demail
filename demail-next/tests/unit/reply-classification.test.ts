import { afterEach,beforeEach,expect,test,vi } from "vitest";
import { runAiTick } from "@/lib/ai/classify";
import { AiError } from "@/lib/ai/provider";
import { workflowDb,id,other } from "./workflow-db";

const aiCall=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/ai/run",()=>({aiCall}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
let db:ReturnType<typeof workflowDb>;
const row={thread_message_id:id,thread_id:other,organization_id:"org",attempts:2};
const now=Date.parse("2026-03-01T22:30Z");
const patch=()=>db.all("PATCH:reply_intents").at(-1)!.body;
beforeEach(()=>{
  vi.resetAllMocks();
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(now);
  vi.spyOn(console,"error").mockImplementation(()=>{});
  db=workflowDb();
  db.rows["POST:claim_reply_classifications"]=[row];
  db.rows["GET:threads"]=[{id:other,subject:"Demo"}];
  db.rows["GET:thread_messages"]=[{id,from_email:"a@example.org",body_text:"Interested"}];
});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});

test("stores the parsed reply intent and summary without sending a response",async()=>{
  aiCall.mockResolvedValue('{"intent":"interested","summary":"Wants a demo"}');
  expect(await runAiTick()).toEqual({claimed:1,done:1,failed:0});
  expect(patch()).toMatchObject({status:"done",intent:"interested",summary:"Wants a demo",lease_until:null,next_attempt_at:null});
  expect(db.all("PATCH:threads")[0].body).toEqual({intent:"interested"});
  for(const c of db.calls.slice(1)) expect(c.query.get("organization_id")).toBe("eq.org");
  expect(db.calls.filter(c=>c.key.startsWith("POST"))).toHaveLength(1);
});

test("missing credentials, disabled AI and exhausted quota preserve attempts",async()=>{
  for(const code of ["off","no_key","limit"] as const){
    aiCall.mockRejectedValueOnce(new AiError(code));
    expect((await runAiTick()).failed).toBe(1);
    expect(patch()).toMatchObject({attempts:1,status:"failed",next_attempt_at:code==="limit"?"2026-03-02T00:00:00.000Z":"2026-03-01T23:30:00.000Z"});
  }
});

test("invalid responses and transient errors schedule retries without logging private text",async()=>{
  aiCall.mockRejectedValueOnce(Error("private")).mockResolvedValueOnce("private");
  for(let i=0;i<2;i++){
    expect((await runAiTick()).failed).toBe(1);
    expect(patch().next_attempt_at).toBe("2026-03-01T22:50:00.000Z");
  }
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("private");
  expect(db.all("PATCH:threads")).toHaveLength(0);
});

test("missing messages and empty claims avoid AI calls, claim errors are surfaced",async()=>{
  db.rows["GET:thread_messages"]=[];
  expect((await runAiTick()).failed).toBe(1);
  expect(patch().attempts).toBe(3);
  db.rows["POST:claim_reply_classifications"]=null;
  expect((await runAiTick()).claimed).toBe(0);
  db.failures.add("POST:claim_reply_classifications");
  await expect(runAiTick()).rejects.toThrow("claim_reply_classifications");
  expect(aiCall).not.toHaveBeenCalled();
});
