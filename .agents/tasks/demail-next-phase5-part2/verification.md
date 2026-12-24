# Verification: demail-next Phase 5 part 2

## Iteration 1 (HEAD cba50c12e, base 1ee32dd51)

No review.md existed, so this is the cross-FEAT integration pass over the five FEAT commits
(dcaa90d6b, 7f7e72593, a1be67619, 02f739cdb, cba50c12e).

Commands and results:

- `cd demail-next && pnpm install`: "Already up to date", exit 0 (lockfile unchanged).
- `pnpm typecheck` (`tsc --noEmit`): no output, exit 0.
- `pnpm lint` (`eslint .`): no output, exit 0.
- `cd /tmp/demail-check && node phase5p2.mjs`: exit 0, 170 `ok` lines, no FAIL, ends with `OK`. Stderr shows only the MODULE_TYPELESS_PACKAGE_JSON warning. The script asserts migrations 002200, 002300, 002400 and 002500 are applied, the generic "every org table has RLS" check passes (empty list), and there are explicit RLS checks on crm_push_skips, forms, form_submissions, form_rate_buckets and org_branding.
- `git diff --name-status 1ee32dd51 -- demail-next/supabase/migrations`: only `A` for 20260101002200_crm_push_skips.sql, 20260101002300_forms.sql, 20260101002400_agencies.sql, 20260101002500_branding.sql.
- `git diff --name-only 1ee32dd51 | grep -v '^demail-next/'`: empty, so every changed path is under demail-next/.
- Added lines in `git diff 1ee32dd51 -- demail-next`: no em dash, no fork-origin product name (case-insensitive grep, both empty).
- README: `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are in setup step 6, the env table, Hosted forms and Known limitations. `.env.example` lists both. The release line says this release builds Phase 5 part 2 on top of part 1 and that Phase 5 part 3 is next.
- docs/ROADMAP.md: has "Part 2 shipped:", "Part 2 decisions:" and "Part 3 plan:", and both "Next:" lines (Phase 3 and Phase 4) say "Next: Phase 5 part 3."

Seam review (no change needed):

- `src/lib/database.types.ts`: matches the migrations column for column for crm_push_skips, forms, form_submissions, form_rate_buckets and org_branding, the organizations.is_agency and agency_id columns, and the functions submit_form, my_workspaces, set_agency_mode, create_client_workspace, detach_client_workspace, agency_clients, workspace_agency and workspace_branding.
- `src/app/app/layout.tsx` (FEAT-002, 004, 005): nav has Forms and Agency, the switcher groups client workspaces under each agency from `my_workspaces`, and branding drives the header, tab title and icon, links and Powered by line. All three edits fit together.
- `src/app/f/[slug]/page.tsx` (FEAT-003, 005): the honeypot, fill-time token, Turnstile widget and script, embed flag, and the branding logo, legal links and conditional Powered by line all sit together. The form keeps its own accent color. "Powered by Demail" still shows on forms without branding, which matches the FEAT-003 behavior.
- README sections are in order: HubSpot sync (the Push bullet covers skipped replies), Hosted forms, Agencies, White-label, Design decisions (Forms spam protection, Agency access, Tenant isolation) and Known limitations (Turnstile, agency rollback). They do not contradict each other.
- The remaining direct `organization_members` reads (members page and actions, onboarding count) are correct: they scope to the current workspace's direct members or to the user's own direct memberships, and agency staff always have a direct agency membership.

Commit: none (no repository change was needed).
