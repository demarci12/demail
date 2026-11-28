---
title: Port map G4, execution plane
---

Scope: the Go stack's `internal/scheduler`, `internal/tasks`, `internal/jobs`, `internal/jobrun`, `internal/events`, `internal/notify`, `internal/client`, `internal/infrastructure`, `internal/sandbox`, `internal/cli`, `cmd/*`, plus the warmup policy packages those call (`internal/app/warmupramp`, `internal/app/warmup`, `internal/app/behavior`, `internal/app/consumer` sweeps, `internal/config/constants.go`). Target: `demail-next` (TypeScript, Next 16, Supabase).

How to read this: every number below was read from the Go source in this worktree. A line marked **GAP** means I did not find the behaviour or did not read it. Decisions use PORT (copy the rule), ADAPT (same intent, different mechanism), IMPROVE (port and fix a weakness), SKIP (do not port, with the reason).

Reading limits: I read the policy code (ramp, bands, partner draw, scheduler placement, reply share, retention constants) and the test names. I did not read the bodies of `client/smtpimap`, `infrastructure/eventbus`, `internal/notify/templates`, `sandbox/personas.go` or the Go warmup library text beyond file layout. Those rows say so.

## 1. What demail-next already runs

| Piece | File | State |
|---|---|---|
| Warmup tick (claim, start, reply, check) | `src/lib/warmup/run.ts`, `/api/cron/warmup` | Shipped, 45 s budget, claims `claim_due_warmup_jobs` |
| Warmup planner | `plan_warmup_jobs()` in migration `001400`, cron `demail-health` every 5 min | Shipped |
| Daily target | `src/lib/warmup/plan.ts` `dailyTarget` | 10, +1 a day, ceiling 40, throttled halves and holds the ramp |
| Workday | `plan.ts` `windows()` | Mon to Fri, mailbox workday, no 12:00 to 13:00 |
| Library | `src/lib/warmup/library/*` | 6 themes, about 8 threads each (48 total), 4 turns per thread |
| Wording check | `src/lib/warmup/wording.ts` | 12 refused patterns |
| Placement check | `src/lib/warmup/placement.ts` | Looks up the message in the recipient mailbox, rescues from spam on Microsoft only |
| Health bands | `refresh_mailbox_health()` | healthy, watch, throttled, paused. Bounce 2/5/8 percent, complaint 0.1/0.3/0.5 percent, 7 days, denominator max(sent, 20), step down one band per 24 h |
| Cold send | `src/lib/send/run.ts`, `/api/cron/send` | Retry 5 attempts, 5 min retry, 15 min defer, 60 min pool defer |
| Cold ramp, holidays, ESP | `send/ramp.ts`, `holidays.ts`, `esp.ts` | Weekly step ramp, country holidays, Google/Microsoft matching |
| Providers | `src/lib/mail/gmail.ts`, `graph.ts`, `oauth.ts`, `manual.ts` | Gmail and Graph by HTTP. No SMTP or IMAP |
| Platform mail | `src/lib/email/resend.ts` | Resend |
| Job health | `cron_heartbeats`, `lib/health/jobs.ts` | HTTP jobs only. SQL jobs write no heartbeat |
| Secrets | `src/lib/crypto/secretbox.ts` | AES-256-GCM with HKDF domains |

Hosting limit that shapes everything: Vercel functions are short and stateless, and Supabase Edge Functions cannot hold a socket. Anything the Go stack does with a long-lived connection (IMAP IDLE, SMTP submission pools, NATS consumers, in-process timers) needs either polling through cron or an optional external poller (section 4).

## 2. Package by package

### 2.1 `internal/app/warmupramp` (volume policy)

Rules read:

- Target: `base + days * increase`, clamped to `max`. Defaults base 10, increase 1, max 40. Free Gmail or Outlook.com mailboxes default to max 25 (`ConsumerWarmupMaxDefault`).
- A mailbox that is not warming but backs a live campaign gets 5 a day (`ActiveCampaignCap`). A warming mailbox in a campaign is capped at 5.
- A spam placement in the last 48 h cuts the target to 75 percent, never below 1 (`Apply`). Only while the band is healthy, so a banded mailbox is not cut twice.
- One placement also freezes the ramp for 72 h. `Days` is elapsed days minus the union of freeze windows, so two placements an hour apart freeze about 3 days, not 6. Placements older than the warmup start are ignored.
- Placements are read over 60 days.
- Band volume: throttled 0.5, every other band 1.0 for warmup. Watch slows cold sending only.
- Reply share: `ReplyDue(target, sent, replied)` is true when `replied + 0.5 < min(target,100)/100 * (sent + 1)`. `ReplyChance` is `min(1.5 * target/100, 1)` while a reply is due. Window 7 UTC days.
- Cold ceiling after warmup: start 5, plus 5 per clean day, but only up to the number of confirmed human replies. A placement after the ramp start freezes it the same way. The age of the mailbox does not raise it.

