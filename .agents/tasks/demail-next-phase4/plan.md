# Implementation Plan: demail-next run 4 (warmup openers, Phase 2 part 1)

Base sha: c506e7ba81ddf9713eb3da28bd0985bb744cdcfa on `main`. Project: /Users/martondeak/Developer/demail/demail/demail-next (main checkout, no worktree). FEAT artifacts: `task-demail-next-phase4-campaign-variants-analytics/` next to this file (`context.json`, `features/FEAT-001..004.json`).

## Decisions

### Phase built and why
`docs/ROADMAP.md` lists Phase 2 (richer campaigns) as unfinished and says twice "Next: Phase 2 (richer campaigns)"; the README release line says the same. Phase 5 (data, AI and channels) is where AI writing, CRM sync, forms and agencies live, and it is ordered after Phase 2. The task says to follow the ROADMAP when it differs from the summary, so this run builds **Phase 2, part 1**. Phase 2 also uses the open, click, reply and bounce events that earlier runs shipped, so it builds on finished work.

### Subset for this run
Shipped now:
- A/B/Z variants for email steps with per-variant results.
- Campaign analytics per step, per variant and per mailbox.
- Test send of a saved step or variant.
- A pre-launch review that lists blank merge fields, unsubscribed and suppressed leads, and sender problems.

Deferred to ROADMAP (Phase 2 "Still open"):
- Branching steps (opened, clicked, replied) and subsequences. These need a step graph instead of positions, and they change the claim loop.
- Attachments. These need Storage, size limits under the Vercel body limit, and MIME parts for three providers.
- Promoting the winning variant automatically.

### Deferred: AI, CRM, forms, agencies (decisions recorded for Phase 5 part 1)
None of these is built in this run, so the run adds no AI provider, no CRM and no env var. The choices below go into ROADMAP Phase 5 as the part 1 plan:
- **AI provider.** One OpenAI-compatible chat completions adapter, configured with a base URL and a model, so OpenAI, OpenRouter, Groq or a local Ollama all work.
- **AI keys.** Each workspace brings its own key, sealed by the app with secretbox under a new domain-separated key and stored in a service-only table. An optional instance key env var covers single-tenant self-hosts. Paid AI calls are off by default.
- **AI sending.** AI drafts and replies are never sent until a member approves them. Auto-send stays off by default.
- **CRM.** HubSpot comes first. Then hosted forms, then agencies and white-label.

### Migrations (after the highest, 20260101001400_warmup.sql)
- `20260101001500_campaign_variants.sql` (FEAT-002) adds:
  - the table `campaign_step_variants`
  - the nullable `messages.variant_id`, with composite FK `on delete set null (variant_id)`
  - a partial index on `variant_id`.
- `20260101001600_campaign_reports.sql` (FEAT-003) adds three functions and no table: `campaign_message_stats`, `campaign_blocked_enrollments` and `campaign_missing_merge_fields`. All three are `security invoker`, revoked from public and anon, and granted to authenticated and service_role.

Both migrations are additive. The previous release ignores the new table and column, and a rollback keeps every row. Version window: N-1 app on the N schema works.

### RLS for new org-owned tables
- `campaign_step_variants` (the only new table):
  - `enable row level security`
  - `campaign_step_variants_select` using `public.is_org_member(organization_id)`
  - `_insert` with check `is_org_member`
  - `_update` using and with check `is_org_member`
  - `_delete` using `is_org_member`

  These are identical to `campaign_steps`. The table has composite FK `(step_id, organization_id)` to `campaign_steps`, `unique (id, organization_id)` and `unique (step_id, label)`.
- The new functions are security invoker, so the existing select policies on `messages`, `tracking_events`, `delivery_events`, `threads`, `thread_messages`, `campaign_contacts`, `contacts` and `suppressed_recipients` scope their rows.

### New env vars
None. The test send reuses the existing mail stack. README's env table and `.env.example` stay unchanged.

