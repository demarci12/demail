import { afterEach,beforeEach,expect,test,vi } from "vitest";
import { NextRequest } from "next/server";
import { login,signup,requestPasswordReset,setNewPassword,signOut } from "@/app/(auth)/actions";
import { GET } from "@/app/auth/callback/route";
import { form } from "./workflow-db";

const auth=vi.hoisted(()=>({getClaims:vi.fn(),signInWithPassword:vi.fn(),signUp:vi.fn(),signOut:vi.fn(),resetPasswordForEmail:vi.fn(),
  updateUser:vi.fn(),exchangeCodeForSession:vi.fn()}));
vi.mock("@/lib/supabase/server",()=>({createClient:()=>({auth})}));
vi.mock("@/lib/portal",()=>({publicOrigin:()=>"https://portal.example.org"}));
vi.mock("@/lib/i18n/server",()=>({getT:()=> (key:string)=>key}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(decodeURIComponent(url));}}));
const back=(promise:Promise<unknown>,message:string)=>expect(promise).rejects.toThrow(message);
const password="fixture-only";
const input=(next?:string)=>form({email:"user@example.org",password,next});
beforeEach(()=>{vi.resetAllMocks();});
afterEach(()=>{vi.restoreAllMocks();});

test("login preserves app destinations and rejects invalid credentials before authentication",async()=>{
  await back(login(form()),"auth.err.invalid");
  expect(auth.signInWithPassword).not.toHaveBeenCalled();
  auth.signInWithPassword.mockResolvedValueOnce({error:true}).mockResolvedValue({});
  await back(login(input("/app/leads")),"auth.err.wrong&next=/app/leads");
  await back(login(input("https://other.example.org")),"/app");
  await back(login(input("/app/contacts")),"/app/contacts");
  await back(signOut(),"/login");
  expect(auth.signOut).toHaveBeenCalledOnce();
});

test("signup uses the portal origin and distinguishes confirmation from an active session",async()=>{
  await back(signup(form()),"auth.err.invalid");
  auth.signUp.mockResolvedValueOnce({error:{message:"Unable"}}).mockResolvedValueOnce({data:{session:null}}).mockResolvedValue({data:{session:{}}});
  await back(signup(input()),"Unable");
  await back(signup(input("/app/deals")),"auth.msg.confirm");
  expect(auth.signUp.mock.calls[1][0].options.emailRedirectTo).toBe("https://portal.example.org/auth/callback?next=%2Fapp%2Fdeals");
  await back(signup(input()),"/onboarding");
  await back(signup(input("/app/deals")),"/app/deals");
});

test("the callback stays on the portal, sending missing or failed exchanges to login",async()=>{
  const visit=async(query:string)=>new URL((await GET(new NextRequest("https://portal.example.org/auth/callback?"+query))).headers.get("location")!);
  expect((await visit("")).pathname).toBe("/login");
  auth.exchangeCodeForSession.mockResolvedValueOnce({error:true}).mockResolvedValue({});
  expect((await visit("code=expired")).pathname).toBe("/login");
  expect((await visit("code=test&next=/reset-password")).href).toBe("https://portal.example.org/reset-password");
  expect((await visit("code=test")).pathname).toBe("/onboarding");
});

test("reset requests use a generic response for unknown addresses",async()=>{
  await back(requestPasswordReset(form()),"fp.err.email");
  auth.resetPasswordForEmail.mockResolvedValueOnce({error:{code:"over_email_send_rate_limit"}})
    .mockResolvedValueOnce({error:{code:"unknown_user"}}).mockResolvedValue({});
  await back(requestPasswordReset(input()),"fp.err.tooMany");
  for(let i=0;i<2;i++) await back(requestPasswordReset(input()),"/login?message=fp.sent");
  expect(auth.resetPasswordForEmail).toHaveBeenLastCalledWith("user@example.org",{redirectTo:"https://portal.example.org/auth/callback?next=/reset-password"});
});

test("new passwords require a fresh recovery session and matching confirmation",async()=>{
  const now=1800000000;
  vi.spyOn(Date,"now").mockReturnValue(now*1000);
  const change=()=>setNewPassword(form({password,confirm:password}));
  await back(setNewPassword(form()),"fp.err.short");
  await back(setNewPassword(input()),"pf.err.mismatch");
  for(const data of [null,{claims:{}},{claims:{amr:[{method:"password",timestamp:now}]}},{claims:{amr:[{method:"recovery",timestamp:now-1800}]}}]){
    auth.getClaims.mockResolvedValueOnce({data});
    await back(change(),"fp.err.expired");
  }
  expect(auth.updateUser).not.toHaveBeenCalled();
  auth.getClaims.mockResolvedValue({data:{claims:{amr:[{method:"recovery",timestamp:now-1799}]}}});
  for(const [code,message] of [["same_password","samePassword"],["weak_password","weakPassword"],["other","saveFailed"]]){
    auth.updateUser.mockResolvedValueOnce({error:{code}});
    await back(change(),"pf.err."+message);
  }
  auth.updateUser.mockResolvedValue({});
  await back(change(),"msg=passwordChanged");
});
