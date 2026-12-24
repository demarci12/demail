# Implementation Plan: demail-next phase 3 (tracking, deliverability, warmup)

Base sha: 4ed177fb07c63551e045ba40bbf3396323653deb. Project: /Users/martondeak/Developer/demail/demail/demail-next (main checkout, no worktree).

## Roadmap phase chosen

`docs/ROADMAP.md` calls this work **Phase 4: deliverability** (warmup, DNSBL, tracking, ramp-up). Its "Phase 2: richer campaigns" is also unfinished, but the user named warmup, tracking and deliverability, and Phase 2 branching needs the open and click events built here. So: build Phase 4, scoped to the user's list (a), (b), (c).
Left out and kept in the roadmap as open: DNSBL monitoring, custom tracking domain, cold-send ramp-up schedule, Gmail spam rescue (needs the `gmail.modify` scope, not requested), AI content bank, public warmup pool, Resend-domain DKIM record values (copied from the Resend dashboard).
Roadmap labels: this change is "Phase 4 (part 1)". ROADMAP.md must state this and that phase 2 is next.

## Decisions on the open points

1. **Tracking token format (stateless, HMAC, no link table).**
   - Pixel: `/api/t/o/<messageId>.<mac>` where `mac = base64url(HMAC-SHA256(key, "o." + messageId))`.
   - Click: `/api/t/c/<messageId>.<b64url(url)>.<mac>` where `mac = HMAC(key, "c." + messageId + "." + b64url(url))`. The URL lives inside the signed token, so no open redirect and no `tracked_links` table or orphan cleanup. URLs over 1500 chars and non-http(s) URLs are left unwrapped.
   - `key = HMAC-SHA256(UNSUBSCRIBE_SECRET, "demail:tracking:v1")`. No new secret env var; domain separation keeps unsubscribe tokens and tracking tokens non-interchangeable. Changing `UNSUBSCRIBE_SECRET` breaks both link types (documented).
   - `messages.id` is pre-generated (`randomUUID()`) in `src/lib/send/run.ts` and passed to the insert, because the row is written after the provider call.
   - Pixel route always answers a 1x1 GIF 200 (never reveals token validity). Click route redirects 302 for a valid token, 404 otherwise, and redirects even for bots.
2. **Scheduling split (free tier).**
   - pg_cron, every minute, HTTP via pg_net: `demail-send`, `demail-sync` (existing) and new `demail-warmup` -> `/api/cron/warmup`. The route returns in about 50 ms when no job is due.
   - pg_cron, every 5 minutes, **pure SQL** (no Vercel invocation): `select public.refresh_mailbox_health(); select public.plan_warmup_jobs();`. The database decides WHEN (daily targets, ramp, randomized slots in the workday, health band); the app decides WHAT (partner, library thread, provider calls).
   - pg_cron hourly HTTP: `demail-domains` -> `/api/cron/domains` (DNS lookups need Node). Daily 03:17 SQL: `select public.purge_old_events();`.
   - Vercel Hobby keeps exactly its two daily crons in `vercel.json` (no third entry). Warmup and domain checks need pg_cron; README says so. All new cron routes accept POST and GET like `/api/cron/sync` and use `cronAuthorized`.
3. **Warmup content library.** 48 hand-written threads, 6 themes x 8 (`work-planning`, `scheduling`, `vendors-and-orders`, `events-and-travel`, `creative-and-craft`, `everyday-life`), each with 4 turns (opening, reply, follow-up, closer), a thread-specific subject, 2 to 5 sentences per turn, sign-off written into each text (no shared footer or phrase). Stored as TS data files in `src/lib/warmup/library/<theme>.ts`. Library thread key = first 12 hex of sha256(`theme + subject + turns[0]`), so editing a thread retires it. The runtime check `validateWarmupWording` runs before every send and refuses a text that calls itself a test, warmup, automated, generated, simulated, diagnostic, hypothetical or fictional.
4. **Health bands** (7-day window per mailbox, rate denominator `max(sent_7d, 20)` so a new mailbox with a few bounces still trips): Healthy; Watch at bounce >= 2% or complaint >= 0.1% or SPF/DMARC missing or warmup spam placement >= 30%; Throttled at bounce >= 5% or complaint >= 0.3% (cold daily cap and gap halved/doubled, warmup target halved and ramp frozen); Paused at bounce >= 8% or complaint >= 0.5% (no cold, no warmup). Stepping down needs 24 h in the current band and moves one band per refresh.
5. **Filter tag.** Off by default. When enabled, the app generates `dm-` + 8 random base32 chars per mailbox (`mailboxes.warmup_filter_tag`), appended as the last line of warmup mail that mailbox receives. It is per mailbox and random, so it cannot equal another product's tag. README shows Gmail and Outlook filter steps.
6. **Self-host note.** Warmup only pairs mailboxes of the same organization (needs 2 or more Gmail or Microsoft mailboxes; Resend senders cannot be read, so they are excluded). Documented in README and ROADMAP; the public pool stays a later item. Nothing claims inbox placement is guaranteed.

