import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { isValidElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import PublicForm, {generateMetadata} from "@/app/f/[slug]/page";
import Confirm, {generateMetadata as confirmMetadata} from "@/app/f/confirm/[token]/page";
import Report, {generateMetadata as reportMetadata} from "@/app/r/[token]/page";
import Connect, {generateMetadata as connectMetadata} from "@/app/connect/[token]/page";
import { CampaignControls } from "@/app/app/settings/security/campaign-controls";
import WorkspaceInvite from "@/app/invite/[token]/page";
import Invite from "@/app/agency-invite/[token]/page";
import { translator } from "@/lib/i18n";
import { workflowDb, id, other, form } from "./workflow-db";

const api=vi.hoisted(()=>({getPublicBranding:vi.fn(),oauthProviders:vi.fn(),analytics:vi.fn(),recordAudit:vi.fn(),turnstileEnabled:vi.fn(),setOrgCookie:vi.fn(),verifyConfirmToken:vi.fn()}));
let role="owner";
vi.mock("@/lib/org",()=>({...api,getOrgContext:()=>({...db.ctx,role})}));
vi.mock("@/lib/audit",()=>api);
vi.mock("@/lib/analytics",async original=>({...await original<typeof import("@/lib/analytics")>(),loadWorkspaceAnalytics:api.analytics}));
vi.mock("@/lib/branding",()=>api);
vi.mock("@/lib/env",()=>({oauthProviders:api.oauthProviders,turnstileEnabled:api.turnstileEnabled,formsEnv:()=>({TURNSTILE_SITE_KEY:"site"})}));
vi.mock("@/lib/forms/token",()=>({signFillToken:()=>"signed",verifyConfirmToken:api.verifyConfirmToken}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
vi.mock("@/lib/supabase/server",()=>({createClient:()=>db.client}));
vi.mock("@/lib/i18n/server",()=>({getT:()=>translator("en"),getLocale:()=>"en"}));
vi.mock("next/script",()=>({default:()=>null}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
vi.mock("next/navigation",()=>({notFound:()=>{throw Error("missing");},redirect:(url:string)=>{throw Error(decodeURIComponent(url));}}));
let db:ReturnType<typeof workflowDb>;
const params=Promise.resolve({slug:"demo-form"});
const fields=["email","tel","textarea","select","file","checkbox","text"].map(type=>({
  key:"field_"+type,type,label:"Custom "+type,required:true,maps_to:type==="email"?"email":"none",
  ...(type==="select"?{options:["Alpha","Beta"]}:{}),
}));
const data={id,organization_id:"org",title:"Public signup",intro:"Welcome",submit_label:"Send form",
  consent_text:"I agree",success_message:"Submitted",accent_color:"#aa1122",fields};
const html=async(view:ReactNode)=>new Response(await renderToReadableStream(view)).text();
const page=async(query:Record<string,string>={})=>html(await PublicForm({params,searchParams:Promise.resolve(query)}));
function action(node:ReactNode):((data:FormData)=>Promise<void>)|undefined{
  if(Array.isArray(node)) return node.map(action).find(Boolean);
  if(!isValidElement<{action?:(data:FormData)=>Promise<void>;children?:ReactNode}>(node)) return;
  return node.type==="form"?node.props.action:action(node.props.children);
}
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  role="owner";
  db.rows["GET:forms"]=[data];
  api.verifyConfirmToken.mockReturnValue(id);
  api.getPublicBranding.mockResolvedValue(null);
});
afterEach(()=>{vi.restoreAllMocks();});

test("restricts public rendering to published forms and rejects malformed slugs before database reads",async()=>{
  await expect(PublicForm({params:Promise.resolve({slug:"bad"}),searchParams:Promise.resolve({})})).rejects.toThrow("missing");
  expect(db.calls).toHaveLength(0);
  expect(await generateMetadata({params})).toMatchObject({title:data.title,robots:{index:false,follow:false}});
  expect(Object.fromEntries(db.calls[0].query)).toMatchObject({slug:"eq.demo-form",published:"eq.true"});
  db.rows["GET:forms"]=[];
  expect((await generateMetadata({params})).title).toBe("Form");
  await expect(page()).rejects.toThrow("missing");
});

test("renders accessible inputs, signed submission and embedded consent without reflecting unknown errors",async()=>{
  api.turnstileEnabled.mockReturnValue(true);
  api.getPublicBranding.mockResolvedValue({logo_url:"https://example.org/logo",privacy_url:"https://example.org/privacy",hide_powered_by:true});
  const body=await page({embed:"1",error:"private-value"});
  for(const name of ["email","tel","textarea","select","file","checkbox","text"]) expect(body).toContain('name="f_field_'+name+'"');
  for(const value of ["I agree","Alpha","signed","/api/forms/demo-form",'name="embed"','data-sitekey="site"',"/privacy","/logo"]) expect(body).toContain(value);
  expect(body).not.toContain("private-value");
  expect(body).not.toContain("Powered by Demail");
});

test("focus mode splits steps, renders known errors and hides the form on completion",async()=>{
  db.rows["GET:forms"]=[{...data,focus_mode:true,theme:"dark",redirect_url:"https://example.org/next"}];
  const body=await page({error:"consent"});
  expect(body).toContain('data-page="1"');
  expect(body).toContain(translator("en")("form.err.consent"));
  const done=await page({done:"1",embed:"1"});
  expect(done).toContain("Submitted");
  expect(done).toContain("https://example.org/next");
  expect(done).not.toContain("<form");
  expect(done).not.toContain("Welcome");
  db.rows["GET:forms"]=[{...data,title:null,layout:"plain",fields:[],accent_color:"bad"}];
  expect(await page()).not.toContain("<form");
  expect(await page({done:"1"})).not.toContain("/next");
});

const confirm=(done?:string)=>Confirm({params:Promise.resolve({token:"fixture"}),searchParams:Promise.resolve({done})});
test("confirmation GET is inert and the explicit action rechecks the token before applying opt-in",async()=>{
  expect(await confirmMetadata()).toMatchObject({robots:{index:false,follow:false}});
  expect(await html(await confirm())).not.toContain("<form");
  db.rows["GET:form_confirmations"]=[{id,organization_id:"org"}];
  api.getPublicBranding.mockResolvedValue({accent_color:"#aa1122"});
  const view=await confirm();
  expect(await html(view)).toContain("<form");
  expect(db.all("POST:confirm_form_optin")).toHaveLength(0);
  expect(await html(view)).toContain("#aa1122");
  const submit=action(view)!;
  db.rows["POST:confirm_form_optin"]="ok";
  await expect(submit(form())).rejects.toThrow("?done=ok");
  expect(db.all("POST:confirm_form_optin")[0].body).toEqual({p_confirmation:id});
  expect(await html(await confirm("used"))).not.toContain("<form");
  for(const value of ["unknown",null]){
    db.rows["POST:confirm_form_optin"]=value;
    await expect(submit(form())).rejects.toThrow("?done=invalid");
  }
  api.verifyConfirmToken.mockReturnValue(null);
  await expect(submit(form())).rejects.toThrow("?done=invalid");
  expect(await html(await confirm())).not.toContain("<form");
  expect(db.all("POST:confirm_form_optin")).toHaveLength(3);
});

const token="a".repeat(64);
const invite=(value=token)=>Invite({params:Promise.resolve({token:value}),searchParams:Promise.resolve({error:"ignored"})});
test("agency attachment requires sign-in, a valid preview and explicit acceptance by an eligible owner",async()=>{
  expect(await html(await invite("bad"))).not.toContain("<form");
  const auth=vi.spyOn(db.client.auth,"getUser");
  await expect(invite()).rejects.toThrow("/login?next=/agency-invite/");
  auth.mockResolvedValue({data:{user:{id,email:"ana@example.org",user_metadata:{},app_metadata:{},aud:"authenticated",created_at:"2026-03-01"}},error:null});
  expect(await html(await invite())).not.toContain("<form");
  db.rows["POST:agency_attach_preview"]=[{agency_name:"Agency"}];
  db.rows["POST:my_workspaces"]=null;
  expect(await html(await invite())).not.toContain("<form");
  db.rows["POST:my_workspaces"]=[{id,role:"owner",name:"Eligible"},{id:other,role:"owner",via_agency:true,name:"Indirect"},{id:other,role:"admin",name:"Admin"}];
  const view=await invite();
  const body=await html(view);
  expect(body).toContain(id);
  expect(body).not.toContain(other);
  const accept=action(view)!;
  await expect(accept(form())).rejects.toThrow("?error=");
  db.rows["POST:accept_agency_attach"]=false;
  await expect(accept(form({org:id}))).rejects.toThrow("?error=");
  expect(api.setOrgCookie).not.toHaveBeenCalled();
  db.rows["POST:accept_agency_attach"]=true;
  await expect(accept(form({org:id}))).rejects.toThrow("/app/agency?msg=");
  expect(api.setOrgCookie).toHaveBeenCalledExactlyOnceWith(id);
});

test("mailbox connection links expose only configured providers with no referrer",async()=>{
  const render=async(value:string,options:Record<string,string>={})=>html(await Connect({params:Promise.resolve({token:value}),searchParams:Promise.resolve(options)}));
  expect(await connectMetadata()).toMatchObject({robots:{index:false,follow:false},referrer:"no-referrer"});
  expect(await render("bad")).not.toContain("/google");
  expect(db.calls).toHaveLength(0);
  expect(await render(token,{done:"1"})).toContain(translator("en")("cn.connected"));
  db.rows["POST:connect_link_lookup"]=[{organization_id:id,label:"Sales"}];
  db.rows["GET:organizations"]=[{id,name:"Acme"}];
  api.oauthProviders.mockReturnValue({google:true,microsoft:true});
  const body=await render(token,{error:"denied",done:"1"});
  for(const item of ["Sales","Acme","/connect/"+token+"/google","/connect/"+token+"/microsoft",translator("en")("cn.err.denied")]) expect(body).toContain(item);
  api.oauthProviders.mockReturnValue({google:false,microsoft:false});
  api.getPublicBranding.mockResolvedValue({accent_color:"#123456",hide_powered_by:true});
  db.rows["POST:connect_link_lookup"]=[{organization_id:id}];
  expect(await render(token)).toContain(translator("en")("cn.noProvider"));
});

const reportParams=Promise.resolve({token});
const report=()=>Report({params:reportParams,searchParams:Promise.resolve({range:"7d"})});
const link={id,organization_id:"org",campaign_id:other,title:"Client results"};
test("missing, expired and out-of-scope reports never request analytics",async()=>{
  expect((await reportMetadata({params:reportParams})).title).toBe("Report");
  await expect(report()).rejects.toThrow("missing");
  db.rows["GET:report_links"]=[{...link,expires_at:"2020-01-01"}];
  await expect(report()).rejects.toThrow("missing");
  db.rows["GET:report_links"]=[link];
  db.rows["GET:organizations"]=[{name:"Team"}];
  await expect(report()).rejects.toThrow("missing");
  expect(db.all("GET:campaigns")[0].query.get("organization_id")).toBe("eq.org");
  expect(db.all("GET:report_links")[0].query.get("revoked_at")).toBe("is.null");
  expect(api.analytics).not.toHaveBeenCalled();
});
test("shared reports request aggregates and flag incomplete results without leaking contact details",async()=>{
  db.rows["GET:report_links"]=[link];
  db.rows["GET:organizations"]=[{name:"Team"}];
  db.rows["GET:campaigns"]=[{id:other,name:"March launch"}];
  api.analytics.mockResolvedValue({sent:10,replied:2,positive:1,opened:3,trackingOn:true,
    daily:[{date:"2026-03-01",sent:10,replies:2,email:"private@example.org"}]});
  expect((await reportMetadata({params:reportParams})).title).toBe(link.title);
  const body=await html(await report());
  expect(body).toContain("March launch");
  expect(body).toContain("20.0%");
  expect(body).not.toContain("private@example.org");
  expect(api.analytics).toHaveBeenCalledWith(db.client,"org",7,other,"aggregate");
  expect(db.all("HEAD:meetings")[0].query.get("campaign_id")).toBe("eq."+other);
  db.rows["GET:report_links"]=[{...link,campaign_id:null}];
  db.failures.add("HEAD:meetings");
  api.getPublicBranding.mockResolvedValue({brand_name:"Acme",accent_color:"#123456"});
  api.analytics.mockResolvedValue({sent:0,replied:0,positive:0,partial:true,trackingOn:false,daily:[]});
  const partial=await html(await report());
  expect(partial).toContain("Acme");
  expect(partial).toContain(translator("en")("report.incomplete"));
  expect(partial).not.toContain("NaN");
});

function actions(node:ReactNode):Array<(data:FormData)=>Promise<void>>{
  if(Array.isArray(node)) return node.flatMap(actions);
  if(!isValidElement<{children?:ReactNode}>(node)) return [];
  return node.type==="form"?[action(node)!]:actions(node.props.children);
}
test("owner hold releases require the same workspace and reviewed version",async()=>{
  db.rows["GET:workspace_security"]=[{updated_at:"stamp",campaign_hold:true,campaign_countries:["HU"]}];
  const [release,save]=actions(await CampaignControls({notice:"stale"}));
  role="viewer";
  await expect(release(form())).rejects.toThrow("controls=error");
  await expect(save(form({countries:"HU"}))).rejects.toThrow("controls=error");
  expect(await html(await CampaignControls({notice:"invalid"}))).toContain("disabled");
  role="owner";
  db.ctx.org.id="other";
  await expect(release(form())).rejects.toThrow("controls=error");
  db.ctx.org.id="org";
  await expect(release(form())).rejects.toThrow("controls=stale");
  expect(api.recordAudit).not.toHaveBeenCalled();
  db.rows["PATCH:workspace_security"]=[{campaign_hold:false,organization_id:"org"}];
  await expect(release(form())).rejects.toThrow("controls=saved");
  expect(Object.fromEntries(db.all("PATCH:workspace_security")[1].query)).toMatchObject({
    updated_at:"eq.stamp",organization_id:"eq.org",campaign_hold:"eq.true",
  });
  await expect(save(form({countries:"hu, AT hu",dns:"on"}))).rejects.toThrow("controls=saved");
  expect(db.calls.at(-1)?.body).toMatchObject({campaign_countries:["HU","AT"],require_campaign_dns:true});
  db.failures.add("PATCH:workspace_security");
  await expect(release(form())).rejects.toThrow("controls=error");
  await expect(save(form({countries:""}))).rejects.toThrow("controls=error");
});
test("initial campaign controls distinguish invalid input from a concurrent save",async()=>{
  const [pause,save]=actions(await CampaignControls({notice:"saved"}));
  await expect(save(form())).rejects.toThrow("controls=error");
  await expect(save(form({countries:"abc"}))).rejects.toThrow("controls=invalid");
  const codes=Array.from({length:251},(_,i)=>String.fromCharCode(65+Math.floor(i/26),65+i%26)).join(",");
  await expect(save(form({countries:codes}))).rejects.toThrow("controls=invalid");
  db.rows["POST:workspace_security"]=[{campaign_hold:true,organization_id:"org"}];
  await expect(pause(form())).rejects.toThrow("controls=saved");
  await expect(save(form({countries:""}))).rejects.toThrow("controls=saved");
  db.errorCodes.set("POST:workspace_security","23505");
  await expect(save(form({countries:""}))).rejects.toThrow("controls=stale");
  db.failures.add("GET:workspace_security");
  expect(actions(await CampaignControls({}))).toEqual([]);
});

test("workspace invitations select the workspace only after successful acceptance",async()=>{
  const invite=()=>WorkspaceInvite({params:reportParams,searchParams:Promise.resolve({error:"Review required"})});
  const auth=vi.spyOn(db.client.auth,"getUser");
  await expect(invite()).rejects.toThrow("/login?next=/invite/");
  auth.mockResolvedValue({data:{user:{id,user_metadata:{},app_metadata:{},aud:"authenticated",created_at:"2026-03-01"}},error:null});
  const view=await invite();
  expect(await html(view)).toContain("Review required");
  const accept=action(view)!;
  db.rows["POST:accept_invitation"]=null;
  await expect(accept(form())).rejects.toThrow("?error=");
  expect(api.setOrgCookie).not.toHaveBeenCalled();
  db.rows["POST:accept_invitation"]=other;
  await expect(accept(form())).rejects.toThrow("/app");
  expect(api.setOrgCookie).toHaveBeenCalledExactlyOnceWith(other);
});

test("confirmation without custom branding still renders an explicit submit control",async()=>{
  db.rows["GET:form_confirmations"]=[{id,organization_id:"org"}];
  expect(await html(await confirm())).toContain('type="submit"');
});
