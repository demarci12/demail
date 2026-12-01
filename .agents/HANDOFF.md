# Demail handoff to a Kiro Crew team lead

Paste the block below as the first message of a new Kiro Crew session bound to the agent `kirocrew-team-lead`, with this repository as its working directory.

---

Owner's ask (verbatim): "pls do not stop until the tool is not usable and not rteady, use multiple git treas on max effprt to speed up the whol". Restate it, then run it as a goal. The go-ahead is already given: dispatch round 1 immediately, no gate.

## Project

- Demail: open-source cold outreach tool, Next.js 16 + Supabase + Resend + Vercel, in `/Users/martondeak/Developer/demail/demail/demail-next` (repo root `/Users/martondeak/Developer/demail/demail`, branch `main`, remote `github.com/demarci12/demail`, nothing pushed).
- Read first: `demail-next/README.md`, `demail-next/docs/ROADMAP.md`, `.kiro/steering/features.md` (feature list), `.kiro/steering/rebrand.md`.
- Live: https://demail-phi.vercel.app (Vercel project `demail`, team `demarci12s-projects`). Supabase project `tyesrlmgknnyewycgvgn` (name `demail`, eu-west-1).
- Deploy folder: `/tmp/demail-deploy/demail-next` holds the Vercel link (`.vercel/`). Deploy by replacing its contents with `git archive <commit> demail-next` (keep `.vercel/`), then `vercel deploy --prod --yes` from there. `/tmp` is wiped on reboot; if it is gone, run `vercel link --yes --project demail` in a fresh export.
- Upgrade order is always: apply new migrations to Supabase first, then deploy the app.

## State at handoff

- `main` HEAD: `c5cef605d` (Phase 5 part 5: condition steps in campaigns, forms extras). Reviewed and APPROVED, not deployed yet.
- Applied to the hosted database: migrations `000000` through `003200` (33 total).
- Pending, NOT applied: `20260101003300_campaign_branches.sql`, `20260101003400_form_display.sql`. The owner was given `~/demail-migrations-p5p5.sql` to run in the SQL editor. Check with the Supabase MCP (`list_migrations`) whether it ran; if not, apply both in order, then deploy `c5cef605d`.
- Scheduler: `supabase/setup/schedule.sql` was run; 8 pg_cron jobs active and returning 200. `CRON_SECRET` lives only in Vercel (sensitive) and Supabase Vault; never print it.
- Vercel env: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY (a publishable key), SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, NEXT_PUBLIC_APP_URL, CRON_SECRET, UNSUBSCRIBE_SECRET, MAILBOX_ENCRYPTION_KEY.
- Task artifacts and reviews of every phase: `.agents/tasks/demail-next*`.
- Open, non-blocking review findings: `.agents/tasks/demail-next-phase5-part5/review.md` (4 items).

## Round 1 plan (three parallel worktree lines plus integration)

Each line: its own worktree off `c5cef605d`, its own branch, a reserved migration range, typecheck + lint + a pglite migration check, one independent reviewer subagent, local commit, then `.agents/tasks/lines/<line>/DONE.json` (acceptance: `{"kind":"file","path":".../DONE.json"}`).

1. `line/usability`, `.worktrees/line-usability`, migrations `0035xx`: workspace home with a getting-started checklist and a stats strip; a setup health page for owners and admins (which keys and integrations are configured, never their values, plus a scheduler heartbeat table written by each `/api/cron/*` route); empty states and error pages across list pages. Does not edit `src/app/app/contacts/page.tsx`.
2. `line/verify`, `.worktrees/line-verify`, migrations `0036xx`: built-in email verification (syntax, MX with A fallback, bundled disposable list, role and free-provider flags, typo suggestion, no SMTP probe); runs after import, on demand and as re-verify; invalid addresses excluded from `enroll_contacts` and `submit_form` enrollment and flagged in `campaign_blocked_enrollments`; badge on the contact detail page. Does not edit the contacts list page.
3. `line/segments`, `.worktrees/line-segments`, migrations `0037xx`: contacts list at scale (owns `src/app/app/contacts/page.tsx`: search, filters, pagination, bulk actions), saved segments with a typed jsonb rule document and enroll-into-campaign through `enroll_contacts`, optional live link on a cron tick, CSV export with formula-injection escaping.
4. Integration, after 1 to 3 are DONE: one worker rebases the three branches onto `main` in that order, adds the verification badge to the contacts list, reruns every check, gets an independent review, fast-forwards `main`. Then the lead applies the new migrations in number order and any `schedule.sql` additions, deploys, and smoke-tests.

