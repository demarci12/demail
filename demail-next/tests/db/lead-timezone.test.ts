import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { localDateKey } from "@/lib/send/schedule";
import { asRole, createDb, createOrg, expectDenied, type Db } from "./harness";

let db: Db;
let org: string;
let owner: string;
let mailbox: string;

const ZONES = ["Pacific/Honolulu", "America/Los_Angeles", "America/New_York", "Europe/London", "Europe/Budapest", "Asia/Dubai", "Asia/Tokyo", "Pacific/Auckland"];
const hourIn = (zone: string) => Number(new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", hourCycle: "h23" }).format(new Date()));
// Well inside and well outside an 08:00 to 18:00 window right now, so the clock cannot cross an edge mid-test.
const OPEN = ZONES.find((z) => hourIn(z) >= 9 && hourIn(z) < 17)!;
const CLOSED = ZONES.find((z) => hourIn(z) >= 19 || hourIn(z) < 7)!;

const one = async <T>(sql: string, args: unknown[] = []) => (await db.query<T>(sql, args)).rows[0];
async function campaign(local: boolean, timezone: string, days = 127) {
  const { id } = await one<{ id: string }>(
    "insert into public.campaigns (organization_id, name, status, timezone, send_days, lead_local_time) values ($1, 'C', 'draft', $2, $3, $4) returning id", [org, timezone, days, local]);
  const step = await one<{ id: string }>(
    "insert into public.campaign_steps (organization_id, campaign_id, position, type, subject, body_plain) values ($1, $2, 0, 'email', 's', 'b') returning id", [org, id]);
  await db.query("insert into public.campaign_mailboxes (campaign_id, mailbox_id, organization_id) values ($1, $2, $3)", [id, mailbox, org]);
  return { id, step: step.id };
}
async function lead(campaignId: string, timezone: string | null, custom: object = {}, dueMinutesAgo = 1) {
  const email = `${randomUUID()}@example.com`;
  const c = await one<{ id: string }>("insert into public.contacts (organization_id, email, timezone, custom_fields) values ($1, $2, $3, $4) returning id", [org, email, timezone, custom]);
  const e = await one<{ id: string }>(
    "insert into public.campaign_contacts (organization_id, campaign_id, contact_id, next_send_at) values ($1, $2, $3, now() - make_interval(mins => $4)) returning id", [org, campaignId, c.id, dueMinutesAgo]);
  return { id: e.id, email };
}
// Only the campaign under test is active, so no other test's leads share the queue.
async function activate(id: string) {
  await db.query("update public.campaigns set status = 'paused' where status = 'active'");
  await db.query("update public.campaigns set status = 'active' where id = $1", [id]);
}
type Claimed = { id: string; next_send_at: string; current_step: number };
const claim = (batch = 50) => asRole(db, "service_role", null, async () =>
  (await db.query<Claimed>("select id, next_send_at::text, current_step from public.claim_send_batch($1)", [batch])).rows);
const opens = async (at: string, zone: string, days = 62, start = "08:00", end = "18:00") =>
  (await one<{ at: Date }>("select public.lead_window_opens($1::timestamptz, $2, $3::smallint, $4::time, $5::time) as at", [at, zone, days, start, end])).at.toISOString();
const reserve = (c: { id: string; step: string }, l: { id: string; email: string }, lease: string, day: string) => asRole(db, "service_role", null, async () =>
  (await one<{ ok: boolean }>("select public.reserve_campaign_send($1, $2, $3, $4, 0, $5, $6, $7, $8, 's', 50, 1000, null, null, $9) as ok",
    [org, c.id, l.id, lease, mailbox, c.step, l.email, randomUUID(), day])).ok);

beforeAll(async () => {
  db = await createDb();
  ({ orgId: org, ownerId: owner } = await createOrg(db));
  mailbox = (await one<{ id: string }>(
    "insert into public.mailboxes (organization_id, email, from_name, provider, status, min_gap_seconds) values ($1, 'me@example.com', 'Me', 'google', 'active', 0) returning id", [org])).id;
});
afterAll(() => db.close());

describe("window on the lead's clock", () => {
  test("open inside, next opening outside, weekend skipped", async () => {
    expect(await opens("2026-03-04T09:00:00Z", "Europe/Budapest")).toBe("2026-03-04T09:00:00.000Z");
    expect(await opens("2026-03-04T06:59:00Z", "Europe/Budapest")).toBe("2026-03-04T07:00:00.000Z");
    expect(await opens("2026-03-04T17:00:00Z", "Europe/Budapest")).toBe("2026-03-05T07:00:00.000Z");
    expect(await opens("2026-03-06T17:00:00Z", "Europe/Budapest")).toBe("2026-03-09T07:00:00.000Z");
  });
  test("the lead's weekday decides, not UTC's", async () => {
    // Sunday 23:30 UTC is Monday 08:30 in Tokyo, and Friday 23:30 UTC is Saturday there.
    expect(await opens("2026-03-08T23:30:00Z", "Asia/Tokyo")).toBe("2026-03-08T23:30:00.000Z");
    expect(await opens("2026-03-06T23:30:00Z", "Asia/Tokyo")).toBe("2026-03-08T23:00:00.000Z");
  });
  test("both daylight saving changes keep 08:00 local", async () => {
    expect(await opens("2026-03-27T18:00:00Z", "Europe/Budapest")).toBe("2026-03-30T06:00:00.000Z");
    expect(await opens("2026-10-23T18:00:00Z", "Europe/Budapest")).toBe("2026-10-26T07:00:00.000Z");
    expect(await opens("2026-03-06T23:30:00Z", "America/New_York")).toBe("2026-03-09T12:00:00.000Z");
  });
  test("a start inside the skipped hour still opens that day, and no days means wait a day", async () => {
    expect(await opens("2026-03-29T00:30:00Z", "Europe/Budapest", 127, "02:30", "05:00")).toBe("2026-03-29T01:30:00.000Z");
    expect(await opens("2026-03-04T09:00:00Z", "UTC", 0)).toBe("2026-03-05T09:00:00.000Z");
  });
  test("an unreadable campaign timezone does not raise", async () => {
    expect(await opens("2026-03-04T03:00:00Z", "Not/AZone")).toBe("2026-03-04T03:00:00.000Z");
  });
});

describe("contact timezone", () => {
  test.each([
    [{ country: "Hungary" }, "Europe/Budapest"],
    [{ Country: " hu " }, "Europe/Budapest"],
    [{ "Country Code": "DE", country: "Németország" }, "Europe/Berlin"],
    [{ "Time Zone": "America/Chicago", country: "US" }, "America/Chicago"],
    [{ country: "United States" }, null],
    [{ country: "ES" }, null],
    [{ country: "Hungary", country_code: "US" }, null],
    [{ country: "Hungary", country_code: "AT" }, null],
    [{ timezone: "EST" }, null],
    [{ location: "Wilmington, DE", region: "IN" }, null],
    [{}, null],
  ])("%j is guessed as %s", async (custom, zone) => {
    expect(await one("select public.guess_timezone($1) as zone", [custom])).toEqual({ zone });
  });
  test("every zone in the country list is one this database knows", async () => {
    const { def } = await one<{ def: string }>("select prosrc as def from pg_proc where proname = 'guess_timezone'");
    const zones = [...new Set(Object.values(JSON.parse(def.match(/'(\{[\s\S]*?\n\})'/)![1].replaceAll("''", "'")) as Record<string, string>))];
    expect(zones.length).toBeGreaterThan(150);
    expect((await db.query("select z from unnest($1::text[]) z where not public.is_timezone(z)", [zones])).rows).toEqual([]);
  });
  test("the guess follows edits, the set value wins, and members cannot store an invalid name", async () => {
    await asRole(db, "authenticated", owner, async () => {
      const c = await one<{ id: string; timezone_guess: string }>(
        `insert into public.contacts (organization_id, email, custom_fields) values ($1, 'z@example.com', '{"country":"HU"}') returning id, timezone_guess`, [org]);
      expect(c.timezone_guess).toBe("Europe/Budapest");
      expect(await one(`update public.contacts set custom_fields = '{"country":"US"}' where id = $1 returning timezone_guess`, [c.id])).toEqual({ timezone_guess: null });
      for (const bad of ["UTC+2", "Foo/Bar", "Foo/Bar+5", "EST", "", "posix/Europe/Budapest"])
        await expectDenied(db.query("update public.contacts set timezone = $2 where id = $1", [c.id, bad]));
    });
  });
  test("a CSV batch stores a valid timezone, keeps it when a later file has none, and survives an unknown one", async () => {
    await asRole(db, "authenticated", owner, async () => {
      const run = (rows: object[]) => db.query("select * from public.import_contact_batch($1, $2)", [org, JSON.stringify(rows)]);
      await run([{ email: "csv@example.com", timezone: "Asia/Tokyo" }, { email: "bad@example.com", timezone: "Nope/Nope" }]);
      await run([{ email: "csv@example.com", company: "X" }]);
      expect((await db.query("select email, timezone from public.contacts where email in ('csv@example.com', 'bad@example.com') order by email")).rows)
        .toEqual([{ email: "bad@example.com", timezone: null }, { email: "csv@example.com", timezone: "Asia/Tokyo" }]);
    });
  });
});

describe("claiming due leads", () => {
  test("switch off: claimed whatever the lead's clock says, in due order", async () => {
    const c = await campaign(false, CLOSED);
    const a = await lead(c.id, CLOSED, {}, 3);
    const b = await lead(c.id, OPEN, {}, 2);
    await activate(c.id);
    expect((await claim(1)).map((r) => r.id)).toEqual([a.id]);
    expect((await claim(1)).map((r) => r.id)).toEqual([b.id]);
  });
  test("switch on: closed leads ahead in the queue are moved to their opening and do not use up the batch", async () => {
    const c = await campaign(true, CLOSED);
    const closed = [];
    for (let i = 0; i < 5; i++) closed.push((await lead(c.id, CLOSED, {}, 60 + i)).id);
    const ready = await lead(c.id, OPEN);
    await activate(c.id);
    expect((await claim(1)).map((r) => r.id)).toEqual([ready.id]);
    const { rows } = await db.query<{ ok: boolean }>(
      "select next_send_at > now() and (next_send_at at time zone $2)::time = '08:00' as ok from public.campaign_contacts where id = any($1)", [closed, CLOSED]);
    expect(rows).toEqual(closed.map(() => ({ ok: true })));
    expect(await claim()).toEqual([]);
  });
  test("a set timezone beats the guess, the guess beats the campaign, and an unknown lead follows the campaign", async () => {
    const closedCampaign = await campaign(true, CLOSED);
    const set = await lead(closedCampaign.id, OPEN, { timezone: CLOSED });
    const guessed = await lead(closedCampaign.id, null, { timezone: OPEN });
    await lead(closedCampaign.id, null);
    await activate(closedCampaign.id);
    expect((await claim()).map((r) => r.id).sort()).toEqual([set.id, guessed.id].sort());
    const openCampaign = await campaign(true, OPEN);
    const unknown = await lead(openCampaign.id, null);
    await activate(openCampaign.id);
    expect((await claim()).map((r) => r.id)).toEqual([unknown.id]);
  });
  test("a wait step runs on time even while the lead's window is closed", async () => {
    const c = await campaign(true, OPEN);
    await db.query("insert into public.campaign_steps (organization_id, campaign_id, position, type, wait_seconds) values ($1, $2, 1, 'wait', 60)", [org, c.id]);
    const l = await lead(c.id, CLOSED);
    await db.query("update public.campaign_contacts set current_step = 1 where id = $1", [l.id]);
    await activate(c.id);
    expect((await claim()).map((r) => r.id)).toEqual([l.id]);
  });
  test("one campaign with an unreadable timezone does not stop the queue", async () => {
    const c = await campaign(true, "Not/AZone");
    const l = await lead(c.id, null);
    await activate(c.id);
    expect((await claim()).map((r) => r.id)).toEqual([l.id]);
  });
  test("a held dispatch moves and claims nothing", async () => {
    const c = await campaign(true, OPEN);
    const l = await lead(c.id, CLOSED);
    await activate(c.id);
    await db.query("update public.campaign_dispatch_control set held = true");
    try {
      expect(await claim()).toEqual([]);
      expect(await one("select next_send_at < now() as due from public.campaign_contacts where id = $1", [l.id])).toEqual({ due: true });
    } finally {
      await db.query("update public.campaign_dispatch_control set held = false");
    }
  });
});

describe("the final check before a send", () => {
  const lease = async (l: { id: string }) =>
    (await one<{ at: string }>("update public.campaign_contacts set next_send_at = now() + interval '10 minutes' where id = $1 returning next_send_at::text as at", [l.id])).at;
  const today = (zone: string) => localDateKey(new Date(), zone);
  test("judges the lead's clock and date only when the switch is on", async () => {
    const on = await campaign(true, CLOSED);
    const [a, b] = [await lead(on.id, OPEN), await lead(on.id, CLOSED)];
    await activate(on.id);
    expect(await reserve(on, b, await lease(b), today(CLOSED))).toBe(false);
    expect(await reserve(on, a, await lease(a), "2020-01-01")).toBe(false);
    expect(await reserve(on, a, await lease(a), today(OPEN))).toBe(true);
    const off = await campaign(false, OPEN);
    const [c, d] = [await lead(off.id, CLOSED), await lead(off.id, OPEN)];
    await activate(off.id);
    expect(await reserve(off, c, await lease(c), today(OPEN))).toBe(true);
    await db.query("update public.campaigns set timezone = $2 where id = $1", [off.id, CLOSED]);
    expect(await reserve(off, d, await lease(d), today(CLOSED))).toBe(false);
  });
  test("mailbox and campaign daily limits still hold across lead timezones", async () => {
    const c = await campaign(true, CLOSED);
    await db.query("update public.campaigns set daily_limit = 1 where id = $1", [c.id]);
    const [a, b] = [await lead(c.id, OPEN), await lead(c.id, OPEN)];
    await activate(c.id);
    expect(await reserve(c, a, await lease(a), today(OPEN))).toBe(true);
    expect(await reserve(c, b, await lease(b), today(OPEN))).toBe(false);
    await db.query("update public.campaigns set daily_limit = null where id = $1", [c.id]);
    const { daily_limit } = await one<{ daily_limit: number }>("select daily_limit from public.mailboxes where id = $1", [mailbox]);
    await db.query("update public.mailboxes set daily_limit = 1 where id = $1", [mailbox]);
    expect(await reserve(c, b, await lease(b), today(OPEN))).toBe(false);
    await db.query("update public.mailboxes set daily_limit = $2 where id = $1", [mailbox, daily_limit]);
    expect(await reserve(c, b, await lease(b), today(OPEN))).toBe(true);
  });
});

test("counts are per state, for the workspace's own members, and the queue functions stay private", async () => {
  const c = await campaign(true, "UTC");
  await lead(c.id, "Asia/Tokyo", { country: "HU" });
  await lead(c.id, null, { country: "HU" });
  await lead(c.id, null, { country: "US" });
  await lead(c.id, null);
  const read = () => db.query("select known::int, guessed::int, missing::int from public.campaign_lead_timezones($1, $2)", [org, c.id]);
  expect((await asRole(db, "authenticated", owner, read)).rows).toEqual([{ known: 1, guessed: 1, missing: 2 }]);
  const other = await createOrg(db);
  expect((await asRole(db, "authenticated", other.ownerId, read)).rows).toEqual([{ known: 0, guessed: 0, missing: 0 }]);
  await asRole(db, "authenticated", owner, async () => {
    await expectDenied(db.query("select * from public.claim_send_batch(1)"));
    await expectDenied(db.query("select public.lead_window_opens(now(), 'UTC', 127::smallint, '08:00', '18:00')"));
  });
  await asRole(db, "service_role", null, () => expectDenied(db.query("select * from public.claim_campaign_work(1, true)")));
});