### Behavior choices
- **Variant A.** Variant A is the step's own subject and body, so a campaign with no variants sends exactly what it sends today, with `variant_id` null.
- **Variant pick.** `pickVariant(enrollmentId, stepId, activeVariantsByLabel)` takes sha256 of `enrollment:step` modulo (n + 1), where 0 means A. The split is even and deterministic, so a retry renders the same variant. The idempotency key is unchanged.
- **Variant format and editing.** Variants are plain text (subject and body). They can only be edited while the campaign is not active, the same rule as steps. Deleting a variant that has already sent sets `active = false` (archived), so its results keep their label.
- **Reply attribution.** A thread's first reply is credited to the last campaign message sent to that contact at or before the reply. Only Google and Microsoft mailboxes report replies.
- **Bounce attribution.** Bounces per message come from `delivery_events.message_id`.
- **Review does not block launch.** The review is informational. Launch keeps its two checks. The sender keeps failing enrollments with blank merge fields and stopping suppressed ones.
- **Test send.** A test goes only to the signed-in member's own email and the subject starts with `[Test]`. It has no tracking and writes no `messages` row. Its unsubscribe links point at `/unsubscribe/preview` and `/api/unsubscribe/preview`, which fail token verification. Its idempotency key is per minute, so Resend drops double clicks. It is allowed while the campaign is active.

## Part 1: warmup opener variation

**Today.** The 48 threads in `src/lib/warmup/library/*.ts` open `turns[0]` with "Hi" in 18 threads, a bare "{{to_first}}," in 16 and "Hello" in 11. The other three use Morning, Hey and Good afternoon.

**How IDs are derived.** `keyOf` in `library/index.ts` takes the first 12 hex characters of `sha256(theme + subject + turns[0])`. `warmup_threads.library_key` stores that key, and three things depend on it:
- `doReply` in `run.ts` (line ~217) finds the entry with `library.find(t => t.key === thread.library_key)`. If no entry matches, it closes the thread with "Thread cannot continue".
- The 60-day repeat window in `doStart` is keyed on `library_key`.
- `pickThread` uses the same keys for its least-recently-seen fallback.

If we edited the openers with no other change, every open thread on an edited entry would close silently at its next reply. The edited threads would also look unseen, so a mailbox pair could get a reworded copy of a conversation it saw days ago.

**Chosen approach.** We keep the derived key and add an optional `previousKeys?: string[]` to `WarmupThread`. Each edited thread lists its old key there. Three places use it:
- `findThread(key)` matches either the current key or a previous key, and `doReply` uses it.
- `pickThread` treats a thread as seen when any of its keys was seen.
- New threads store the new key.

With this, threads in flight continue with their unchanged `turns[1..3]`, and repeat history holds.

**Alternatives considered:**
- Accepting retirement would close threads in flight and weaken the repeat window.
- Excluding the greeting from the hash would change every key at once.
- A separate alias map would duplicate keys away from the threads they belong to.

**Target spread.** No greeting form is used by more than 8 of the 48 threads, and there are at least 7 forms. FEAT-001 has the exact mix, including openers with no greeting at all. Subjects and `turns[1..3]` do not change, and every text still passes `validateWarmupWording`.

**Check script.** `/tmp/demail-check/openers.mjs` lives outside the repo. It fails today with "a greeting is used by 18 threads". The pre-edit key snapshot is already at `/tmp/demail-check/keys-before.json`, and the script checks each changed key against `previousKeys`.

## Items

- [ ] 1. FEAT-001: vary warmup openers with previousKeys aliases.
      Add `previousKeys` to `WarmupThread`, add `findThread`, make `pickThread` alias-aware, and switch `doReply` to `findThread`. Then edit the `turns[0]` greetings to the target spread and add the old key to each edited thread.
      Files: demail-next/src/lib/warmup/types.ts, library/index.ts, library/{work-planning,scheduling,vendors-and-orders,events-and-travel,creative-and-craft,everyday-life}.ts, demail-next/src/lib/warmup/run.ts
      Verify: `node /tmp/demail-check/openers.mjs` prints OK; `cd demail-next && pnpm typecheck && pnpm lint` pass. Commit.