## Feature split (sequential, 4 FEATs, migrations 001200, 001300, 001400 in order)

- [ ] FEAT-001 tracking (migration `20260101001200_tracking.sql`).
- [ ] FEAT-002 deliverability: delivery events, Resend webhook, health, domains and DNS, dashboard, sender enforcement (migration `20260101001300_deliverability.sql`).
- [ ] FEAT-003 warmup library and wording validator (TS only, no migration).
- [ ] FEAT-004 warmup engine: schema, planner, executor, UI toggles, schedule.sql, README, ROADMAP (migration `20260101001400_warmup.sql`).

Details, steps and verification for each live in `task-demail-next-phase3-tracking-deliverability-warmup/features/FEAT-00N.json`; shared context in `context.json` next to them.

## Verification (every FEAT)

`cd demail-next && pnpm install && pnpm typecheck && pnpm lint`. Migrations: apply `supabase/migrations/*.sql` in order to in-memory pglite from a throwaway script outside the repo (stub auth schema, roles, `create publication supabase_realtime;`), then assert every public table with `organization_id` has `relrowsecurity = true`. Do not run `go build`, `pnpm build` or Go tests. Do not add tests (opt-in per AGENTS.md).

## Digest

Verified by reading (not run): base HEAD 4ed177fb0; `docs/ROADMAP.md` (not at project root); migrations 000000..001100 exist, next is 001200; no test framework; vercel.json has two daily crons; schedule.sql schedules `demail-send` and `demail-sync` with Vault secrets `demail_app_url` and `demail_cron_secret`; middleware matcher skips `api/` and `unsubscribe/`.

| File | Block to change | Covered by |
|---|---|---|
| `src/lib/send/run.ts` | `runSendTick`: pre-generate message id at the `messages` insert; build tracked html/pixel after `outHtml` is composed; `htmlFromPlain`; mailbox loop (`eligible`) gets health band/cap | FEAT-001, FEAT-002 typecheck/lint |
| `src/lib/sync/run.ts` | `ingest` bounce branch: also insert `delivery_events` | FEAT-002 |
| `src/lib/database.types.ts` | add every new table, column, function by hand | each FEAT |
| `src/lib/env.ts` | optional `RESEND_WEBHOOK_SECRET`, `WARMUP_BATCH_SIZE` in a schema like `mailSchema` | FEAT-002, FEAT-004 |
| `src/lib/supabase/middleware.ts` | set own-reader cookie on `/app` requests | FEAT-001 |
| `src/app/app/campaigns/{actions.ts,settings-fields.tsx,new/page.tsx,[id]/page.tsx}` | track_opens/track_clicks fields, stats card | FEAT-001 |
| `src/app/app/contacts/[id]/page.tsx` | activity timeline card | FEAT-001 |
| `src/app/app/mailboxes/{actions.ts,page.tsx}` | warmup toggle, filter tag toggle, health badge | FEAT-004 |
| `src/app/app/layout.tsx` | nav item `Deliverability` | FEAT-002 |
| `supabase/setup/schedule.sql` | new jobs (warmup, health SQL, domains, purge) | FEAT-004 |
| `.env.example`, `README.md`, `docs/ROADMAP.md` | every new env var, tracking, deliverability, warmup, limits | each FEAT, final in FEAT-004 |
| New: `src/lib/tracking/*`, `src/app/api/t/**`, `src/lib/deliverability/*`, `src/app/api/{webhooks/resend,cron/domains}`, `src/app/app/deliverability/*`, `src/lib/warmup/*`, `src/app/api/cron/warmup` | see FEAT files | typecheck, lint, pglite migration check |
