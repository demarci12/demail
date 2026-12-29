import { beforeEach, expect, test, vi } from "vitest";
import { reviewLabel } from "@/app/app/contacts/filtered-label-action";
import { bulkContacts } from "@/app/app/contacts/bulk-actions";

const stubs = vi.hoisted(() => ({
  db: { from: vi.fn(), rpc: vi.fn() }, write: true, manage: true,
  refresh: vi.fn(), block: vi.fn(), enrich: vi.fn(), verify: vi.fn(), research: vi.fn(),
}));
vi.mock("@/lib/org", () => ({ getOrgContext: async () => ({
  org: { id: "org" }, canManage: stubs.manage, canWrite: stubs.write, supabase: stubs.db,
}) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(decodeURIComponent(url.replaceAll("+"," "))); } }));
vi.mock("next/cache", () => ({ revalidatePath: stubs.refresh }));
vi.mock("@/lib/i18n/server", () => ({ getT: async () => (key: string) => key }));
vi.mock("@/lib/suppress", () => ({ blockAddresses: stubs.block }));
vi.mock("@/lib/research/queue", () => ({ queueResearch: stubs.research }));
vi.mock("@/lib/enrichment/run", () => ({ enrichContacts: stubs.enrich, consensusVerify: stubs.verify }));
const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const label = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const token = "c".repeat(64);
const input = { filters: { q: "Team", segment: id }, label_id: label, operation: "remove", exclude: [id] };
const result = { matched: 4, selected: 3, would_change: 2, changed: 0, preview_id: token };
const { db } = stubs;
beforeEach(() => {
  vi.resetAllMocks();
  stubs.write = stubs.manage = true;
});
test("filtered action rejects workspace changes, read-only roles, missing filters and invalid previews", async () => {
  expect(await reviewLabel("other",input)).toEqual({error:"contacts.labelDenied"});
  expect(await reviewLabel("org",{ ...input, filters: {} })).toEqual({error:"contacts.badFilter"});
  expect(await reviewLabel("org",input,"")).toEqual({error:"contacts.badFilter"});
  stubs.write = false;
  expect(await reviewLabel("org",input,token)).toEqual({error:"contacts.labelDenied"});
  expect(db.rpc).not.toHaveBeenCalled();
});
test("matching and applying share a workspace, filters and exclusions, and only apply refreshes", async () => {
  db.rpc.mockResolvedValueOnce({data:result}).mockResolvedValueOnce({data:{...result,changed:2}});
  expect(await reviewLabel("org",input)).toEqual({result});
  expect(stubs.refresh).not.toHaveBeenCalled();
  expect(await reviewLabel("org",input,token)).toEqual({result:{...result,changed:2}});
  for (const [i,preview] of [null,token].entries()) {
    expect(db.rpc).toHaveBeenNthCalledWith(i+1,"filtered_contact_label",{
      p_org:"org",p_label:label,p_assign:false,p_rules:null,p_q:"Team",p_segment:id,p_exclude:[id],p_preview:preview,
    });
  }
  expect(stubs.refresh).toHaveBeenCalledExactlyOnceWith("/app/contacts");
});
test("filtered actions distinguish an oversized selection, a stale preview and an unavailable RPC", async () => {
  for (const [code,error] of [["PT413","contacts.labelLimit"],["PT409","contacts.labelStale"],["PT404","contacts.labelStale"],["42501","contacts.unavailable"]]) {
    db.rpc.mockResolvedValueOnce({error:{code}});
    expect(await reviewLabel("org",input,token)).toEqual({error});
  }
  db.rpc.mockResolvedValueOnce({data:{}});
  expect(await reviewLabel("org",input)).toEqual({error:"contacts.unavailable"});
  expect(stubs.refresh).not.toHaveBeenCalled();
});

