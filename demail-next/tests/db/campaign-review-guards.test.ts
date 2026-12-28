import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { asRole, createDb, createOrg, migrateDb } from "./harness";

test("upgrade protects reviewed assignments and activation without interrupting pause or editing", async () => {
  const prior = "20260101009900";
  const db = await createDb(prior);
  try {
    const { orgId, ownerId } = await createOrg(db);
    const other = await createOrg(db);
    const id = randomUUID(), a = randomUUID(), b = randomUUID(), foreign = randomUUID();
    await db.query("insert into public.campaigns(id,organization_id,name) values ($1,$2,'Pilot')", [id, orgId]);
    await db.query("insert into public.campaign_steps(organization_id,campaign_id,position,type,subject,body_plain) values ($1,$2,0,'email','Hello','Test')", [orgId, id]);
    for (const [box, tenant] of [[a,orgId], [b,orgId], [foreign,other.orgId]]) {
      await db.query("insert into public.mailboxes(id,organization_id,email,from_name,provider,status) values ($1,$2,$3,'Pilot','google','active')", [box, tenant, box+"@example.test"]);
    }
    await db.query("select public.replace_campaign_senders($1,$2,$3,true)", [orgId, id, [a]]);
    await db.exec("update public.campaign_dispatch_control set held=true");
    await migrateDb(db, prior);
    const save = (before: string[] | null, after: string[], user = ownerId) =>
      asRole(db, "authenticated", user, () => db.query("select public.save_reviewed_senders($1,$2,$3,$4) n", [orgId,id,before,after]));
    const activate = () => asRole(db, "authenticated", ownerId, () =>
      db.query("update public.campaigns set status='active' where id=$1 returning status", [id]));
    await expect(save([a], [b], other.ownerId)).rejects.toMatchObject({ code: "PT404" });
    await expect(save([a], [foreign])).rejects.toMatchObject({ code: "PT404" });
    expect((await save([a], [b])).rows).toEqual([{ n: 1 }]);
    await expect(save([a], [])).rejects.toMatchObject({ code: "PT409" });
    await expect(save(null, [])).rejects.toMatchObject({ code: "PT409" });
    expect((await db.query("select mailbox_id from public.campaign_mailboxes where campaign_id=$1", [id])).rows).toEqual([{ mailbox_id: b }]);
    await expect(activate()).rejects.toMatchObject({ code: "PT409" });
    await expect(asRole(db, "authenticated", other.ownerId, () => db.query(
      "insert into public.campaigns(organization_id,name,status) values ($1,'Test','active')", [orgId],
    ))).rejects.toMatchObject({ code: "42501" });
    await expect(asRole(db, "anon", null, () => db.query(
      "select public.save_reviewed_senders($1,$2,$3,$4)", [orgId,id,[b],[]],
    ))).rejects.toMatchObject({ code: "42501" });
    await expect(db.query("insert into public.campaigns(organization_id,name,status) values ($1,'Test','active')", [orgId])).rejects.toMatchObject({ code: "PT409" });
    await db.exec("update public.campaign_dispatch_control set held=false");
    expect((await activate()).rows).toEqual([{ status: "active" }]);
    await expect(save([b], [a])).rejects.toMatchObject({ code: "PT409" });
    await db.exec("update public.campaign_dispatch_control set held=true");
    await db.query("update public.campaigns set status='paused' where id=$1", [id]);
    expect((await save([b], [])).rows).toEqual([{ n: 0 }]);
    await db.exec("delete from public.campaign_dispatch_control");
    await expect(db.query("insert into public.campaigns(organization_id,name,status) values ($1,'Test','active')", [orgId])).rejects.toMatchObject({ code: "PT409" });
  } finally {
    await db.close();
  }
});
