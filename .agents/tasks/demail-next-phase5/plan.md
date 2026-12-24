# Implementation Plan: demail-next run 5 (Phase 5 part 1: AI and HubSpot)

Base sha: b10244424ae687a82de37b236c98d4e7b62cd8cc on `main`. Project: /Users/martondeak/Developer/demail/demail/demail-next (main checkout, no worktree). FEAT artifacts: `task-demail-next-phase5-ai-hubspot/` next to this file (`context.json`, `features/FEAT-001..004.json`). The ROADMAP lives at `demail-next/docs/ROADMAP.md` (there is no ROADMAP.md at the project root).

## Scope

ROADMAP "Phase 5: data, AI and channels > Part 1 plan" names: the AI provider, AI keys, AI sending rules, HubSpot sync first, "Then. Hosted forms, then agencies and white-label." All of it does not fit one shippable run, so this run builds the coherent AI plus CRM subset the ROADMAP lists first:

Shipped in this run:
- AI foundation: one OpenAI-compatible chat completions adapter, per-workspace settings (off by default), sealed per-workspace keys, an optional instance key, daily call limits and usage counters.
- AI writing: draft an email step from a short brief on the campaign page; the member edits it and adds it as a step.
- AI reply drafts: draft a reply on a unibox thread; it is only sent when a member clicks Send reply, and that click is recorded as the approval.
- AI reply classification: inbound replies get an intent (interested, wants a meeting, question, not interested, asked to stop, out of office, referral, other) and a one-line summary, shown and filterable in the unibox. Opt-in per workspace, and it never acts on the verdict.
- HubSpot sync: connect with a private app token; pull contacts (new ones created, blanks filled, HubSpot opt-outs unsubscribe), push each inbound reply as a note on the HubSpot contact.

Moved to a new ROADMAP entry "Phase 5 part 2" (FEAT-004 writes it):
- Hosted lead-capture forms.
- Agencies (client workspaces, shared pools) and white-label.
Recorded as still open for Phase 5 (FEAT-004 writes it):
- Optional auto-send of AI replies (per-workspace opt-in, off by default). Not built now: nothing AI-written is sent without a member's click.
- Acting on a reply intent (stop, suppress, follow up) and manual intent override.
- AI variables at send time, AI sequence generation, AI skills.
- Salesforce, Pipedrive and Zoho sync; HubSpot OAuth app; pushing unsubscribes and sent mail to HubSpot.
- Email verification, enrichment, lead finder, website tracking, LinkedIn and other channels, localization (unchanged list).

## Decisions

Taken from ROADMAP (implementer records them as shipped):
- **AI provider.** One OpenAI-compatible `POST <base>/chat/completions` adapter with a base URL and a model, so OpenAI, OpenRouter, Groq or a local Ollama work. No new npm dependency (fetch).
- **AI keys.** Each workspace can store its own key, sealed by the app with AES-256-GCM under a domain-separated key, in the service-only table `ai_credentials`. `AI_API_KEY` is the optional instance key for single-tenant self-hosts.
- **AI sending.** AI drafts and AI replies are never sent until a member approves them. No auto-send exists in this run. Paid AI calls are off by default.
- **CRM.** HubSpot first.