Next rounds come from `docs/ROADMAP.md` (Part 6 plan: file fields, submission notifications, double opt-in; Phase 2: subsequences, winner promotion), then Hungarian i18n and the remaining feature-list items.

## Rules every child gets

- RLS on every new org-owned table; additive migrations only (the deployed release keeps working); never edit an applied migration; trigger functions never executable by `anon`/`authenticated`.
- No new required env vars; every new env var documented in README and `.env.example`.
- Untrusted text validated at write and rendered as React text. Public endpoints validated, rate-limited, never writing outside the owning org.
- Anything that spends money or sends AI-written mail is off by default and needs a human click.
- Product name is Demail; never write "Warmbly"; keep `LICENSE` and `NOTICE`. No em dashes in prose.
- Commit subject `feat: <long specific one line>`, no body, no AI attribution. Do not push; the owner pushes.
- Children never touch the hosted Supabase project and never deploy; the lead does both.
- Pre-push checklist (in `demail-next/`): `npm test` (vitest, no services needed), `npx tsc --noEmit`, `npx eslint .`. New tables and logic come with a test under `tests/db/` or `tests/unit/`; `tests/db/rls.test.ts` already covers RLS on every new table.

## Waiting on the owner

- Push `main` to GitHub, and the cleanup that deletes the old inherited Go stack (the command is in the chat history of the Kiro IDE session; it keeps `demail-next/`, `LICENSE`, `NOTICE`, `.kiro/`, `.gitignore`, `README.md`).
- Turn on "Leaked password protection" in Supabase Auth.


## Update after round 1 (2026-11-28)

- `main` HEAD `f00ef6969`, deployed to https://demail-phi.vercel.app. Migrations `000000` through `003700` are applied to the hosted database. `demail-verify` and `demail-segments` jobs are scheduled. Nothing is pushed to GitHub.
- Round 1 (usability, verify, segments) is merged and live. Its worktrees and branches are removed.
- CLIs: `export PATH="$HOME/.local/npm-global/bin:$PATH"`; `supabase` is linked to `tyesrlmgknnyewycgvgn` (apply a file with `supabase db query --remote --yes -f <file>`), `vercel` is logged in.
- Next: round 2 from `demail-next/docs/ROADMAP.md` (Part 6 forms: file fields, submission notifications, double opt-in; subsequences; winner promotion), then Hungarian i18n.


## Update after round 2 (2026-11-28)

- `main` HEAD 97bff20a0 deployed. Migrations through 003910 applied; jobs demail-forms and demail-campaigns scheduled. Not pushed to GitHub.
- Shipped: form file fields, submission notifications, double opt-in; campaign rules (subsequences) and winner promotion; Hungarian/English i18n (partial, see README Languages).
- Open review notes: `.agents/tasks/lines/integration2/review.md` (rules writable by any member; SQL jobs have no heartbeat; more pages to translate).
- Next: remaining Hungarian pages, DNSBL monitoring, cold ramp-up, holiday skipping, ESP matching, waterfall enrichment (see features.md).

## Update after the port-map phase (2026-11-28, paused to save credits)

Goal: port all old Go and old dashboard behaviour into demail-next, build the missing features from the feature list, improve UX, add tests derived from the old Go tests. iOS app is out of scope.

