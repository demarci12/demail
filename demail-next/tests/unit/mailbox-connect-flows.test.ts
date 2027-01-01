import { beforeEach,expect,test,vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as start } from "@/app/app/mailboxes/connect/[provider]/route";
import { GET as publicStart } from "@/app/connect/[token]/[provider]/route";
import { GET as callback } from "@/app/app/mailboxes/connect/[provider]/callback/route";
import { submitSmtp } from "@/app/app/mailboxes/connect/smtp/actions";
import { form,workflowDb } from "./workflow-db";

const api=vi.hoisted(()=>({seal:vi.fn(),open:vi.fn(),portal:vi.fn(),exchangeCode:vi.fn(),fetchProfile:vi.fn(),
  storeConnectedMailbox:vi.fn(),ConnectLinkUnavailable:class extends Error{},connectSmtpMailbox:vi.fn(),mailEnv:vi.fn()}));
vi.mock("@/lib/org",()=>({getOrgContext:()=>db.ctx}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
vi.mock("@/lib/supabase/server",()=>({createClient:()=>db.client}));
vi.mock("@/lib/env",()=>({mailEnv:api.mailEnv,oauthProviders:()=>({google:true,microsoft:false}),publicEnv:()=>({NEXT_PUBLIC_APP_URL:"https://app.example.org"})}));
vi.mock("@/lib/portal",()=>({currentPortal:api.portal,appHost:()=>"app.example.org",publicOrigin:()=>"https://portal.example.org"}));
vi.mock("@/lib/crypto/secretbox",()=>api);
vi.mock("@/lib/mail/connect",()=>api);
vi.mock("@/lib/mail/smtp/connect-mailbox",()=>api);
vi.mock("@/lib/i18n/server",()=>({getT:()=> (key:string)=>key}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(decodeURIComponent(url));}}));
vi.mock("@/lib/mail/oauth",()=>({...api,OAUTH_COOKIE:"pending",isProvider:(p:string)=>["google","microsoft"].includes(p),
  newPkce:()=>({verifier:"fixture",challenge:"challenge"}),authorizeUrl:()=>"https://provider.example.org/authorize"}));

let db:ReturnType<typeof workflowDb>;
const token="a".repeat(64);
const link={id:"link",organization_id:"org",created_by:"creator"};
const pending={state:"expected",provider:"google",org:"org",user:"actor",verifier:"fixture"};
const shared={...pending,user:undefined,link:"link",token};
const context=(provider="google",value=token)=>({params:Promise.resolve({provider,token:value})});
const request=(query="")=>new NextRequest("https://app.example.org/callback?"+query);
const location=(res:Response)=>decodeURIComponent(res.headers.get("location")!);
const finish=async(query="state=expected&code=ok",provider="google")=>{
  const req=request(query);
  req.cookies.set("pending","sealed");
  const res=await callback(req,context(provider));
  expect(res.cookies.get("pending")).toMatchObject({value:"",maxAge:0,path:"/app/mailboxes/connect"});
  return location(res);
};
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  db.rows["POST:has_org_role"]=true;
  db.rows["POST:connect_link_lookup"]=[link];
  api.mailEnv.mockReturnValue({MAILBOX_ENCRYPTION_KEY:"test"});
  api.open.mockReturnValue(JSON.stringify(pending));
  api.seal.mockReturnValue("sealed");
  api.exchangeCode.mockResolvedValue({refresh_token:"fixture",access_token:"example"});
  api.fetchProfile.mockResolvedValue({email:"sender@example.org"});
  vi.spyOn(db.client.auth,"getUser").mockResolvedValue({data:{user:{id:"actor",app_metadata:{},user_metadata:{},aud:"authenticated",created_at:"2026-03-01"}},error:null});
});

test("starts bind short-lived HTTP-only cookies to the initiating user or public invitation",async()=>{
  for(const [handler,identity] of [[start,{user:"actor"}],[publicStart,{link:"link",token}]] as const){
    const res=await handler(request(),context());
    expect(location(res)).toBe("https://provider.example.org/authorize");
    expect(res.cookies.get("pending")).toMatchObject({value:"sealed",maxAge:600,httpOnly:true,secure:true,sameSite:"lax",path:"/app/mailboxes/connect"});
    expect(JSON.parse(api.seal.mock.calls.at(-1)![0])).toMatchObject({...identity,org:"org",provider:"google",state:expect.any(String),verifier:"fixture"});
  }
});

test("rejects custom hosts, unsupported providers, non-managers and spent links before creating sessions",async()=>{
  api.portal.mockResolvedValueOnce(true);
  expect(location(await start(request(),context()))).toContain("https://portal.example.org/app/mailboxes");
  for(const provider of ["bad","microsoft"]){
    expect(location(await start(request(),context(provider)))).toContain("not configured");
    expect(location(await publicStart(request(),context(provider)))).toContain("error=failed");
  }
  db.ctx.canManage=false;
  expect(location(await start(request(),context()))).toContain("Only owners");
  expect(location(await publicStart(request(),context("google","bad")))).toContain("error=failed");
  db.rows["POST:connect_link_lookup"]=[];
  expect(location(await publicStart(request(),context()))).toContain("error=used");
  expect(api.seal).not.toHaveBeenCalled();
});

