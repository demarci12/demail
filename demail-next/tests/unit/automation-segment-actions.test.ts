import { createHash } from "node:crypto";
import { beforeEach, expect, test, vi } from "vitest";
import * as a from "@/app/app/automations/actions";
import * as s from "@/app/app/segments/actions";
import { emptyGraph, type Graph } from "@/lib/automations/graph";
import { form, id, other, workflowDb } from "./workflow-db";

const api=vi.hoisted(()=>({recordAudit:vi.fn(),enrichContacts:vi.fn(),consensusVerify:vi.fn(),MAX_PER_CLICK:20}));
vi.mock("@/lib/org",()=>({getOrgContext:()=>db.ctx}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
vi.mock("@/lib/audit",()=>api);
vi.mock("@/lib/enrichment/run",()=>api);
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(decodeURIComponent(url));}}));
let db:ReturnType<typeof workflowDb>;
const back=(promise:Promise<unknown>,message:string)=>expect(promise).rejects.toThrow(message);
const setGraph=(graph:Graph)=>{db.rows["GET:automations"]=[{id,graph,trigger_type:graph.trigger.type}];};
const draft=()=>form({name:"Demo",trigger:"reply_received"});
const wait=()=>form({kind:"wait",unit:"hours",amount:"2"});
const segment=()=>form({name:"Example",field:"company",op:"contains",value:"Example",campaign_id:other,live:"on"});
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  setGraph(emptyGraph("reply_received"));
  db.rows["GET:segments"]=[{id,rules:{match:"all",conditions:[]}}];
  db.rows["GET:campaigns"]=[{id:other,status:"draft"}];
  db.rows["POST:automations"]=[{id}];
  db.rows["POST:segments"]=[{id}];
});

test("viewers cannot mutate workflows, enroll contacts or incur external costs",async()=>{
  db.ctx.canManage=db.ctx.canWrite=false;
  await back(a.createAutomation(draft()),"only view");
  await back(a.deleteAutomation(id),"only view");
  expect(await a.rotateHook(id,null)).toHaveProperty("error");
  await back(s.deleteSegment(id),"/app/segments");
  await back(s.saveSegment(null,segment()),"owners and admins");
  await back(s.enrollSegment(id,segment()),"only view");
  await back(s.enrichSegment(id,form({op:"email"})),"only view");
  expect(db.calls).toEqual([]);
});

test("creates disabled workflows, edits steps and audits each state transition",async()=>{
  await back(a.createAutomation(draft()),"/app/automations/"+id);
  expect(db.all("POST:automations")[0].body).toMatchObject({organization_id:"org",graph:emptyGraph("reply_received")});
  await back(a.toggleAutomation(id,true),"at least one step");
  await back(a.addStep(id,{from:"start"},wait()),"Step added");
  const graph=db.all("PATCH:automations")[0].body.graph as Graph;
  expect(graph.nodes[0]).toMatchObject({minutes:120});
  setGraph(graph);
  await back(a.editStep(id,graph.nodes[0].id,form({kind:"wait",amount:"3",unit:"days"})),"Step saved");
  expect(db.all("PATCH:automations")[1].body.graph).toMatchObject({nodes:[{minutes:4320}]});
  await back(a.toggleAutomation(id,true),"is on");
  await back(a.toggleAutomation(id,false),"is off");
  await back(a.deleteStep(id,graph.nodes[0].id),"Step removed");
  expect(db.all("PATCH:automations").at(-1)?.body.graph).toMatchObject({start:null,nodes:[]});
  await back(a.deleteAutomation(id),"/app/automations");
  expect(api.recordAudit.mock.calls.map(([e])=>e.action)).toEqual(["automation.created","automation.enabled","automation.disabled","automation.deleted"]);
  for(const c of db.calls.filter(c=>!c.key.startsWith("POST"))) expect(c.query.get("organization_id")).toBe("eq.org");
});

test("validates graph settings, clamps run limits and rejects malformed steps",async()=>{
  await back(a.createAutomation(form()),"pick a trigger");
  await back(a.saveSettings(id,form({intent:"invalid"})),"?error=");
  await back(a.saveSettings(id,form({max_runs:"500",campaign_id:other})),"Saved.");
  expect(db.all("PATCH:automations")[0].body).toMatchObject({name:"Automation",max_runs_per_contact_per_day:50,graph:{trigger:{campaign_id:other}}});
  await back(a.addStep(id,{from:"start"},form()),"not complete");
  await back(a.addStep(id,{from:"start"},form({kind:"action",type:"bad"})),"?error=");
  await back(a.editStep(id,"missing",form()),"not complete");
  await back(a.editStep(id,"missing",wait()),"not found");
  await back(a.deleteStep(id,"missing"),"not found");
  await back(a.deleteAutomation("bad"),"/app/automations");
  db.rows["GET:automations"]=[{id,graph:{}}];
  await back(a.deleteAutomation(id),"could not be read");
  db.rows["GET:automations"]=[];
  await back(a.deleteAutomation(id),"/app/automations");
  expect(db.all("DELETE:automations")).toHaveLength(0);
});