Done and merged into local main (`ccbbf84e5`, may not be pushed; PRs #2 and #3 hold earlier rounds):
- Test harness: vitest + pglite, 273 tests pass (`npm test` in demail-next).
- Package maps: `demail-next/docs/port-map/g1-app-a-l.md`, `g2-app-m-z.md`, `g3-api-models-pkg.md`, `api-surface.md` (932 routes), `g4-execution.md`, `g4-ui-screens.md`; index in `docs/port-map/README.md`.
- File ledgers: `demail-next/docs/port-map/ledger/*.md`. 5,005 of 5,979 files have their own entry. Missing ones are listed in `docs/port-map/COVERAGE_GAPS.md`.
- Gap ledgers merged: none yet. Finished on branches only (not in main): `line/ledger-gap-001`, `002`, `003`, `004`, `005`, `006` (each has a DONE.json under `.agents/tasks/lines/ledger-gap-NNN/`).
- Stopped without output (restart them): gap-007 and 008, gap-009 and 010, gap-011 and 012, gap-013 and 014. Not started: gap-015, 016, 017. Manifests: `.agents/tasks/ledger/manifests/gap-*.txt`.

Decisions taken (owner can overrule): add a `viewer` role; API keys act through one workspace-scoped helper with cross-workspace tests; keep route name `/mailboxes`; SMTP/IMAP in scope through a small separate poller service.

Next steps, in order:
1. Re-run the 4 stopped gap groups, then gap-015..017 (about 9,000 lines each, one worker per 1 or 2 groups).
2. One integration worker merges `line/ledger-gap-*` into main and re-runs `scripts/check-port-coverage.mjs`.
3. One planner turns the maps and ledgers into build waves (`docs/port-map/BUILD_PLAN.md`): developer API, MCP and CLI first; SMTP/IMAP poller; warmup advanced; lead finder; automation builder; CRM adapters; channels; autopilot; infra adapters; reports and team security; public tools; UX pass. A separate reviewer reads it before building.
4. Build waves in parallel worktrees with tests ported from the Go test lists in the ledgers.
Rules for workers: never write the old brand name; no em dashes; migrations additive, RLS on every table; nothing that spends money is on by default; do not push main (use a branch and a PR).

Tooling: `export PATH="$HOME/.local/npm-global/bin:$PATH"`; supabase CLI linked to `tyesrlmgknnyewycgvgn`; vercel logged in; deploy dir `/tmp/demail-deploy/demail-next`. Production is at round 3 (migrations through 004300). Rounds 3 and 4 code is deployed; PRs #2 and #3 still need merging on GitHub.

## Continuation on 2026-11-29

- Local `main` includes REST API keys and webhooks, workspace security, SMTP/IMAP, lead finder, and automations (`56fb5cc01`). A read-only production query confirmed those features' tables and active `demail-webhooks` and `demail-automations` cron jobs. Vercel reports a ready November 29 production deployment without a source SHA. Supabase's recorded migration IDs differ from the filenames in the local tree, so use schema evidence when reconciling the releases.
- Merged the independently reviewed gap ledgers 001 through 006. `node demail-next/scripts/check-port-coverage.mjs` reports 5,265 of 5,984 manifest paths covered, with 719 still open.
- The implementation order and release checks are in `demail-next/docs/port-map/BUILD_PLAN.md`.
- Independently reviewed and integrated CSV parsing and deduplication (`ad26d8c47`) and contextual display-name validation (`4b6b38781`). Neither slice needs a database migration.
- Integrated REST contact label assignment and removal (`c833bbcc8`) and legacy delivery-status classification for bounce diagnostics (`f8230c2a1`) after independent review. Diagnostics use one plain-text report block and do not drive suppression. MIME parsing and recipient-specific suppression parity are still open.
- Deployed `f8230c2a1` to production on Vercel (`dpl_2epCtTQW6acvPQZXxTQKzEmn3Hyj`). Typecheck, lint and Vitest passed (675 passed, 22 TODOs). The live `/api/v1/openapi.json` lists both contact-label operations. The release needed no database migration or scheduler change.

## Next implementation wave

- Independently reviewed REST draft campaign creation and metadata edits (`4e215df15`) and optional unsubscribe signing key rotation with a timed verify-only key (`7bec44844`). Key rotation requires explicit operator configuration. Neither change adds a migration or scheduler job.
- Integrated gap-007 for instance settings, integrations and automations. Port ledger coverage is 5,293 of 5,984 paths, with 691 gaps.
- Deployed `7bec44844` to Vercel production (`dpl_C1Y8HP8uDc9rHpviY8n1XVLf91qU`). Typecheck and lint passed, and Vitest reported 696 passed and 21 TODOs. The live OpenAPI serves draft campaign creation and metadata editing. No production signing keys were rotated.

## Webhook transport and setup health

- Webhook delivery now connects only to validated public addresses and keeps HTTPS verification for the configured hostname (`27cb0219c`). Setup Health flags inactive unsubscribe rotation settings (`ef44ed587`). Both changes passed independent review. Typecheck and lint passed, and Vitest reported 703 passed and 21 TODOs.
- Integrated gap-008. The port ledger now covers 5,324 of 5,984 paths, with 660 gaps.
- Deployed `27cb0219c` to Vercel production (`dpl_HWKbNd9pmmSNjAA4JxhT8jZNVxb5`). The production OpenAPI responds, and the webhook scheduler route requires authentication. The release needed no migration or scheduler change.

## First TODO batch

- Integrated the sender-name fallback for new OAuth mailboxes (`3bcefc0ba`), the 300 KiB outgoing rendered-body limit and tests for protected MIME headers (`885950325`), diagnostic-only delivery-status parsing (`2456ca61b`), and the unsubscribe base guard with its development compatibility fix (`0bc260a8c`).
- The combined suite passed 755 tests with 14 TODOs, plus typecheck and lint. The batch needs no migration or scheduler change. The unsubscribe format rollout is documented in `demail-next/docs/port-map/UNSUBSCRIBE_ROLLOUT.md`.
- Deployed `0bc260a8c` to Vercel production (`dpl_2MLGcUX5xNrwz74miac6KEtkLS1t`). Public OpenAPI responded, and the send scheduler rejected an unauthenticated request.

## Second TODO batch

- Added dual-format unsubscribe readers and opt-in purpose-signed links with a 365-day expiry. Legacy issuance is the default. The sender checks its issuance setting before claiming work. Gmail, Microsoft and IMAP now supply bounded failed-recipient metadata for already matched bounce diagnostics.
- Deployed `777a8e4d9` to Vercel production (`dpl_6zE9TxbqnfuHVetThU74XJy6AzJY`). Typecheck, lint and Vitest passed (773 passed, 12 TODOs). Live OpenAPI and send-scheduler authentication checks passed. No database or scheduler update was needed.

## Resume here after the session switch

- Production is at `777a8e4d9`. Local `main` adds reviewed warmup placement pacing (`b4923ca97`) and migration `20260101004900_warmup_placement_ramp.sql`. The worker passed 766 tests, typecheck and lint on its branch. Run the combined checks on `main` before release. Migration 004900 has not been applied to production. Check production warmup table size and lock footprint before applying it.
- Short unsubscribe tickets are committed on `codex/todo-unsubscribe-tickets` at `86a150e63`. Migration 005000 and the scheduler changes are local. The slice needs independent review before integration. Keep legacy issuance by default and follow the documented rollback floor before enabling tickets.
- Click-burst database staging is committed on `codex/todo-click-burst` at `a9129efb2`. Migration 005100 is local, with no production writer or scheduler enabled. Review it before integration and follow `CLICK_BURST_ROLLOUT.md` to handle campaign branches and website attribution before activating classification.
- Finish the remaining warmup and tracking cases from `demail-next/docs/port-map/TEST_GAPS.md` and the executable TODOs under `demail-next/tests/`. Keep at most three workers in separate worktrees and review each patch before integration. No worker was left running at the switch.
