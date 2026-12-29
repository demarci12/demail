import { expect,test } from "vitest";
import { asRole, createDb, createOrg } from "./harness";

test("a stale warmup lease cannot take the delivery hold and an unsettled hold never becomes due",async()=>{
  const db = await createDb();
  try {
    const {orgId} = await createOrg(db);
    const other = await createOrg(db);
    const box = (await db.query<{id:string}>(
      "insert into mailboxes(organization_id,email,provider) values ($1,'sender@example.org','google') returning id",[orgId])).rows[0];
    const job = (await db.query<{id:string}>(
      "insert into warmup_jobs(organization_id,mailbox_id,kind,run_at) values ($1,$2,'start',now()-interval '1 minute') returning id",
      [orgId,box.id])).rows[0];
    const service = <T>(fn:()=>Promise<T>) => asRole(db,"service_role",null,fn);
    const claim = () => service(async()=>(await db.query<{lease:string}>(
      "select run_at::text lease from public.claim_due_warmup_jobs(1)")).rows);
    const hold = (lease:string, org=orgId) => service(async()=>(await db.query(
      "update warmup_jobs set status='failed',error='unconfirmed' where id=$1 and organization_id=$2 and run_at=$3 and status='pending' returning id",
      [job.id,org,lease])).rows);
    const first = (await claim())[0];
    expect(await claim()).toEqual([]);
    const expire = () => db.query("update warmup_jobs set run_at=now()-interval '1 minute' where id=$1",[job.id]);
    await expire();
    await claim();
    // Force a distinct lease even when the embedded clock has millisecond resolution.
    const second = (await db.query<{lease:string}>(
      "update warmup_jobs set run_at=run_at+interval '1 second' where id=$1 returning run_at::text lease",[job.id])).rows[0];
    expect(await hold(first.lease)).toEqual([]);
    expect(await hold(second.lease,other.orgId)).toEqual([]);
    expect(await hold(second.lease)).toEqual([job]);
    expect(await hold(second.lease)).toEqual([]);
    await expire();
    expect(await claim()).toEqual([]);
  } finally { await db.close(); }
});
