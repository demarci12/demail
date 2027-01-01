import { beforeEach,expect,test,vi } from "vitest";
import * as site from "@/app/app/website/actions";
import * as library from "@/app/app/templates/actions";
import * as domain from "@/app/app/deliverability/actions";
import * as advisor from "@/app/app/advisor-actions";
import { workflowDb,id,form } from "./workflow-db";

const api=vi.hoisted(()=>({getAdvisor:vi.fn(),recordAudit:vi.fn(),applyDnsblPauses:vi.fn(),checkAndStore:vi.fn()}));
vi.mock("@/lib/org",()=>({getOrgContext:()=>db.ctx}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
vi.mock("@/lib/advisor/load",()=>api);
vi.mock("@/lib/audit",()=>api);
vi.mock("@/lib/deliverability/run",()=>api);
vi.mock("@/lib/deliverability/dnsbl-run",()=>api);
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(decodeURIComponent(url));}}));
let db:ReturnType<typeof workflowDb>;
const back=(promise:Promise<unknown>,message:string)=>expect(promise).rejects.toThrow(message);
const tracker=(values:Record<string,string>={})=>form({name:"Sales",domains:"Example.org, example.org\nshop.example.org",
  consent_mode:"ask",retention_days:"30",daily_limit:"200",...values});
const template=()=>form({name:"Intro",subject:"Hello",body_plain:"Hi\r\nAna",category:"Sales"});
const sending=()=>form({domain:"Example.org",provider_hint:"google"});
const finding={rule:"new_mailbox_fast",name:"Team",subject:id,severity:"high",changes:[{field:"daily_limit",before:40,after:20}]};
const apply=()=>advisor.applyFinding(finding.rule,id,"daily_limit:40>20");
beforeEach(()=>{
  vi.resetAllMocks();
  db=workflowDb();
  api.getAdvisor.mockResolvedValue({open:[finding]});
});

test("viewers cannot mutate settings, templates, findings or sending domains",async()=>{
  db.ctx.canManage=db.ctx.canWrite=false;
  for(const action of [()=>site.createTracker(tracker()),()=>library.saveTemplate(null,template()),()=>library.deleteTemplate(id),
    ()=>domain.addDomain(sending()),()=>domain.checkDomainNow(id),()=>domain.removeDomain(id),()=>domain.setDnsblAutoPause(form()),
    ()=>domain.resumeDnsblDomain("example.org")]) await back(action(),"?error=");
  for(const action of [apply,()=>advisor.hideFinding(finding.rule,id,"snooze"),()=>advisor.restoreFinding(finding.rule,id)])
    await back(action(),"advisor=role");
  expect(db.calls).toEqual([]);
  expect(api.getAdvisor).not.toHaveBeenCalled();
});

test("tracker domains are normalized and limited, with explicit consent and retention",async()=>{
  await back(site.createTracker(form()),"tracker a name");
  await back(site.createTracker(form({name:"T"})),"List 1");
  await back(site.createTracker(tracker({domains:"localhost"})),"public hostnames");
  await back(site.createTracker(tracker()),"Tracker created");
  expect(db.all("POST:site_trackers")[0].body).toMatchObject({organization_id:"org",domains:["example.org","shop.example.org"]});
  db.rows["HEAD:site_trackers"]=Array(5).fill({});
  await back(site.createTracker(tracker()),"up to 5");
  await back(site.saveTracker("bad",form()),"no longer exists");
  await back(site.saveTracker(id,form()),"consent mode");
  for(const retention_days of ["bad","0","366"]) await back(site.saveTracker(id,tracker({retention_days})),"365");
  await back(site.saveTracker(id,tracker({daily_limit:"50001"})),"50000");
  await back(site.saveTracker(id,tracker()),"no longer exists");
  db.rows["PATCH:site_trackers"]=[{id}];
  await back(site.saveTracker(id,tracker({consent_mode:"record",enabled:"on"})),"Tracker saved");
  expect(db.calls.at(-1)?.body).toMatchObject({consent_mode:"record",enabled:true,retention_days:30,identify_from_email:false});
  await back(site.deleteTracker("bad"),"no longer exists");
  await back(site.deleteTracker(id),"visits deleted");
  expect(db.calls.at(-1)?.query.get("organization_id")).toBe("eq.org");
});

test("tracker failures are surfaced before claiming success",async()=>{
  for(const method of ["POST","PATCH","DELETE","HEAD"]) db.failures.add(method+":site_trackers");
  await back(site.createTracker(tracker()),"Could not create");
  expect(db.all("POST:site_trackers")).toHaveLength(0);
  db.failures.delete("HEAD:site_trackers");
  await back(site.createTracker(tracker()),"Could not create");
  await back(site.saveTracker(id,tracker()),"Could not save");
  await back(site.deleteTracker(id),"Could not delete");
});

test("templates validate content and audit only successful mutations",async()=>{
  await back(library.saveTemplate(null,form()),"template a name");
  await back(library.saveTemplate(null,form({name:"Name"})),"subject");
  await back(library.saveTemplate(id,form({name:"Name",subject:"Title"})),"body");
  await back(library.saveTemplate("bad",template()),"/app/templates");
  await back(library.deleteTemplate("bad"),"/app/templates");
  db.rows["POST:email_templates"]=[{id}];
  db.rows["PATCH:email_templates"]=[{id}];
  await back(library.saveTemplate(null,template()),"Template created");
  expect(db.calls[0].body).toMatchObject({organization_id:"org",body_plain:"Hi\nAna"});
  await back(library.saveTemplate(id,template()),"Template saved");
  await back(library.deleteTemplate(id),"Template deleted");
  expect(api.recordAudit.mock.calls.map(([r])=>r.action)).toEqual(["template.created","template.updated","template.deleted"]);
});

