import { afterAll, beforeAll, expect, test } from "vitest";
import { asRole, createDb, createOrg, type Db } from "./harness";

// Friday 2026-03-06, 08:30 UTC.
const NOW = "2026-03-06T08:30:00Z";
let db: Db;
beforeAll(async () => { db = await createDb(); });
afterAll(async () => { await db.close(); });

async function mailbox(orgId: string, email: string, provider: string, imapHost?: string | null) {
  const { rows: [m] } = await db.query<{ id: string }>(
    `insert into public.mailboxes (organization_id, email, provider, warmup_enabled, warmup_started_at) values ($1, $2, $3, true, '2026-03-02') returning id`,
    [orgId, email, provider],
  );
  if (imapHost !== undefined) {
    await db.query(
      `insert into public.mailbox_servers (mailbox_id, organization_id, smtp_host, smtp_port, smtp_security, imap_host, imap_port, imap_security)
       values ($1, $2, 'smtp.example.com', 465, 'ssl', $3, $4, $5)`,
      [m.id, orgId, imapHost, imapHost ? 993 : null, imapHost ? "ssl" : null],
    );
  }
  return m.id;
}
async function planned(orgId: string) {
  await db.query("select public.plan_warmup_jobs($1)", [NOW]);
  const { rows } = await db.query<{ mailbox_id: string }>("select distinct mailbox_id from public.warmup_jobs where organization_id = $1 and kind = 'start'", [orgId]);
  return rows.map((r) => r.mailbox_id).sort();
}

test("two SMTP mailboxes with IMAP are planned", async () => {
  const { orgId } = await createOrg(db);
  const ids = [await mailbox(orgId, "a@example.com", "smtp", "imap.example.com"), await mailbox(orgId, "b@example.com", "smtp", "imap.example.com")];
  expect(await planned(orgId)).toEqual(ids.sort());
});

test("an SMTP mailbox without IMAP is neither planned nor counted as a partner", async () => {
  const { orgId } = await createOrg(db);
  await mailbox(orgId, "a@example.com", "smtp", null);
  const google = await mailbox(orgId, "b@example.com", "google");
  expect(await planned(orgId)).toEqual([]);
  const withImap = await mailbox(orgId, "c@example.com", "smtp", "imap.example.com");
  expect(await planned(orgId)).toEqual([google, withImap].sort());
});

test("Resend senders still cannot turn warmup on", async () => {
  const { orgId } = await createOrg(db);
  await expect(mailbox(orgId, "r@example.com", "resend")).rejects.toThrow(/mailboxes_warmup_provider_check/);
});

test("stats count today and the inbox share, spam at a small host only counts for SMTP senders, and other workspaces see nothing", async () => {
  const { orgId, ownerId } = await createOrg(db);
  const { ownerId: stranger } = await createOrg(db);
  const google = await mailbox(orgId, "a@example.com", "google");
  const smtp = await mailbox(orgId, "b@example.com", "smtp", "imap.example.com");
  const { rows: [thread] } = await db.query<{ id: string }>(
    `insert into public.warmup_threads (organization_id, library_key, initiator_mailbox_id, partner_mailbox_id, turns_total) values ($1, 'k', $2, $3, 4) returning id`,
    [orgId, google, smtp],
  );
  const send = (turn: number, from: string, to: string, at: string, placement: string) => db.query(
    `insert into public.warmup_messages (organization_id, thread_id, turn, sender_mailbox_id, recipient_mailbox_id, subject, sent_at, placement, placement_checked_at) values ($1, $2, $3, $4, $5, 'S', $6, $7, $6)`,
    [orgId, thread.id, turn, from, to, at, placement],
  );
  await send(1, google, smtp, "2026-03-06T08:00:00Z", "spam");
  await send(2, google, smtp, "2026-03-05T08:00:00Z", "inbox");
  await send(3, smtp, google, "2026-03-05T09:00:00Z", "spam");
  const read = (user: string) => asRole(db, "authenticated", user, async () => (await db.query("select * from public.warmup_mailbox_stats($1, $2)", [orgId, NOW])).rows);
  const rows = await read(ownerId);
  expect(rows).toHaveLength(2);
  expect(rows).toContainEqual({ mailbox_id: google, sent_today: 1, checked_7d: 2, inbox_7d: 1 });
  expect(rows).toContainEqual({ mailbox_id: smtp, sent_today: 0, checked_7d: 1, inbox_7d: 0 });
  expect(await read(stranger)).toEqual([]);
  const { rows: signals } = await db.query<{ mailbox_id: string; latest_at: Date | null }>("select mailbox_id, latest_at from public.warmup_placement_signals($1, $2, $3)", [orgId, NOW, `{${google},${smtp}}`]);
  expect(signals.find((s) => s.mailbox_id === google)?.latest_at).toBeNull();
  expect(signals.find((s) => s.mailbox_id === smtp)?.latest_at).not.toBeNull();
});