test("callback rejects expired sessions, mismatched state, changed users and lost workspace roles",async()=>{
  api.open.mockReturnValueOnce("invalid");
  expect(location(await callback(request(),context()))).toContain("expired");
  expect(await finish(undefined,"microsoft")).toContain("not configured");
  for(const query of ["","state=other","state=expected&error=denied","state=expected"])
    expect(await finish(query)).toContain("?error=");
  api.open.mockReturnValueOnce(JSON.stringify({...pending,user:"another"}));
  expect(await finish()).toContain("Sign in again");
  db.rows["POST:has_org_role"]=false;
  expect(await finish()).toContain("Only owners");
  expect(api.exchangeCode).not.toHaveBeenCalled();
});

test("a workspace connection requires refresh access and saves only after the role check",async()=>{
  api.exchangeCode.mockResolvedValueOnce({}).mockRejectedValueOnce(Error("private"));
  expect(await finish()).toContain("no refresh token");
  expect(await finish()).toContain("Could not connect");
  expect(await finish()).toContain("Connected sender@example.org");
  expect(api.exchangeCode).toHaveBeenLastCalledWith("google","ok","fixture");
  expect(api.storeConnectedMailbox).toHaveBeenCalledExactlyOnceWith(db.client,expect.objectContaining({orgId:"org",createdBy:"actor"}));
  expect(db.calls[0].body).toEqual({org:"org",roles:["owner","admin"]});
});

test("public callbacks revalidate the link and workspace and handle concurrent link use",async()=>{
  api.open.mockReturnValue(JSON.stringify(shared));
  expect(await finish(undefined,"microsoft")).toContain("error=failed");
  expect(await finish("")).toContain("error=expired");
  expect(await finish("state=other")).toContain("error=expired");
  expect(await finish("state=expected&error=denied")).toContain("error=denied");
  for(const rows of [[],[{...link,id:"new"}],[{...link,organization_id:"another"}]]){
    db.rows["POST:connect_link_lookup"]=rows;
    expect(await finish()).toContain("error=used");
  }
  expect(api.exchangeCode).not.toHaveBeenCalled();
  db.rows["POST:connect_link_lookup"]=[link];
  api.exchangeCode.mockResolvedValueOnce({});
  expect(await finish()).toContain("error=refresh");
  api.storeConnectedMailbox.mockRejectedValueOnce(new api.ConnectLinkUnavailable()).mockRejectedValueOnce(Error("private"));
  expect(await finish()).toContain("error=used");
  expect(await finish()).toContain("error=failed");
  expect(await finish()).toContain("/connect/"+token+"?done=1");
  expect(api.storeConnectedMailbox).toHaveBeenLastCalledWith(db.client,expect.objectContaining({orgId:"org",linkId:"link",createdBy:"creator"}));
  expect(db.client.auth.getUser).not.toHaveBeenCalled();
});

test("SMTP tests inherit credentials only for enabled IMAP and distinguish test from save",async()=>{
  db.ctx.canManage=false;
  expect(await submitSmtp({},form())).toEqual({error:"ad.msg.role"});
  db.ctx.canManage=true;
  api.mailEnv.mockReturnValueOnce({});
  expect(await submitSmtp({},form())).toEqual({error:"mb.smtpNoKey"});
  api.connectSmtpMailbox.mockResolvedValue({ok:true,email:"ana@example.org"});
  const data=form({email:"ANA@example.org",smtp_password:"fixture",intent:"test"});
  expect(await submitSmtp({},data)).toEqual({ok:"sc.tested"});
  expect(api.connectSmtpMailbox.mock.calls[0][0].imap).toBeNull();
  data.set("imap_enabled","on");
  expect(await submitSmtp({},data)).toEqual({ok:"sc.testedBoth"});
  expect(api.connectSmtpMailbox.mock.calls[1]).toMatchObject([{imap:{username:"ana@example.org",password:"fixture"}},{orgId:"org",userId:"actor",testOnly:true}]);
  await expect(submitSmtp({},form({smtp_username:"sender",from_name:"Team",spam_folder:" Spam "}))).rejects.toThrow("sc.connected");
});
test("SMTP errors return localized codes without provider diagnostics",async()=>{
  for(const [reason,message,key] of [["auth","private","authSmtp"],["auth","IMAP","authImap"],["unreachable","IMAP","reachImap"],
    ["blocked","private","reachSmtp"],["invalid","private","invalid"]]){
    api.connectSmtpMailbox.mockResolvedValueOnce({ok:false,reason,message});
    expect(await submitSmtp({},form())).toEqual({error:"sc."+key});
  }
});
