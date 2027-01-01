import { beforeEach, expect, test, vi } from "vitest";
import * as agency from "@/app/app/agency/actions";
import { workflowDb, id, other, form } from "./workflow-db";

const setOrgCookie=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/org",()=>({getOrgContext:()=>({...db.ctx,org,role,orgs:[{id}]}),setOrgCookie}));
vi.mock("@/lib/env",()=>({publicEnv:()=>({NEXT_PUBLIC_APP_URL:"https://app.example.org"})}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(decodeURIComponent(url));}}));
let db:ReturnType<typeof workflowDb>;
let role:string;
let org:{id:string;name:string;agency_id:string|null;is_agency:boolean};
const back=(promise:Promise<unknown>,message:string)=>expect(promise).rejects.toThrow(message);
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  role="owner";
  org={id:"org",name:"Team",agency_id:null,is_agency:true};
});

test("agency mode requires ownership and no attached clients when closing",async()=>{
  role="admin";
  await back(agency.turnIntoAgency(),"Only an owner");
  await back(agency.turnOffAgency(),"Only an owner");
  role="owner";
  await back(agency.turnIntoAgency(),"Team is now an agency");
  await back(agency.turnOffAgency(),"mode is off");
  expect(db.calls.map(c=>c.body)).toEqual([{p_org:"org",p_on:true},{p_org:"org",p_on:false}]);
  db.failures.add("POST:set_agency_mode");
  await back(agency.turnIntoAgency(),"Only an owner");
  await back(agency.turnOffAgency(),"release every client");
  db.errorCodes.set("POST:set_agency_mode","42501");
  await back(agency.turnOffAgency(),"Only an owner");
});

test("non-managers cannot invite, set limits or release workspaces",async()=>{
  db.ctx.canManage=false;
  await back(agency.createClientWorkspace(form()),"Only owners");
  await back(agency.saveAgencyPools(form()),"Only owners");
  await back(agency.saveClientCaps(id,form()),"Only owners");
  await back(agency.revokeAttachInvite(id),"Only owners");
  await back(agency.leaveAgency(),"Only an owner");
  await back(agency.releaseClient(id),"Only an owner");
  expect(await agency.createAttachInvite({},form())).toHaveProperty("error");
  expect(db.calls).toEqual([]);
});

test("validates client names and switches only to accessible workspaces",async()=>{
  const create=()=>agency.createClientWorkspace(form({name:" Acme "}));
  await back(agency.createClientWorkspace(form()),"workspace name");
  db.rows["POST:create_client_workspace"]=null;
  await back(create(),"Could not create");
  db.rows["POST:create_client_workspace"]=id;
  await back(create(),"Created Acme");
  expect(db.calls.at(-1)?.body).toEqual({p_agency:"org",p_name:"Acme"});
  await back(agency.openClient(other),"not available");
  await back(agency.openClient(id),"/app");
  expect(setOrgCookie).toHaveBeenCalledExactlyOnceWith(id);
});

test("reports outstanding ownership requirements and detaches the intended client",async()=>{
  await back(agency.releaseClient("bad"),"not available");
  await back(agency.leaveAgency(),"not managed");
  await back(agency.releaseClient(id),"was released");
  org.agency_id=other;
  await back(agency.leaveAgency(),"left the agency");
  expect(db.calls.map(c=>c.body)).toEqual([{p_client:id},{p_client:"org"}]);
  db.failures.add("POST:detach_client_workspace");
  db.errorMessages.set("POST:detach_client_workspace","needs its own owner");
  await back(agency.releaseClient(id),"own owner");
  await back(agency.leaveAgency(),"own owner");
});

test("handles open invitation limits, creates a link and scopes revocation",async()=>{
  const invite=()=>agency.createAttachInvite({},form());
  const key="POST:create_agency_attach_invite";
  db.rows[key]="fixture";
  expect(await invite()).toEqual({link:"https://app.example.org/agency-invite/fixture"});
  db.failures.add(key);
  expect((await invite()).error).toContain("Could not create");
  db.errorMessages.set(key,"too many open");
  expect((await invite()).error).toContain("20");
  await back(agency.revokeAttachInvite(id),"was revoked");
  expect(db.calls.at(-1)?.query.get("organization_id")).toBe("eq.org");
  db.failures.add("DELETE:agency_attach_invites");
  await back(agency.revokeAttachInvite(id),"Could not revoke");
});

test("uses null for unlimited pools and rejects invalid caps or unrelated clients",async()=>{
  await back(agency.saveAgencyPools(form({monthly_send_pool:"0"})),"whole number");
  await back(agency.saveAgencyPools(form({share_ai_key:"on",monthly_ai_pool:"100"})),"limits saved");
  expect(db.calls[0].body).toEqual({organization_id:"org",monthly_send_pool:null,monthly_ai_pool:100,share_ai_key:true});
  await back(agency.saveClientCaps("bad",form()),"not available");
  db.rows["POST:agency_clients"]=null;
  await back(agency.saveClientCaps(id,form()),"not a client");
  db.rows["POST:agency_clients"]=[{id}];
  await back(agency.saveClientCaps(id,form({monthly_ai_cap:"1000001"})),"whole number");
  await back(agency.saveClientCaps(id,form({monthly_send_cap:"50"})),"Limits saved");
  expect(db.calls.at(-1)?.body).toEqual({organization_id:id,agency_id:"org",monthly_send_cap:50,monthly_ai_cap:null});
  db.failures.add("POST:agency_pools");
  db.failures.add("POST:agency_client_caps");
  await back(agency.saveAgencyPools(form()),"Could not save");
  await back(agency.saveClientCaps(id,form()),"Could not save");
});
