import { afterEach,beforeEach,expect,test,vi } from "vitest";
import { receiveResendReply,resendReceivingAddress } from "@/lib/sync/resend";
import { workflowDb } from "./workflow-db";

const api=vi.hoisted(()=>({get:vi.fn(),ingest:vi.fn()}));
vi.mock("resend",()=>({Resend:class {emails={receiving:{get:api.get}};}}));
vi.mock("@/lib/sync/ingest",()=>api);
const address="team@example.org";
const email={id:"received",from:"Ana <ana@example.org>",received_for:[address],headers:{"In-Reply-To":"<original@example.org>"},
  message_id:"<reply@example.org>",subject:"Interested",html:"<p>Schedule Monday</p>",created_at:"2026-03-05T12:00:00Z"};
const mailbox={id:"box",email:address,organization_id:"org"};
const match={id:"out",mailbox_id:"box",organization_id:"org",contact_id:"contact",campaign_id:"campaign"};
let db:ReturnType<typeof workflowDb>;
const receive=()=>receiveResendReply(db.client,email.id,address);
beforeEach(()=>{
  vi.resetAllMocks();
  vi.stubEnv("RESEND_INBOUND_ADDRESS"," Team@example.org ");
  vi.stubEnv("RESEND_INBOUND_API_KEY","fixture");
  api.get.mockResolvedValue({data:email});
  db=workflowDb();
  db.rows["GET:mailboxes"]=[mailbox];
  db.rows["GET:messages"]=[match];
  db.rows["GET:contacts"]=[{email:"ana@example.org"}];
});
afterEach(()=>{vi.unstubAllEnvs();});

test("only matched replies enter the contact's campaign thread",async()=>{
  expect(resendReceivingAddress()).toBe(address);
  await receive();
  expect(Object.fromEntries(db.all("GET:messages")[0].query)).toMatchObject({status:"eq.sent",rfc_message_id:"eq.<original@example.org>"});
  expect(api.ingest).toHaveBeenCalledWith(db.client,mailbox,expect.objectContaining({
    providerMessageId:"resend:received",providerThreadId:"resend:campaign:contact",text:expect.stringContaining("Schedule Monday"),
    fromEmail:"ana@example.org",rfcMessageId:"<reply@example.org>"}));
});

test("wrong recipient, message, original sender, or invalid date cannot trigger ingestion",async()=>{
  for(const change of [{id:"wrong"},{received_for:["other@example.org"]},{headers:null},{from:"other@example.org"},{created_at:"invalid"}]){
    api.get.mockResolvedValueOnce({data:{...email,...change}});
    await receive();
  }
  expect(api.ingest).not.toHaveBeenCalled();
});

test.each([
  ["messages",[match,match]],["messages",[{...match,organization_id:"other"}]],
  ["mailboxes",[]],["mailboxes",Array(101).fill(mailbox)],["mailboxes",[{...mailbox,reply_to:"other@example.org"}]],
  ["contacts",[]],
] as const)("ambiguous or missing ownership in %s fails closed",async(table,rows)=>{
  db.rows["GET:"+table]=rows;
  await receive();
  expect(api.ingest).not.toHaveBeenCalled();
});

test("configuration, provider and database errors remain retryable",async()=>{
  for(const table of ["mailboxes","messages","contacts"]){
    db.failures.add("GET:"+table);
    await expect(receive()).rejects.toThrow("Could not");
    db.failures.clear();
  }
  api.get.mockResolvedValueOnce({error:true});
  await expect(receive()).rejects.toThrow("retrieve");
  vi.stubEnv("RESEND_INBOUND_API_KEY","");
  await expect(receive()).rejects.toThrow("missing");
  expect(api.ingest).not.toHaveBeenCalled();
});

test("prefers plain text and accepts absent message IDs and content",async()=>{
  for(const text of ["Plain answer",null]){
    api.get.mockResolvedValueOnce({data:{...email,message_id:null,html:null,text}});
    await receive();
    expect(api.ingest).toHaveBeenLastCalledWith(db.client,mailbox,expect.objectContaining({text:text??"",rfcMessageId:null}));
  }
});
