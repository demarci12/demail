import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runWarmupTick } from "@/lib/warmup/run";
import { createAdminClient } from "@/lib/supabase/admin";
import { MailAuthError } from "@/lib/mail/credentials";

const mock = vi.hoisted(()=>({bank:vi.fn(),pick:vi.fn(),findThread:vi.fn(),send:vi.fn(),find:vi.fn(),rescue:vi.fn(),ref:vi.fn()}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:vi.fn()}));
vi.mock("@/lib/env",()=>({mailEnv:()=>({WARMUP_BATCH_SIZE:10})}));
vi.mock("@/lib/mail/send",()=>({sendThrough:mock.send}));
vi.mock("@/lib/warmup/placement",()=>({findInRecipient:mock.find,findByRef:mock.ref,rescueFromSpam:mock.rescue}));
vi.mock("@/lib/warmup/content-bank",()=>({findGeneratedThread:async()=>null,readContentBank:mock.bank}));
const conversation = {key:"one",subject:"Meeting",turns:["Hi Ana","Thanks"]};
vi.mock("@/lib/warmup/library",()=>({
  pickThread:mock.pick,findThread:mock.findThread,libraryFor:()=>[conversation],render:(text:string)=>text,
}));
const now = new Date("2026-01-05T10:00:00Z");
const tick = () => runWarmupTick(now);
const job = {id:"job",run_at:"2026-01-05T10:10:00Z",organization_id:"org",mailbox_id:"a",attempts:0,kind:"start",message_id:"message"};
const box = {id:"a",organization_id:"org",provider:"google",email:"a@example.org",from_name:"Ana",status:"active",
  warmup_enabled:true,warmup_start:"08:00",warmup_end:"17:00",timezone:"UTC",warmup_language:"en"};
const partner = {...box,id:"b",email:"b@example.org",from_name:"Ben"};
const message = {id:"message",organization_id:"org",sender_mailbox_id:"b",recipient_mailbox_id:"a",thread_id:"thread",
  subject:"Re: Meeting",turn:1,rfc_message_id:"ref",recipient_provider_thread_id:"remote",check_attempts:0,sent_at:now.toISOString()};
