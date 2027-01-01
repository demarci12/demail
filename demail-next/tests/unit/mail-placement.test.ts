import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { findByRef, findInRecipient, rescueFromSpam } from "@/lib/warmup/placement";
import { workflowDb } from "./workflow-db";

const api=vi.hoisted(()=>({getAccessToken:vi.fn(),findImap:vi.fn(),rescueImap:vi.fn(),MailAuthError:class extends Error{}}));
vi.mock("@/lib/mail/credentials",()=>api);
vi.mock("@/lib/warmup/imap-placement",()=>api);
const admin=workflowDb().client;
const request=vi.fn();
const gmail={id:"g",organization_id:"org",provider:"google"};
const graph={...gmail,id:"m",provider:"microsoft"};
const smtp={...gmail,provider:"smtp"};
const hint={sender:"sender@example.org",ref:"abc",since:new Date(0)};
const byRef=(box:typeof gmail)=>findByRef(admin,box,hint.sender,hint.ref,hint.since);
const headers=[{name:"X-Demail-Ref",value:" abc "},{name:"Message-ID",value:"<rewritten>"}];
const respond=(...items:unknown[])=>{
  for(const item of items) request.mockResolvedValueOnce(typeof item==="number"?new Response(null,{status:item}):Response.json(item));
};
beforeEach(()=>{
  vi.resetAllMocks();
  vi.stubGlobal("fetch",request);
  api.getAccessToken.mockResolvedValue("test");
});
afterEach(()=>{vi.unstubAllGlobals();});

test("refreshes authorization only once and treats a second rejection as revoked",async()=>{
  respond(401,401);
  await expect(findInRecipient(admin,gmail,"<id>")).rejects.toBeInstanceOf(api.MailAuthError);
  expect(api.getAccessToken).toHaveBeenLastCalledWith(admin,"g","org","google",true);
  expect(request).toHaveBeenCalledTimes(2);
});

test("classifies Gmail labels, missing results and transport errors",async()=>{
  const list={messages:[{id:"one"}]};
  respond({},list,{id:"one",labelIds:["INBOX","SPAM"]},list,{id:"one",threadId:"thread",labelIds:["INBOX"]},list,{id:"one"},503,list,404);
  const find=()=>findInRecipient(admin,gmail,"<id>");
  expect(await find()).toBeNull();
  expect(new URL(request.mock.calls[0][0]).searchParams.get("q")).toBe("rfc822msgid:id");
  expect((await find())?.placement).toBe("spam");
  expect(await find()).toMatchObject({placement:"inbox",providerThreadId:"thread"});
  expect((await find())?.placement).toBe("other");
  await expect(find()).rejects.toThrow("503");
  await expect(find()).rejects.toThrow("404");
  expect(await rescueFromSpam(admin,gmail,"one")).toBeNull();
});

test("Gmail reference fallback skips unavailable or unrelated messages",async()=>{
  respond({messages:[{id:"gone"},{id:"other"},{id:"hit"}]},404,{},{id:"hit",payload:{headers}}, {}, 429);
  expect(await byRef(gmail)).toMatchObject({providerMessageId:"hit",rfcMessageId:"<rewritten>"});
  expect(await byRef(gmail)).toBeNull();
  await expect(byRef(gmail)).rejects.toThrow("429");
});

test("Graph resolves mailbox-specific folders once and matches only the requested reference",async()=>{
  const hit={id:"one",parentFolderId:"junk",conversationId:"thread"};
  respond({value:[hit]},{id:"in"},{id:"junk"},{value:[{...hit,parentFolderId:"in"}]},
    {value:[{}, {...hit,parentFolderId:"archive",internetMessageHeaders:headers,internetMessageId:"<new>"}]}, {}, {});
  expect(await findInRecipient(admin,graph,"<id>")).toMatchObject({placement:"spam",providerThreadId:"thread"});
  expect((await findInRecipient(admin,graph,"<id>"))?.placement).toBe("inbox");
  expect(await byRef(graph)).toMatchObject({placement:"other",rfcMessageId:"<new>"});
  expect(await byRef(graph)).toBeNull();
  expect(await findInRecipient(admin,graph,"<id>")).toBeNull();
  expect(request).toHaveBeenCalledTimes(7);
});

test("Graph surfaces failed folder reads and handles changed move identifiers",async()=>{
  const box={...graph,id:"different"};
  respond(503,429,{value:[{id:"x"}]},500,404,{id:"moved"},{});
  await expect(byRef(box)).rejects.toThrow("503");
  await expect(findInRecipient(admin,box,"id")).rejects.toThrow("429");
  await expect(findInRecipient(admin,box,"id")).rejects.toThrow("500");
  const move=()=>rescueFromSpam(admin,box,"a/b");
  expect(await move()).toBeNull();
  expect(await move()).toBe("moved");
  expect(await move()).toBe("a/b");
  expect(request).toHaveBeenLastCalledWith(expect.stringContaining("a%2Fb/move"),expect.objectContaining({method:"POST"}));
});

test("requires IMAP search context and avoids unsupported provider calls",async()=>{
  expect(await findInRecipient(admin,smtp,"id")).toBeNull();
  expect(await findInRecipient(admin,{...smtp,provider:"other"},"id")).toBeNull();
  expect(await byRef(smtp)).toBeNull();
  await findInRecipient(admin,smtp,"id",hint);
  expect(api.findImap).toHaveBeenCalledExactlyOnceWith(admin,smtp,{...hint,rfcMessageId:"id"});
  await rescueFromSpam(admin,smtp,"id");
  expect(api.rescueImap).toHaveBeenCalledExactlyOnceWith(admin,smtp,"id");
  expect(request).not.toHaveBeenCalled();
});

test("successful refresh and reference-only matches tolerate missing message and thread IDs",async()=>{
  respond(401,{messages:[{id:"g"}]},{id:"g",threadId:"thread",payload:{headers:[headers[0]]}},
    {value:[{id:"m",internetMessageHeaders:headers}]},{id:"in"},{id:"junk"});
  expect(await byRef(gmail)).toMatchObject({rfcMessageId:null,providerThreadId:"thread"});
  expect(await byRef({...graph,id:"no-ids"})).toMatchObject({rfcMessageId:null,providerThreadId:null});
});