demail-next: `dailyTarget` has the 10/+1/40 ramp, the throttled half and the band hold. Missing: the 48 h soft cut, the 72 h placement freeze, the campaign cap of 5, the reply-share controller (replies use a fixed 70 percent for turn 1 and 50 percent after), the consumer-mailbox ceiling of 25, per-mailbox base/increase/max columns.

Decision: **IMPROVE**. Port the pure functions as `src/lib/warmup/ramp.ts` (no I/O) and have both the planner and the executor call them.
Note: demail-next plans in SQL (`plan_warmup_jobs`) and re-derives the target in TypeScript. Two copies of the formula can drift. Prefer one source: make the planner write `target` onto the job row, or call the TS function only and drop the SQL copy.
GAP: the SQL planner body was not diffed against `plan.ts` line by line.

### 2.2 `internal/app/warmup` (health bands, quarantine, appeals)

Rules read (`service.go`):

- Placement band (judged over 7 days, needs 20 judged deliveries, counts Google, Microsoft and Yahoo only): watch at 10 percent spam, throttled at 20 percent. Exit factor 0.75, so throttled lifts below 15 percent and watch below 7.5 percent. Throttle lasts 3 days. Placement never quarantines or blocks.
- Complaint rate over 30 days (needs 100 delivered): watch 0.03, quarantine 0.10, block 0.30 percent.
- Bounce rate over 30 days (needs 100 delivered): quarantine 5, block 10 percent.
- Warmup user complaints over 7 days (needs 20 sent): watch 0.5, quarantine 1.5, block 3.0 percent.
- Tampering strikes over 7 days (one per deletion or spam move of warmup mail the mailbox received): 1 watch, 2 quarantine, 4 block. Deletion counts only within 24 h of arrival (`WarmupDeletionStrikeHours`). Strikes kept 37 days. A recheck can withdraw a strike.
- Durations: throttle 3 days, quarantine 7 days, block 30 days.
- The most severe finding wins (`moreSevere`), ties go to the later block end.
- On block expiry the mailbox does not snap to healthy. If metrics are clean it re-enters as throttled for 3 days ("re-entry probation").
- `CanParticipate` is checked per pool, for both sender and chosen partner, and a missing row is `not_in_pool`.
- Owners can appeal a block (`SubmitAppeal`, one open appeal per mailbox). An admin decides.
- Spam-move attribution: a move to spam is held 30 min before it is attributed. Owner activity within 30 min either side blames the owner. A move within 15 min of arrival with nobody active is the filter catching up. The same sender moved in another workspace within 24 h is the provider re-judging. Moves from 3 distinct senders in 7 days in a used mailbox are the owner's. A mailbox with no owner activity for 14 days has nobody to blame.

demail-next: four bands only. Thresholds are different and based on bounce and complaint over 7 days, with a placement input (30 percent spam is watch). There is no quarantine, block, probation, tampering, appeal or attribution.

Decision: **ADAPT**. A single-tenant self-host warming only its own mailboxes has no peer to complain, so the complaint, tampering and appeal machinery protects a shared pool that demail-next does not have. Port the placement ladder with hysteresis (cheap, protects the mailbox), keep the existing bounce and complaint bands for cold mail, add re-entry probation. **SKIP** warmup user complaints, tampering, spam-move attribution and appeals until a shared pool exists (features list section 3 marks a public pool as later).
Target modules: `supabase/migrations/*_health_placement.sql` (extend `refresh_mailbox_health`), `src/lib/warmup/bands.ts` (pure mirror for tests).
Risk: if a public pool is added later, all of the SKIP rows come back at once.

### 2.3 `internal/scheduler` (placement of sends)

Warmup path (`warmup_scheduler.go`, `warmup_dispatch.go`):

1. Mailbox must be warming, or back a live campaign (monitor lane).
2. Window: the mailbox warmup start and end (defaults 08:00 to 20:00 local), allowed weekdays mask, intersected with the behaviour plan when one is on. If the window is empty (end not after start) it errors, it does not open.
3. Target comes from the ramp (2.1), then a per-day factor: stable per (mailbox, local date), 0.75 to 1.10, and about 15 percent of days 0.60. The varied target never goes below `base` and never above the unvaried one.
4. Target is clamped to the number of eligible recipients in the pool. No recipients means a recheck in 4 to 8 hours.
5. Sent today (mailbox local day) at or over target means first slot tomorrow plus 0 to 60 min.
6. Spacing: remaining hours divided by remaining slots, times a draw of 0.55 to 1.45, from the last send. Floor is the mailbox min wait (default 600 s, consumer 900 s), doubled when throttled. Jitter plus or minus 15 min. A slot on a round hour moves 3 to 12 min. Slots on second :00 move 1 to 59 s later. A slot in the past is clamped to now plus 5 to 59 s.
7. Without a behaviour profile: 30 percent of 12:00 slots move to about 13:15, and 20 percent of slots before 09:00 move to 09:00 plus 0 to 30 min.
8. At dispatch time the same policy is re-evaluated (`WarmupExecutionNotBefore`), so a queued task never runs on an old snapshot. It also checks pool eligibility and counts hourly and daily usage against the behaviour plan.

