# Implementation Plan: demail-next Phase 5 part 5

Base: `main` at `8332423f657998ef6b203b1e1591eae5d695c21c`, main checkout `/Users/martondeak/Developer/demail/demail`, app in `demail-next/`. Never connect to the hosted Supabase project, never deploy, never push. Stage with `git add demail-next` only (`.agents/` is untracked and stays so).

## Scope

ROADMAP "Part 5 plan" has two items. This run ships:

1. **Condition steps in campaigns** (closes Phase 2 "Branching steps on opened, clicked and replied" and delivers the "visited site" condition): a new `branch` step type with the conditions opened, clicked, replied, visited site (optionally one tracker and a path prefix), plus an unconditional "end of path / go to" form of the same step. Targets move only forward. A "Stop on reply" campaign toggle (the column exists, the UI never exposed it) so the replied condition can be reached.
2. **Forms extras that need no mail and no storage**: multi-page forms (page breaks), focus mode (one question per screen), three themes (light, dark, soft) and an optional redirect after submit.

Moved to a new ROADMAP entry **"Part 6 plan"**: file fields (need Storage, public uploads from strangers, size and type limits), submission notifications and double opt-in (both send mail from the instance to addresses typed by strangers and need a sender, quota and abuse design of their own). Subsequences and automatic winner promotion stay open in Phase 2.

## Migrations (numbered after 003200; never edit the 33 applied ones)

- `demail-next/supabase/migrations/20260101003300_campaign_branches.sql` (FEAT-001)
- `demail-next/supabase/migrations/20260101003400_form_display.sql` (FEAT-002)

Upgrade order: apply 003300, then 003400, then deploy. `supabase/setup/schedule.sql` needs no new job and no re-run. No new env vars.

## Decisions (not in ROADMAP; the implementer records them under "Part 5 decisions:")

- **Scope split.** As above; the three mail or storage items become "Part 6 plan" and both "Next:" lines become "Next: Phase 5 part 6."
- **Step model.** A condition is a step row (`campaign_steps.type = 'branch'`), so positions still order the sequence. Columns: `branch_condition` (`opened`, `clicked`, `replied`, `visited_site`, `always`), `branch_tracker_id` (visited site only, null = any tracker of the workspace), `branch_path` (visited site only, a path prefix such as `/pricing`), `yes_action`/`no_action` (`next`, `end`, `step`) and `yes_step_id`/`no_step_id`. "End of path" in the UI is `always` with `yes_action = 'end'` (or a later step when edited); its `no_action` is stored as `end` and never used.
- **Forward only.** A `step` target must be a step of the same campaign (composite FK `(yes_step_id, campaign_id)`) with a higher position, so every enrollment visits each step at most once, the per-position idempotency key of email steps stays unique, and every sequence ends. Server Actions refuse saves, moves, deletes and launches that break this (`graphProblems`). At run time a target that is missing, deleted (FK sets it null) or not later ends the enrollment (completed); it never sends.
- **When and how a condition is checked.** When the enrollment reaches the step (claimed like any step, no send window, nothing sent), once. `decide_branch` (service role only) computes the answer, stores it in `campaign_branch_results` keyed by (enrollment, step) and returns the stored answer on any retry, so a crash or a second tick gives the same path. Only data since the enrollment was created counts:
  - opened: a counted open or click (a click counts as an open) on mail of this campaign to this contact;
  - clicked: a counted click on mail of this campaign to this contact;
  - replied: a human reply (`thread_messages.direction = 'in'`, `kind = 'reply'`, auto replies and bounces excluded) in a thread of this campaign and contact, by `thread_messages.created_at`;
  - visited site: a stored page view of a visitor linked to this contact, optionally of one tracker and with a path starting with the prefix. Only views the tracker's consent mode allowed exist, and views past the tracker's retention are already purged, so the condition never sees more than the Website page does;
  - always: true.
