# Verification: demail-next Phase 5 part 5 (iteration 1, cross-FEAT integration)

HEAD: `c5cef605d` (FEAT-002) on `f989c41b1` (FEAT-001) on base `8332423f6`. No fix commit was needed in this step.

## Commands

| Command | Result |
|---|---|
| `cd demail-next && pnpm install` | exit 0, "Already up to date" |
| `cd demail-next && pnpm typecheck` (`tsc --noEmit`) | exit 0, no errors |
| `cd demail-next && pnpm lint` (`eslint .`) | exit 0, no findings |
| `cd /tmp/demail-check && node phase5p5.mjs > p5p5.out 2> p5p5.err` | exit 0, 501 `ok` lines, last line `OK`; stderr only Node's MODULE_TYPELESS_PACKAGE_JSON warning |

Relevant pglite assertions (all `ok`): migration 003300 applied; `campaign_branch_results` has RLS and one member SELECT policy; norls empty after 003300 and after 003400; trigger function count still 9 after 003300 and after 003400; migration 003400 applied; forms still has RLS with its 4 org-scoped member policies; theme, focus_mode and redirect_url CHECKs; `branchTarget`, `graphProblems`, `parseFields` page_break, `formPages` and `normalizeRedirectUrl` cases, including the normalized URL passing the DB check.

## Seam review (diff `8332423f6..HEAD`, 16 files under `demail-next/`)

- `database.types.ts`: `campaign_steps` gains the seven branch columns in Row, Insert and Update; `campaign_branch_results` matches migration 003300 (enrollment_id, step_id, organization_id, campaign_id, outcome, decided_at); `forms` gains theme, focus_mode, redirect_url; functions `claim_send_batch` and `decide_branch` added; `step_type` includes `branch`. Consistent with both migrations.
- ROADMAP: both "Next:" lines (Phase 2, Phase 4) say "Next: Phase 5 part 6."; Phase 2 moves branching to "Shipped later"; Part 5 shipped, Part 5 decisions, Part 5 upgrade order (003300, then 003400, then deploy; schedule.sql no re-run) and Part 6 plan present. The only "part 5" Next mention left is inside the historic Part 4 decisions, which is correct.
- README: release line says Phase 5 part 5 and "Phase 5 part 6 is next"; "Not included yet" drops branching, multi-page forms and visited site and adds file fields, notifications and double opt-in; Upgrading names 003300 then 003400 then deploy; Conditions section and Hosted forms extras present; launch-check sentence updated.
- No em dash and no fork-origin product name in any changed file (grep over all 16 files).
- Logging: the only new log line is `console.error("decide_branch failed", { enrollment: e.id })`; no secret, token or DSN. No new env vars, so README and `.env.example` need no change.
- Rollback and old-release behavior match the plan: `claim_due_enrollments` keeps its signature and grants and skips campaigns with a branch step; new code falls back to it on `PGRST202`; the submit route reads `redirect_url` only from the form row, re-checks it with `normalizeRedirectUrl`, and never redirects an embed.
- `supabase/setup/schedule.sql` needs no new job.
