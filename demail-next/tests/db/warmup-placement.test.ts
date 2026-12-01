import { afterAll, beforeAll, expect, test } from "vitest";
import { dailyTarget } from "@/lib/warmup/plan";
import { asRole, createDb, createOrg, expectDenied, type Db } from "./harness";

const START = "2026-03-01T00:00:00Z";
const DAY_MS = 86_400_000;
const day = (n: number) => new Date(Date.parse(START) + n * DAY_MS);
let db: Db;
beforeAll(async () => { db = await createDb(); });
afterAll(async () => { await db.close(); });

async function seed(placements: readonly number[]) {
  const { orgId, ownerId } = await createOrg(db);
  const { rows: mailboxes } = await db.query<{ id: string }>(
    `insert into public.mailboxes (organization_id, email, provider, warmup_enabled, warmup_started_at)
     values ($1, 'a@example.com', 'google', true, $2), ($1, 'b@example.com', 'microsoft', true, $2) returning id`,
    [orgId, START],
  );
  const [sender, recipient] = mailboxes.map((m) => m.id);
  if (placements.length > 0) {
    const { rows: [thread] } = await db.query<{ id: string }>(
      `insert into public.warmup_threads (organization_id, library_key, initiator_mailbox_id, partner_mailbox_id, turns_total)
       values ($1, 'sample', $2, $3, 10) returning id`, [orgId, sender, recipient],
    );
    for (const [i, date] of placements.entries()) {
      await db.query(
        `insert into public.warmup_messages (organization_id, thread_id, turn, sender_mailbox_id, recipient_mailbox_id, subject, sent_at, placement, placement_checked_at)
         values ($1, $2, $3, $4, $5, 'Sample', $6, 'spam', $7)`,
        [orgId, thread.id, i + 1, sender, recipient, new Date(day(date).getTime() - 180_000).toISOString(), day(date).toISOString()],
      );
    }
  }
  return { orgId, ownerId, sender, recipient };
}

async function signals(org: string, ids: string[], now: Date) {
  const { rows } = await db.query<{ mailbox_id: string; frozen_ms: number | string; latest_at: Date | null }>(
    "select * from public.warmup_placement_signals($1, $2, $3)", [org, now.toISOString(), `{${ids.join(",")}}`],
  );
  return rows.map((row) => ({ mailbox_id: row.mailbox_id, frozen_ms: Number(row.frozen_ms), latest_at: row.latest_at?.toISOString() ?? null }));
}

test("the reviewed content bank deduplicates per workspace and accepts service writes only", async () => {
  const { orgId, ownerId } = await createOrg(db);
  const { orgId: otherOrg } = await createOrg(db);
  const store = (org: string, subjectKey: string, openingKey: string) => db.query<{ saved: boolean }>(
    "select public.save_reviewed_warmup_thread($1, 'work-planning', 'Cards', array['How many cards?', 'Five.', 'Thanks.', 'Any time.'], $2, $3) as saved",
    [org, subjectKey.repeat(64), openingKey.repeat(64)],
  );
  await asRole(db, "authenticated", ownerId, async () => {
    await expectDenied(store(orgId, "a", "b"));
    await expectDenied(db.query("select id from public.warmup_content_bank"));
  });
  await asRole(db, "service_role", null, async () => {
    expect((await store(orgId, "a", "b")).rows).toEqual([{ saved: true }]);
    expect((await store(orgId, "a", "c")).rows).toEqual([{ saved: false }]);
    expect((await store(orgId, "c", "b")).rows).toEqual([{ saved: false }]);
    expect((await store(otherOrg, "a", "b")).rows).toEqual([{ saved: true }]);
  });
});

test("content recency keeps the newest use for either mailbox across more than 500 starts", async () => {
  const { orgId, sender, recipient } = await seed([]);
  await db.query(
    `insert into public.warmup_threads (organization_id, library_key, initiator_mailbox_id, partner_mailbox_id, turns_total, created_at)
     values ($1, 'older', $2, $3, 4, '2026-03-01'), ($1, 'older', $3, $2, 4, '2026-03-02')`,
    [orgId, sender, recipient],
  );
  await db.query(
    `insert into public.warmup_threads (organization_id, library_key, initiator_mailbox_id, partner_mailbox_id, turns_total, created_at)
     select $1, 'newer', $2, $3, 4, '2026-03-03'::timestamptz from generate_series(1, 501)`,
    [orgId, sender, recipient],
  );
  const { rows } = await asRole(db, "service_role", null, () => db.query<{ library_key: string; created_at: Date }>(
    "select * from public.warmup_content_recency($1, $2, array['older', 'unused'])",
    [orgId, `{${sender}}`],
  ));
  expect(rows).toEqual([{ library_key: "older", created_at: day(1) }]);
});

test("the SQL warmup planner caps only mailboxes linked to an active campaign", async () => {
  const { orgId, ownerId, sender, recipient } = await seed([]);
  const { rows: [campaign] } = await db.query<{ id: string }>(
    "insert into public.campaigns (organization_id, name, status) values ($1, 'Active', 'active') returning id", [orgId],
  );
  await db.query(
    "insert into public.campaign_mailboxes (organization_id, campaign_id, mailbox_id) values ($1, $2, $3)",
    [orgId, campaign.id, sender],
  );
  const active = await asRole(db, "authenticated", ownerId, () => db.query(
    "select * from public.warmup_campaign_mailboxes($1, $2)", [orgId, `{${sender},${recipient}}`],
  ));
  expect(active.rows).toEqual([{ mailbox_id: sender }]);
  const now = day(5.5);
  await db.query("select public.plan_warmup_jobs($1)", [now.toISOString()]);
  const { rows } = await db.query<{ mailbox_id: string; jobs: number }>(
    "select mailbox_id, count(*)::int as jobs from public.warmup_jobs where organization_id = $1 group by mailbox_id", [orgId],
  );
  expect(rows).toEqual(expect.arrayContaining([{ mailbox_id: sender, jobs: 3 }, { mailbox_id: recipient, jobs: 9 }]));
});