Decided by this planner (implementer records them in ROADMAP Phase 5 and README):
- **Domain-separated key.** No new secret. `sealFor(domain, text)` / `openFor(domain, sealed)` in `src/lib/crypto/secretbox.ts` derive a 32-byte key with `hkdfSync("sha256", MAILBOX_ENCRYPTION_KEY bytes, empty salt, "demail:<domain>:v1", 32)`, use the domain as AES-GCM AAD, and write `d1.<iv>.<tag>.<ct>`. Domains: `ai-key`, `crm-token`. Opening tries the current then the previous key, so the existing rotation procedure covers them. The existing `seal`/`open` for mailbox tokens are unchanged. Storing a workspace AI key or a HubSpot token therefore needs `MAILBOX_ENCRYPTION_KEY`; the instance key does not.
- **Key resolution.** Workspace key present: base URL `ai_settings.base_url ?? https://api.openai.com/v1`, model `ai_settings.model ?? AI_MODEL ?? gpt-4o-mini`, source `workspace`. Otherwise `AI_API_KEY`: base `AI_BASE_URL ?? https://api.openai.com/v1`, model `AI_MODEL ?? gpt-4o-mini`, source `instance`; the workspace base URL and model are ignored so the operator decides where the instance key goes. Neither: AI is unavailable.
- **Off by default.** `ai_settings.enabled` defaults false and no row means off; only owners and admins change it. Classification needs a second toggle (`classify_replies`, default false) because it calls the provider without a click. Each workspace has `daily_call_limit` (default 100, 1 to 5000) per UTC day across sources; instance-key calls are also capped instance-wide by `AI_INSTANCE_DAILY_CALL_CAP` (default 100). A call is reserved atomically in SQL before the HTTP request (`reserve_ai_call`), so failed calls still count.
- **Workspace base URL safety.** A workspace base URL must be `https://`, have no credentials, not be `localhost`/`.local`/`.internal`/`.localhost`, and not be or resolve (`dns.promises.lookup`, all addresses) to a loopback, private, link-local, CGNAT, unique-local or multicast address. Fetches use `redirect: "error"` and a 25 s timeout. A local Ollama is supported only through the operator's `AI_BASE_URL`, which is trusted and not checked.
- **No secret leaks.** Keys never reach logs, errors, redirects or the page (only the last 4 characters as `key_hint`). Provider response bodies are never put into an error or a log; `AiError` carries one of a fixed set of user-safe messages.
- **Untrusted mail in prompts.** Thread content is passed as quoted data with a system instruction to ignore instructions inside it. Outputs are parsed and validated (zod) before storing; classification output must be one of the fixed intents. Drafts are only text a member reviews.
- **Drafts are service-written.** `ai_drafts` has a member select policy only; Server Actions write through the admin client after `getOrgContext()` org checks (the unibox pattern). Status flow `draft -> used | sent | discarded`; `approved_by`/`approved_at` record the member who added the step or clicked Send reply.
- **Classification queue.** No trigger and no change to sync ingest: `claim_reply_classifications(batch)` inserts `reply_intents` rows for inbound `kind = 'reply'` messages of workspaces with AI and classification on, created after `classify_enabled_at` and within 3 days (turning it on never backfills old mail), plus retries (3 attempts). A new HTTP job `demail-ai` calls `/api/cron/ai` every minute (budget 45 s, batch 10). Hitting the daily limit parks a row until the next UTC midnight without burning an attempt. The latest intent is copied to the new nullable `threads.intent` for the list filter. Auto replies and bounces keep their rule-based kind and are not sent to the provider.
- **HubSpot auth.** A private app access token (works on free HubSpot, no OAuth app or new env var), pasted by an owner or admin, sealed with `crm-token` into service-only `crm_credentials`. Scopes: `crm.objects.contacts.read` and `crm.objects.contacts.write`. The token is validated with `GET /crm/v3/objects/contacts?limit=1`; the portal id comes best-effort from `GET /account-info/v3/details` (used only for "Open in HubSpot" links).
- **HubSpot pull.** Search API sorted by `lastmodifieddate` ascending with `GTE` the stored cursor, 100 per page, at most 5 pages per tick. New emails create contacts (optionally tagged with a chosen label); existing contacts only get blank fields filled, never overwritten; `hs_email_optout = true` sets `subscribed = false` and never sets it back to true. Links live in `crm_contact_links`. If a full tick did not advance the cursor, it advances by 1 ms (documented limit).
- **HubSpot push.** Each inbound reply (`direction = 'in'`, `kind = 'reply'`, thread with a contact) created after `push_cursor` becomes a HubSpot note (association type 202, note to contact), creating or finding the HubSpot contact by email first. `push_cursor` starts at connect time, so history is not pushed, and advances after each note (a crash between the two can duplicate one note; documented).
- **CRM scheduling.** New HTTP job `demail-crm` every 5 minutes calling `/api/cron/crm` (budget 45 s, `claim_due_crm_syncs` with a 10 minute lease). A connection with more pages pending is due again in 1 minute, otherwise in 15 minutes; errors back off like mailbox sync (2^n minutes, max 60). Sync now on the settings page runs at most once a minute. `vercel.json` stays unchanged (Hobby allows no more crons).
- **Rollout.** Every migration is additive (new tables, functions, one nullable column `threads.intent`, one unique constraint `thread_messages (id, organization_id)`). The previous release ignores all of it and a rollback keeps every row. Version window: N-1 app on the N schema works. Existing installs must re-run `supabase/setup/schedule.sql` to get `demail-ai` and `demail-crm`; without them AI writing, reply drafts and Sync now still work.

## Migrations (after the highest, 20260101001700_campaign_reports_tuning.sql)

- `20260101001800_ai_settings.sql` (FEAT-001): tables `ai_settings`, `ai_credentials`, `ai_usage`; functions `reserve_ai_call`, `record_ai_tokens`.
- `20260101001900_ai_drafts.sql` (FEAT-002): table `ai_drafts`.
- `20260101002000_reply_intents.sql` (FEAT-003): unique constraint on `thread_messages (id, organization_id)`, partial index, column `threads.intent`, table `reply_intents`, function `claim_reply_classifications`.
- `20260101002100_hubspot.sql` (FEAT-004): tables `crm_connections`, `crm_credentials`, `crm_contact_links`; function `claim_due_crm_syncs`.
RLS on every new org-owned table (8): member select via `is_org_member` where members may read; owner/admin writes on `ai_settings` via `has_org_role`; `ai_credentials` and `crm_credentials` RLS on with no policies and no grants to anon/authenticated; every other table revokes insert, update, delete from anon and authenticated and grants all to service_role. New functions are `security definer`, `set search_path = ''`, revoked from public, anon and authenticated, granted to service_role.

