import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { asRole, createDb, createOrg, createUser } from "./harness";

test("filtered labels recheck exact membership, permissions, exclusions and the full result cap", async () => {
  const db = await createDb();
  try {
    const { ownerId, orgId } = await createOrg(db);
    const other = await createOrg(db);
    const label = randomUUID(), a = randomUUID(), b = randomUUID(), segment = randomUUID();
    await db.query("insert into labels(id,organization_id,name) values ($1,$2,'North')",[label,orgId]);
    await db.query("insert into contacts(id,organization_id,email,company) values ($1,$3,'a@example.org','Team'),($2,$3,'b@example.org','Team'),(gen_random_uuid(),$4,'c@example.org','Team')",[a,b,orgId,other.orgId]);
    const args = [orgId,label,true,null,null,"Team",[],null];
    const query = (changes: Record<number,unknown> = {}) => db.query<{ result: {preview_id:string} }>(
      "select public.filtered_contact_label($1,$2,$3,$4,$5,$6,$7,$8) result", Object.assign([...args], changes));
    const call = (changes = {}) => asRole(db,"authenticated",ownerId,async () => (await query(changes)).rows[0].result);
    for (const role of ["anon","authenticated"] as const) {
      await expect(asRole(db,role,other.ownerId,() => query())).rejects.toMatchObject({code:"42501"});
    }
    await expect(call({1:randomUUID()})).rejects.toMatchObject({code:"PT404"});
    await expect(call({5:" "})).rejects.toMatchObject({code:"PT400"});
    await expect(call({6:[randomUUID()]})).rejects.toMatchObject({code:"PT409"});
    const preview = await call({6:[b]});
    expect(preview).toMatchObject({matched:2,selected:1,would_change:1,changed:0});
    await expect(call({6:[a],7:preview.preview_id})).rejects.toMatchObject({code:"PT409"});
    expect((await db.query("select * from contact_labels")).rows).toHaveLength(0);
    expect(await call({6:[b],7:preview.preview_id})).toMatchObject({changed:1});
    await expect(call({6:[b],7:preview.preview_id})).rejects.toMatchObject({code:"PT409"});
    expect((await db.query("select contact_id from contact_labels")).rows).toEqual([{contact_id:a}]);
    const remove = await call({2:false});
    expect(await call({2:false,7:remove.preview_id})).toMatchObject({changed:1});
    const rules = JSON.stringify({match:"all",conditions:[{field:"company",op:"equals",value:"Team"}]});
    await db.query("insert into segments(id,organization_id,name,rules) values ($1,$2,'Test',$3)",[segment,orgId,rules]);
    expect(await call({4:segment,5:null,3:rules})).toMatchObject({matched:2});
    const member = await createUser(db);
    await db.query("insert into organization_members(organization_id,user_id,role) values ($1,$2,'member')",[orgId,member]);
    const memberPreview = await asRole(db, "authenticated", member, () => query({4:segment,5:null}));
    expect(memberPreview.rows[0].result).toMatchObject({selected:2});
    const servicePreview = await asRole(db, "service_role", null, () => query({4:segment,5:null}));
    expect(servicePreview.rows).toEqual(memberPreview.rows);
    await db.query("update workspace_security set require_two_factor=true where organization_id=$1",[orgId]);
    await db.query("insert into workspace_security(organization_id,require_two_factor) values ($1,true) on conflict do nothing",[orgId]);
    await expect(asRole(db,"authenticated",member,() => query())).rejects.toMatchObject({ code:"42501" });
    await db.query("update workspace_security set require_two_factor=false where organization_id=$1",[orgId]);
    await db.query("update organization_members set role='viewer' where organization_id=$1 and user_id=$2",[orgId,member]);
    await expect(asRole(db,"authenticated",member,() => query())).rejects.toMatchObject({ code:"42501" });
    for (const [field,op,value] of [["company","contains"," "],["company","is","Team"],["subscribed","is","maybe"]]) {
      await expect(call({3:JSON.stringify({match:"all",conditions:[{field,op,value}]})})).rejects.toMatchObject({code:"PT400"});
    }
    const stale = JSON.stringify({match:"all",conditions:[{field:"label",op:"not_has",value:randomUUID()}]});
    await expect(call({3:stale})).rejects.toMatchObject({code:"PT409"});
    await db.query("insert into contacts(organization_id,email,company) select $1,i||'@example.org','Team' from generate_series(1,999) i",[orgId]);
    await expect(call({6:[a,b]})).rejects.toMatchObject({code:"PT413"});
    await db.query("delete from contacts where id=$1",[a]);
    const all = await call();
    expect(all).toMatchObject({matched:1000,selected:1000,would_change:1000,changed:0});
    const applyAll = await asRole(db,"service_role",null,() => query({7:all.preview_id}));
    expect(applyAll.rows[0].result).toMatchObject({changed:1000});
    expect(await call()).toMatchObject({would_change:0});
    expect((await db.query("select count(*)::int as n from contact_labels where organization_id=$1",[orgId])).rows).toEqual([{n:1000}]);
    expect((await db.query("select count(*)::int as n from contact_labels where organization_id=$1",[other.orgId])).rows).toEqual([{n:0}]);
  } finally { await db.close(); }
});
