import { beforeEach, expect, test, vi } from "vitest";
import * as inbox from "@/app/app/unibox/actions";
import { workflowDb, id, other, form } from "./workflow-db";

const api=vi.hoisted(()=>({sendManual:vi.fn(),runSyncTick:vi.fn(),blockAddresses:vi.fn(),aiCall:vi.fn(),aiErrorMessage:()=>"AI unavailable"}));
vi.mock("@/lib/org",()=>({getOrgContext:()=>db.ctx}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
vi.mock("@/lib/i18n/server",()=>({getT:()=> (key:string)=>key}));
vi.mock("@/lib/suppress",()=>api);
vi.mock("@/lib/mail/manual",()=>api);
vi.mock("@/lib/sync/run",()=>api);
vi.mock("@/lib/ai/run",()=>api);
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(decodeURIComponent(url));}}));
let db:ReturnType<typeof workflowDb>;
const back=(promise:Promise<unknown>,message:string)=>expect(promise).rejects.toThrow(message);
const stamp="2026-03-15T10:00:00Z";
const thread={id,mailbox_id:other,subject:"Re: re: Hello",contact_id:id,intent:"unsubscribe",last_message_at:stamp,provider_thread_id:"provider"};
const box={id:other,email:"team@example.org",provider:"smtp",status:"active"};
const message={id:"last",kind:"reply",direction:"in",from_email:"other@example.org",body_text:"Hi",sent_at:stamp,rfc_message_id:"<one>"};
const reply=()=>form({body:"Hello",draft_id:other,message_count:"1",latest_message_id:"last"});
const compose=()=>form({mailbox:other,to:"Ana@example.org",subject:"Demo",body:"Hi!"});
const path="/app/unibox/"+id;
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  Object.assign(db.rows,{
    "GET:threads":[thread],"GET:mailboxes":[box],"GET:thread_messages":[message],
    "GET:contacts":[{id,email:"ana@example.org"}],"POST:threads":[{id}],
  });
  api.sendManual.mockResolvedValue({ok:true,id:"sent"});
  api.blockAddresses.mockResolvedValue({failed:false});
});

test("viewers cannot send, draft, change, suppress or sync",async()=>{
  db.ctx.canWrite=false;
  for(const action of [()=>inbox.replyToThread(id,reply()),()=>inbox.composeMessage(compose()),()=>inbox.blockPerson(id),
    ()=>inbox.draftReplyWithAi(id,form()),()=>inbox.discardReplyDraft(id,other),()=>inbox.setThreadStatus(id,"open"),inbox.syncNow])
    await back(action(),"write access");
  await inbox.markThreadRead(id,stamp);
  expect(db.calls).toEqual([]);
  expect(api.sendManual).not.toHaveBeenCalled();
  expect(api.aiCall).not.toHaveBeenCalled();
});

test("sends a threaded reply with normalized subject and records explicit draft approval",async()=>{
  await back(inbox.replyToThread(id,reply()),path);
  expect(api.sendManual).toHaveBeenCalledWith(db.client,box,{
    to:message.from_email,subject:"Re: Hello",text:"Hello",
    thread:{providerThreadId:"provider",inReplyToRfcId:"<one>",references:["<one>"]},
  });
  expect(db.all("POST:thread_messages")[0].body).toMatchObject({organization_id:"org",thread_id:id,direction:"out"});
  const approval=db.all("PATCH:ai_drafts")[0];
  expect(approval.body).toMatchObject({status:"sent",approved_by:"actor"});
  expect(Object.fromEntries(approval.query)).toMatchObject({organization_id:"eq.org",id:"eq."+other,thread_id:"eq."+id,status:"eq.draft"});
});

test("rejects incomplete or changed history, missing recipients and invalid text before sending",async()=>{
  await back(inbox.replyToThread(id,form()),"Write a message");
  db.failures.add("GET:thread_messages");
  await back(inbox.replyToThread(id,reply()),"ub.incompleteReply");
  db.failures.clear();
  db.rows["GET:thread_messages"]=[{...message,id:"newer"}];
  await back(inbox.replyToThread(id,reply()),"ub.changedReply");
  db.rows["GET:thread_messages"]=[{...message,kind:"bounce"}];
  await back(inbox.replyToThread(id,reply()),"no one");
  expect(api.sendManual).not.toHaveBeenCalled();
});

test("distinguishes refused mail from sent mail that failed to persist",async()=>{
  api.sendManual.mockResolvedValue({ok:false,message:"paused"});
  await back(inbox.replyToThread(id,reply()),"paused");
  await back(inbox.composeMessage(compose()),"paused");
  expect(db.all("POST:thread_messages")).toHaveLength(0);
  api.sendManual.mockResolvedValue({ok:true,id:"sent"});
  db.failures.add("POST:thread_messages");
  await back(inbox.replyToThread(id,reply()),"was sent but");
  await back(inbox.composeMessage(compose()),"was sent but");
  expect(db.all("PATCH:ai_drafts")).toHaveLength(0);
  db.rows["POST:threads"]=[];
  await back(inbox.composeMessage(compose()),"was sent but");
});

test("composes only from a supported active mailbox and saves the matching contact",async()=>{
  await back(inbox.composeMessage(form()),"Check the mailbox");
  await back(inbox.composeMessage(compose()),path);
  expect(db.all("POST:threads")[0].body).toMatchObject({organization_id:"org",contact_id:id,mailbox_id:other,provider_thread_id:"sent"});
  expect(db.all("POST:thread_messages")[0].body.to_emails).toEqual(["ana@example.org"]);
  db.rows["GET:mailboxes"]=[{...box,provider:"resend"}];
  await back(inbox.composeMessage(compose()),"active mailbox");
  expect(api.sendManual).toHaveBeenCalledOnce();
});