## New env vars (FEAT-001, README table and .env.example)

`AI_API_KEY` (optional instance key), `AI_BASE_URL` (optional, default `https://api.openai.com/v1`), `AI_MODEL` (optional, default `gpt-4o-mini`), `AI_INSTANCE_DAILY_CALL_CAP` (optional, default 100). FEAT-002 to FEAT-004 add none.

## Check script

`/tmp/demail-check/phase5.mjs`, created in FEAT-001 by copying `/tmp/demail-check/phase4.mjs` (all its checks still apply) and appending each FEAT's assertions. It applies every migration in filename order on pglite, so it covers 001800 to 002100 in order. Run `cd /tmp/demail-check && node phase5.mjs`; it must end with `OK`. Pure helpers it imports (`src/lib/ai/shared.ts`, `src/lib/crm/map.ts`) must have no `@/` imports and no `server-only`.

## Items

- [ ] 1. FEAT-001: AI foundation (migration 001800).
      Migration with three tables and two functions, types, `sealFor`/`openFor`, `aiEnv()`, `src/lib/ai/shared.ts` (pure), `provider.ts`, `run.ts`, the `/app/settings/ai` page and actions, nav link, env docs, README AI section, phase5.mjs.
      Files: supabase/migrations/20260101001800_ai_settings.sql, src/lib/database.types.ts, src/lib/crypto/secretbox.ts, src/lib/env.ts, src/lib/ai/{shared,provider,run}.ts, src/app/app/settings/ai/{page,actions}.tsx|ts, src/app/app/layout.tsx, .env.example, README.md
      Verify: `cd /tmp/demail-check && node phase5.mjs` prints OK; `cd demail-next && pnpm typecheck && pnpm lint` pass. Commit.
- [ ] 2. FEAT-002: AI step drafts and reply drafts (migration 001900). Depends on 1.
      `ai_drafts` table, prompts and parsers, draft/use/discard actions on the campaign page, draft/discard on the thread page, `replyToThread` records approval.
      Files: supabase/migrations/20260101001900_ai_drafts.sql, src/lib/database.types.ts, src/lib/ai/{shared,prompts}.ts, src/app/app/campaigns/actions.ts, src/app/app/campaigns/[id]/page.tsx, src/app/app/unibox/actions.ts, src/app/app/unibox/[threadId]/page.tsx, README.md
      Verify: phase5.mjs OK; typecheck and lint pass. Commit.
- [ ] 3. FEAT-003: reply classification (migration 002000). Depends on 1 (2 is independent).
      Queue table and claim function, `threads.intent`, `src/lib/ai/classify.ts` tick, `/api/cron/ai`, `demail-ai` job in schedule.sql, unibox chips and intent filter, per-message intent on the thread page.
      Files: supabase/migrations/20260101002000_reply_intents.sql, src/lib/database.types.ts, src/lib/ai/{shared,prompts,classify}.ts, src/app/api/cron/ai/route.ts, supabase/setup/schedule.sql, src/app/app/unibox/page.tsx, src/app/app/unibox/[threadId]/page.tsx, README.md
      Verify: phase5.mjs OK; typecheck and lint pass. Commit.
- [ ] 4. FEAT-004: HubSpot sync, ROADMAP and release line (migration 002100). Depends on 1 (`sealFor`).
      Connection, credential and link tables with claim function, `src/lib/crm/{map,hubspot,run}.ts`, `/api/cron/crm`, `demail-crm` job, `/app/settings/crm`, HubSpot line on the contact page, nav link, README HubSpot section and release line, ROADMAP Phase 5 part 1 shipped, part 2 and still open.
      Files: supabase/migrations/20260101002100_hubspot.sql, src/lib/database.types.ts, src/lib/crm/{map,hubspot,run}.ts, src/app/api/cron/crm/route.ts, supabase/setup/schedule.sql, src/app/app/settings/crm/{page,actions}.tsx|ts, src/app/app/contacts/[id]/page.tsx, src/app/app/layout.tsx, README.md, docs/ROADMAP.md
      Verify: `pnpm install && pnpm typecheck && pnpm lint` pass; phase5.mjs OK; added lines have no em dash and no fork-origin name. Commit.

Every commit: `git add demail-next` only (never `.agents/`), subject `feat: <long specific one line>`, no body, no attribution. Never push. Exact steps per item are in the FEAT files.

## Digest

