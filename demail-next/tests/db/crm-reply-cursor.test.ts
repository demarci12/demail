import {expect, test} from "vitest";
import {asRole,createDb,createOrg} from "./harness";

test("CRM checkpoints page through identical timestamps without leaking or replaying replies",async()=>{
  const db = await createDb();
  try {
    const {orgId,ownerId} = await createOrg(db);
    const other = await createOrg(db);
    const stamp = "2026-01-02T00:00:00.123456Z";
    const populate = async (org:string) => {
      const {rows:[box]} = await db.query<{id:string}>(
        "insert into mailboxes(organization_id,email,provider) values ($1,'sender@example.org','google') returning id",[org]);
      const {rows:[thread]} = await db.query<{id:string}>(
        "insert into threads(organization_id,mailbox_id,provider_thread_id,last_message_at) values ($1,$2,'x',now()) returning id",[org,box.id]);
      await db.query(`insert into thread_messages(organization_id,thread_id,direction,kind,provider_message_id,sent_at,created_at)
        select $1,$2,'in',case when n=31 then 'auto_reply' else 'reply' end,n::text,now(),$3 from generate_series(1,31) n`,[org,thread.id,stamp]);
      await db.query("insert into crm_connections(organization_id,provider,push_cursor) values ($1,'hubspot','2026-01-01')",[org]);
    };
    await populate(orgId);
    await populate(other.orgId);
    const service = <T>(fn:()=>Promise<T>) => asRole(db,"service_role",null,fn);
    const {rows:[claim]} = await service(()=>db.query<{lease:string}>(
      "select lease_until::text lease from claim_due_crm_syncs(5,$1)",[orgId]));
    const read = (org=orgId,lease=claim.lease) => db.query<{id:string}>("select id from crm_reply_page($1,$2)",[org,lease]);
    for (const role of ["anon","authenticated"] as const) {
      await expect(asRole(db,role,ownerId,()=>read())).rejects.toMatchObject({code:"42501"});
    }
    expect((await service(()=>read(other.orgId))).rows).toEqual([]);
    expect((await service(()=>read(orgId,stamp))).rows).toEqual([]);
    const credential = (await db.query<{revision:string}>(
      "insert into crm_credentials(organization_id,provider,ciphertext,key_hint) values ($1,'hubspot','fixture','hint') returning updated_at::text revision",[orgId])).rows[0];
    const allowed = async (revision=credential.revision) => (await db.query<{ok:boolean}>(
      "select crm_sync_allowed($1,$2,null,$3,true) ok",[orgId,claim.lease,revision])).rows[0].ok;
    expect(await service(()=>allowed())).toBe(true);
    expect(await service(()=>allowed(stamp))).toBe(false);
    const input = {email:"Jane@example.org",first_name:"Jane",external_id:"hs1",opted_out:false};
    const apply = async (rows:unknown,revision=credential.revision) => (await db.query<{n:number}>(
      "select crm_apply_contacts($1,$2,null,$3,$4) n",[orgId,claim.lease,revision,JSON.stringify(rows)])).rows[0].n;
    await expect(asRole(db,"authenticated",ownerId,()=>apply([input]))).rejects.toMatchObject({code:"42501"});
    await expect(service(()=>apply([input],stamp))).rejects.toMatchObject({code:"PT409"});
    await expect(service(()=>apply(Array(101).fill(input)))).rejects.toMatchObject({code:"PT400"});
    await db.query("with target as (insert into labels(organization_id,name) values($1,'CRM') returning id) update crm_connections set label_id=(select id from target) where organization_id=$1",[orgId]);
    await expect(service(()=>apply([{...input,external_id:""}]))).rejects.toMatchObject({code:"23514"});
    expect((await db.query("select id from contacts where organization_id=$1",[orgId])).rows).toEqual([]);
    expect(await service(()=>apply([input]))).toBe(1);
    expect(await service(()=>apply([{...input,email:"jane@example.org",first_name:"Later",company:"Team",opted_out:true}]))).toBe(0);
    expect(await service(()=>apply([input]))).toBe(0);
    expect((await db.query("select first_name,company,subscribed from contacts where organization_id=$1",[orgId])).rows)
      .toEqual([{first_name:"Jane",company:"Team",subscribed:false}]);
    expect((await db.query("select contact_id from contact_labels where organization_id=$1",[orgId])).rows).toHaveLength(1);
    expect((await db.query("select external_id from crm_contact_links where organization_id=$1",[orgId])).rows).toEqual([{external_id:"hs1"}]);
    const first = (await service(()=>read())).rows;
    expect(first).toHaveLength(25);
    const settle = async (id:string,refused=false) => (await db.query<{ok:boolean}>(
      "select crm_settle_reply($1,$2,$3,$4) ok",[orgId,claim.lease,id,refused])).rows[0].ok;
    await expect(asRole(db,"authenticated",ownerId,()=>settle(first[0].id))).rejects.toMatchObject({code:"42501"});
    await expect(asRole(db,"authenticated",ownerId,()=>allowed())).rejects.toMatchObject({code:"42501"});
    expect(await service(()=>settle(first[1].id))).toBe(false);
    await db.exec("create function fail_cursor() returns trigger language plpgsql as $$begin raise exception 'crash'; end$$; create trigger fail_save before update on crm_connections for each row execute function fail_cursor()");
    await expect(service(()=>settle(first[0].id,true))).rejects.toThrow("crash");
    expect((await db.query("select message_id from crm_push_skips")).rows).toEqual([]);
    await db.exec("drop trigger fail_save on crm_connections");
    for (const [i,row] of first.entries()) expect(await service(()=>settle(row.id,i===0))).toBe(true);
    expect(await service(()=>settle(first[0].id,true))).toBe(false);
    expect((await db.query("select message_id from crm_push_skips")).rows).toEqual([{message_id:first[0].id}]);
    await db.query("delete from thread_messages where id=$1",[first[24].id]);
    const second = (await service(()=>read())).rows;
    expect(second).toHaveLength(5);
    const ids = [...first,...second].map(r=>r.id);
    expect(ids).toEqual([...new Set(ids)].sort());
    await db.query("update crm_connections set push_cursor_id=null where organization_id=$1",[orgId]);
    expect((await service(()=>read())).rows).toEqual([]);
    await db.query("update crm_connections set push_cursor='2026-01-01',push_replies=false where organization_id=$1",[orgId]);
    expect((await service(()=>read())).rows).toEqual([]);
    expect(await service(()=>allowed())).toBe(false);
  } finally { await db.close(); }
});

