import { beforeEach, expect, test, vi } from "vitest";
import { verifyContacts, verifyPendingContacts } from "@/app/app/contacts/actions";
import { VerificationWriteError, verifyTargets } from "@/lib/verify/run";

const { context, refresh } = vi.hoisted(() => ({context:vi.fn(),refresh:vi.fn()}));
vi.mock("@/lib/org",()=>({getOrgContext:context}));
vi.mock("next/cache",()=>({revalidatePath:refresh}));
vi.mock("@/lib/i18n/server",()=>({getT:vi.fn()}));
vi.mock("@/lib/audit",()=>({recordAudit:vi.fn()}));
vi.mock("@/lib/suppress",()=>({blockAddresses:vi.fn(),findBlock:vi.fn()}));
vi.mock("@/lib/verify/run",async original=>({
  ...await original<typeof import("@/lib/verify/run")>(),verifyTargets:vi.fn(),
}));

const id = crypto.randomUUID();
const org = {id:crypto.randomUUID()};
const target = {id,email:"a@example.org",organization_id:org.id};
const query = {
  select:vi.fn().mockReturnThis(), eq:vi.fn().mockReturnThis(), order:vi.fn().mockReturnThis(),
  is:vi.fn().mockReturnThis(), limit:vi.fn(), in:vi.fn(),
};
const supabase = {from:vi.fn(()=>query)};
beforeEach(()=>{
  vi.clearAllMocks();
  context.mockResolvedValue({supabase,org,canWrite:true});
  query.limit.mockResolvedValue({data:[target]});
  query.in.mockResolvedValue({data:[target]});
  vi.mocked(verifyTargets).mockResolvedValue({checked:1,invalid:0});
});

test("refuses view-only and stale workspace requests before reading the queue",async()=>{
  context.mockResolvedValueOnce({supabase,org,canWrite:false});
  expect((await verifyContacts([id])).error).toBeTruthy();
  expect((await verifyContacts(["bad"])).error).toBeTruthy();
  expect((await verifyPendingContacts(id)).error).toBeTruthy();
  expect(supabase.from).not.toHaveBeenCalled();
});

test("reads only current targets, returns remaining count and refreshes the list",async()=>{
  expect(await verifyContacts([id])).toEqual({checked:1,invalid:0});
  expect(query.in).toHaveBeenCalledWith("id",[id]);
  query.is.mockReturnValueOnce(query).mockResolvedValueOnce({count:5});
  expect(await verifyPendingContacts(org.id)).toEqual({checked:1,invalid:0,remaining:5});
  expect(query.limit).toHaveBeenCalledWith(8);
  expect(query.eq).toHaveBeenCalledWith("organization_id",org.id);
  expect(verifyTargets).toHaveBeenCalledWith([target]);
  expect(refresh).toHaveBeenCalledWith("/app/contacts");
});

test("read failures do not appear as empty queues and partial results survive failures",async()=>{
  query.in.mockResolvedValueOnce({error:{}});
  query.limit.mockResolvedValueOnce({data:null});
  expect((await verifyContacts([id])).error).toBeTruthy();
  expect((await verifyPendingContacts()).error).toBeTruthy();
  expect(verifyTargets).not.toHaveBeenCalled();
  vi.mocked(verifyTargets).mockRejectedValueOnce(new VerificationWriteError({checked:1,invalid:1}));
  expect(await verifyContacts([id])).toMatchObject({checked:1,invalid:1,error:expect.any(String)});
  query.is.mockReturnValueOnce(query).mockResolvedValueOnce({count:null,error:{}});
  expect(await verifyPendingContacts()).toMatchObject({checked:1,invalid:0,error:expect.any(String)});
});