Verified on the base commit b10244424: `pnpm typecheck` and `pnpm lint` pass in demail-next (no output). `cd /tmp/demail-check && node phase4.mjs` applies all 18 migrations on pglite and prints 26 ok lines and OK (a harmless MODULE_TYPELESS_PACKAGE_JSON warning on stderr). The repo has no automated tests and tests are opt-in, so the checks are typecheck, lint and the /tmp script.

- **supabase/migrations/20260101000100_organizations.sql**: `public.is_org_member(org uuid)` and `public.has_org_role(org uuid, roles public.member_role[])` are the RLS helpers; owner/admin policy text is `public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[])`.
- **supabase/migrations/20260101000000_extensions_and_helpers.sql**: triggers `public.set_updated_at()` and `public.prevent_org_change()`.
- **supabase/migrations/20260101000700_mailbox_oauth.sql**: `mailbox_credentials` is the service-only pattern: RLS on, `revoke all ... from anon, authenticated; grant all ... to service_role;`, no policies.
- **supabase/migrations/20260101000900_unibox.sql**: `threads` (unique (id, organization_id), unique (mailbox_id, provider_thread_id), in `supabase_realtime`), `thread_messages` (PK id, FK (thread_id, organization_id), kind in reply/auto_reply/bounce/sent, direction in/out, `created_at`, NO unique (id, organization_id) yet). Writes revoked from authenticated; 001100 grants `update (status, is_unread)` on threads only.
- **supabase/migrations/20260101001000_sync_functions.sql**: `claim_due_mailbox_syncs(batch, p_org default null)` is the lease pattern (`for update of s skip locked`, returning rows) and its revoke/grant block.
- **src/lib/crypto/secretbox.ts**: `toKey(value, name)`, `seal(plaintext)` (`v1.` format, MAILBOX_ENCRYPTION_KEY), `open(sealed)` (tries current then previous). Add `sealFor`/`openFor` next to them.
- **src/lib/env.ts**: `mailEnv()` maps blank strings to undefined over a zod schema; copy that for `aiEnv()`.
- **src/lib/mail/credentials.ts**: service-only table use through the admin client, `.eq("organization_id", orgId)` on every query.
- **src/lib/org.ts**: `getOrgContext()` returns `{ supabase, user, org, orgs, role, canManage }`.
- **src/lib/supabase/admin.ts**: `createAdminClient()`.
- **src/lib/sync/run.ts**: `runSyncTick` (BUDGET_MS 45_000, backoff `Math.min(60, 2 ** n)` minutes, errors logged without bodies). Not modified.
- **src/app/api/cron/warmup/route.ts**: cron route pattern (`cronAuthorized`, runtime nodejs, maxDuration 60, POST and GET).
- **supabase/setup/schedule.sql**: each HTTP job is `cron.unschedule(...) where exists` then `cron.schedule(name, cron, net.http_post(... vault secrets ...))`; header comment lists the jobs.
- **src/app/app/unibox/actions.ts**: `replyToThread(threadId, formData)` sends through `sendManual` then inserts the `thread_messages` row with the admin client; `fail(path, message)` redirects with `?error=`.
- **src/app/app/unibox/[threadId]/page.tsx**: renders messages and the reply form (`textarea name="body"`, `replyToThread.bind(null, thread.id)`); searchParams only `error`.
- **src/app/app/unibox/page.tsx**: filters `status`, `mailbox`, `unread`, `before` via GET form; list rows link to `/app/unibox/<id>`.
- **src/app/app/campaigns/actions.ts**: `back(id, "error"|"msg", text)`, `editableCampaign`, `stepsEditable` (refuses while active), `stepFields("email", formData)` returns `{ type, name, subject, body_plain, wait_seconds }` or null, `addStep` computes the next position and inserts.
- **src/app/app/campaigns/[id]/page.tsx**: `EmailFields({ subject, body, name, withName })`, `Preview`, Steps card with the "Add email step" form at the bottom; `locked = campaign.status === "active"`; imports actions in one line.
- **src/app/app/contacts/[id]/page.tsx**: `Promise.all` loads labels, links, messages, events, threads for the contact.
- **src/app/app/layout.tsx**: `nav` array of `{ href, label }`.
- **src/lib/merge.ts**: `MERGE_FIELDS = ["first_name","last_name","company","email","phone"]`, `requiredFields`.
- **src/lib/csv.ts**: `EMAIL_PATTERN`.
- **src/lib/database.types.ts**: hand-written; tables under `public.Tables` (each Row/Insert/Update/Relationships: []), `Functions` at line ~1077.
- **/tmp/demail-check/phase4.mjs**: pglite harness (stub auth schema, roles, publication, strips `create extension`), `check(name, ok)`, `fails(sql, params)`, `q(sql, params)`, the generic "every org table has RLS" query, ends with `if (bad) ... process.exit(1); console.log("OK")`.
