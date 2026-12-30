import {afterEach,beforeEach,expect,test,vi} from "vitest";
import {checkToken,createContact,createNote,findContactIdByEmail,portalId,searchContactsSince} from "@/lib/crm/hubspot";
import {mapHubSpotContact,millis,replyNoteBody} from "@/lib/crm/map";

const request=vi.fn();
const token="dummy";
const email="a@example.org";
beforeEach(()=>{request.mockReset();vi.stubGlobal("fetch",request);});
afterEach(()=>vi.unstubAllGlobals());
test("provider errors never expose raw tokens or response bodies",async()=>{
  for(const [status,code] of [[401,"auth"],[403,"scope"],[429,"rate"],[500,"provider"]] as const){
    request.mockResolvedValueOnce(new Response(token,{status}));
    await expect(checkToken(token)).rejects.toMatchObject({status,code,message:expect.not.stringContaining(token)});
  }
  request.mockRejectedValueOnce(new Error(token)).mockResolvedValueOnce(new Response("invalid"));
  await expect(checkToken(token)).rejects.toMatchObject({code:"provider",status:null});
  await expect(checkToken(token)).rejects.toMatchObject({code:"provider",status:200});
  request.mockResolvedValueOnce(Response.json({}));
  await checkToken(token);
  expect(request).toHaveBeenLastCalledWith(expect.stringContaining("/contacts?limit=1"),expect.objectContaining({method:"GET",redirect:"error",cache:"no-store"}));
});
test("portal discovery tolerates unavailable account info and normalizes IDs",async()=>{
  for(const [value,expected] of [[123,"123"],["portal","portal"],[null,null]]){
    request.mockResolvedValueOnce(Response.json({portalId:value}));
    expect(await portalId(token)).toBe(expected);
  }
  request.mockRejectedValueOnce(new Error());
  expect(await portalId(token)).toBeNull();
});
test("search carries the cursor and returns valid records plus paging",async()=>{
  request.mockResolvedValueOnce(Response.json({results:[{id:2},{id:"x",properties:{email}},{id:false}],paging:{next:{after:100}}}));
  expect(await searchContactsSince(token,123)).toEqual({results:[{id:"2",properties:{}},{id:"x",properties:{email}}],after:"100"});
  request.mockResolvedValueOnce(Response.json({paging:{next:{after:"next"}}}));
  expect((await searchContactsSince(token,123,"100")).after).toBe("next");
  expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({after:"100",limit:100,filterGroups:[{filters:[{value:"123"}]}]});
  request.mockResolvedValueOnce(Response.json(null));
  expect(await findContactIdByEmail(token,email)).toBeNull();
});
test("contact conflicts recover by email only and notes use the intended association",async()=>{
  for(const id of ["1",2]){
    request.mockResolvedValueOnce(Response.json({id}));
    expect(await createContact(token,{email,phone:null})).toBe(String(id));
    expect(JSON.parse(request.mock.calls.at(-1)![1].body)).toEqual({properties:{email}});
  }
  const conflict=()=>new Response(null,{status:409});
  request.mockResolvedValueOnce(conflict()).mockResolvedValueOnce(Response.json({results:[{id:3}]}));
  expect(await createContact(token,{email})).toBe("3");
  request.mockResolvedValueOnce(conflict()).mockResolvedValueOnce(Response.json({results:[]}));
  await expect(createContact(token,{email})).rejects.toMatchObject({code:"provider"});
  request.mockResolvedValueOnce(conflict());
  await expect(createContact(token,{})).rejects.toMatchObject({status:409});
  request.mockResolvedValueOnce(Response.json({}));
  await expect(createContact(token,{email})).rejects.toMatchObject({code:"provider"});
  request.mockResolvedValueOnce(Response.json({id:1}));
  await createNote(token,"3",{timestamp:"now",body:"reply"});
  expect(JSON.parse(request.mock.calls.at(-1)![1].body)).toMatchObject({properties:{hs_note_body:"reply"},associations:[{to:{id:"3"}}]});
});
test("mapping preserves opt-outs, bounds fields and handles missing note values",()=>{
  expect(millis("bad")).toBeNull();
  expect(millis("2026-01-01")).toBe(Date.parse("2026-01-01"));
  expect(millis(undefined)).toBeNull();
  expect(mapHubSpotContact({})).toBeNull();
  expect(mapHubSpotContact({email:"x".repeat(321)})).toBeNull();
  expect(mapHubSpotContact({email,firstname:"Jane",lastname:"Doe",company:"x".repeat(400),hs_email_optout:"true"}))
    .toMatchObject({first_name:"Jane",last_name:"Doe",company:"x".repeat(200),optedOut:true});
  expect(replyNoteBody({subject:null,body:null,campaignName:null,fromEmail:null})).toContain("From: unknown");
});
