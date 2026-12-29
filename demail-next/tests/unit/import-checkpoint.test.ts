import { beforeEach, expect, test, vi } from "vitest";
import { importCheckpoint } from "@/app/app/contacts/import/checkpoint";
import { fingerprint } from "@/lib/contact-import-plan";

const { context, access, rpc, invalidate } = vi.hoisted(() => ({
  context: vi.fn(), access: vi.fn(), rpc: vi.fn(), invalidate: vi.fn(),
}));
vi.mock("@/lib/org", () => ({ getOrgContext: context }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));
vi.mock("@/lib/i18n/server", () => ({ getT: async () => () => "Opted out" }));
vi.mock("next/cache", () => ({ revalidatePath: invalidate }));

const workspace = crypto.randomUUID();
const actor = crypto.randomUUID();
const progress = { id: crypto.randomUUID(), label_id:null, next_batch:0, created:0, updated:0, blocked:0, skipped:0, tagged:0 };
const scope = { workspace, actor, origin:null };
const open = { ...scope, type:"open" as const, hashes:["a".repeat(64)], blocks:0, label:" VIP ", restart:null, source:"b".repeat(64) };
const apply = { ...scope, type:"apply" as const, job:progress.id, index:0, body:JSON.stringify({ kind:"contacts", rows:[{ email:" A@example.org ", first_name:" Ana " }] }) };
beforeEach(() => {
  vi.clearAllMocks();
  context.mockResolvedValue({ org:{ id:workspace }, user:{ id:actor }, canWrite:true, supabase:{ rpc:access } });
  access.mockResolvedValue({ data:true });
  rpc.mockResolvedValue({ data:progress });
});

test("checks identity and current workspace permission before privileged writes", async () => {
  for (const input of [{...open, workspace:actor}, {...apply, actor:workspace}]) {
    expect(await importCheckpoint(input)).toEqual({error:"ci.wrongWorkspace"});
  }
  expect(access).not.toHaveBeenCalled();
  access.mockResolvedValueOnce({data:false});
  expect(await importCheckpoint(apply)).toEqual({error:"ci.wrongWorkspace"});
  expect(access).toHaveBeenCalledWith("can_write_org",{org:workspace});
  expect(rpc).not.toHaveBeenCalled();
});

test("opens only validated manifests and rejects malformed, duplicate or invalid contact rows", async () => {
  expect(await importCheckpoint({...open,hashes:["invalid"]})).toEqual({error:"ci.badBatch"});
  const row = { email:"a@example.org" };
  for (const body of ["{","{}", JSON.stringify({kind:"contacts",rows:[row,row]}),
    JSON.stringify({kind:"contacts",rows:[{}]}),JSON.stringify({kind:"block",rows:["bad"]})]) {
    expect(await importCheckpoint({...apply,body})).toEqual({error:"ci.badBatch"});
  }
  expect(rpc).not.toHaveBeenCalled();
  expect(await importCheckpoint(open)).toEqual({progress});
  expect(rpc).toHaveBeenCalledWith("open_contact_import",expect.objectContaining({p_actor:actor,p_org:workspace,p_hashes:open.hashes,p_label:"VIP"}));
});

test("hashes the original batch and sends normalized rows and localized suppression reasons", async () => {
  expect(await importCheckpoint(apply)).toEqual({progress});
  expect(rpc).toHaveBeenCalledWith("apply_contact_import",expect.objectContaining({
    p_hash:await fingerprint(apply.body),p_reason:null,p_rows:[expect.objectContaining({email:"a@example.org",first_name:"Ana"})],
  }));
  expect(invalidate).toHaveBeenCalledWith("/app/contacts");
  const body = JSON.stringify({kind:"block",rows:[" A@example.org "]});
  expect(await importCheckpoint({...apply,body})).toEqual({progress});
  expect(rpc).toHaveBeenLastCalledWith("apply_contact_import",expect.objectContaining({
    p_hash:await fingerprint(body),p_rows:["a@example.org"],p_reason:"Opted out",
  }));
  expect(invalidate).toHaveBeenCalledWith("/app/suppression");
});

test("returns only safe errors and never invalidates on conflicts", async () => {
  rpc.mockResolvedValueOnce({error:{code:"PT409"}}).mockResolvedValueOnce({data:{...progress,secret:"unexpected"}});
  expect(await importCheckpoint(apply)).toEqual({error:"ci.changed"});
  expect(await importCheckpoint(open)).toEqual({error:"ci.interrupted"});
  expect(invalidate).not.toHaveBeenCalled();
});