- [ ] 2. FEAT-002: A/B variants (migration 001500).
      Add the table, RLS, `messages.variant_id`, types, `src/lib/send/variants.ts` (`pickVariant`), variant loading and rendering in `runSendTick`, the add, update and delete-or-archive actions, and variant forms with previews on the campaign page.
      Files: supabase/migrations/20260101001500_campaign_variants.sql, src/lib/database.types.ts, src/lib/send/variants.ts, src/lib/send/run.ts, src/app/app/campaigns/actions.ts, src/app/app/campaigns/[id]/page.tsx
      Verify: `/tmp/demail-check/phase4.mjs` (copied from mig.mjs, assertions in FEAT-002) passes; `pnpm typecheck && pnpm lint` pass. Commit.

- [ ] 3. FEAT-003: reports (migration 001600). Depends on 2.
      Add the three security invoker functions, their types, `requiredFields` in merge.ts, and the By step (with variant rows) and By mailbox tables in the campaign Results card.
      Files: supabase/migrations/20260101001600_campaign_reports.sql, src/lib/database.types.ts, src/lib/merge.ts, src/app/app/campaigns/[id]/page.tsx
      Verify: the phase4.mjs data checks in FEAT-003 pass; `pnpm typecheck && pnpm lint` pass. Commit.

- [ ] 4. FEAT-004: pre-launch review, test send, docs. Depends on 2 and 3.
      Add `src/lib/send/test-send.ts`, the `sendTestStep` action, test-send forms and a Review link on the campaign page, and the new review page. Update README (features, release line, two new sections, Warmup note) and ROADMAP (Phase 2 shipped and still open, Next is Phase 5 part 1, the Phase 5 part 1 decisions above).
      Files: src/lib/send/test-send.ts, src/app/app/campaigns/actions.ts, src/app/app/campaigns/[id]/page.tsx, src/app/app/campaigns/[id]/review/page.tsx, README.md, docs/ROADMAP.md
      Verify: `pnpm install && pnpm typecheck && pnpm lint` pass; phase4.mjs still passes; the diff has no em dashes and no fork-origin name. Commit.

Every commit uses a `feat: <long specific line>` subject with no body and no attribution, staged with `git add demail-next` only. Never push.

## Digest

Verified on the base commit: `pnpm typecheck` and `pnpm lint` pass in demail-next. `node /tmp/demail-check/mig.mjs` applies all 15 migrations on pglite with RLS on every table. `node /tmp/demail-check/openers.mjs` runs: 48 threads, 0 refused, 48 unique keys, failing only on the greeting spread. The repo has no automated tests, and tests are opt-in, so no test covers any of these files. The checks are typecheck, lint and the /tmp scripts.

- **src/lib/warmup/types.ts**: `WarmupThread = { theme; subject; turns: [string, string, string, string] }`. Add `previousKeys?: string[]`.
- **src/lib/warmup/library/index.ts**:
  - `keyOf(t)` = sha256(theme + subject + turns[0]).slice(0, 12).
  - `build()` skips threads that fail the wording check.
  - `pickThread({ seenRecently: Set<string>, seenEver: Map<string, number> })` picks randomly among threads not in seenRecently, else the one with the smallest seenEver.
  - Add `findThread`.
- **src/lib/warmup/run.ts**: `doReply` has `const entry = library.find((t) => t.key === thread.library_key);` and closes the thread when it is missing. `doStart` builds seenRecently and seenEver from `warmup_threads.library_key` (60-day window) and inserts `library_key: picked.key`.
- **library/<theme>.ts**: `export const threads: WarmupThread[] = [{ theme, subject, turns: [...] }]`, 8 threads per file.
- **supabase/migrations/20260101000400_campaigns.sql**:
  - `campaign_steps` has `unique (id, organization_id)`, the triggers `campaign_steps_updated_at` and `campaign_steps_org_immutable`, and four `is_org_member` policies (the pattern to copy).
  - `messages` has composite FKs with `on delete set null (col)` and `revoke insert, update, delete ... from anon, authenticated`.