test("AI drafts remain unsent, handle provider and persistence failures and can be discarded",async()=>{
  api.aiCall.mockRejectedValueOnce(Error("private")).mockResolvedValueOnce("").mockResolvedValue("Subject: ignored\nProposed reply");
  const draft=()=>inbox.draftReplyWithAi(id,form({instruction:"Short"}));
  await back(draft(),"AI unavailable");
  await back(draft(),"could not be read");
  await back(draft(),"drafted=1");
  expect(db.all("POST:ai_drafts")[0].body).toMatchObject({thread_id:id,created_by:"actor",body:"Proposed reply",brief:"Short"});
  db.failures.add("POST:ai_drafts");
  await back(draft(),"Could not save");
  await back(inbox.discardReplyDraft(id,other),path);
  expect(db.all("PATCH:ai_drafts").at(-1)?.query.get("id")).toBe("eq."+other);
  db.failures.add("PATCH:ai_drafts");
  await back(inbox.discardReplyDraft(id,other),"Could not discard");
  expect(api.sendManual).not.toHaveBeenCalled();
});

test("suppresses both contact and reply addresses, excluding workspace mailboxes",async()=>{
  await inbox.blockPerson(id);
  expect(api.blockAddresses).toHaveBeenCalledWith(db.client,"org",["ana@example.org",message.from_email],expect.objectContaining({source:"unsubscribe"}));
  db.rows["GET:threads"]=[{...thread,contact_id:null,intent:null}];
  api.blockAddresses.mockResolvedValue({failed:true});
  await back(inbox.blockPerson(id),"Could not block");
  db.rows["GET:thread_messages"]=[{from_email:box.email}];
  await back(inbox.blockPerson(id),"no address");
  expect(api.blockAddresses).toHaveBeenCalledTimes(2);
});

test("read receipts match the observed timestamp and archive updates stay in the workspace",async()=>{
  await inbox.markThreadRead(id,"bad");
  await inbox.markThreadRead(id,stamp);
  await inbox.setThreadStatus(id,"archived");
  const [read,archive]=db.all("PATCH:threads");
  expect(Object.fromEntries(read.query)).toMatchObject({last_message_at:"eq."+stamp,is_unread:"eq.true",organization_id:"eq.org"});
  expect(archive.body).toEqual({status:"archived"});
  db.failures.add("PATCH:threads");
  await back(inbox.setThreadStatus(id,"open"),"Could not change");
});

test("manual sync skips outbound-only mailboxes and respects cooldown",async()=>{
  await back(inbox.syncNow(),"Connect a mailbox");
  db.rows["GET:mailbox_servers"]=[{mailbox_id:other}];
  await back(inbox.syncNow(),"/app/unibox");
  db.rows["GET:mailboxes"]=[{...box,last_synced_at:new Date().toISOString()}];
  await back(inbox.syncNow(),"30 seconds");
  expect(api.runSyncTick).toHaveBeenCalledExactlyOnceWith({organizationId:"org"});
});

test("missing resources and invalid draft requests fail before contacting a provider",async()=>{
  await back(inbox.discardReplyDraft("bad",id),"Thread not found");
  await back(inbox.discardReplyDraft(id,"bad"),"draft not found");
  await back(inbox.draftReplyWithAi("bad",form()),"Thread not found");
  await back(inbox.draftReplyWithAi(id,form({instruction:"x".repeat(1001)})),"1000");
  db.rows["GET:thread_messages"]=[];
  await back(inbox.draftReplyWithAi(id,form()),"nothing to reply");
  db.rows["GET:mailboxes"]=[];
  await back(inbox.draftReplyWithAi(id,form()),"no longer exists");
  await back(inbox.replyToThread(id,reply()),"no longer exists");
  db.rows["GET:threads"]=[];
  await back(inbox.draftReplyWithAi(id,form()),"Thread not found");
  await back(inbox.replyToThread(id,reply()),"Thread not found");
  await back(inbox.blockPerson(id),"Thread not found");
  expect(api.aiCall).not.toHaveBeenCalled();
  expect(api.sendManual).not.toHaveBeenCalled();
});

test("handles missing history and disconnected inboxes without provider calls",async()=>{
  for(const key of ["GET:thread_messages","GET:mailboxes","GET:mailbox_servers"]) db.failures.add(key);
  await back(inbox.syncNow(),"Connect a mailbox");
  db.rows["GET:threads"]=[{...thread,contact_id:null}];
  await back(inbox.blockPerson(id),"no address");
  db.failures.delete("GET:mailboxes");
  await back(inbox.draftReplyWithAi(id,form()),"nothing to reply");
  expect(api.runSyncTick).not.toHaveBeenCalled();
  expect(api.aiCall).not.toHaveBeenCalled();
});

test("supports a new correspondent and drafts without extra instructions",async()=>{
  db.rows["GET:contacts"]=[];
  api.sendManual.mockResolvedValue({ok:true,id:"message",providerThreadId:"thread"});
  await back(inbox.composeMessage(compose()),path);
  expect(db.all("POST:threads")[0].body).toMatchObject({contact_id:null,provider_thread_id:"thread"});
  api.aiCall.mockResolvedValue("Draft");
  await back(inbox.draftReplyWithAi(id,form()),"drafted=1");
  expect(db.all("POST:ai_drafts")[0].body.brief).toBeNull();
});
