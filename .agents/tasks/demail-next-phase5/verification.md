# Verification: demail-next Phase 5 part 1

## Iteration 1 (cross-FEAT integration, HEAD 274b7dadf, base b10244424)

No review.md existed, so this iteration ran the integration checks over all four FEAT commits (e30b79bc7, 8697e4ddf, 1523e1c23, 274b7dadf).

Commands and results:

- `cd /Users/martondeak/Developer/demail/demail/demail-next && pnpm install`: "Already up to date", exit 0.
- `pnpm typecheck` (`tsc --noEmit`): exit 0, no output.
- `pnpm lint` (`eslint .`): exit 0, no output.
- `git -C /Users/martondeak/Developer/demail/demail diff --stat b10244424 -- demail-next/pnpm-lock.yaml`: empty, so the lockfile is unchanged. `git status --short` shows only the untracked `.agents/`.
- `cd /tmp/demail-check && node phase5.mjs`: every check `ok`, ends with `OK`, exit 0 (only the harmless MODULE_TYPELESS_PACKAGE_JSON warning on stderr). It applies every migration in filename order through 20260101002100 (`migration 001800/001900/002000/002100 applied`) and passes `every org table has RLS []`, `ai tables have RLS`, `ai_drafts rls`, `reply_intents rls`, `crm tables rls`, `crm_credentials service only` and the definer/service-only checks for `reserve_ai_call`, `record_ai_tokens`, `claim_reply_classifications` and `claim_due_crm_syncs`.
- Migration order: the four new files are 20260101001800_ai_settings, 001900_ai_drafts, 002000_reply_intents, 002100_hubspot, all after 001700; no earlier migration changed (`git diff --stat b10244424` lists only the four new migration files under supabase/migrations).
- Changed paths since b10244424: 32 files, all under `demail-next/`. No Go, web/, admin/, site/, docs/ (root) or LICENSE change.
- `git diff b10244424 -- demail-next | grep '^+' | grep '—'`: no output (no em dash in added lines).
- `git diff b10244424 -- demail-next | grep '^+' | grep -i warmbly`: no output (no fork-origin name).

Seam review between FEATs:

- `src/lib/ai/shared.ts`: still import-free and pure; FEAT-002 parsers (`parseStepDraft`, `cleanReplyDraft`) and FEAT-003 intents (`INTENTS`, `INTENT_LABELS`, `isIntent`, `parseIntent`) sit after the FEAT-001 helpers with no conflicts. The intent list matches the `threads.intent` and `reply_intents.intent` CHECK lists in migration 002000.
- `src/lib/ai/prompts.ts`: step and reply draft builders (FEAT-002) and `classifyMessages` (FEAT-003) coexist; only a type import from `./provider`.
- `src/lib/database.types.ts`: has all eight new tables (ai_settings, ai_credentials, ai_usage, ai_drafts, reply_intents, crm_connections, crm_credentials, crm_contact_links), `threads.intent`, and the four new functions; typecheck confirms the call sites agree.
- `supabase/setup/schedule.sql`: header lists demail-ai (every minute) and demail-crm (every 5 minutes); both jobs follow the unschedule-then-schedule pattern and post to `/api/cron/ai` and `/api/cron/crm`. `vercel.json` still has exactly the two daily crons.
- `src/app/app/layout.tsx` nav: Members, AI, CRM entries, each pointing at an existing page.
- README env table (lines 79 to 82) and `.env.example` (lines 40 to 46) both list AI_API_KEY, AI_BASE_URL, AI_MODEL and AI_INSTANCE_DAILY_CALL_CAP.
- README release line says this release builds Phase 5 part 1 and that Phase 5 part 2 (hosted forms, then agencies and white-label) is next; "Not included yet", setup step 7 and Cron split mention demail-ai and demail-crm.
- `docs/ROADMAP.md`: Phase 5 has Part 1 shipped, Decisions, Part 2 plan and Still open; both earlier "Next:" lines say Phase 5 part 2.
- Secrets: keys and HubSpot tokens only reach `sealFor`, the Authorization header and `key_hint` (last 4 characters); console calls log only an error name, a message id or a fixed code; `AiError` and `CrmError` carry fixed messages.

