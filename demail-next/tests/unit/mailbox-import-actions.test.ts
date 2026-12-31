import { beforeEach, expect, test, vi } from "vitest";
import { checkAddresses, importBatch } from "@/app/app/mailboxes/import/actions";
import { workflowDb } from "./workflow-db";

const api=vi.hoisted(()=>({mailEnv:vi.fn(),detectMailHosts:vi.fn(),connectSmtpMailbox:vi.fn()}));
vi.mock("@/lib/org",()=>({getOrgContext:()=>db.ctx}));
vi.mock("@/lib/env",()=>api);
vi.mock("@/lib/mailbox-import/detect",()=>api);
vi.mock("@/lib/mail/smtp/connect-mailbox",()=>api);
let db:ReturnType<typeof workflowDb>;
const smtp={host:"smtp.example.org",port:465,security:"ssl",username:"test",password:"fixture"};
const row={name:"Sender",email:"a@example.org",smtp,imap:null,spamFolder:null};
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  api.mailEnv.mockReturnValue({MAILBOX_ENCRYPTION_KEY:"test"});
  api.detectMailHosts.mockResolvedValue({});
});

test("rejects workspace switches and role changes before detection or connection",async()=>{
  expect(await checkAddresses("other",[row.email])).toEqual({error:"workspace"});
  db.ctx.canManage=false;
  expect(await importBatch("org",[row])).toEqual({error:"forbidden"});
  expect(api.detectMailHosts).not.toHaveBeenCalled();
  expect(api.connectSmtpMailbox).not.toHaveBeenCalled();
  expect(db.calls).toEqual([]);
});

test("deduplicates addresses, scopes the lookup and only sends domains to detection",async()=>{
  const existing=row.email.toUpperCase();
  db.rows["GET:mailboxes"]=[{email:existing}];
  expect(await checkAddresses("org",[row.email,existing])).toEqual({facts:{existing:[row.email],hosts:{}}});
  expect(api.detectMailHosts).toHaveBeenCalledWith(["example.org"]);
  expect(db.calls[0].query.get("organization_id")).toBe("eq.org");
  expect(await checkAddresses("org",Array.from({length:101},(_,i)=>i+"@example.org"))).toHaveProperty("facts");
  expect(db.calls).toHaveLength(3);
});

test("rejects missing encryption settings, malformed and duplicate batches or unavailable lookups",async()=>{
  expect(await checkAddresses("org",["bad"])).toEqual({error:"invalid"});
  api.mailEnv.mockReturnValueOnce({});
  expect(await importBatch("org",[row])).toEqual({error:"key"});
  for(const rows of [[],[row,row],Array(5).fill(row)]) expect(await importBatch("org",rows)).toEqual({error:"invalid"});
  db.failures.add("GET:mailboxes");
  expect(await checkAddresses("org",[row.email])).toEqual({error:"failed"});
  expect(await importBatch("org",[row])).toEqual({error:"failed"});
  expect(api.connectSmtpMailbox).not.toHaveBeenCalled();
});

test("preserves row order and avoids password connections to sign-in providers",async()=>{
  db.rows["GET:mailboxes"]=[{email:"b@example.org"}];
  api.connectSmtpMailbox.mockResolvedValueOnce({ok:true});
  expect(await importBatch("org",[null,{...row,email:"b@example.org"},
    {...row,email:"c@example.org",imap:{...smtp,host:"imap.gmail.com"}},row]))
    .toEqual({outcomes:["invalid","exists","signin","connected"]});
  expect(api.connectSmtpMailbox).toHaveBeenCalledOnce();
  expect(api.connectSmtpMailbox).toHaveBeenCalledWith({...row,fromName:"Sender"},{orgId:"org",userId:"actor"});
});

test("isolates save exceptions and returns only failure codes",async()=>{
  api.connectSmtpMailbox.mockRejectedValueOnce(Error("private")).mockResolvedValueOnce({ok:false,reason:"auth"});
  expect(await importBatch("org",[row,{...row,email:"c@example.org"}])).toEqual({outcomes:["save","auth"]});
});