Behaviour plan (`app/behavior`): per mailbox, per local day, a deterministic roll (seeded by mailbox id and date, fixed draw order) of daily limit, hourly limit, work start, work end, lunch start and length, from configured ranges. Gap between sends is a triangular draw (average of two uniform draws) between a min and max gap. It can only delay or lower, never raise a cap.

Campaign path (`campaign_scheduler.go`, `send_plan.go`, `helpers.go`):

- Cap chain, each clamp only lowers: mailbox daily cap (default 50, consumer 20), campaign daily limit, campaign ramp level, graduation ceiling (2.1 cold ceiling), workspace risk multiplier (floor 1). The send plan reports which clamp decided (`capByMailbox`, `capByCampaign`, `capByRamp`, `capByGraduation`, `capByRisk`).
- Sender choice: weighted by `remaining * (1 + log2(warmupAgeDays + 1))`, times a per-sender weight 1 to 100. Other modes: least recently used and round robin, ties by a salted hash.
- Pool interval: window left divided by emails left, times a 0.55 to 1.45 draw, floor is mailbox gap divided by pool size.
- Jitter on the slot: plus or minus min(half the distance to the slot, 20) minutes. Not rounded to a 5 min grid.
- Send in recipient timezone: find a slot inside the recipient's preferred hours and legal for the sender, bounded to 8 probes and never past the campaign end date. If the calendars never meet it leaves the slot alone (otherwise the send would defer forever). Weekends can be avoided. Recheck 15 min.
- Retry: a send can be attempted 5 times (`CampaignSendMaxAttempts`). A reserved send with no worker answer is reclaimed after 30 min (`CampaignSendReclaimAfterMinutes`) only when no Message-ID was reported. Unknown-outcome holds show after 60 min. A mailbox with no live worker is rechecked after 5 min, a send in flight after 1 min.
- DST: `nextScheduleSlot` is tested across DST changes, skipped local times and every zone, and fails closed.

demail-next:

- Cold send claims due enrolments in SQL and sends inline. It has windows (`schedule.ts`), the weekly ramp, holidays, ESP matching, 5 attempts. It has no behaviour plan, no per-day volume factor, no gap draw, no second humanising, no pool interval, no weighted sender choice (check `run.ts` before relying on this, GAP: I read only constants and exports), no cap-clamp explanation.
- Warmup spacing is a fixed 4 min minimum plus 0 to 60 s, and start jobs are planned as time slots by SQL.

Decision: **ADAPT** the placement math, **PORT** the cap chain and its "limited by" labels, **IMPROVE** by making the pure parts shared between planner and executor.
Needs an always-on worker: none of this does, because placement only has to be correct at the minute a cron tick runs. The cost is granularity. The Go stack schedules each send at an exact second. A one-minute cron tick claims jobs whose `run_at` has passed, so sends move to the next tick and lose the sub-minute spread. Keep `run_at` randomised and accept tick granularity.
Target modules: `src/lib/send/pace.ts` (volume factor, gap draw, round-time and second humanising, `notBefore`), `src/lib/send/caps.ts` (the clamp chain returning `{cap, limitedBy}`), `src/lib/send/behavior.ts` (daily roll, only if a profile table is added).
Not worth porting: the 12:00 and before-09:00 curve (replaced by the behaviour plan), `resolveConflicts` (100-attempt loop that existed because the Go stack pre-books timers; a claim-time minimum gap check replaces it).

### 2.4 `internal/tasks` (warmup content and partner draw)

Partner selection (`email_task.go`):

- Candidates come from the pool, minus routing-rule exclusions (weight 0 removes the pair, it is not a weight, so a pool of one cannot override it).
- Buckets: rank 0 other workspace and not recent, rank 1 other workspace but used in the last 72 h or 3 or more times in 7 days, rank 2 same workspace and fresh, rank 3 same workspace and recent. Anyone already used today is out. The draw goes through buckets in order.
- Inside a bucket the weight is: `1/(1 + sends to that domain in 7 days)`, normalised so each provider group (Google, Microsoft, Yahoo, other) gets an equal share and each host an equal share inside its group. Then multiplied by: host placement penalty `1/(1 + 4 * junk rate)` when the sender has at least 5 verified deliveries to that host in 7 days (a free Gmail or Outlook.com sender instead gets `1 + 1.0 * rate` at the big three, because warming where it is junked repairs it), reciprocity boost `1 + 3 * starvation` (starvation 0 to 1, how far a partner is behind on what it sent), recipient filter penalty `1/(1 + 3 * junk)` for small hosts, arrival rate as a weight, and the customer rule multiplier.
- Each pick passes `CanParticipate` in the partner's own pool. A failure removes the candidate and the draw repeats, so the loop ends by exhaustion.
- A warning is logged under 8 participants.
- Inbound caps per recipient per day: twice its own daily sends, floor 10, ceiling 60. A free sender may use at most 75 percent of an inbox's daily cap. Free mailboxes join premium draws only after 3 days in the pool, and a free mailbox that was written to may write back for 14 days.
- A recipient is unreachable when at least 5 handed-off sends from at least 2 sender workspaces in 7 days never arrived (sends younger than 6 h do not count). An address that hard-bounced warmup stays out for 7 days unless mail verifiably arrives.