Result: every check passed and no seam problem was found, so this iteration made no code change and no commit.

## Iteration 2 (review fixes, commit 1ee32dd51 on top of 274b7dadf)
Fixes for the five findings in review.md / verdict.json (CHANGES_REQUESTED):
1. HubSpot poison reply (`src/lib/crm/run.ts`): new `rejected()` treats a `CrmError` with status 400, 404 or 422 as a per-record refusal. `noteForContact` tries the linked HubSpot id; on a refusal it deletes that `crm_contact_links` row and finds or creates the contact by email once (`createContact` already falls back to search on 409), relinks and retries the note. A message still refused is skipped: `push_cursor` advances, `result.skipped` counts it, and the success update sets `last_error` to the fixed `SKIPPED_REPLIES_ERROR`. Auth (401), scope (403), rate (429), network and other provider errors still fail the tick and back off as before.
2. Pull progress (`run.ts`): `pull_cursor` is written in its own org- and provider-scoped update right after `pull()` returns (only when it changed), before push runs; it is no longer part of the final success update, so a push error keeps it.
3. Sync now backoff (`src/app/app/settings/crm/actions.ts`): the one-minute gate now counts from the last attempt. After a failure the attempt time is `next_sync_at - crmBackoffMs(consecutive_errors)` (the backoff formula is now the shared `crmBackoffMs` export used by the failure path), otherwise `last_synced_at`. Chosen over refusing for the whole backoff so Sync now keeps its documented "at most once a minute" behavior. The done message mentions skipped replies when there are any.
4. Base URL check (`src/lib/ai/shared.ts`): `isPrivateAddress` maps IPv4-compatible `::/96`, IPv4-mapped `::ffff:0:0/96`, NAT64 `64:ff9b::/96` (low 32 bits) and 6to4 `2002::/16` (bits 16 to 47) to their IPv4 and applies `privateIpv4`; local-use NAT64 `64:ff9b:1::/48` is private outright. The DNS rebinding window is documented in README ("Limit of the address check") rather than pinned, because pinning needs an undici Agent and the run adds no npm dependency.
5. AI step draft (`src/app/app/campaigns/actions.ts`): `applyAiDraftAsStep` validates the fields, then claims the draft with an admin `update ... status = 'used' where status = 'draft'` scoped by id, organization, campaign and kind, returning rows; it inserts the step only when a row came back and resets the draft to `draft` (approver cleared) if the insert fails.
Docs: README HubSpot Push and Scheduling bullets, AI Base URL rules plus the new address-check limit bullet; docs/ROADMAP.md Phase 5 pull and push rules.

Commands and results:
- `cd /Users/martondeak/Developer/demail/demail/demail-next && pnpm install`: "Already up to date", exit 0.
- `pnpm typecheck`: exit 0, no output beyond `$ tsc --noEmit`.
- `pnpm lint`: exit 0, no output beyond `$ eslint .`.
- `git diff --stat -- demail-next/pnpm-lock.yaml`: empty (lockfile unchanged).
- `/tmp/demail-check/phase5.mjs`: added nine `isPrivateAddress` cases (`64:ff9b::a9fe:a9fe`, `64:ff9b::169.254.169.254`, `64:ff9b:1::5`, `2002:0a00:0001::1`, `2002:c0a8:0101::`, `::10.0.0.1`, `::0.0.0.1` private; `64:ff9b::808:808`, `2002:0808:0808::1` public). `cd /tmp/demail-check && node phase5.mjs`: 92 ok lines, `ok isPrivateAddress []`, ends with OK, exit 0; migrations 001800 to 002100 still apply in order with every RLS check passing.
- Added lines in the uncommitted diff: no em dash and no fork-origin name (grep count 0).
- `git status --short` after commit: only untracked `.agents/`. Commit 1ee32dd51, one-line `feat:` subject, no body, no attribution, not pushed.
