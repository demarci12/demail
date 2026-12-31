import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { asRole, createDb, createOrg, migrateDb } from "./harness";

test("variant removal preserves attributed messages and rejects unrelated campaigns and callers", async () => {
  const prior = "20261229203312";
  const db = await createDb(prior);
  try {
    const { orgId, ownerId } = await createOrg(db);
    const outsider = await createOrg(db);
    const campaign = randomUUID(), second = randomUUID(), step = randomUUID();
    const used = randomUUID(), unused = randomUUID(), contact = randomUUID();
    await db.query("insert into campaigns(id,organization_id,name) values ($1,$2,'A'),($3,$2,'B')", [campaign,orgId,second]);
    await db.query("insert into campaign_steps(id,organization_id,campaign_id,position,type,subject,body_plain) values ($1,$2,$3,0,'email','Hello','Test')", [step,orgId,campaign]);
    await db.query("insert into campaign_step_variants(id,organization_id,step_id,label,subject,body_plain) values ($1,$2,$3,'B','Hello','Test'),($4,$2,$3,'C','Hello','Test')", [used,orgId,step,unused]);
    await db.query("insert into contacts(id,organization_id,email) values ($1,$2,'test@example.org')", [contact,orgId]);
    await db.query("insert into messages(organization_id,campaign_id,step_id,contact_id,variant_id,idempotency_key) values ($1,$2,$3,$4,$5,'test')", [orgId,campaign,step,contact,used]);
    await migrateDb(db, prior);
    const remove = (variant: string, target = campaign, actor = ownerId) =>
      asRole(db, "authenticated", actor, () => db.query("select public.remove_campaign_variant($1,$2,$3) result", [orgId,target,variant]));
    await expect(remove(used, second)).rejects.toMatchObject({ code: "PT404" });
    await expect(remove(used, campaign, outsider.ownerId)).rejects.toMatchObject({ code: "PT404" });
    await expect(asRole(db, "authenticated", ownerId, () =>
      db.query("delete from campaign_step_variants where id=$1", [used]))).rejects.toMatchObject({ code: "PT409" });
    expect((await remove(used)).rows).toEqual([{ result: "archived" }]);
    expect((await remove(unused)).rows).toEqual([{ result: "deleted" }]);
    expect((await db.query("select id,active from campaign_step_variants")).rows).toEqual([{ id: used, active: false }]);
    expect((await db.query("select variant_id from messages")).rows).toEqual([{ variant_id: used }]);
    await expect(remove(unused)).rejects.toMatchObject({ code: "PT404" });
    await db.query("delete from campaigns where id=$1", [campaign]);
    expect((await db.query("select id from campaign_step_variants")).rows).toEqual([]);
  } finally { await db.close(); }
});
