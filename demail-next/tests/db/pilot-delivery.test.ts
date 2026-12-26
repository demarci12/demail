import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { assessDelivery, deliveryQuery } from "../../scripts/delivery-evidence.mjs";
import { asRole, createDb, createOrg, type Db } from "./harness";

let db: Db;
const run = {
  project: "a".repeat(20), workspace: "", campaign: randomUUID(),
  reply: randomUUID(), unsubscribe: randomUUID(), bounce: randomUUID(),
};
const mailbox = randomUUID();
const initial = randomUUID();
const followUp = randomUUID();

async function recordSend(contact: string) {
  await db.query(`insert into public.messages
    (organization_id,campaign_id,contact_id,mailbox_id,step_id,status,idempotency_key,sent_at)
    values ($1,$2,$3,$4,$5,'sent',$6,now()-interval '1 minute')`,
  [run.workspace, run.campaign, contact, mailbox, initial, randomUUID()]);
}

async function evidence() {
  const result = await db.query(deliveryQuery(run));
  expect(result.rows).toHaveLength(1);
  return assessDelivery(result.rows[0]);
}

beforeAll(async () => {
  db = await createDb();
  const { orgId } = await createOrg(db);
  run.workspace = orgId;
  await db.query(`insert into public.campaigns(id,organization_id,name,status,stop_on_reply)
    values ($1,$2,'Control','active',true)`, [run.campaign, orgId]);
  await db.query(`insert into public.campaign_steps(id,organization_id,campaign_id,position,type,subject,body_plain)
    values ($1,$3,$4,0,'email','First','One'),($2,$3,$4,1,'email','Last','Two')`, [initial, followUp, orgId, run.campaign]);
  await db.query(`insert into public.mailboxes(id,organization_id,email,from_name,provider,status)
    values ($1,$2,'owner@example.test','Test','google','active')`, [mailbox, orgId]);
  for (const kind of ["reply", "unsubscribe", "bounce"] as const) {
    const id = run[kind];
    await db.query("insert into public.contacts(id,organization_id,email) values ($1,$2,$3)", [id, orgId, kind + "@example.test"]);
    await db.query(`insert into public.campaign_contacts(organization_id,campaign_id,contact_id,next_send_at)
      values ($1,$2,$3,now()+interval '1 day')`, [orgId, run.campaign, id]);
    await recordSend(id);
    await db.query(`insert into public.threads(id,organization_id,campaign_id,mailbox_id,contact_id,provider_thread_id,last_message_at)
      values ($1,$2,$3,$4,$1,$5,now())`, [id, orgId, run.campaign, mailbox, kind]);
  }
  expect((await evidence()).issues).toEqual(["reply_unverified","unsubscribe_unverified","bounce_unverified"]);
  await asRole(db, "service_role", null, async () => {
    await db.query(`insert into public.thread_messages(organization_id,thread_id,direction,kind,provider_message_id,sent_at)
      values ($1,$2,'in','reply','fixture-reply',now())`, [orgId, run.reply]);
    await db.query("select public.apply_contact_unsubscribe($1,$2)", [orgId, run.unsubscribe]);
    const bounce = () => db.query(`select public.commit_inbound_bounce($1,$2,$3,'fixture','bounce@example.test') as applied`,
      [orgId, run.bounce, JSON.stringify({ provider_message_id: "fixture-bounce", sent_at: new Date().toISOString(),
        from_email: "report@example.test", to_emails: ["owner@example.test"], subject: "Delivery report", body_text: "Fixture" })]);
    expect((await bounce()).rows).toEqual([{ applied: true }]);
    expect((await bounce()).rows).toEqual([{ applied: false }]);
  });
});
afterAll(async () => { await db?.close(); });

test("requires three stops and only aggregate evidence", async () => {
  const result = await evidence();
  expect(result).toMatchObject({ database_checks_passed: true, issues: [], sends: 3, outcomes: {
    reply: true, unsubscribe: true, bounce: true,
  } });
  expect(JSON.stringify(result)).not.toContain(run.reply);
  expect((await db.query("select count(*)::int as n from public.delivery_events where confirmed_hard_bounce")).rows).toEqual([{ n: 1 }]);
});

test("rejects a wrong step, stale reply and duplicate delivery", async () => {
  await db.exec("begin");
  try {
    await db.query("update public.messages set step_id=$1 where contact_id=$2", [followUp, run.reply]);
    expect((await evidence()).issues).toEqual(["reply_unverified"]);
    await db.query("update public.messages set step_id=$1 where contact_id=$2", [initial, run.reply]);
    await db.query("update public.thread_messages set sent_at=now()-interval '2 hours' where thread_id=$1", [run.reply]);
    expect((await evidence()).issues).toEqual(["reply_unverified"]);
    await recordSend(run.bounce);
    expect((await evidence()).issues).toContain("duplicate_steps");
  } finally { await db.exec("rollback"); }
});

test("never accepts a different workspace or repeated contact ID", async () => {
  expect((await db.query(deliveryQuery({ ...run, workspace: randomUUID() }))).rows).toEqual([]);
  expect(() => deliveryQuery({ ...run, bounce: run.reply.toUpperCase() })).toThrow();
  expect(() => deliveryQuery({ ...run, reply: "invalid" })).toThrow();
});

test("missing counters are not treated as zeros and extra fields never reach output", async () => {
  const report = await evidence();
  expect(() => assessDelivery({ ...report, complaints: null })).toThrow();
  expect(assessDelivery({ ...report, unresolved: "1", detail: run.bounce }).issues).toEqual(["unresolved_attempts"]);
  expect(assessDelivery({ ...report, private: run.reply })).not.toHaveProperty("private");
});