test("only inbound hooks rotate and only the digest is stored",async()=>{
  expect(await a.rotateHook(id,null)).toHaveProperty("error");
  setGraph(emptyGraph("inbound_webhook"));
  const out=await a.rotateHook(id,null);
  const secret=out?.path?.split("/").pop() ?? "";
  expect(secret).toHaveLength(32);
  expect(db.all("PATCH:automations")[0].body).toEqual({hook_secret_hash:createHash("sha256").update(secret).digest("hex")});
  expect(JSON.stringify(api.recordAudit.mock.calls)).not.toContain(secret);
  db.failures.add("PATCH:automations");
  expect(await a.rotateHook(id,null)).toHaveProperty("error");
  expect(api.recordAudit).toHaveBeenCalledOnce();
});

test("failed automation writes do not produce success audits",async()=>{
  for(const method of ["POST","PATCH","DELETE"]) db.failures.add(method+":automations");
  await back(a.createAutomation(draft()),"Could not create");
  await back(a.saveSettings(id,draft()),"Could not save");
  await back(a.toggleAutomation(id,false),"Could not change");
  await back(a.deleteAutomation(id),"Could not delete");
  expect(api.recordAudit).not.toHaveBeenCalled();
});

test("limits live links to eligible campaigns and saves the parsed rules",async()=>{
  await back(s.saveSegment(null,form()),"a name");
  await back(s.saveSegment("bad",segment()),"/app/segments");
  await back(s.saveSegment(null,form({name:"X",field:"bad",value:"x"})),"?error=");
  await back(s.saveSegment(null,form({name:"X",live:"on"})),"before turning");
  await back(s.saveSegment(null,form({name:"X",campaign_id:"bad"})),"from the list");
  await back(s.saveSegment(null,segment()),"Segment saved");
  expect(db.all("POST:segments")[0].body).toMatchObject({organization_id:"org",live:true,campaign_id:other,
    rules:{conditions:[{field:"company",op:"contains",value:"Example"}]}});
  await back(s.saveSegment(id,form({name:"Example"})),"Saved.");
  expect(db.all("PATCH:segments")[0].body).toMatchObject({live:false,campaign_id:null});
  await back(s.deleteSegment(id),"/app/segments");
  expect(db.all("DELETE:segments")[0].query.get("organization_id")).toBe("eq.org");
  db.rows["GET:campaigns"]=[{id:other,status:"completed"}];
  await back(s.saveSegment(id,segment()),"not completed");
  await back(s.enrollSegment(id,segment()),"not completed");
});

test("enrollment filters unsubscribed matches and reports the RPC count",async()=>{
  await back(s.enrollSegment(id,form()),"Pick a campaign");
  db.rows["POST:contacts_search"]=[{id:"a",subscribed:true},{id:"b",subscribed:false},{id:"c",subscribed:true}];
  db.rows["POST:enroll_contacts"]=1;
  await back(s.enrollSegment(id,segment()),"Enrolled 1 of 2");
  expect(db.all("POST:enroll_contacts")[0].body).toEqual({p_campaign:other,p_contact_ids:["a","c"]});
  db.failures.add("POST:enroll_contacts");
  await back(s.enrollSegment(id,segment()),"Could not enroll");
});

test("segment enrichment requires a valid action and actual matches",async()=>{
  await back(s.enrichSegment(id,form()),"Pick an action");
  await back(s.enrichSegment(id,form({op:"phone"})),"No contacts");
  db.rows["POST:contacts_search"]=[{id:other}];
  api.enrichContacts.mockResolvedValue({ok:true,message:"done"});
  api.consensusVerify.mockResolvedValue({ok:false,message:"off"});
  for(const op of ["phone","email"]){
    await back(s.enrichSegment(id,form({op})),"?msg=done");
    expect(api.enrichContacts).toHaveBeenCalledWith("org",[other],[op]);
  }
  await back(s.enrichSegment(id,form({op:"consensus"})),"?error=off");
  expect(api.consensusVerify).toHaveBeenCalledWith("org",[other]);
  db.rows["GET:segments"]=[];
  await back(s.enrichSegment(id,form({op:"phone"})),"not found");
});

test("reports segment persistence and search failures",async()=>{
  for(const method of ["POST","PATCH","DELETE"]) db.failures.add(method+":segments");
  await back(s.saveSegment(null,segment()),"Could not save");
  await back(s.saveSegment(id,segment()),"Could not save");
  await back(s.deleteSegment(id),"Could not delete");
  db.failures.add("POST:contacts_search");
  await back(s.enrichSegment(id,form({op:"phone"})),"Could not read");
  await back(s.enrollSegment(id,segment()),"Could not read");
});