demail-next: random choice among active Google or Microsoft mailboxes of the same workspace, skipping the last 5 partners if possible. No provider balance, no host placement feedback, no reciprocity, no arrival signal, no routing rules.

Decision: **IMPROVE**. A single workspace of 3 to 10 mailboxes does not need most buckets, but provider balance (Google/Microsoft only here), recent-partner avoidance by 72 h, a 3-per-7-day cap per pair and the host placement penalty are cheap and fit.
- PORT: recent window 72 h, pair cap 3 in 7 days, used-today exclusion, domain inverse frequency, host placement penalty with the 5-delivery floor and the consumer-sender boost, reciprocity boost (computed from `warmup_messages` sent minus received per mailbox), exclusion routing rules.
- SKIP for now: free and premium tiers, borrowed and return-visit origins, cross-workspace buckets, recipient filter junk, unreachable-recipient logic across sender workspaces (single workspace has one sender org, so the "2 sender orgs" rule can never fire).
Target module: `src/lib/warmup/partners.ts` with `pickPartner(candidates, signals, rng)` pure and a small `loadSignals(admin, mailbox)` that does the reads.

Content (`warmup_content.go`, `warmup_lineage.go`, `warmup_library_*.go`):

- Library: 3 files of 22 conversations each. The library never runs dry: new threads prefer conversations neither mailbox saw within a repeat window, then the least recently seen. There is no lifetime exclusion.
- A thread's id is derived from theme and opening, so editing one retires it and in-flight threads close.
- Mature mailboxes (7 or more days of warmup) open 25 percent of new threads with their own running campaign copy, but only toward a recipient that files warmup mail out of its inbox. Never in the first 7 days.
- Wording check refuses text that calls itself simulated, diagnostic, hypothetical, fictional, automated, generated, a test message or a warmup. Library, AI bank and review must all pass.
- Opt-in per-mailbox filter tag is appended after linting to warmup a mailbox receives, off by default.
- Replies read the thread by stored conversation id, scenario version and rendering version, and refuse when the source changed.
- `warmup_prospect_replies.go` writes canned "prospect" answers (6 exchange types) for threads that opened with campaign copy.

demail-next: `pickThread({seenRecently, seenEver})` with a 60-day window, 4-turn threads, wording check, filter tag, `previousKeys` for edits. Library is 48 threads against 66 in the Go stack.