test("HubSpot changes serialize credentials, account-specific links and checkpoints",async()=>{
  const db = await createDb();
  try {
    const {orgId,ownerId} = await createOrg(db);
    const other = await createOrg(db);
    const service = <T>(fn:()=>Promise<T>) => asRole(db,"service_role",null,fn);
    const configure = (portal:string|null,actor=ownerId,hint="hint",disconnect=false) =>
      db.query("select crm_configure_hubspot($1,$2,$3,$4,$5,$6)",[orgId,actor,disconnect,portal,"sealed-"+portal,hint]);
    await expect(asRole(db,"authenticated",ownerId,()=>configure("one"))).rejects.toMatchObject({code:"42501"});
    await expect(service(()=>configure("one",other.ownerId))).rejects.toMatchObject({code:"42501"});
    await service(()=>configure("one"));
    const {rows:[contact]}=await db.query<{id:string}>(
      "insert into contacts(organization_id,email) values ($1,'hello@example.org') returning id",[orgId]);
    const claim=async()=> (await service(()=>db.query<{lease:string}>(
      "select lease_until::text lease from claim_due_crm_syncs(1,$1)",[orgId]))).rows[0].lease;
    const lease=await claim();
    const {rows:[foreign]}=await db.query<{id:string}>(
      "insert into contacts(organization_id,email) values ($1,'other@example.org') returning id",[other.orgId]);
    await db.query("insert into crm_contact_links(organization_id,provider,contact_id,external_id) values ($1,'hubspot',$2,'original')",[other.orgId,foreign.id]);
    expect((await service(()=>db.query("select crm_update_link($1,$2,$3,'changed',false) ok",[orgId,lease,foreign.id]))).rows).toEqual([{ok:false}]);
    expect((await db.query("select external_id from crm_contact_links where contact_id=$1",[foreign.id])).rows).toEqual([{external_id:"original"}]);
    const update=async (current:string,remove=false)=>service(async()=>(await db.query<{ok:boolean}>(
      "select crm_update_link($1,$2,$3,'external',$4) ok",[orgId,current,contact.id,remove])).rows[0].ok);
    expect(await update(lease)).toBe(true);
    expect(await update(lease,true)).toBe(true);
    expect(await update(lease)).toBe(true);
    await expect(service(()=>configure("two"))).rejects.toMatchObject({code:"PT409"});
    await db.query("update crm_connections set lease_until=null,pull_cursor=123,push_cursor='2026-01-01',push_cursor_id=$2 where organization_id=$1",[orgId,contact.id]);
    const read=async()=> (await db.query(`select portal_id,pull_cursor::int,push_cursor_id,ciphertext,
      (select count(*)::int from crm_contact_links where organization_id=$1) links
      from crm_connections join crm_credentials using(organization_id,provider) where organization_id=$1`,[orgId])).rows;
    const original=await read();
    await expect(service(()=>configure(null))).rejects.toMatchObject({code:"PT422"});
    await expect(service(()=>configure("two",ownerId,""))).rejects.toMatchObject({code:"23514"});
    expect(await read()).toEqual(original);
    await service(()=>configure("one"));
    expect(await read()).toEqual(original);
    await service(()=>configure("two"));
    expect(await read()).toEqual([{portal_id:"two",pull_cursor:null,push_cursor_id:null,ciphertext:"sealed-two",links:0}]);
    expect(await update(lease)).toBe(false);
    const fresh=await claim();
    expect(await update(fresh)).toBe(true);
    await service(()=>configure(null,ownerId,"",true));
    expect(await update(fresh)).toBe(false);
    expect(await read()).toEqual([]);
    expect((await db.query("select * from crm_contact_links where organization_id=$1",[orgId])).rows).toEqual([]);
    expect((await db.query("select id from contacts where organization_id=$1",[orgId])).rows).toEqual([contact]);
    await db.query("update organizations set is_agency=true where id=$1",[orgId]);
    const client=(await db.query<{id:string}>("insert into organizations(name,agency_id) values ('Client',$1) returning id",[orgId])).rows[0];
    await service(()=>db.query("select crm_configure_hubspot($1,$2,false,'client','sealed','hint')",[client.id,ownerId]));
    expect((await db.query("select portal_id from crm_connections where organization_id=$1",[client.id])).rows).toEqual([{portal_id:"client"}]);
  } finally { await db.close(); }
});
