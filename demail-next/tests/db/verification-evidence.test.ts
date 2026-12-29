import { expect, test } from "vitest";
import { asRole, createDb, createOrg } from "./harness";

test("address changes clear verification, preserve case-only evidence and fence late results by workspace and address", async () => {
  const db = await createDb();
  try {
    const {orgId,ownerId} = await createOrg(db);
    const other = await createOrg(db);
    const origin = {source:"Event",permission:"review"};
    const email = "person@example.org";
    const service = <T>(fn:()=>Promise<T>) => asRole(db,"service_role",null,fn);
    const batch = (source:string) => service(() => db.query(
      "select * from public.import_contact_batch_with_origin($1,$2,$3)",
      [orgId, JSON.stringify([{email}]),JSON.stringify({...origin,source})]));
    await batch(origin.source);
    const read = async () => (await db.query<{id:string;verified_at:Date|null}>(
      "select id,consensus_status,consensus_votes,consensus_catch_all,consensus_at,verify_status,verify_flags,verify_reason,verify_suggestion,verified_at,import_origin,subscribed from contacts where organization_id=$1",[orgId])).rows[0];
    const {id} = await read();
    const write = async (org=orgId, address=email, status="risky") => (await db.query<{n:number}>(
      "select public.set_contact_verification($1,$2) n",[org,JSON.stringify([{id,email:address,status,reason:"typo",suggestion:"new@example.org",flags:["role"]}])])).rows[0].n;
    await expect(asRole(db,"authenticated",ownerId,()=>write())).rejects.toMatchObject({code:"42501"});
    expect(await service(()=>write(other.orgId))).toBe(0);
    expect(await service(()=>write(orgId,email,"unsupported"))).toBe(0);
    expect(await service(()=>write())).toBe(1);
    const consensus = () => service(async () => (await db.query<{n:number}>(
      "select public.set_contact_consensus($1,$2) n",[orgId,JSON.stringify([{id,email,status:"valid",votes:2,catch_all:true}])])).rows[0].n);
    expect(await consensus()).toBe(1);
    const saved = await read();
    expect(saved).toMatchObject({verify_status:"risky",verify_flags:["role","catch_all"],consensus_status:"valid",consensus_votes:2,consensus_catch_all:true,import_origin:origin});
    expect(saved.verified_at).not.toBeNull();
    await batch("Later file");
    await db.query("update contacts set email=upper(email) where id=$1",[id]);
    expect(await read()).toEqual(saved);
    await db.query("update contacts set email='different@example.org' where id=$1",[id]);
    expect(await service(()=>write())).toBe(0);
    expect(await consensus()).toBe(0);
    expect(await read()).toMatchObject({consensus_status:null,consensus_votes:null,consensus_catch_all:false,consensus_at:null,verify_status:null,verify_reason:null,verify_suggestion:null,verify_flags:[],verified_at:null,import_origin:null,subscribed:false});
    expect((await service(()=>db.query("select id from public.contacts_to_verify(10)"))).rows).toContainEqual({id});
  } finally { await db.close(); }
});
