import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { authorizeUrl, exchangeCode, fetchProfile, isProvider, newPkce, refreshTokens, revokeGoogle } from "@/lib/mail/oauth";
import { findContact, verifyEmail, ProviderError, type ProviderRow } from "@/lib/enrichment/adapters";

const api=vi.hoisted(()=>({assertPublicHost:vi.fn(),mailEnv:vi.fn()}));
vi.mock("@/lib/env",()=>({mailEnv:api.mailEnv,publicEnv:()=>({NEXT_PUBLIC_APP_URL:"https://app.example.org"})}));
vi.mock("@/lib/ai/provider",()=>api);
const request=vi.fn();
const answer=(data:unknown,status=200)=>request.mockResolvedValueOnce(Response.json(data,{status}));
beforeEach(()=>{
  vi.resetAllMocks();
  vi.stubGlobal("fetch",request);
  api.assertPublicHost.mockImplementation((url:string)=>url);
  api.mailEnv.mockReturnValue({GOOGLE_CLIENT_ID:"google-id",GOOGLE_CLIENT_SECRET:"fixture",
    MICROSOFT_CLIENT_ID:"ms-id",MICROSOFT_CLIENT_SECRET:"fixture",MICROSOFT_TENANT:"org name"});
});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});

test("authorization requests retain provider-specific scopes, callback and account selection",()=>{
  expect(isProvider("other")).toBe(false);
  const proof=newPkce();
  expect(proof.verifier).not.toEqual(proof.challenge);
  for(const provider of ["microsoft","google"] as const){
    expect(isProvider(provider)).toBe(true);
    const google=provider==="google";
    const url=new URL(authorizeUrl(provider,"state",proof.challenge,google?"a@example.org":undefined));
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      state:"state",code_challenge:proof.challenge,code_challenge_method:"S256",response_type:"code",
      client_id:google?"google-id":"ms-id",prompt:google?"consent":"select_account",
      redirect_uri:"https://app.example.org/app/mailboxes/connect/"+provider+"/callback",
    });
    expect(url.searchParams.get("scope")).toContain(google?"gmail.readonly":"offline_access");
    expect(url.searchParams.get("login_hint")).toBe(google?"a@example.org":null);
    expect(url.href).not.toContain("fixture");
    expect(url.href).not.toContain(proof.verifier);
    if(!google) expect(url.pathname).toContain("/org%20name/");
  }
  api.mailEnv.mockReturnValue({});
  for(const p of ["google","microsoft"] as const) expect(new URL(authorizeUrl(p,"x","y")).searchParams.get("client_id")).toBe("");
});

test("token exchanges distinguish missing refresh tokens, defaults and rejected grants",async()=>{
  vi.spyOn(Date,"now").mockReturnValue(1000);
  answer({access_token:"access",refresh_token:"refresh",scope:"read",expires_in:30});
  expect(await exchangeCode("google","code","verifier")).toMatchObject({refresh_token:"refresh",expires_at:31000,scope:"read"});
  expect(Object.fromEntries(request.mock.calls[0][1].body)).toMatchObject({grant_type:"authorization_code",code:"code",code_verifier:"verifier"});
  answer({access_token:"next"});
  expect(await refreshTokens("microsoft","refresh")).toEqual({access_token:"next",refresh_token:null,expires_at:3601000,scope:null});
  expect(request.mock.calls[1][1].body.get("grant_type")).toBe("refresh_token");
  answer({error:"invalid_grant",error_description:"private"},400);
  await expect(refreshTokens("google","bad")).rejects.toMatchObject({invalidGrant:true,message:"Token request failed (400)"});
  request.mockResolvedValueOnce(new Response("not JSON"));
  await expect(refreshTokens("google","bad")).rejects.toMatchObject({invalidGrant:false});
});

