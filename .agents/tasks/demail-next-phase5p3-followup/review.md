# Review: demail-next Phase 5 part 3 follow-up

Range: `05ef08e5a4cbd3700215a27e0ab2deefca1b0c84..c153afe85` (one commit). Verdict: APPROVED, no blockers.

## Evidence per finding

1. **Paused mailbox on reconnect.** `src/lib/mail/connect.ts:14-19` now selects `status` and, when it is `paused`, updates only `provider`, `provider_account_id` and `last_error`; credentials and sync state are still saved. Applied to both flows, which is a sensible choice for the member flow. `paused` is set only by members (`app/mailboxes/actions.ts:37`); credential failures set `disconnected` (`credentials.ts:40`, `send/run.ts:391`, `warmup/run.ts:354`), so a broken mailbox still returns to `active` on reconnect. `claim_due_mailbox_syncs` claims only `status = 'active'`, so the upserted sync row for a paused mailbox does nothing until Resume. README (mailbox section and connect-link "Uses") and ROADMAP connect-link decision document it.
2. **Prototype key lookup.** `src/app/connect/[token]/page.tsx:49` and `src/app/f/[slug]/page.tsx:115` guard with `Object.hasOwn`. Other public pages (`invite/[token]`, `agency-invite/[token]`, `onboarding`) render a fixed sentence or the query text and have no keyed lookup. Remaining `X[key]` lookups in `src/app/app/*` are keyed by enum or database values, not query params.
3. **Upgrade order.** README "Upgrading" section: migrations, then deploy, then `schedule.sql` when needed, with the consequence of the wrong order. The consequences match the code: `send/run.ts:111-114` holds enrollments when `send_pool_state` errors, and `ai/run.ts:41-46` throws `AiError("provider")` when the agency lookups fail.
4. **Rollback note.** ROADMAP "Rollout window" now states migrations are not reverted and that `reserve_ai_call` keeps enforcing `monthly_ai_pool` on the agency's own workspace-key calls, which matches `20260101002800_agency_pools.sql:236-251`.
5. **Sender names.** README now says only the custom domain and branded sign-in page are planned for part 4; ROADMAP adds "Branded sender names" under "Still open". The two agree.
6. **Trigger function grants.** New `supabase/migrations/20260101003000_trigger_function_grants.sql` revokes all from `public, anon, authenticated` on nine functions. A grep for `returns trigger` across `supabase/` finds exactly those nine (`set_updated_at`, `prevent_org_change`, `guard_last_owner`, `suppress_matching_contacts`, `guard_agency_fields`, `guard_branding_agency`, `guard_display_name`, `guard_pool_agency`, `guard_client_cap`). All take no arguments, so the signatures resolve.
7. No change required; none made.

## Constraints

- The only migration change is the added `003000` file, numbered after `002900`. No existing migration was edited.
- The diff touches only `demail-next/`. `.agents/` is untracked, and the root LICENSE is unchanged.
- The commit subject is `feat: ...`, one line with no body and no attribution. It describes the invariant.
- The added lines contain no em dashes and no Warmbly name.

## Verification evidence (recorded by coder, not rerun)

- `pnpm typecheck` exit 0.
- `pnpm lint` exit 0.
- `node /tmp/demail-check/phase5p3.mjs` exit 0 with 305 ok lines. This run applied all migrations, checked RLS on every `organization_id` table and simulated Supabase default function grants. It confirmed that none of the nine trigger functions is executable by anon or authenticated, that a trigger still fires for authenticated, and that a direct `guard_last_owner()` call as authenticated fails.
