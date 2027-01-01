import { afterEach,beforeEach,expect,test,vi } from "vitest";
import { runPlacementTest } from "@/app/app/deliverability/placement-actions";
import { recordPlacements } from "@/lib/placement/record";
import { MailAuthError } from "@/lib/mail/credentials";
import type { Inbound } from "@/lib/sync/types";
import { form,id,other,workflowDb } from "./workflow-db";

const api=vi.hoisted(()=>({after:vi.fn(),recordAudit:vi.fn(),sendThrough:vi.fn(),recipientEsp:vi.fn(),
  findByRef:vi.fn(),findInRecipient:vi.fn()}));
vi.mock("@/lib/org",()=>({getOrgContext:()=>db.ctx}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
vi.mock("@/lib/i18n/server",()=>({getT:()=> (key:string)=>key}));
vi.mock("@/lib/audit",()=>api);
vi.mock("@/lib/mail/send",()=>api);
vi.mock("@/lib/send/esp-lookup",()=>api);
vi.mock("@/lib/warmup/placement",()=>api);
vi.mock("@/lib/warmup/run",()=>({firstName:()=>"Alex",senderAddress:()=>sender.email}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
vi.mock("next/server",()=>api);
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(url);}}));
let db:ReturnType<typeof workflowDb>;
const sender={id,provider:"google",status:"active",email:"sender@example.org",organization_id:"org"};
const seed={...sender,id:other,provider:"microsoft" as const,email:"seed@example.org"};
const smtp={...seed,id:"imap",provider:"smtp" as const,email:"imap@example.org"};
const start=(result:string,mailbox=id)=>expect(runPlacementTest(form({mailbox}))).rejects.toThrow("pt."+result);
const results="placement_test_results";
const updates=()=>db.all("PATCH:"+results);
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  db.rows["GET:mailboxes"]=[sender,seed,smtp];
  db.rows["GET:mailbox_servers"]=[{mailbox_id:smtp.id}];
});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});

test("permissions, cooldown, pauses and suppression prevent dispatch",async()=>{
  db.ctx.canWrite=false;
  await start("errRole");
  db.ctx.canWrite=true;
  await start("errSender","invalid");
  expect(db.calls).toEqual([]);
  db.rows["GET:placement_tests"]=[{id}];
  await start("errRecent");
  db.rows["GET:dnsbl_pauses"]=[{domain:"example.org"}];
  await start("errPaused");
  db.rows["GET:dnsbl_pauses"]=[];
  db.rows["GET:placement_tests"]=[];
  db.rows["GET:suppressed_recipients"]=[{email:seed.email.toUpperCase()},{email:smtp.email}];
  await start("errSeeds");
  db.failures.add("GET:placement_tests");
  await start("errStart");
  expect(api.after).not.toHaveBeenCalled();
  expect(db.all("POST:placement_tests")).toEqual([]);
});

test("failed result creation cleans up only the newly created test",async()=>{
  db.failures.add("POST:"+results);
  await start("errStart");
  expect(Object.fromEntries(db.all("DELETE:placement_tests")[0].query)).toMatchObject({
    id:"eq."+db.all("POST:placement_tests")[0].body.id,organization_id:"eq.org"});
  expect(api.after).not.toHaveBeenCalled();
});

test("records provider outcomes against queued recipients with stable references",async()=>{
  api.sendThrough.mockResolvedValueOnce({ok:true,rfcMessageId:"message"}).mockResolvedValueOnce({ok:false,message:"x".repeat(400)});
  await start("started");
  expect(api.sendThrough).not.toHaveBeenCalled();
  await api.after.mock.calls[0][0]();
  expect(api.sendThrough.mock.calls[0][2]).toMatchObject({to:seed.email,plain:true,
    idempotencyKey:"placement:"+updates()[0].query.get("id")?.slice(3),ref:db.all("POST:placement_tests")[0].body.token});
  expect(updates().map(c=>c.body)).toMatchObject([{status:"sent",rfc_message_id:"message"},{status:"failed",error:"x".repeat(300)}]);
  for(const c of updates()) expect(c.query.get("organization_id")).toBe("eq.org");
});

test("auth failures stop the batch without exposing provider details",async()=>{
  api.sendThrough.mockRejectedValueOnce(new MailAuthError("private"));
  await start("started");
  await api.after.mock.calls[0][0]();
  expect(api.sendThrough).toHaveBeenCalledTimes(1);
  expect(updates().map(c=>c.body.error)).toEqual(Array(2).fill("Reconnect the sending mailbox first"));
});

test("time budget stops later attempts after a slow failure",async()=>{
  vi.useFakeTimers({toFake:["Date"]});
  api.sendThrough.mockImplementation(()=>{vi.setSystemTime(Date.now()+36000);throw Error("private");});
  await start("started");
  await api.after.mock.calls[0][0]();
  expect(api.sendThrough).toHaveBeenCalledTimes(1);
  expect(updates().map(c=>c.body.error)).toEqual(["Could not reach the mail provider","Not sent: sending took too long"]);
});

function pending(){
  db.rows["GET:"+results]=[{id:"result",test_id:"test",rfc_message_id:"msg",created_at:"2026-01-01T10:00:00Z"}];
  db.rows["GET:placement_tests"]=[{id:"test",sender_mailbox_id:id,token:"ref"}];
}

test("provider lookup falls back to sender and reference and never overwrites a placement",async()=>{
  pending();
  api.findByRef.mockResolvedValue({placement:"spam"});
  await recordPlacements(db.client,seed,[]);
  expect(api.findByRef).toHaveBeenCalledWith(db.client,seed,sender.email,"ref",new Date("2026-01-01T09:55:00Z"));
  expect(updates()[0].body.placement).toBe("spam");
  expect(Object.fromEntries(updates()[0].query)).toEqual({placement:"is.null",id:"eq.result",organization_id:"eq.org"});
  const log=vi.spyOn(console,"error").mockImplementation(()=>{});
  api.findInRecipient.mockRejectedValue(Error("private"));
  await recordPlacements(db.client,seed,[]);
  expect(log).toHaveBeenCalledWith("placement lookup failed",{mailbox:other,reason:"Error"});
  expect(updates()).toHaveLength(1);
});

test("IMAP requires matching reference and retries failed saves",async()=>{
  const messages=[{headers:{ref:" ref "},folder:"inbox"}] as Inbound[];
  await recordPlacements(db.client,smtp,messages);
  pending();
  await recordPlacements(db.client,smtp,[]);
  expect(updates()).toEqual([]);
  db.failures.add("PATCH:"+results);
  await expect(recordPlacements(db.client,smtp,messages)).rejects.toThrow("Could not store");
  expect(updates()[0].body.placement).toBe("inbox");
});