test("templates distinguish duplicate names, missing migrations and ordinary errors",async()=>{
  for(const method of ["POST","PATCH"]){
    for(const [code,msg] of [["23505","already has"],["42P01","database update"],["PGRST205","database update"],["42501","Could not save"]]){
      db.errorCodes.set(method+":email_templates",code);
      await back(library.saveTemplate(method==="POST"?null:id,template()),msg);
    }
  }
  db.failures.add("DELETE:email_templates");
  await back(library.deleteTemplate(id),"Could not delete");
  expect(api.recordAudit).not.toHaveBeenCalled();
});

test("domain checks enforce workspace membership and limit repeated checks",async()=>{
  await back(domain.addDomain(form()),"valid hostname");
  await back(domain.addDomain(sending()),"/app/deliverability");
  expect(db.calls[0].body).toMatchObject({organization_id:"org",domain:"example.org",dkim_selector:null});
  await back(domain.checkDomainNow(id),"not found");
  const row={id,organization_id:"org",domain:"example.org"};
  db.rows["GET:sending_domains"]=[{...row,last_checked_at:new Date().toISOString()}];
  await back(domain.checkDomainNow(id),"less than a minute");
  db.rows["GET:sending_domains"]=[row];
  await back(domain.checkDomainNow(id),"Check finished");
  expect(api.checkAndStore).toHaveBeenCalledExactlyOnceWith(db.client,row);
  await domain.removeDomain(id);
  expect(db.calls.at(-1)?.query.get("organization_id")).toBe("eq.org");
});

test("enabling automatic pauses evaluates listings, disabling keeps existing pauses",async()=>{
  await back(domain.setDnsblAutoPause(form({auto_pause:"on"})),"is on");
  await back(domain.setDnsblAutoPause(form()),"stay paused");
  expect(api.applyDnsblPauses).toHaveBeenCalledExactlyOnceWith(db.client,"org");
  await back(domain.resumeDnsblDomain("bad"),"not found");
  await back(domain.resumeDnsblDomain("example.org"),"Sending resumed");
  expect(Object.fromEntries(db.calls.at(-1)!.query)).toMatchObject({active:"eq.true",organization_id:"eq.org",domain:"eq.example.org"});
});

test("domain write failures surface instead of recording audit success",async()=>{
  for(const key of ["POST:sending_domains","DELETE:sending_domains","POST:dnsbl_settings","PATCH:dnsbl_pauses"]) db.failures.add(key);
  await back(domain.addDomain(sending()),"Could not add");
  db.errorCodes.set("POST:sending_domains","23505");
  await back(domain.addDomain(sending()),"already listed");
  await back(domain.removeDomain(id),"Could not remove");
  await back(domain.setDnsblAutoPause(form()),"Could not save");
  await back(domain.resumeDnsblDomain("example.org"),"Could not resume");
  expect(api.recordAudit).not.toHaveBeenCalled();
});

test("advisor refuses stale findings and applies only reviewed mailbox values",async()=>{
  api.getAdvisor.mockResolvedValueOnce(null).mockResolvedValueOnce({open:[]});
  await back(apply(),"advisor=error");
  await back(apply(),"advisor=gone");
  await back(advisor.applyFinding(finding.rule,id,"old"),"advisor=changed");
  await back(apply(),"advisor=changed");
  expect(api.recordAudit).not.toHaveBeenCalled();
  db.rows["PATCH:mailboxes"]=[{id}];
  await back(apply(),"advisor=applied");
  const patch=db.calls.at(-1)!;
  expect(patch.body).toMatchObject({daily_limit:20,ramp_started_at:expect.any(String)});
  expect(Object.fromEntries(patch.query)).toMatchObject({organization_id:"eq.org",id:"eq."+id,daily_limit:"eq.40"});
  api.getAdvisor.mockResolvedValueOnce({open:[{...finding,rule:"complaint_rate"}]});
  await back(advisor.applyFinding("complaint_rate",id,"daily_limit:40>20"),"advisor=applied");
  expect(db.calls.at(-1)?.body.hidden_until).toBeTruthy();
  db.failures.add("PATCH:mailboxes");
  await back(apply(),"advisor=error");
});

test("advisor snooze lasts seven days and dismissal persists until restored",async()=>{
  const hide=(mode:"snooze"|"dismiss")=>advisor.hideFinding(finding.rule,id,mode);
  await back(advisor.hideFinding("bad",id,"snooze"),"advisor=error");
  await back(advisor.restoreFinding("bad",id),"advisor=error");
  await back(hide("snooze"),"advisor=snoozed");
  const body=db.calls[0].body;
  expect(Date.parse(String(body.hidden_until))-Date.parse(String(body.created_at))).toBe(7*86400000);
  await back(hide("dismiss"),"advisor=dismissed");
  expect(db.calls[1].body.hidden_until).toBeNull();
  const restore=()=>advisor.restoreFinding(finding.rule,id);
  await back(restore(),"advisor=restored");
  expect(api.recordAudit).toHaveBeenCalledTimes(2);
  db.rows["DELETE:advisor_dismissals"]=[{id}];
  await back(restore(),"advisor=restored");
  expect(api.recordAudit).toHaveBeenCalledTimes(3);
  db.failures.add("DELETE:advisor_dismissals");
  db.failures.add("POST:advisor_dismissals");
  await back(restore(),"advisor=error");
  await back(hide("dismiss"),"advisor=error");
});