test("cold ramp feedback counts distinct campaign replies and excludes automated replies and bounces", async () => {
  const { orgId, ownerId, sender } = await seed([4]);
  const { rows: [campaign] } = await db.query<{ id: string }>(
    "insert into public.campaigns (organization_id, name) values ($1, 'Cold') returning id", [orgId],
  );
  const { rows: [contact] } = await db.query<{ id: string }>(
    "insert into public.contacts (organization_id, email) values ($1, 'contact@example.test') returning id", [orgId],
  );
  await db.query(
    "insert into public.messages (organization_id, campaign_id, mailbox_id, contact_id, status, idempotency_key, sent_at) values ($1,$2,$3,$4,'sent',$3::uuid::text,$5)",
    [orgId, campaign.id, sender, contact.id, day(1).toISOString()],
  );
  const { rows: [thread] } = await db.query<{ id: string }>(
    "insert into public.threads (organization_id, campaign_id, mailbox_id, contact_id, provider_thread_id, last_message_at) values ($1,$2,$3,$4,'cold',$5) returning id",
    [orgId, campaign.id, sender, contact.id, day(5).toISOString()],
  );
  const feedback = () => asRole(db, "authenticated", ownerId, () => db.query(
    "select clean_days, confirmed_replies from public.cold_ramp_feedback($1, $2, $3)",
    [orgId, `{${sender}}`, day(6).toISOString()],
  ));
  await db.query(
    "insert into public.thread_messages (organization_id, thread_id, direction, kind, provider_message_id, sent_at) values ($1,$2,'in','auto_reply','auto',$3)",
    [orgId, thread.id, day(5).toISOString()],
  );
  expect((await feedback()).rows).toEqual([{ clean_days: 3, confirmed_replies: 0 }]);
  await db.query(
    "insert into public.thread_messages (organization_id, thread_id, direction, kind, provider_message_id, sent_at) values ($1,$2,'in','reply','one',$3), ($1,$2,'in','reply','two',$3)",
    [orgId, thread.id, day(5).toISOString()],
  );
  expect((await feedback()).rows).toEqual([{ clean_days: 3, confirmed_replies: 1 }]);
  await db.query(
    "insert into public.delivery_events (organization_id, campaign_id, mailbox_id, contact_id, type, source, occurred_at) values ($1,$2,$3,$4,'bounce','sync',$5)",
    [orgId, campaign.id, sender, contact.id, day(3).toISOString()],
  );
  expect((await feedback()).rows).toEqual([{ clean_days: 2, confirmed_replies: 0 }]);
});

test.each([
  { placements: [5], now: 6, effectiveDay: 5, frozenDays: 1 },
  { placements: [5], now: 7.9, effectiveDay: 5, frozenDays: 2.9 },
  { placements: [5], now: 15, effectiveDay: 12, frozenDays: 3 },
  { placements: [5.04, 5, 5], now: 20, effectiveDay: 16, frozenDays: 3.04 },
  { placements: [10, 2], now: 20, effectiveDay: 14, frozenDays: 6 },
  { placements: [-2, 21], now: 20, effectiveDay: 20, frozenDays: 0 },
  { placements: [5], now: 65.01, effectiveDay: 65, frozenDays: 0 },
])("counts only the union of active-run placement holds ($placements at day $now)", async ({ placements, now, effectiveDay, frozenDays }) => {
  const { orgId, sender } = await seed(placements);
  const [signal] = await signals(orgId, [sender], day(now));
  expect(signal.frozen_ms).toBe(Math.round(frozenDays * DAY_MS));
  expect(dailyTarget(START, day(now), "UTC", "watch", null, signal)).toBe(Math.min(40, 10 + effectiveDay));
});

test("planner schedules start jobs against the same adjusted daily target", async () => {
  const { orgId, sender } = await seed([4]);
  const now = day(5.5);
  const [signal] = await signals(orgId, [sender], now);
  const target = dailyTarget(START, now, "UTC", "healthy", null, signal);
  expect(target).toBe(11);
  await db.query("select public.plan_warmup_jobs($1)", [now.toISOString()]);
  const { rows } = await db.query<{ jobs: number }>(
    "select count(*)::int as jobs from public.warmup_jobs where organization_id = $1 and mailbox_id = $2 and kind = 'start'",
    [orgId, sender],
  );
  expect(rows[0].jobs).toBe(Math.round(target * 0.6));
});

test("workspace RLS bounds authenticated summaries, and anon cannot execute the function", async () => {
  const { orgId, ownerId, sender, recipient } = await seed([5]);
  const outsider = await createOrg(db);
  const now = day(6);
  const own = await asRole(db, "authenticated", ownerId, () => signals(orgId, [sender, recipient], now));
  expect(own).toContainEqual({ mailbox_id: sender, frozen_ms: DAY_MS, latest_at: day(5).toISOString() });
  expect(own).toContainEqual({ mailbox_id: recipient, frozen_ms: 0, latest_at: null });
  await expect(asRole(db, "authenticated", outsider.ownerId, () => signals(orgId, [sender], now))).resolves.toEqual([]);
  await expect(asRole(db, "anon", null, () => signals(orgId, [sender], now))).rejects.toThrow(/permission denied/);
});
