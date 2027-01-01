import { afterEach,beforeEach,expect,test,vi } from "vitest";
import { sendGraph } from "@/lib/mail/graph";
import { sendGmail } from "@/lib/mail/gmail";
import { syncGraph } from "@/lib/sync/graph";
import { syncGmail } from "@/lib/sync/gmail";
import { MailAuthError } from "@/lib/mail/credentials";
import { workflowDb } from "./workflow-db";

const getAccessToken=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/mail/credentials",()=>({getAccessToken,MailAuthError:class extends Error{}}));
const admin=workflowDb().client;
const mailbox={id:"box",organization_id:"org",email:"sender@example.org",created_at:"2026-01-01"} as Parameters<typeof sendGraph>[1];
const mail={from:"Sender <sender@example.org>",to:"to@example.org",subject:"Demo",text:"<body>",idempotencyKey:"key",unsubscribeUrl:"",oneClickUrl:""};
const thread={providerThreadId:"thread",inReplyToRfcId:"<prev@example.org>",references:["<prev@example.org>"]};
const reply={...mail,thread,replyTo:"Team <team@example.org>",ref:"ref"};
const request=vi.fn();
const answer=(...items:unknown[])=>{
  for(const item of items) request.mockResolvedValueOnce(typeof item==="number"?new Response(null,{status:item}):Response.json(item));
};
beforeEach(()=>{
  vi.resetAllMocks();
  vi.stubGlobal("fetch",request);
  getAccessToken.mockResolvedValue("fixture");
});
afterEach(()=>{vi.unstubAllGlobals();});

test("Graph creates and sends a draft with escaped body and sanitized subject",async()=>{
  answer(401,{id:"a/b",conversationId:"conversation",internetMessageId:"<one>"},202);
  expect(await sendGraph(admin,mailbox,{...mail,subject:"Demo\r\nmessage"})).toEqual({ok:true,id:"a/b",providerThreadId:"conversation",rfcMessageId:"<one>"});
  expect(getAccessToken).toHaveBeenLastCalledWith(admin,"box","org","microsoft",true);
  expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({subject:"Demo message",body:{content:expect.stringContaining("&lt;body&gt;")},from:{emailAddress:{name:"Sender"}}});
  expect(request.mock.calls[2][0]).toMatch(/a%2Fb\/send$/);
});

test("Graph replies update only the new draft, preserving the original thread",async()=>{
  answer({value:[{id:"old"}]},{id:"draft"},204,202);
  expect(await sendGraph(admin,mailbox,{...reply,html:"<p>Hello</p>"})).toMatchObject({ok:true,id:"draft"});
  const [lookup,create,patch,send]=request.mock.calls;
  expect(new URL(lookup[0]).searchParams.get("$filter")).toContain(thread.inReplyToRfcId);
  expect(create[0]).toMatch(/old\/createReply$/);
  expect(patch[0]).toMatch(/messages\/draft$/);
  expect(patch[1].method).toBe("PATCH");
  expect(JSON.parse(patch[1].body)).toMatchObject({body:{content:"<p>Hello</p>"},replyTo:[{emailAddress:{address:"team@example.org"}}],
    internetMessageHeaders:[{name:"X-Demail-Ref",value:"ref"}]});
  expect(send[0]).toMatch(/draft\/send$/);
});

test("Graph stops at each failed stage and caps the rate-limit delay",async()=>{
  const hit={value:[{id:"old"}]};
  for(const responses of [[500],[{}],[hit,403],[hit,{}],[hit,{id:"draft"},500],[hit,{id:"draft"},204,500]]){
    request.mockClear();
    answer(...responses);
    expect(await sendGraph(admin,mailbox,reply)).toMatchObject({ok:false});
    expect(request).toHaveBeenCalledTimes(responses.length);
  }
  request.mockResolvedValueOnce(new Response(null,{status:429,headers:{"retry-after":"600"}}));
  expect(await sendGraph(admin,mailbox,{...mail,from:mailbox.email})).toMatchObject({retryable:true,retryAfterMs:300000});
  answer({});
  expect(await sendGraph(admin,mailbox,mail)).toMatchObject({ok:false,retryable:false});
});

test("Gmail retains the provider thread and uses its final Message-ID when available",async()=>{
  answer(401,{id:"msg",threadId:"thread"},{payload:{headers:[{name:"Message-ID",value:"<final>"}]}});
  expect(await sendGmail(admin,mailbox,reply)).toEqual({ok:true,id:"msg",providerThreadId:"thread",rfcMessageId:"<final>"});
  expect(JSON.parse(request.mock.calls[0][1].body).threadId).toBe("thread");
  expect(request.mock.calls[0][1].body).toBe(request.mock.calls[1][1].body);
  for(const meta of [404,{},null]){
    answer({id:"msg"});
    if(meta===null) request.mockRejectedValueOnce(Error("offline"));
    else answer(meta);
    expect(await sendGmail(admin,mailbox,{...mail,messageId:"<local@example.org>"})).toMatchObject({ok:true,rfcMessageId:"<local@example.org>"});
  }
  answer(500,{});
  expect(await sendGmail(admin,mailbox,mail)).toMatchObject({ok:false,retryable:true});
  expect(await sendGmail(admin,mailbox,mail)).toMatchObject({ok:false,retryable:false});
});