const thread = {id:"thread",organization_id:"org",status:"open",turns_sent:1,turns_total:2,library_key:"one"};
const writes: {table:string;body:Record<string,unknown>;url:URL}[] = [];
const reads: URL[] = [];
const rows: Record<string,unknown> = {};
let fault = "";
let count: number|null;
beforeEach(()=>{
  vi.resetAllMocks();
  mock.pick.mockReturnValue(conversation);
  mock.findThread.mockReturnValue(conversation);
  mock.bank.mockResolvedValue([]);
  vi.spyOn(Math,"random").mockReturnValue(0.1);
  fault="";
  count=0;
  writes.length=reads.length=0;
  Object.assign(rows,{
    claim_due_warmup_jobs:[job],mailboxes:[box],partners:[partner],mailbox_health:[],mailbox_servers:[{mailbox_id:"a"}],
    warmup_messages:[message],warmup_threads:[thread],sent_at:[],recipient_mailbox_id:[],rfc_message_id:[message],
    warmup_content_recency:[],warmup_placement_signals:[],warmup_campaign_mailboxes:[],
  });
  mock.send.mockResolvedValue({ok:true,id:"sent",rfcMessageId:"sent-id"});
  mock.find.mockResolvedValue({placement:"inbox",providerMessageId:"received",providerThreadId:"reply",rfcMessageId:"actual"});
  const client = createClient("https://db.example.org","mock",{auth:{persistSession:false},global:{fetch:async(input,init)=>{
    const url = new URL(String(input));
    const table = url.pathname.split("/").pop()!;
    const method = init?.method;
    const select = url.searchParams.get("select");
    const error = () => Response.json({message:"private details",code:"offline"},{status:400});
    if (method === "PATCH" || (method === "POST" && !url.pathname.includes("/rpc/"))) {
      writes.push({table,body:JSON.parse(String(init?.body)),url});
      if (fault === method+":"+table) return error();
      if (table === "warmup_jobs" && select === "id") {
        const hold = writes.at(-1)?.body.status === "failed" && url.searchParams.get("status")==="eq.pending" && !mock.send.mock.calls.length;
        if (fault === "expired" && hold) return Response.json(null);
        if (fault === "settle" && !hold) return error();
        return Response.json({id:"job"});
      }
      return new Response(null,{status:204});
    }
    reads.push(url);
    const key = method === "HEAD" ? "count:"+table : table === "mailboxes" && url.searchParams.has("warmup_enabled") ? "partners"
      : table === "warmup_messages" && select !== "*" ? select! : table;
    if (fault === "legacy" && key === "warmup_content_recency") return Response.json({code:"PGRST202"},{status:404});
    if (fault === key) return error();
    if (method === "HEAD") return new Response(null,{headers:count === null ? {} : {"content-range":"*/"+count}});
    if (key === "mailboxes" && url.searchParams.get("id")==="eq.b") return Response.json([partner]);
    return Response.json(rows[key]);
  }}});
  vi.mocked(createAdminClient).mockReturnValue(client as unknown as ReturnType<typeof createAdminClient>);
});
afterEach(()=>{ vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const last = () => writes.at(-1)?.body;

test.each(["mailboxes","mailbox_health","count:warmup_messages","sent_at","partners","recipient_mailbox_id",
  "warmup_campaign_mailboxes","warmup_placement_signals","warmup_content_recency"])("no provider handoff if %s cannot be read",async key=>{
  fault=key;
  await tick();
  expect(mock.send).not.toHaveBeenCalled();
  expect(last()).toMatchObject({status:"pending",attempts:1});
  expect(JSON.stringify(writes)).not.toContain("private");
});

test("unknown daily counts retry, reached limits skip, and a recent message defers",async()=>{
  count=null;
  await tick();
  expect(last()).toMatchObject({status:"pending",attempts:1});
  count=500;
  expect((await tick()).skipped).toBe(1);
  count=0;
  rows.sent_at=[message];
  await tick();
  expect(last()).toMatchObject({status:"pending"});
  expect(mock.send).not.toHaveBeenCalled();
});

test("cache entries cannot satisfy another workspace with the same mailbox id",async()=>{
  rows.claim_due_warmup_jobs=[job,{...job,id:"two",organization_id:"org2"}];
  rows.mailboxes=[];
  expect((await tick()).skipped).toBe(2);
  expect(reads.filter(r=>r.pathname.endsWith("/mailboxes")).map(r=>r.searchParams.get("organization_id"))).toEqual(["eq.org","eq.org2"]);
});

test.each(["start","reply"])("records a mocked %s before scheduling its check",async kind=>{
  rows.claim_due_warmup_jobs=[{...job,kind}];
  const result = await tick();
  expect(mock.send).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({id:"a"}),expect.objectContaining({
    idempotencyKey:"job",to:partner.email,plain:true,
  }));
  expect(kind === "start" ? result.started : result.replied).toBe(1);
  expect(writes.map(w=>w.table)).toContain("warmup_messages");
  expect(writes.at(-2)?.body).toMatchObject({kind:"check",mailbox_id:"b",organization_id:"org"});
  expect(last()).toMatchObject({status:"done"});
});

test("provider acceptance followed by a recording error is terminal",async()=>{
  fault="POST:warmup_messages";
  expect((await tick()).failed).toBe(1);
  expect(last()).toMatchObject({status:"failed",error:"Sent, but the result could not be recorded"});
  expect(mock.send).toHaveBeenCalledTimes(1);
});
test("claim and settlement errors fail the tick",async()=>{
  fault="claim_due_warmup_jobs";
  await expect(tick()).rejects.toThrow("claim");
  rows.mailboxes=[];
  fault="PATCH:warmup_jobs";
  await expect(tick()).rejects.toThrow("settle");
});

test("placement checks use the recipient message id and never send directly",async()=>{
  rows.claim_due_warmup_jobs=[{...job,kind:"check"}];
  expect((await tick()).checked).toBe(1);
  expect(writes[0].body).toMatchObject({placement:"inbox",rfc_message_id:"actual"});
  expect(writes[1].body).toMatchObject({kind:"reply",mailbox_id:"a"});
  expect(mock.send).not.toHaveBeenCalled();
});
test("unlocated messages defer and eventually close, authentication failures disconnect",async()=>{
  rows.claim_due_warmup_jobs=[{...job,kind:"check"}];
  mock.find.mockResolvedValue(null);
  await tick();
  expect(last()).toMatchObject({status:"pending"});
  rows.warmup_messages=[{...message,check_attempts:4}];
  expect((await tick()).checked).toBe(1);
  expect(writes.at(-3)?.body).toMatchObject({placement:"missing"});
  expect(writes.at(-2)?.body).toMatchObject({status:"closed"});
  mock.find.mockRejectedValue(new MailAuthError());
  expect((await tick()).skipped).toBe(1);
  expect(writes.at(-2)?.body).toMatchObject({status:"disconnected"});
});

test.each(["start","reply"])("a lost %s lease cannot reach the provider", async kind => {
  rows.claim_due_warmup_jobs=[{...job,kind}];
  fault="expired";
  await tick();
  expect(mock.send).not.toHaveBeenCalled();
  expect(writes[0].url.searchParams.get("run_at")).toBe("eq."+job.run_at);
  expect(writes[0].url.searchParams.get("organization_id")).toBe("eq.org");
  expect(writes[0].url.searchParams.get("status")).toBe("eq.pending");
});
test("a failed final write leaves a non-reclaimable hold before the provider call",async()=>{
  fault="settle";
  let before;
  mock.send.mockImplementationOnce(async()=>{
    before=last();
    return {ok:true,id:"sent"};
  });
  await expect(tick()).rejects.toThrow("settle");
  expect(before).toMatchObject({status:"failed",error:expect.stringContaining("unconfirmed")});
  expect(writes.at(-1)?.url.searchParams.get("status")).toBe("eq.failed");
});
test("ambiguous timeouts stay held and only explicit transient refusals retry",async()=>{
  mock.send.mockResolvedValueOnce({ok:false,retryable:true,message:"timeout"});
  expect((await tick()).failed).toBe(1);
  expect(last()).toMatchObject({status:"failed",error:expect.stringContaining("unconfirmed")});
  mock.send.mockRejectedValueOnce(new Error("network"));
  expect((await tick()).failed).toBe(1);
  mock.send.mockResolvedValueOnce({ok:false,rejected:true,retryable:true,message:"429"});
  await tick();
  expect(last()).toMatchObject({status:"pending",attempts:1,error:"429"});
  rows.claim_due_warmup_jobs=[{...job,attempts:2}];
  mock.send.mockResolvedValueOnce({ok:false,rejected:true,retryable:true,message:"429"});
  expect((await tick()).failed).toBe(1);
  expect(last()).toMatchObject({status:"failed",attempts:3});
});
test("stale reply turns cannot repeat delivery",async()=>{
  rows.warmup_threads=[{...thread,turns_sent:2}];
  rows.claim_due_warmup_jobs=[{...job,kind:"reply"}];
  expect((await tick()).skipped).toBe(1);
  expect(mock.send).not.toHaveBeenCalled();
});
test.each(["warmup_messages","warmup_threads","rfc_message_id"])("reply reads fail closed on %s errors",async key=>{
  rows.claim_due_warmup_jobs=[{...job,kind:"reply"}];
  fault=key;
  await tick();
  expect(last()).toMatchObject({status:"pending",attempts:1});
  expect(mock.send).not.toHaveBeenCalled();
});
test("preserves recorded spam on retry, even after a mailbox move",async()=>{
  rows.mailboxes=[{...box,provider:"microsoft"}];
  rows.claim_due_warmup_jobs=[{...job,kind:"check"}];
  mock.find.mockResolvedValue({placement:"spam",providerMessageId:"placed"});
  mock.rescue.mockResolvedValue("moved");
  fault="count:warmup_jobs";
  await tick();
  expect(mock.find).not.toHaveBeenCalled();
  fault="PATCH:warmup_messages";
  await tick();
  expect(mock.rescue).not.toHaveBeenCalled();
  fault="POST:warmup_jobs";
  await tick();
  expect(last()).toMatchObject({status:"pending",attempts:1});
  expect(mock.rescue).toHaveBeenCalledTimes(1);
  rows.warmup_messages=[{...message,placement:"spam",rescued:true}];
  fault="";
  mock.find.mockClear();
  writes.length=0;
  expect((await tick()).checked).toBe(1);
  expect(mock.find).not.toHaveBeenCalled();
  expect(mock.rescue).toHaveBeenCalledTimes(1);
  expect(writes.some(w=>w.table==="warmup_messages")).toBe(false);
});
test("a paused health band, inactive mailbox or missing IMAP prevents a start",async()=>{
  rows.mailbox_health=[{band:"paused"}];
  expect((await tick()).skipped).toBe(1);
  rows.mailbox_health=[];
  rows.mailboxes=[{...box,warmup_enabled:false}];
  expect((await tick()).skipped).toBe(1);
  rows.mailboxes=[{...box,provider:"smtp"}];
  rows.mailbox_servers=[];
  expect((await tick()).skipped).toBe(1);
  fault="mailbox_servers";
  await tick();
  expect(last()).toMatchObject({attempts:1});
  expect(mock.send).not.toHaveBeenCalled();
});

test("provider retry delays take precedence over a shorter local backoff",async()=>{
  mock.send.mockResolvedValueOnce({ok:false,rejected:true,retryable:true,message:"busy",retryAfterMs:900000});
  await tick();
  expect(Date.parse(String(last()?.run_at))).toBeGreaterThanOrEqual(now.getTime()+900000);
});
test("budget release is limited to jobs still pending under the original lease",async()=>{
  rows.claim_due_warmup_jobs=[job,{...job,id:"two"}];
  const clock=vi.spyOn(Date,"now").mockReturnValue(now.getTime());
  mock.send.mockImplementationOnce(async()=>{
    clock.mockReturnValue(now.getTime()+46000);
    return {ok:false,retryable:false,message:"refused"};
  });
  await tick();
  const params=writes.at(-1)!.url.searchParams;
  expect(params.get("id")).toBe("in.(two)");
  expect(params.get("run_at")).toBe("eq."+job.run_at);
  expect(params.get("status")).toBe("eq.pending");
  expect(mock.send).toHaveBeenCalledTimes(1);
});

test("IMAP failure suppresses subsequent checks for that mailbox in this tick",async()=>{
  rows.mailboxes=[{...box,provider:"smtp"}];
  rows.claim_due_warmup_jobs=["one","two"].map(id=>({...job,id,kind:"check"}));
  mock.find.mockRejectedValue(new Error("network"));
  await tick();
  expect(mock.find).toHaveBeenCalledTimes(1);
  expect(writes.map(w=>w.body.status)).toEqual(["pending","pending"]);
  expect(reads.filter(r=>r.pathname.endsWith("/mailbox_servers"))).toHaveLength(1);
});
test("checks skip gone and disconnected recipients and respect closed placements",async()=>{
  rows.claim_due_warmup_jobs=[{...job,kind:"check"}];
  for (const mailbox of [null,{...box,status:"disconnected"},{...box,provider:"smtp"}]) {
    rows.mailboxes=mailbox?[mailbox]:[];
    rows.mailbox_servers=[];
    expect((await tick()).skipped).toBe(1);
  }
  rows.mailboxes=[box];
  for (const placement of ["other","missing"]) {
    rows.warmup_messages=[{...message,placement}];
    expect((await tick()).checked).toBe(1);
    expect(writes.at(-2)?.body).toMatchObject({status:"closed"});
  }
  rows.warmup_threads=[];
  rows.warmup_messages=[{...message,placement:"inbox"}];
  expect((await tick()).checked).toBe(1);
  expect(mock.find).not.toHaveBeenCalled();
});
test("missing and stale dependencies block replies before provider handoff",async()=>{
  rows.claim_due_warmup_jobs=["reply","check"].map(kind=>({...job,kind,message_id:null}));
  expect((await tick()).skipped).toBe(2);
  rows.claim_due_warmup_jobs=[{...job,kind:"reply"}];
  for (const key of ["mailboxes","warmup_messages","warmup_threads"]) {
    const saved = rows[key];
    rows[key]=[];
    expect((await tick()).skipped).toBe(1);
    rows[key]=saved;
  }
  rows.warmup_messages=[{...message,recipient_provider_thread_id:null}];
  expect((await tick()).skipped).toBe(1);
  rows.warmup_messages=[{...message,rfc_message_id:null}];
  expect((await tick()).skipped).toBe(1);
  expect(writes.at(-2)?.body).toMatchObject({status:"closed"});
  expect(mock.send).not.toHaveBeenCalled();
});
test("defer outside work hours and when a reply reaches today's quota",async()=>{
  await runWarmupTick(new Date("2026-01-05T05:00:00Z"));
  expect(last()).toMatchObject({status:"pending"});
  rows.claim_due_warmup_jobs=[{...job,kind:"reply"}];
  count=999;
  await tick();
  expect(last()).toMatchObject({status:"pending"});
  expect(mock.send).not.toHaveBeenCalled();
});
test("campaign share, partner and thread history checks run before provider handoff",async()=>{
  rows.claim_due_warmup_jobs=[{...job,slot:1000}];
  rows.warmup_campaign_mailboxes=[{mailbox_id:"a"}];
  expect((await tick()).skipped).toBe(1);
  rows.warmup_campaign_mailboxes=[];
  rows.partners=[];
  expect((await tick()).skipped).toBe(1);
  expect(mock.send).not.toHaveBeenCalled();
  rows.partners=[partner];
  rows.recipient_mailbox_id=[{recipient_mailbox_id:"b"}];
  rows.warmup_content_recency=[{library_key:"one",created_at:now.toISOString()}];
  expect((await tick()).started).toBe(1);
});

test("legacy history fallback stays scoped and unavailable optional content does not bypass wording checks",async()=>{
  vi.stubEnv("WARMUP_GENERATED_CONTENT","true");
  fault="legacy";
  rows.warmup_threads=[];
  rows.claim_due_warmup_jobs=[job,{...job,id:"two"}];
  mock.bank.mockRejectedValueOnce(new Error("offline"));
  mock.pick.mockReturnValueOnce(null).mockReturnValueOnce({...conversation,subject:"Test message"});
  expect((await tick()).failed).toBe(2);
  expect(mock.bank).toHaveBeenCalledTimes(1);
  expect(reads.find(r=>r.pathname.endsWith("/warmup_threads"))?.searchParams.get("organization_id")).toBe("eq.org");
  expect(mock.send).not.toHaveBeenCalled();
});
test("reply failures distinguish a missing thread, refused wording, rejected handoff and failed persistence",async()=>{
  rows.claim_due_warmup_jobs=[{...job,kind:"reply"}];
  mock.findThread.mockReturnValueOnce(null);
  expect((await tick()).skipped).toBe(1);
  rows.warmup_messages=[{...message,subject:"Test message"}];
  expect((await tick()).failed).toBe(1);
  expect(mock.send).not.toHaveBeenCalled();
  rows.warmup_messages=[message];
  mock.send.mockResolvedValueOnce({ok:false,retryable:false,message:"denied"});
  expect((await tick()).failed).toBe(1);
  fault="PATCH:warmup_threads";
  expect((await tick()).failed).toBe(1);
  expect(last()?.error).toMatch(/Sent/);
});
test.each(["warmup_messages","warmup_threads"])("check lookup failure on %s cannot trigger a mailbox move",async key=>{
  rows.claim_due_warmup_jobs=[{...job,kind:"check"}];
  fault=key;
  await tick();
  expect(last()).toMatchObject({attempts:1});
  expect(mock.find).not.toHaveBeenCalled();
});
test("IMAP checks charge their time budget and handle lost authorization",async()=>{
  rows.mailboxes=[{...box,provider:"smtp"}];
  rows.claim_due_warmup_jobs=[{...job,kind:"check"}];
  mock.find.mockResolvedValue({placement:"spam",providerMessageId:"placed"});
  mock.rescue.mockRejectedValueOnce(new Error()).mockRejectedValueOnce(new MailAuthError());
  expect((await tick()).checked).toBe(1);
  expect((await tick()).skipped).toBe(1);
  expect(writes.at(-2)?.body).toMatchObject({status:"disconnected"});
});
test("late SMTP work is deferred and an unsuccessful lease release is visible",async()=>{
  const clock=vi.spyOn(Date,"now").mockReturnValue(now.getTime());
  rows.claim_due_warmup_jobs=[job,{...job,id:"two",mailbox_id:"b"}];
  rows.partners=[{...partner,provider:"smtp"}];
  rows.mailbox_servers=[{mailbox_id:"b"}];
  mock.send.mockImplementationOnce(async()=>{
    clock.mockReturnValue(now.getTime()+21000);
    return {ok:false,retryable:false,message:"refused"};
  });
  await tick();
  expect(last()).toMatchObject({status:"pending"});
  expect(mock.send).toHaveBeenCalledTimes(1);
  clock.mockReset().mockReturnValueOnce(now.getTime()).mockReturnValue(now.getTime()+46000);
  fault="PATCH:warmup_jobs";
  await expect(tick()).rejects.toThrow("release");
});