test("profiles normalize addresses and reject missing identities, revocation is best effort",async()=>{
  answer({email:"User@Example.org",name:"User",sub:"sub"});
  expect(await fetchProfile("google","access")).toEqual({email:"user@example.org",accountId:"sub",name:"User"});
  answer({mail:"primary@example.org",userPrincipalName:"other@example.org",id:"m",displayName:"User"});
  expect(await fetchProfile("microsoft","access")).toMatchObject({email:"primary@example.org",accountId:"m",name:"User"});
  answer({userPrincipalName:"fallback@example.org"});
  expect(await fetchProfile("microsoft","access")).toMatchObject({email:"fallback@example.org",name:null});
  answer({});
  await expect(fetchProfile("google","access")).rejects.toThrow("no email");
  answer({},403);
  await expect(fetchProfile("microsoft","access")).rejects.toThrow("403");
  request.mockRejectedValueOnce(Error("offline"));
  await expect(revokeGoogle("fixture")).resolves.toBeUndefined();
  expect(request.mock.calls.at(-1)![1].body.get("token")).toBe("fixture");
});

const person={firstName:"Ana",lastName:"Lee",domain:"example.org",company:"Example"};
const provider=(kind:ProviderRow["kind"],base_url:string|null=null)=>({kind,base_url});
const custom=provider("http","https://api.example.org/match");
const find=()=>findContact(custom,"fixture",person);
test("maps enrichment responses and discards placeholder addresses and invalid phone numbers",async()=>{
  expect(await findContact(provider("hunter"),"fixture",{...person,domain:null})).toEqual({});
  expect(request).not.toHaveBeenCalled();
  answer({data:{email:"A@example.org"}});
  expect(await findContact(provider("hunter"),"fixture",person)).toEqual({email:"a@example.org"});
  answer({person:{email:"email_not_unlocked@example.org",phone_numbers:[{sanitized_number:"+12025550123"}]}});
  expect(await findContact(provider("apollo"),"fixture",person)).toEqual({email:null,phone:"+12025550123"});
  answer({},404);
  expect(await findContact(provider("apollo"),"fixture",{...person,company:null,domain:null})).toEqual({email:null,phone:null});
  answer({email:"bad",phone:"123"});
  expect(await find()).toEqual({email:null,phone:null});
  expect(request.mock.calls.at(-1)![1]).toMatchObject({method:"POST",redirect:"error",cache:"no-store",headers:{Authorization:"Bearer fixture"}});
  await expect(findContact(provider("millionverifier"),"fixture",person)).rejects.toBeInstanceOf(ProviderError);
});

test("verification maps known votes and treats omitted or unfamiliar results as unknown",async()=>{
  for(const [p,field,raw,vote] of [[custom,"status","risky","risky"],[provider("millionverifier"),"result","disposable","invalid"]] as const){
    for(const value of [raw,"other",null]){
      answer({[field]:value});
      expect(await verifyEmail(p,"fixture","a@example.org")).toBe(value===raw?vote:"unknown");
    }
  }
  await expect(verifyEmail(provider("hunter"),"fixture","a@example.org")).rejects.toBeInstanceOf(ProviderError);
});

test("rejects unsafe endpoints, failed reads, malformed and oversized responses without exposing provider text",async()=>{
  await expect(findContact(provider("http"),"fixture",person)).rejects.toBeInstanceOf(ProviderError);
  api.assertPublicHost.mockRejectedValueOnce(Error("private")).mockResolvedValueOnce("http://example.org");
  await expect(find()).rejects.toThrow("not allowed");
  await expect(find()).rejects.toThrow("did not answer");
  expect(request).not.toHaveBeenCalled();
  for(const status of [401,403,500]){
    answer({error:"private"},status);
    await expect(find()).rejects.toThrow(status===500?"did not answer":"refused the key");
  }
  request.mockRejectedValueOnce(Error("private")).mockResolvedValueOnce({ok:true,text:async()=>{throw Error("private");}})
    .mockResolvedValueOnce(new Response("x".repeat(200001))).mockResolvedValueOnce(new Response("bad"));
  for(let i=0;i<3;i++) await expect(find()).rejects.toThrow("did not answer");
  await expect(find()).rejects.toThrow("unusable");
});