- **The run after a condition.** The enrollment moves to the target with `next_send_at = now()` and is handled on the next tick (up to a minute later); `end`, or `next` with no later step, completes it. A decide error defers it 15 minutes. From a target the sequence continues by position as today.
- **Stop on reply toggle.** Campaign settings gain "Stop on reply" (default on, every existing campaign keeps `true`). The UI says the replied condition is only reached when it is off.
- **Existing linear campaigns.** No branch rows means the engine runs exactly today's code path; the only change for them is the claim RPC name, whose body is unchanged.
- **Rollback safety through the claim.** `claim_due_enrollments(batch)` (what the previous release calls) is redefined with the same signature to skip campaigns that contain a branch step; the new `claim_send_batch(batch)` has the old body and is what the new release calls. On a rollback the old release cannot misread a branch step as a blank email: enrollments of campaigns with conditions wait, nothing is sent, and they continue after the upgrade returns. New code on the old schema falls back to `claim_due_enrollments` when `claim_send_batch` is missing (PostgREST `PGRST202`).
- **Enum in the same migration.** `alter type public.step_type add value 'branch'` cannot be followed by a use of `'branch'::step_type` in the same transaction (checked on pglite: "unsafe use of new value"), so every SQL in 003300 compares `type::text = 'branch'`.
- **Branch results.** `campaign_branch_results` is org-owned, RLS on, members select, written only by `decide_branch`; it cascades with the enrollment, step, campaign and contact, so contact erasure removes it. The campaign page shows Yes/No counts per condition.
- **Page breaks.** A field property `page_break: true` ("starts a new page"), ignored on the first field, kept by `parseFields`; the previous release's `parseFields` drops unknown keys, so old code renders one page.
- **Focus mode.** `forms.focus_mode` (default off): every field is its own screen with a progress line. Multi-page and focus mode use a small client component; a form with one page and focus off renders exactly as today (no client component). Both need JavaScript in the visitor's browser, which Turnstile already needs.
- **Themes.** `forms.theme` in `light` (default, today's look), `dark`, `soft`; accent color stays per form. Inputs keep the white field style in every theme.
- **Redirect after submit.** `forms.redirect_url`, optional, set by members, only an `https://` address on a public hostname with no user name or password, at most 500 characters, normalized with `new URL().href` and checked by a DB `CHECK` too. It is read from the form row only (never from the request) and checked again before use. A successful submission (and a tripped honeypot, which must look the same) answers 303 to it; in an embedded form the success message shows with a Continue link (`target="_top"`, `rel="noopener noreferrer"`) instead, because the target site may refuse framing. This replaces the Part 2 decision "there is no custom redirect after submit".
- **Fail soft.** Public form loaders and the submit route select `*` so the new code works before 003400 runs (light theme, one page, no redirect); saving form settings fails with the existing "Could not save the form." until it runs.
- **Rollout window.** All changes are additive except the redefined `claim_due_enrollments` (same signature and grants) and the replaced `campaign_steps` check (widened). The previous release works on the new schema: it never writes branch steps or the new form columns. After a rollback, campaigns with conditions wait without sending, linear campaigns send as before, forms show one light page with the success message, and the old form editor drops page breaks when it saves fields; collected results stay.

## Ordered steps

The work decomposes into two independent features (separate migrations, separate files, no shared code beyond `database.types.ts` and the docs). FEAT files under `task-demail-next-phase5-part5-branches-forms/features/` carry the full step lists.

- [ ] 1. **FEAT-001: condition steps.** Migration 003300 (enum value, step columns and FKs, widened check, `campaign_branch_results`, `decide_branch`, `claim_send_batch`, redefined `claim_due_enrollments`); pure `src/lib/send/branch.ts`; engine branch handling and claim switch in `src/lib/send/run.ts`; Server Actions (add, update, graph checks on move, delete and launch, Stop on reply); campaign page UI; `database.types.ts`; README Conditions section and ROADMAP Phase 2 and Part 5 entries; pglite check `/tmp/demail-check/phase5p5.mjs` (copied from `phase5p4.mjs`).
      Files: `demail-next/supabase/migrations/20260101003300_campaign_branches.sql`, `demail-next/src/lib/send/branch.ts` (new), `demail-next/src/lib/send/run.ts`, `demail-next/src/app/app/campaigns/actions.ts`, `demail-next/src/app/app/campaigns/[id]/page.tsx`, `demail-next/src/app/app/campaigns/settings-fields.tsx`, `demail-next/src/lib/database.types.ts`, `demail-next/README.md`, `demail-next/docs/ROADMAP.md`.
      Verify: `cd demail-next && pnpm typecheck && pnpm lint`; `cd /tmp/demail-check && node phase5p5.mjs` exits 0 with last line `OK`.

- [ ] 2. **FEAT-002: forms extras** (independent of FEAT-001; runs second so it owns the release-wide docs). Migration 003400 (`theme`, `focus_mode`, `redirect_url`); `page_break`, `formPages` and `normalizeRedirectUrl` in `src/lib/input.ts`; editor settings and field checkbox; public page themes and a client pager for multi-page and focus mode; redirect in the submit route; `database.types.ts`; README Hosted forms, release text and Upgrading; ROADMAP forms decisions, rollout window, upgrade order, Part 6 plan, Next lines.
      Files: `demail-next/supabase/migrations/20260101003400_form_display.sql`, `demail-next/src/lib/input.ts`, `demail-next/src/app/app/forms/actions.ts`, `demail-next/src/app/app/forms/[id]/page.tsx`, `demail-next/src/app/f/[slug]/page.tsx`, `demail-next/src/app/f/[slug]/paged-form.tsx` (new), `demail-next/src/app/api/forms/[slug]/route.ts`, `demail-next/src/lib/database.types.ts`, `demail-next/README.md`, `demail-next/docs/ROADMAP.md`.
      Verify: same commands; the FEAT-002 section of `phase5p5.mjs` passes.

- [ ] 3. **Integration and review.** Full `pnpm install`, `pnpm typecheck`, `pnpm lint`, `node phase5p5.mjs`; diff review for em dashes, the fork-origin name, secrets, RLS, and the old-release and rollback behavior above.

## Digest

Verified on base `8332423f6`: `phase5p4.mjs` passes (last line `OK`, `p5p4.out`); the 33 migrations apply in order on pglite (PostgreSQL 19 in PGlite 0.6.0). Commands: `pnpm install`, `pnpm typecheck` (`tsc --noEmit`), `pnpm lint` (`eslint .`). No test framework; tests are opt-in; never run `pnpm build`.

- `supabase/migrations/20260101000400_campaigns.sql`: `campaign_steps` has `unique (id, organization_id)`, deferred `unique (campaign_id, position)` and a table check named **`campaign_steps_check`** (`(type = 'email' and subject and body non-blank) or (type = 'wait' and wait_seconds > 0)`), confirmed with `pg_constraint` on pglite. `campaigns.stop_on_reply boolean not null default true` exists and is not in the UI. `campaign_contacts` has `unique (id, organization_id)` and `created_at`.
- `supabase/migrations/20260101000600_send_functions.sql` lines 28-46: `claim_due_enrollments(batch integer) returns setof public.campaign_contacts`, `language sql security definer set search_path = ''`, CTE `due` over active campaigns and enrollments with `next_send_at <= now()`, `for update of cc skip locked`, sets `next_send_at = now() + interval '10 minutes'`; lines 60-63 revoke from public, anon, authenticated and grant to service_role.
- `supabase/migrations/20260101000000_extensions_and_helpers.sql` line 7: `create type public.step_type as enum ('email', 'wait');`.
- `supabase/migrations/20260101001200_tracking.sql`: `tracking_events(organization_id, message_id, contact_id, campaign_id, type in ('open','click'), counted boolean, created_at)`, indexes on `(campaign_id, type, counted)` and `(contact_id, created_at desc)`.
- `supabase/migrations/20260101000900_unibox.sql`: `threads(organization_id, contact_id, campaign_id, ...)`, `thread_messages(organization_id, thread_id, direction in ('in','out'), kind in ('reply','auto_reply','bounce','sent'), sent_at, created_at)`.
- `supabase/migrations/20260101003100_website_tracking.sql`: `site_trackers` has `unique (id, organization_id)`; `site_visitors(id, organization_id, tracker_id, contact_id)`, index on `contact_id`; `site_page_views(organization_id, tracker_id, visitor_id, host, path, created_at)`, index `(visitor_id, created_at desc)`. RLS pattern for service-written tables: select policy `is_org_member`, `revoke all ... from anon`, `revoke insert, update, delete ... from authenticated`, `grant all ... to service_role`.
- `supabase/migrations/20260101002300_forms.sql`: `forms` columns incl. `layout text check in ('card','plain')`, `accent_color`, `fields jsonb` (1 to 20); `submit_form` unchanged by this run.
- `src/lib/send/run.ts` (`runSendTick`): claim at the top (`admin.rpc("claim_due_enrollments", { batch: env.SEND_BATCH_SIZE })`); per-row loop: load campaign (steps `select("*")` ordered by position), contact, `step = steps.find(position === current_step)`, suppression stop, `if (!step)` complete, `if (step.type === "wait")` block, then send window and sending; `advance()` goes to the next position. `TickResult` type at the top.
- `src/lib/send/variants.ts`: the import-free pure-helper pattern the check script imports by absolute path.
- `src/app/app/campaigns/actions.ts`: `settingsSchema`/`settings()`, `launchCampaign`, `stepFields(type: "email" | "wait")`, `stepsEditable`, `insertStep(supabase, orgId, id, fields)`, `addStep`, `updateStep(id, stepId, type, formData)`, `deleteStep` (closes gaps), `moveStep` (swap through a temp position); errors via `back(id, "error", msg)`.
- `src/app/app/campaigns/[id]/page.tsx`: `Promise.all` loads, step list `(steps ?? []).map((s, i) => ...)` with header `{i + 1}. {s.type}`, `updateStep.bind(null, id, s.id, s.type)`, add forms for email and wait under the list; By-step stats already skip non-email steps.
- `src/app/app/campaigns/settings-fields.tsx`: `CampaignFields({ values })` with Track opens and Track clicks checkboxes.
- `src/lib/input.ts`: import-free; `FormField` type, `parseFields(raw)` rebuilds each field (unknown keys dropped), `validateSubmission`, `isHttpsUrl`, `isPublicHostname`, `cleanText`, `cleanPath`.
- `src/app/app/forms/actions.ts`: `fieldInput(formData)`, `saveForm(id, formData)` validates then updates; `back(id, key, msg)`.
- `src/app/app/forms/[id]/page.tsx`: `FieldControls`, Settings card with accent color and layout grid.
- `src/app/f/[slug]/page.tsx`: `loadForm(slug)` with an explicit column list, `FieldRow`, server `<form method="post" action={/api/forms/${slug}}>` with hidden `t`, `embed`, honeypot `website`, Turnstile div; `Card` wraps content unless `layout === "plain"`.
- `src/app/api/forms/[slug]/route.ts`: selects `id, organization_id, fields, consent_text, published`; honeypot returns `back(slug, "done=1", embed)`; success `status === "ok"` returns `back(slug, "done=1", embed)`.
- `src/components/ui/card.tsx`: `Card` always adds `bg-white border-slate-200`, so non-light themes use their own wrapper div.
- `/tmp/demail-check/phase5p4.mjs`: harness with helpers `q`, `check`, `fails`, `one`, `asUser`, `files`; trigger function count check is 9 and must stay 9; final two lines must stay last.
