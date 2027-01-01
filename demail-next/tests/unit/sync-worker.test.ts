import { afterEach,beforeEach,expect,test,vi } from "vitest";
import { runSyncTick } from "@/lib/sync/run";
import { SyncError } from "@/lib/sync/types";
import { MailAuthError } from "@/lib/mail/credentials";
import { workflowDb } from "./workflow-db";

const api=vi.hoisted(()=>({syncImap:vi.fn(),syncGmail:vi.fn(),syncGraph:vi.fn(),recordPlacements:vi.fn(),ingest:vi.fn(),mailEnv:vi.fn()}));
vi.mock("@/lib/sync/imap",()=>api);
vi.mock("@/lib/sync/gmail",()=>api);
vi.mock("@/lib/sync/graph",()=>api);
vi.mock("@/lib/sync/ingest",()=>api);
vi.mock("@/lib/placement/record",()=>api);
vi.mock("@/lib/env",()=>api);
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
vi.mock("@/lib/mail/credentials",()=>({MailAuthError:class extends Error{}}));
const now=Date.parse("2026-03-01T10:00Z");
const at=(minutes:number)=>new Date(now+minutes*60000).toISOString();
const lease={mailbox_id:"box",organization_id:"org",cursor:"old",next_sync_at:at(5),hot:true,consecutive_errors:0};
const box={id:"box",status:"active",provider:"google"};
let db:ReturnType<typeof workflowDb>;
beforeEach(()=>{
  vi.resetAllMocks();
  vi.spyOn(Date,"now").mockReturnValue(now);
  vi.spyOn(console,"error").mockImplementation(()=>{});
  api.mailEnv.mockReturnValue({SYNC_BATCH_SIZE:10,SYNC_MESSAGES_PER_MAILBOX:20,IMAP_TICK_FETCH:false});
  db=workflowDb();
  db.rows["POST:claim_due_mailbox_syncs"]=[lease];
  db.rows["GET:mailboxes"]=[box];
  db.rows["POST:finish_mailbox_sync"]=true;
  for(const sync of [api.syncImap,api.syncGmail,api.syncGraph]) sync.mockResolvedValue({cursor:"new",messages:[]});
});
afterEach(()=>{vi.restoreAllMocks();});

test("records placements and commits the matching lease only after ingestion",async()=>{
  const messages=[1,2,3,4];
  api.syncGmail.mockResolvedValue({cursor:"new",messages});
  api.ingest.mockResolvedValueOnce("reply").mockResolvedValueOnce(null).mockResolvedValueOnce("bounce").mockResolvedValueOnce("other");
  expect(await runSyncTick({organizationId:"org"})).toEqual({claimed:1,synced:1,stored:3,replies:1,bounces:1,failed:0});
  expect(db.all("POST:claim_due_mailbox_syncs")[0].body).toEqual({batch:10,p_org:"org"});
  expect(api.recordPlacements).toHaveBeenCalledWith(db.client,box,messages);
  expect(db.all("POST:finish_mailbox_sync")[0].body).toEqual({p_org:"org",p_mailbox:"box",p_lease:at(5),p_next:at(1),p_cursor:"new"});
});

test("IMAP can be reserved for the poller and expired leases do not count as synced",async()=>{
  db.rows["GET:mailboxes"]=[{...box,provider:"smtp"}];
  await runSyncTick();
  expect(api.syncImap).not.toHaveBeenCalled();
  expect(db.all("PATCH:mailbox_sync_state")[0].body.next_sync_at).toBe(at(60));
  db.rows["POST:finish_mailbox_sync"]=false;
  expect(await runSyncTick({viaPoller:true})).toMatchObject({synced:0});
  expect(api.syncImap).toHaveBeenCalledOnce();
  db.rows["GET:mailboxes"]=[{...box,status:"disabled"}];
  await runSyncTick();
  expect(api.syncGmail).not.toHaveBeenCalled();
});

test("idle Graph mailboxes use a longer interval and failures back off without saving a cursor",async()=>{
  db.rows["GET:mailboxes"]=[{...box,provider:"microsoft"}];
  db.rows["POST:claim_due_mailbox_syncs"]=[{...lease,hot:false,consecutive_errors:10}];
  await runSyncTick();
  expect(db.calls.at(-1)?.body.p_next).toBe(at(10));
  api.syncGraph.mockRejectedValueOnce(new SyncError("Timed out")).mockRejectedValueOnce(Error("private"))
    .mockRejectedValueOnce("private").mockRejectedValueOnce(new MailAuthError());
  for(const reason of ["Timed out","Sync failed, retrying","Sync failed, retrying"]){
    expect((await runSyncTick()).failed).toBe(1);
    expect(db.calls.at(-1)?.body).toMatchObject({p_error:reason,p_next:at(60)});
    expect(db.calls.at(-1)?.body).not.toHaveProperty("p_cursor");
  }
  expect((await runSyncTick()).failed).toBe(1);
  expect(db.all("POST:finish_mailbox_sync")).toHaveLength(4);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("private");
});

test("failed checkpoints, empty claims and claim failures are distinct",async()=>{
  db.failures.add("POST:finish_mailbox_sync");
  expect(await runSyncTick()).toMatchObject({failed:1,synced:0});
  expect(db.calls.at(-1)?.body).toMatchObject({p_error:"Could not save mailbox sync progress",p_next:at(2)});
  db.rows["POST:claim_due_mailbox_syncs"]=null;
  expect((await runSyncTick()).claimed).toBe(0);
  db.failures.add("POST:claim_due_mailbox_syncs");
  await expect(runSyncTick()).rejects.toThrow("claim_due_mailbox_syncs");
});