- **supabase/migrations/20260101001200_tracking.sql**:
  - `campaign_engagement(p_campaign)` is the security invoker pattern to copy, including its grants.
  - `tracking_events(message_id, type, counted)` has the index `tracking_events_message_idx`.
  - `messages` has `unique (id, organization_id)`.
- **supabase/migrations/20260101001300_deliverability.sql**: `delivery_events(message_id, type 'bounce'|'complaint')` has the unique index `(message_id, type)`.
- **threads and thread_messages (000900)**: `threads` has nullable `contact_id` and `campaign_id`. `thread_messages` has `kind in ('reply','auto_reply','bounce','sent')` and `sent_at timestamptz not null`.
- **contacts (000200)**: `custom_fields jsonb not null`, an object. `subscribed boolean`.
- **suppressed_recipients (000500)**: unique on `(organization_id, lower(email))`, with `expires_at` nullable.
- **src/lib/database.types.ts**: hand-written. `campaign_steps` sits at line ~316 and `messages` at line ~430 (the Row has no variant_id yet). `Functions` starts at line ~1038, where `campaign_engagement` returns `{ sent; opened; clicked; replied; bounced }[]`.
- **src/lib/send/run.ts**:
  - `loadCampaign(id)` caches `{ campaign, steps, mailboxes }`.
  - The email path renders `step.subject`, `step.body_plain` and `step.body_html` with `renderTemplate(..., contactData(contact))`.
  - The key is `${e.id}:${step.position}`. The sent insert into `messages` happens after `sendThrough` and carries `id: messageId`.
  - The footer text is `To stop receiving these emails: ${link}`, with an HTML `<p ...><a href>Unsubscribe</a></p>`.
  - `htmlFromPlain` calls `linkifyPlain(text, wrap)`.
- **src/lib/merge.ts**: `TOKEN` is a global regex `{{name|fallback}}`. It also has `MERGE_FIELDS`, `SAMPLE_CONTACT`, `contactData` (custom fields first, then standard fields override) and `renderTemplate`, which returns `{ ok, text } | { ok: false, missing }`. Add `requiredFields`.
- **src/lib/mail/send.ts**: `sendThrough(admin, mailbox, mail)` sends Resend mail through `sendMail`, which always sets List-Unsubscribe from `oneClickUrl`. Google and Microsoft go through guard, and `MailAuthError` is rethrown.
- **src/lib/mail/manual.ts**: the suppression lookup pattern is `suppressed_recipients` filtered by `organization_id` and `email`.
- **src/app/app/campaigns/actions.ts**:
  - Helpers: `back(id, key, message)`, `editableCampaign(id)`, `stepsEditable(id)` (refuses while active) and `stepSchema`.
  - Actions: `addStep`, `updateStep`, `deleteStep`, `moveStep`, `launchCampaign` (checks for an email step and a sender) and `enrollContacts`.
- **src/app/app/campaigns/[id]/page.tsx**:
  - `EmailFields({ subject, body, name })` includes `MergeInsert`.
  - The `Promise.all` loads steps, mailboxes, selected senders, labels, enrollments, the sample contact and `campaign_engagement`.
  - There are cards for Results, Steps, Senders, Contacts and Settings. `locked = status === 'active'`.
- **src/app/app/unibox/actions.ts**: the pattern for sending from a Server Action is `createAdminClient()` after org-scoped reads through `getOrgContext().supabase`.
- **src/app/unsubscribe/[token]/page.tsx and api/unsubscribe/[token]/route.ts**: an invalid token renders "This unsubscribe link is not valid." or a 400, which is why the test-send placeholder links are harmless.
- **README.md and docs/ROADMAP.md**: the README release line reads "This release builds roadmap Phase 4 part 1 ...; Phase 2 (richer campaigns) is next". ROADMAP has "Next: Phase 2" under Phase 3 and under Phase 4.