function action(op?: string, fields: Record<string,string> = {}, ids = [id,id.toUpperCase()]) {
  const form = new FormData();
  if (op) form.set("op",op);
  for (const [name,value] of Object.entries(fields)) form.set(name,value);
  for (const value of ids) form.append("id",value);
  return bulkContacts(form);
}
function row(data: unknown, error = false, count: number | null = null) {
  const query = { data,error,count,eq:vi.fn().mockReturnThis(),in:vi.fn().mockReturnThis(),
    upsert:vi.fn().mockReturnThis(),delete:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockReturnThis() };
  db.from.mockReturnValueOnce(query);
  return query;
}
test("explicit actions refuse unsafe selections and keep feedback on the contact page", async () => {
  await expect(action()).rejects.toThrow("Pick an action");
  await expect(action("block",{},[])).rejects.toThrow("Tick at least");
  await expect(action("block",{},["bad"])).rejects.toThrow("Select up to");
  await expect(action("block",{},Array.from({length:101},(_,i)=>String(i)))).rejects.toThrow("Select up to");
  stubs.write = false;
  await expect(action("delete",{return:"https://other.invalid"})).rejects.toThrow("/app/contacts?error=Your role");
  expect(db.from).not.toHaveBeenCalled();
});
test("label actions normalize repeated IDs, scope removal and handle failed writes", async () => {
  await expect(action("label_add")).rejects.toThrow("Pick a label");
  const add = row(null);
  await expect(action("label_add",{label})).rejects.toThrow("Label added");
  expect(add.upsert).toHaveBeenCalledWith([{contact_id:id,label_id:label,organization_id:"org"}],{ignoreDuplicates:true});
  const remove = row(null);
  await expect(action("label_remove",{label})).rejects.toThrow("Label removed");
  expect(remove.eq).toHaveBeenCalledWith("organization_id","org");
  expect(remove.in).toHaveBeenCalledWith("contact_id",[id]);
  for (const op of ["label_add","label_remove"]) {
    row(null,true);
    await expect(action(op,{label})).rejects.toThrow("Could not");
  }
});
test("enrollment only forwards workspace IDs and distinguishes zero from an unknown count", async () => {
  const enroll = () => action("enroll",{campaign:id});
  await expect(action("enroll")).rejects.toThrow("Pick a campaign");
  for (const campaign of [null,{status:"completed"}]) {
    row(campaign);
    await expect(enroll()).rejects.toThrow("has not completed");
  }
  for (const error of [true,false]) {
    row({id,status:"draft"}); row(null,error);
    await expect(enroll()).rejects.toThrow("read the contact list");
  }
  for (const [response,expected] of [[{error:true},"Could not enroll"],[{data:null},"count unavailable"],[{data:0},"Enrolled 0 of 1"]] as const) {
    row({id,status:"draft"}); row([{id}]); db.rpc.mockResolvedValueOnce(response);
    await expect(enroll()).rejects.toThrow(expected);
    expect(db.rpc).toHaveBeenCalledWith("enroll_contacts",{p_campaign:id,p_contact_ids:[id]});
  }
});
test("only the chosen provider action receives selected contacts", async () => {
  for (const field of ["email","phone"]) {
    stubs.enrich.mockResolvedValueOnce({ok:true,message:"done"});
    await expect(action("enrich_"+field)).rejects.toThrow("msg=done");
    expect(stubs.enrich).toHaveBeenLastCalledWith("org",[id],[field]);
  }
  stubs.verify.mockResolvedValueOnce({ok:false,message:"unavailable"});
  await expect(action("consensus")).rejects.toThrow("error=unavailable");
  for (const ok of [true,false]) {
    stubs.research.mockResolvedValueOnce({ok,key:"outcome"});
    await expect(action("research")).rejects.toThrow(ok ? "msg=outcome" : "error=outcome");
  }
});
test("block reports incomplete reads and partial failures without duplicating addresses", async () => {
  for (const error of [true,false]) {
    row(null,error);
    await expect(action("block")).rejects.toThrow("read the contact list");
  }
  for (const failed of [true,false]) {
    row([{email:"a@example.org"},{email:"A@example.org"},{email:"bad"}]);
    stubs.block.mockResolvedValueOnce({blocked:1,failed});
    await expect(action("block")).rejects.toThrow(failed ? "Try again" : "contacts.bulk.blocked");
    expect(stubs.block).toHaveBeenCalledWith(db,"org",["a@example.org"],expect.objectContaining({source:"manual"}));
  }
});
test("delete requires manager access and reports only known database counts", async () => {
  stubs.manage = false;
  await expect(action("delete")).rejects.toThrow("Only owners");
  stubs.manage = true;
  for (const [error,count,expected] of [[true,null,"Could not delete"],[false,null,"count unavailable"],[false,1,"Deleted 1"]] as const) {
    const deletion = row(null,error,count);
    await expect(action("delete")).rejects.toThrow(expected);
    expect(deletion.eq).toHaveBeenCalledWith("organization_id","org");
  }
});
