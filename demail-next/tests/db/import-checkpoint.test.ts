import { expect, test } from "vitest";
import { asRole, createDb, createOrg } from "./harness";

type Progress = { id: string; label_id: string; created: number; next_batch: number };
test("contact import checkpoints keep opt-outs, links and writes atomic and recover lost responses", async () => {
  const db = await createDb();
  try {
    const {orgId,ownerId} = await createOrg(db);
    const other = await createOrg(db);
    const hashes = ["a","b","c"].map(s => s.repeat(64));
    const origin = JSON.stringify({source:"Test",permission:"review"});
    const start = (restart: string | null = null) => db.query<{job:Progress}>(
      "select public.open_contact_import($1,$2,$3,1,'VIP',$4,$5,$6) job",
      [orgId,ownerId,hashes,origin,hashes[0],restart]);
    const service = <T>(fn:()=>Promise<T>) => asRole(db,"service_role",null,fn);
    for (const role of ["anon","authenticated"] as const) {
      await expect(asRole(db,role,ownerId,() => start())).rejects.toMatchObject({code:"42501"});
    }
    const job = (await service(() => start())).rows[0].job;
    expect(job.next_batch).toBe(0);
    const step = (index:number, rows:unknown, org=orgId, actor=ownerId, hash=hashes[index], source:string|null=origin) =>
      service(async () => (await db.query<{job:Progress}>(
        "select public.apply_contact_import($1,$2,$3,$4,$5,$6,$7,$8) job",
        [org,actor,job.id,index,hash,JSON.stringify(rows),source,index === 0 ? 'import' : null])).rows[0].job);
    const email = "left@example.org";
    const batch = [{email},{email:"a@example.org",first_name:"Ana"}];
    await db.query("insert into contacts(organization_id,email) values ($1,$2)",[orgId,email]);
    await db.query("insert into suppressed_recipients(organization_id,email,expires_at) values ($1,$2,now()-interval '1 day')",[orgId,email]);
    await db.query("update contacts set subscribed=true where organization_id=$1",[orgId]);
    await expect(step(1,batch)).rejects.toMatchObject({code:"PT409"});
    await expect(step(0,[email],other.orgId)).rejects.toMatchObject({code:"42501"});
    await expect(step(0,[email],orgId,other.ownerId)).rejects.toMatchObject({code:"42501"});
    await expect(step(0,[email],orgId,ownerId,hashes[1])).rejects.toMatchObject({code:"PT409"});
    await expect(step(0,[email],orgId,ownerId,hashes[0],null)).rejects.toMatchObject({code:"PT409"});
    await expect(service(() => db.query("select public.apply_contact_import($1,$2,$3,0,$4,$5,$6,null)",
      [orgId,ownerId,job.id,hashes[0],JSON.stringify(batch),origin]))).rejects.toMatchObject({code:"PT400"});
    expect(await step(0,[email])).toMatchObject({blocked:1,next_batch:1});
    expect((await db.query("select expires_at from suppressed_recipients where organization_id=$1",[orgId])).rows).toEqual([{expires_at:null}]);
    // Simulate a crash after the contact and label insert but before checkpoint settlement.
    await db.exec("create function fail_checkpoint() returns trigger language plpgsql as $$begin raise exception 'interrupted'; end$$; create trigger fail_job before update on contact_import_checkpoints for each row execute function fail_checkpoint()");
    await expect(step(1,batch)).rejects.toThrow("interrupted");
    expect((await db.query("select * from contact_labels")).rows).toHaveLength(0);
    expect((await db.query("select email,subscribed from contacts")).rows).toEqual([{email,subscribed:false}]);
    await db.exec("drop trigger fail_job on contact_import_checkpoints");
    const first = await step(1,batch);
    expect(first).toMatchObject({created:1,skipped:1,updated:0,tagged:1,next_batch:2});
    await db.query("update contacts set first_name='Edited' where email='a@example.org'");
    expect((await service(() => start())).rows[0].job).toEqual(first);
    expect(await step(1,batch)).toEqual(first);
    expect((await db.query("select first_name,subscribed from contacts where email='a@example.org'")).rows).toEqual([{first_name:"Edited",subscribed:false}]);
    await expect(service(() => start(job.id))).rejects.toMatchObject({code:"PT409"});
    await db.query("update labels set name='Staff' where id=$1",[job.label_id]);
    await expect(step(2,[{email:"b@example.org"}])).rejects.toMatchObject({code:"PT409"});
    expect((await service(() => start())).rows[0].job).toMatchObject({stale:true});
    await db.query("delete from labels where id=$1",[job.label_id]);
    await expect(step(2,[{email:"b@example.org"}])).rejects.toMatchObject({code:"PT409"});
    expect((await service(() => start())).rows[0].job).toMatchObject({stale:true,next_batch:2});
    await db.query("insert into labels(id,organization_id,name) values ($1,$2,'VIP')",[job.label_id,orgId]);
    const last = await step(2,[{email:"b@example.org"}]);
    expect(last).toMatchObject({created:2,next_batch:3});
    expect((await service(() => start())).rows[0].job).toEqual(last);
    const restarted = (await service(() => start(job.id))).rows[0].job;
    expect(restarted.id).not.toBe(job.id);
    await db.query("delete from labels where id=$1",[restarted.label_id]);
    const replacement = (await service(() => start(restarted.id))).rows[0].job;
    expect(replacement.label_id).not.toBe(restarted.label_id);
    expect(replacement.next_batch).toBe(0);
    await expect(service(() => start(restarted.id))).rejects.toMatchObject({code:"PT409"});
    await expect(step(2,batch)).rejects.toMatchObject({code:"PT409"});
  } finally { await db.close(); }
});

test("agency imports recheck the client relationship and role for every batch", async () => {
  const db = await createDb();
  try {
    const { orgId } = await createOrg(db);
    const { ownerId: actor } = await createOrg(db);
    await db.query("insert into organization_members(organization_id,user_id,role) values ($1,$2,'member')", [orgId, actor]);
    await db.query("update organizations set is_agency=true where id=$1", [orgId]);
    const client = (await db.query<{ id: string }>(
      "insert into organizations(name,agency_id) values ('Client',$1) returning id", [orgId])).rows[0].id;
    const hash = "a".repeat(64);
    const start = () => asRole(db, "service_role", null, () => db.query<{ job: Progress }>(
      "select public.open_contact_import($1,$2,$3,0,null,null,$4,null) job", [client, actor, [hash], hash]));
    const job = (await start()).rows[0].job;
    const apply = () => asRole(db, "service_role", null, () => db.query<{ job: Progress }>(
      "select public.apply_contact_import($1,$2,$3,0,$4,$5,null,null) job",
      [client, actor, job.id, hash, JSON.stringify([{ email: "agency@example.org" }])]));
    await db.query("update organization_members set role='viewer' where organization_id=$1 and user_id=$2", [orgId, actor]);
    await expect(start()).rejects.toMatchObject({ code: "42501" });
    await expect(apply()).rejects.toMatchObject({ code: "42501" });
    await db.query("update organization_members set role='member' where organization_id=$1 and user_id=$2", [orgId, actor]);
    expect((await apply()).rows[0].job).toMatchObject({ next_batch: 1, created: 1 });
    await db.query("update organizations set agency_id=null where id=$1", [client]);
    await expect(apply()).rejects.toMatchObject({ code: "42501" });
  } finally { await db.close(); }
});
