import { afterEach,beforeEach,expect,test,vi } from "vitest";
import { syncImap } from "@/lib/sync/imap";
import { ImapError } from "@/lib/mail/imap/client";
import { MailAuthError } from "@/lib/mail/credentials";
import { workflowDb } from "./workflow-db";

const api=vi.hoisted(()=>({loadServers:vi.fn(),resolvePublicHost:vi.fn(),login:vi.fn(),list:vi.fn(),select:vi.fn(),
  searchUids:vi.fn(),fetchMessages:vi.fn(),close:vi.fn()}));
vi.mock("@/lib/mail/smtp/config",()=>api);
vi.mock("@/lib/mail/smtp/hosts",()=>api);
vi.mock("@/lib/mail/imap/client",async original=>({...await original<typeof import("@/lib/mail/imap/client")>(),ImapClient:{connect:()=>api}}));
const box={id:"mailbox",organization_id:"org",created_at:"2026-03-01"};
const server={host:"imap.example.org",port:993,security:"ssl",username:"test",password:"unused"};
let db:ReturnType<typeof workflowDb>;
const read=(cursor:string|null=null,limit=20)=>syncImap(db.client,box,cursor,limit);
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  api.loadServers.mockResolvedValue({imap:server,spamFolder:"Spam"});
  api.resolvePublicHost.mockResolvedValue("192.0.2.1");
  api.list.mockResolvedValue([{name:"Spam",attrs:[]}]);
  api.select.mockResolvedValue({uidValidity:1,uidNext:4});
  api.searchUids.mockResolvedValue([]);
  api.fetchMessages.mockImplementation(async (ids:number[])=>ids.map(uid=>({uid,body:uid===6?null:Buffer.from("From: Ana <ana@example.org>\r\n\r\nReply")})));
});
afterEach(()=>{vi.restoreAllMocks();});

test("send-only accounts preserve their cursor and first sync baselines both folders",async()=>{
  api.loadServers.mockResolvedValueOnce({}).mockResolvedValueOnce({});
  expect(await read()).toEqual({messages:[],cursor:""});
  expect((await read("saved")).cursor).toBe("saved");
  const baseline=await read();
  expect(api.select.mock.calls).toEqual([["INBOX"],["Spam"]]);
  expect(JSON.parse(baseline.cursor).f).toEqual({INBOX:{validity:1,uid:3},Spam:{validity:1,uid:3}});
  expect(api.fetchMessages).not.toHaveBeenCalled();
  expect(api.close).toHaveBeenCalledOnce();
});

test("caps the combined read and advances past only UIDs fetched",async()=>{
  const baseline=await read();
  api.searchUids.mockResolvedValueOnce([3,5,4,5,6,7]);
  const first=await read(baseline.cursor,3);
  expect(api.fetchMessages).toHaveBeenCalledWith([4,5,6]);
  expect(first.messages.map(m=>m.providerMessageId)).toEqual(["INBOX:1:4","INBOX:1:5"]);
  expect(JSON.parse(first.cursor).f.INBOX.uid).toBe(6);
  api.searchUids.mockResolvedValueOnce([6,7]).mockResolvedValueOnce([9]);
  const next=await read(first.cursor);
  expect(api.searchUids).toHaveBeenCalledWith("UID 7:*");
  expect(next.messages.map(m=>m.folder)).toEqual(["inbox","spam"]);
});

test("renumbered folders use a bounded lookback and retain newest messages",async()=>{
  vi.spyOn(Date,"now").mockReturnValue(Date.parse("2026-03-02T12:00Z"));
  api.list.mockResolvedValue([]);
  const baseline=await read();
  api.select.mockResolvedValue({uidValidity:9,uidNext:10});
  api.searchUids.mockResolvedValue([1,4,7,9]);
  const next=await read(baseline.cursor,2);
  expect(api.searchUids).toHaveBeenCalledWith("SINCE 28-Feb-2026");
  expect(next.messages.map(m=>m.providerMessageId)).toEqual(["INBOX:9:7","INBOX:9:9"]);
  expect(JSON.parse(next.cursor).f.INBOX).toEqual({validity:9,uid:9});
});

test("authentication failure disconnects only this mailbox and other failures close the session",async()=>{
  api.resolvePublicHost.mockRejectedValueOnce(Error("private"));
  await expect(read()).rejects.toThrow("not allowed");
  api.login.mockRejectedValueOnce(new ImapError("private","auth"));
  await expect(read()).rejects.toBeInstanceOf(MailAuthError);
  const patch=db.all("PATCH:mailboxes")[0];
  expect(Object.fromEntries(patch.query)).toEqual({id:"eq.mailbox",organization_id:"eq.org"});
  expect(patch.body.status).toBe("disconnected");
  api.list.mockRejectedValueOnce(new ImapError("timeout","network")).mockRejectedValueOnce(Error("private")).mockRejectedValueOnce(new MailAuthError());
  await expect(read()).rejects.toThrow("timeout");
  await expect(read()).rejects.toThrow("Could not read");
  await expect(read()).rejects.toBeInstanceOf(MailAuthError);
  expect(api.close).toHaveBeenCalledTimes(4);
  expect(db.calls).toHaveLength(1);
});