test("transport exceptions omit private diagnostics and revoked credentials escape to the scheduler",async()=>{
  for(const send of [sendGmail,sendGraph]){
    request.mockRejectedValueOnce(Error("private"));
    expect(await send(admin,mailbox,mail)).toMatchObject({ok:false,retryable:true,message:expect.not.stringContaining("private")});
    answer(401,401);
    await expect(send(admin,mailbox,mail)).rejects.toBeInstanceOf(MailAuthError);
  }
  for(const sync of [syncGmail,syncGraph]){
    answer(401,401);
    await expect(sync(admin,mailbox,null,5)).rejects.toBeInstanceOf(MailAuthError);
  }
});

const origin="https://graph.microsoft.com/";
const next=origin+"v1.0/next";
const delta=origin+"v1.0/delta";
test("Graph restarts expired cursors and preserves the page boundary when capped",async()=>{
  const msg={id:"one",from:{emailAddress:{address:"ANA@example.org",name:"Ana"}},conversationId:"thread",subject:"Re: Hello",
    toRecipients:[{emailAddress:{address:"TEAM@example.org"}},{}],internetMessageId:"<msg>",receivedDateTime:"2026-02-01",
    uniqueBody:{contentType:"html",content:"<p>Hello</p>"},internetMessageHeaders:[{name:"In-Reply-To",value:"<parent@example.org>"}]};
  answer(401,410,{value:[{"@removed":{},id:"deleted"},{},msg],"@odata.nextLink":next});
  const result=await syncGraph(admin,mailbox,"https://other.example.org/",1);
  expect(result.cursor).toBe(next);
  expect(result.messages).toMatchObject([{fromEmail:"ana@example.org",to:["team@example.org"],text:"Hello",providerThreadId:"thread"}]);
  expect(request.mock.calls.every(([url,init])=>url.startsWith(origin)&&init.redirect==="error")).toBe(true);
  answer({"@odata.nextLink":next},{value:[{id:"two",body:{content:"Next"}},{id:"blank"}],"@odata.deltaLink":delta});
  expect(await syncGraph(admin,mailbox,next,5)).toMatchObject({cursor:delta,messages:[{text:"Next"},{text:""}]});
  answer(410,410,{});
  await expect(syncGraph(admin,mailbox,null,5)).rejects.toThrow("410");
  await expect(syncGraph(admin,mailbox,null,5)).rejects.toThrow("no delta link");
});

test.each(["@odata.nextLink","@odata.deltaLink"])("Graph rejects unexpected origins before following or saving %s",async field=>{
  answer({[field]:"https://other.example.org/page"});
  await expect(syncGraph(admin,mailbox,next,5)).rejects.toThrow("invalid sync link");
  expect(request).toHaveBeenCalledTimes(1);
});

test("Gmail establishes a baseline, recovers expired history and skips vanished messages",async()=>{
  answer(401,{historyId:"1"},404,{historyId:"2"},{messages:[{id:"gone"}]},404);
  expect(await syncGmail(admin,mailbox,null,3)).toEqual({cursor:"1",messages:[]});
  expect(await syncGmail(admin,mailbox,"1",3)).toEqual({cursor:"2",messages:[]});
  answer(404,{historyId:"3"},{});
  expect(await syncGmail(admin,mailbox,"2",3)).toEqual({cursor:"3",messages:[]});
  for(const failures of [[500],[{}],[404,{historyId:"4"},500],[404,{historyId:"4"},{messages:[{id:"one"}]},500]]){
    answer(...failures);
    await expect(syncGmail(admin,mailbox,failures.length===1?null:"3",3)).rejects.toThrow("Gmail");
  }
  answer(503);
  await expect(syncGmail(admin,mailbox,"3",3)).rejects.toThrow("503");
});

test("Gmail consumes complete history records without advancing past an unread page",async()=>{
  const record=(id:string)=>({id,messagesAdded:[{message:{id}}]});
  answer({history:[{id:"1"},record("2")],nextPageToken:"page"},
    {history:[record("2"),record("3")],historyId:"9"},{id:"2",payload:{headers:[]}});
  const result=await syncGmail(admin,mailbox,"0",1);
  expect(result.cursor).toBe("2");
  expect(result.messages[0].providerMessageId).toBe("2");
  expect(request.mock.calls[1][0]).toContain("pageToken=page");
  answer({historyId:"9"});
  expect(await syncGmail(admin,mailbox,"2",1)).toEqual({messages:[],cursor:"9"});
});