Decision: PORT the repeat-window rule (already there). **ADAPT** own-copy mixing as an opt-in setting (it needs the 7-day maturity rule and the "recipient files out of inbox" rule, else sales copy lands in someone's inbox). **SKIP** `warmup_prospect_replies.go`: it invents a prospect's answer, which conflicts with the rule that warmup content invents no relationships. IMPROVE the library by adding threads until it is above a floor test (`WARMUP_LIBRARY_FLOOR = 48` exists, so the floor is met, not exceeded). AI bank: **later**, behind the existing AI adapter, and it must pass `validateWarmupWording`.
Not ported: the Go filter-tag and folder default are brand-named. Demail must use its own marker text (rebrand rule) and its own default folder name.

Reconcilers (`warmup_reconciler.go`, `warmup_pool_reconcile.go`, `campaign_reconciler.go`):

- Every pass: recover abandoned preparations older than 10 min, recover unstarted dispatches (batches of up to `limit`, at most 10 batches), retire unknown sends permanently without replay or refund, re-enqueue tasks with no queue handle, then seed a chain for every mailbox that should warm but has none (limit 500).
- Pool membership reconcile evicts mailboxes that lost entitlement and moves mailboxes to the right pool; it does nothing when entitlement cannot be read.

Decision: **ADAPT**. demail-next has `plan_warmup_jobs()` idempotent on (mailbox, day, slot) and a lease by pushing `run_at` 10 min out. That replaces the queue-handle logic entirely. Keep the idea "an unknown send is never replayed": on an error after the provider accepted, mark the job `failed`, do not retry. Check `run.ts`: `retry` is returned for any thrown error that is not an auth error, so a failure after a successful send call could duplicate mail. **IMPROVE**: use `idempotencyKey: job.id` (already passed) and record the provider message id before any later step that can throw. Pool reconcile: **SKIP**.

Check and placement (`placement_task.go`, consumer `warmup_placement_sweep`, `warmup_filing_recovery`): Go claims uncounted receipts in batches of 2000 (20 batches max, 10 min grace) and files warmup mail into a dedicated folder, marks read, important and stars after a delay via a durable table (`warmup_engagement_poller`). demail-next checks placement 3 to 6 min after send, retries every 5 min up to 5 times, then marks `missing` and closes the thread, and rescues spam on Microsoft only. Decision: **ADAPT**. Gmail rescue needs the `gmail.modify` scope (roadmap says open). Engagement (read, star) is **SKIP** until rescue works, since it needs `gmail.modify` and Graph `Mail.ReadWrite`.

Recovery engagement (`warmupramp.RecoverySignals`): a sender is "recovering" when its band is watch or throttled, or it is a free Gmail or Outlook.com mailbox, or it backs a live campaign. Recovering senders have their mail answered first (`BoostedReplyRate` 60 percent minimum arrival chance) and rescued first. The deepest conversation is answered first. Decision: **ADAPT**. In a single workspace, apply it as: when a mailbox is in watch or throttled or backs a campaign, raise reply chance toward 60 percent and check placement sooner.

Mail retention (`consumer/warmup_mail_retention.go`): warmup mail is deleted from the mailbox after a window (default 30 days, minimum 3) in batches of 500 per run with a 40 s budget, and event rows after 365 days (minimum 30). The delete is sent before the row is retired, so a failed publish is offered again. Decision: **PORT** with a daily cron. demail-next `purge_old_events()` covers rows. GAP: provider-side deletion of warmup mail from the user mailbox is not in demail-next, and a full quota mailbox stops receiving.

### 2.5 `internal/jobs` and `internal/jobrun`

`jobrun.Loop(name, interval, enabled, fn)` registers a loop in a table, claims each slot with a compare-and-set on the stored due time, records start and finish, supports "run now" polled every 15 s, and offsets loops that share an interval by a hash of the name inside 45 s so a fleet does not stampede the database. The Go stack has 68 such loops across the backend and consumer. The ones in my area:

| Go job | Rule | Decision | demail-next |
|---|---|---|---|
| `warmup_generation` | AI conversation bank refill by cadence in hours | SKIP now | none, no AI bank |
| `warmup_operations` | operator alert, 6 h cooldown, every 5 min | SKIP | `/app/settings/health` covers it |
| `warmup_batch_poller` | polls batch AI jobs, 5 min | SKIP | none |
| `placement_poller` | inbox placement test results | ADAPT | `placement.ts` (warmup only). Seed tests are open |
| `email_verification` | verify queue | PORT (done) | `/api/cron/verify` |
| `delivery_evidence` | 7 day lookback, full pass daily | ADAPT | feeds consensus verification, open |
| `contact_mail_host` | cache provider of each contact, TTL in hours | ADAPT (partly done) | `esp-lookup.ts`, no cache table check, GAP |
| `contact_location` | location of contact | SKIP | holidays read the custom field |
| `mailbox_erasure` | lease 10 min, retry 2 min doubling up to 6 h, stale after 24 h | ADAPT | open: erasure of a mailbox and its contacts. Port the backoff numbers |
| `table_retention`, `audit_retention`, `form_events_retention`, `website_tracking_retention` | purge by age | PORT (done in `purge_old_events`) | verify the windows |
| `guardrail_sweep` | plan retention 14 days | SKIP | no guardrail plans |
| `trial_expiration`, `danger_zone`, `org_transfer_housekeeping` | billing and org lifecycle | SKIP | out of scope |
| `forms_domain_sweep` | custom form domains | SKIP | portal domain has its own recheck |

Decision for `jobrun`: **SKIP** the loop runner. Replace with (a) Supabase `pg_cron` for SQL and HTTP jobs (exists), (b) `cron_heartbeats` for HTTP jobs (exists). **IMPROVE**: SQL jobs write no heartbeat (documented gap), so the health page cannot show `demail-health`, `demail-segments`, `demail-campaigns`, `demail-purge`. Add a one-line `record_cron_heartbeat` call at the end of each SQL job body. Add a "run now" button on `/app/settings/health` that calls the same cron route with a signed owner session.

### 2.6 `internal/events`, `internal/infrastructure/eventbus`, `pubsub`, `kafka`, `codec`, `tasksched`, `leader`

Go uses Kafka or NATS JetStream for worker commands and results, Redis pub/sub for realtime, Postgres `tasks` rows polled every 1 s (batch 200) by `tasksched.Local` (or Cloud Tasks webhooks), and a Postgres advisory lock (`leader`) so one backend and one consumer run each loop.

Decision: **SKIP** the bus, codec and leader. Reasons: demail-next has no worker fleet to command, state is rows, and Supabase Realtime pushes row changes to the dashboard. The row-claim pattern (`claim_due_*` with `for update skip locked` and a lease) replaces both the queue and the leader. Keep the event type names only as the list of things a webhook can announce (outbound webhooks are open).
Only reason to revisit: the external poller (section 4) needs a way to tell the app "a reply arrived". Use a signed HTTPS call to a Next route, not a bus.

### 2.7 `internal/notify`

Platform mail transports: SMTP (with STARTTLS), a log transport that reports `Delivers = false` so callers know email flows cannot be relied on, and SES. Mail to the reserved `.invalid` domain is dropped so accounts that never receive mail do not create bounces. Outreach mail takes an explicit Reply-To. A boot preflight and an admin diagnostics endpoint describe the active transport.
demail-next: Resend only.
Decision: **ADAPT**. Add an SMTP transport next to Resend (nodemailer-free: a minimal SMTP client is not worth it, so use `nodemailer` only if SMTP is wanted; otherwise keep Resend and the manual mailbox path). PORT: the `.invalid` skip and the "does this transport really deliver" flag, shown on `/app/settings/health`. Templates were not read (GAP).
Target: `src/lib/email/transport.ts`.

### 2.8 `internal/client` (provider clients)

| Client | Does | demail-next | Decision |
|---|---|---|---|
| `goog` | send, history sync, labels, watch (Pub/Sub push), folder relay, warmup actions (file, rescue, read, star, delete), settings, token refresh | `gmail.ts`, `sync/gmail.ts` poll | ADAPT. Add `watch` as an accelerator later (roadmap lists it), `gmail.modify` for rescue |
| `msgraph` | send, delta sync, subscriptions, spam rescue, folder relay, sync identity | `graph.ts`, `sync/graph.ts` | ADAPT, same |
| `smtpimap/smtp` | submission, auth (incl. OAuth2), host pacing, sender limits, failure and reply-code classification, egress binding, unreachable detail | none | **IMPROVE via external poller** (4) |
| `smtpimap/imap` | fetch, envelope ladder, folders, IDLE watch, modseq search, login cooldown, append to Sent, Gmail engagement | none | external poller (4) |
| `mailtls` | TLS options incl. certificate trust choice | none | with the poller |
| `netbind` | bind outgoing connections to a local address | none | SKIP (no multi-IP hosts on Vercel) |

I did not read the SMTP or IMAP packages. Test file names suggest the rules to port are: reply-code classification into retryable or permanent, a login cooldown after repeated auth failures, host pacing, and masked-status handling for folders. Treat these as **GAP** until read.

### 2.9 `internal/infrastructure` and `internal/config`

| Go | Decision | demail-next equivalent |
|---|---|---|
| `kms` (AWS KMS or local master key, envelope DEKs) | SKIP | `secretbox.ts` HKDF from one key. Key rotation is a gap (no key id in the ciphertext, GAP: not checked) |
| `storage` (S3, filesystem, brokered) | SKIP | Supabase Storage (`form-files` exists) |
| `cache`, `pubsub` (Redis) | SKIP | Postgres rows and Realtime |
| `secrets`, `ssm` | SKIP | Vercel env |
| `apns` | SKIP | no mobile app in scope |
| `gtasks` | SKIP | pg_cron |
| `db` | SKIP | Supabase client |

### 2.10 `internal/sandbox`, `cmd/sandbox`, `cmd/seed`

The sandbox seeds a showcase workspace whose mailboxes really send (SMTP to Mailpit) and sync (IMAP from Dovecot), plus a simulator that plays "the internet": routes captured mail into recipient inboxes, hits tracking pixels, clicks tracked links, writes replies as seeded contacts. The Mailpit Read flag is the cursor, so a restart repeats nothing. Persona text in `personas.go` was not read (GAP).
Decision: **ADAPT**. demail-next has no fake provider. Add `src/lib/mail/fake.ts` (a `Provider` that stores sent mail in a table) and `scripts/simulate.ts` that reads that table and calls the real `/api/t/o`, `/api/t/c` routes and inserts replies. This is what makes end-to-end tests possible without a Google or Microsoft account, and it is what the roadmap's "sandbox plus fakes" row needs.

### 2.11 `cmd/*` and `internal/cli`

| Go binary | Role | Decision | demail-next |
|---|---|---|---|
| `cmd/backend` | API, migrations on boot, all loops | SKIP | Next app plus `pg_cron` |
| `cmd/worker` | holds mailbox connections, sends, syncs, heartbeats (capacity from memory with `auto`) | SKIP, replaced by cron routes. Optional poller (4) | none |
| `cmd/consumer` | handles worker results and all the sweeps | SKIP | cron routes |
| `cmd/forms` | public form pages on their own origin, no DB | SKIP | `/f/[slug]` route (own-origin isolation is a gap: forms share the app origin, so a stored-XSS bug in a form page would sit next to the session cookie, mitigate with CSP) |
| `cmd/migrate` | migrations | SKIP | `supabase db push` |
| `cmd/seed`, `cmd/sandbox` | demo data | ADAPT (2.10) | |
| `cmd/updater` | self-update of the fleet | SKIP | redeploy |
| the operator CLI under `cmd/` (brand-named binary) | direct-DB operator commands (status, setup-link, user, org export or import, keys, backup, fleet), plus API commands | ADAPT as `demailctl` (rebrand rule) | none. Minimum useful set: `status`, `user create`, `user reset-password`, `org export`, `org import`, `keys check`. Needs a service-role connection, so it is a Node script in `scripts/`, not a route |
| `cmd/cli` + `internal/cli` (REST client, device login, aliases, output formats, update check) | `demail` CLI over the public API | **later**. demail-next has no public REST API yet (only cron, webhook, form, tracking routes), so there is nothing to call |

## 3. Retry and backoff reference

| Case | Go stack | demail-next | Action |
|---|---|---|---|
| Campaign send attempts | 5 | 5 | match |
| Retry delay | provider-dependent (read in the SMTP failure classifier, GAP) | 5 min flat, or `retryAfterMs` | add exponential with cap |
| Warmup job attempts | tasks re-planned by reconciler | 3 attempts, 10 min | match intent |
| Check retry | placement sweep with 10 min grace | 5 min, 5 tries, then `missing` | fine |
| Stuck send | reclaim after 30 min with no Message-ID, otherwise held | none | **IMPROVE**: add a sweep for jobs left `running` after the lease |
| Mailbox erasure | lease 10 min, retry 2 min to 6 h, stale 24 h | none | port numbers |
| Dead-letter retry | `dlq_retry` loop | none | not needed, no queue |
| Auth failure | mailbox set to disconnected | same | match |

## 4. Optional external poller design (SMTP and IMAP, push, long checks)

Why: IMAP IDLE and SMTP submission need sockets that live longer than a Vercel function and cannot run in Supabase Edge Functions.

Design, kept optional so a Google and Microsoft only install needs nothing:

- One small Node process (`poller/`, Dockerfile, runs on any VPS, Fly, Railway or a home box). It holds no state of its own and no mailbox password at rest.
- It authenticates to the database with a restricted Postgres role or a service key, and to the app with an HMAC token (`POLLER_TOKEN`).
- Loop: call `claim_poller_work(poller_id, batch)` (new SQL function, `for update skip locked`, lease 10 min, returns mailboxes of provider `imap` plus due send jobs for them). For each mailbox: fetch the sealed credential through `POST /api/poller/credentials` (the app opens the secretbox and returns it over TLS for that mailbox only, with a rate limit and an audit row), then run sync (IMAP UID or MODSEQ since the stored cursor) or send (SMTP).
- Results go back through `POST /api/poller/result` with a body-signed HMAC. The route reuses the existing `sync/match.ts`, `sync/classify.ts` and `send/run.ts` logic so no mail rules are duplicated.
- IDLE is an accelerator: on a new message the poller calls `POST /api/poller/wake` and the app runs the normal sync for that mailbox. Without IDLE it polls every 60 s.
- Heartbeat: the poller upserts a row in `poller_nodes` every 30 s. The health page shows it. A mailbox whose poller is silent for 10 min shows "poller offline" instead of a silent failure.
- Scale: add a second poller, the claim function spreads work. This replaces the Go fleet and `dead_worker` evacuation (10 min grace) with a lease.
- Security: the credential endpoint is the most sensitive route in the app. Require a per-poller key, IP allowlist option, per-mailbox call budget, and never log bodies. The poller keeps credentials in memory only.
- Fallback when no poller is configured: IMAP mailboxes are shown as "needs poller" and cannot be connected.

## 5. Go tests worth porting (as test cases)

Format: name, input, expected. Put these in `tests/` for the pure modules named. Write them in Vitest.

Warmup volume (`src/lib/warmup/ramp.ts`)

1. `target day 0`: base 10, inc 1, max 40, days 0, warming. Expect 10.
2. `target day 5`: same, days 5. Expect 15.
3. `target capped at max`: days 500. Expect 40.
4. `target in campaign`: warming, days 500, in campaign. Expect 5.
5. `target monitor lane`: not warming, in campaign. Expect 5.
6. `soft cut on one placement`: target 20, one placement 10 h ago, healthy. Expect 15.
7. `soft cut floors at 1`: target 1, one placement. Expect 1.
8. `days frozen inside the window`: start day 0, placement day 5, now day 6, freeze 72 h. Expect 5.
9. `days resume from held level`: same placement, now day 9. Expect 6.
10. `overlapping freezes count once`: placements day 5 and day 5.04, now day 20. Expect 16.
11. `placement before warmup start ignored`: placement 2 days before start, now day 10. Expect 10.
12. `adding a placement never raises days`: add one placement per day for 20 days, now day 30. Expect a non-increasing sequence.
13. `throttled halves, keeps a heartbeat`: target 1, throttled. Expect 1.

Reply share (`ramp.ts`)

14. `reply due when behind`: target 30, sent 19, replied 2. Expect true.
15. `reply not due when one more overshoots`: target 30, sent 10, replied 3. Expect false.
16. `target above 100 reads as 100`: target 150, sent 1, replied 1. Expect true.
17. `chance while due`: target 30, due. Expect 0.45. Target 100, due. Expect 1.

Health bands (`src/lib/warmup/bands.ts`)

18. `placement under sample is healthy`: 19 judged, 50 percent spam. Expect healthy.
19. `placement watch at 10`: 20 judged, 2 spam. Expect watch.
20. `throttled holds until 15 percent`: prior throttled, rate 16 percent. Expect throttled. Rate 14. Expect watch.
21. `watch lifts below 7.5`: prior watch, rate 8 percent. Expect watch. Rate 7. Expect healthy.
22. `complaint below sample ignored`: 99 delivered, 1 percent complaint. Expect healthy.
23. `bounce block`: 100 delivered, 10 percent bounce. Expect blocked for 30 days (only if blocked states are ported, else paused).
24. `re-entry probation`: block expired, clean metrics. Expect throttled for 3 days.

Scheduler pacing (`src/lib/send/pace.ts`)

25. `volume factor is stable within a day and varies across days`: same mailbox and date twice. Expect equal. 60 dates. Expect values in [0.6, 1.10] and not all equal.
26. `humanise seconds moves :00`: slot at hh:mm:00. Expect 1 to 59 s later. Slot at :17. Expect unchanged.
27. `notBefore clamps the past`: candidate 10 min ago. Expect now plus 5 to 59 s.
28. `pool interval fills the window`: 600 min left, 100 emails, draw 0.5, gap 60, pool 1. Expect 6 min. Gap floor 600, pool 2, window tiny. Expect 300 s floor.
29. `slot across DST`: window 09:00 to 17:00 in Europe/Budapest, from the Saturday before the spring change. Expect Monday 09:00 local. Window start in a skipped local hour. Expect the next valid moment, never in the past.
30. `recipient slot never outlives end date`: preferred hour after campaign end. Expect no slot (null), the send is left alone.

Also port (name only, Go): `TestPickWeightedPartnerBalancesProviderGroupsBeforeHosts`, `TestReciprocityBoostFavoursTheStarvedInbox`, `TestSelectWarmupPartnerHonoursAnExclusionAgainstTheOnlyCandidate`, `TestHostPenalty_ConsumerSenderWarmsWhereJunked`. Count of cases above: 30.

## 6. Priority build list

1. **P0** `ramp.ts` pure module with the 13 ramp cases and the soft cut plus freeze (2.1). Fixes the biggest safety gap: warmup keeps climbing while mail lands in spam.
2. **P0** Make the warmup executor safe against duplicates: record the provider id before anything that can throw, never retry after the provider accepted (2.4).
3. **P0** Heartbeat for SQL cron jobs and a stuck-job sweep (2.5, section 3).
4. **P1** Placement ladder with hysteresis and re-entry probation in `refresh_mailbox_health` (2.2).
5. **P1** `partners.ts`: provider balance, 72 h recent window, pair cap, host placement penalty, reciprocity (2.4).
6. **P1** `pace.ts` and `caps.ts` with "limited by" text on the campaign page (2.3).
7. **P1** Fake provider and simulator for end-to-end tests (2.10).
8. **P2** Reply-share controller and recovery engagement (2.4).
9. **P2** SMTP and IMAP through the optional poller (section 4).
10. **P2** `demailctl` operator script, then a public API and `demail` CLI (2.11).
11. **P2** Gmail `watch`, Graph subscriptions, `gmail.modify` rescue (2.8).

## 7. Risks

- Warmup between mailboxes of one workspace gives providers a closed loop. The Go stack mitigates it with a large cross-workspace pool, which a self-host does not have. Do not promise placement gains (the Go rules forbid claiming that wording or checks guarantee inbox placement).
- Cron tick granularity (1 min) removes the exact-second spread. It is a pattern risk, not a correctness one.
- Two copies of the ramp (SQL planner and TypeScript) will drift. Pick one.
- Porting health states beyond the four in the schema is a migration with check constraints on `mailbox_health.band`. The previous release must keep working: add values first, readers second, writers last (rollback rule in the Go repo's own notes).
- The poller's credential endpoint is a high-value target. Treat it as a separate security review item.
- Some rows say GAP. Do not build from them without reading the Go source named there.
- I did not run any Go or TypeScript code. Numbers come from reading source and test files only.
