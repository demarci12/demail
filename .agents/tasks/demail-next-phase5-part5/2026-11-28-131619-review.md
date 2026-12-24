# Condition steps in campaigns and hosted form display extras for demail-next

This change ships Phase 5 part 5 of demail-next in two commits. The first adds a `branch` step type to campaigns (opened, clicked, replied, visited site, and an unconditional "end of path"). A service-only `decide_branch` decides each one once per enrollment and stores the result in a new `campaign_branch_results` table, with forward-only targets and a rollback-safe claim split. The second adds form themes, focus mode, page breaks and an optional https redirect after submit. File fields, submission notifications and double opt-in move to a new ROADMAP "Part 6 plan". Both migrations (003300, 003400) are additive apart from a widened step check and a same-signature redefinition of `claim_due_enrollments`.

Watch for: deleting a website tracker silently widens a "visited site" condition from that tracker to any tracker (confirmed); the Yes/No counts on the campaign page are capped by PostgREST `max_rows` (likely); visited-site outcomes outlive the tracker's retention window as stored booleans (confirmed, undocumented). None of these block shipping.

**Verdict**: APPROVED

## High-level view

Condition steps are ordinary `campaign_steps` rows, so positions still order the sequence. A campaign without branch rows runs the exact send path it ran before; the only engine change for linear campaigns is calling `claim_send_batch`, whose body is the old claim. The previous release keeps calling `claim_due_enrollments`, now redefined to skip any campaign that has a branch step, so after a rollback those campaigns wait instead of misreading a branch as a blank email. New code on the old schema falls back to the old claim on `PGRST202`.

A decision is computed when the enrollment reaches the step, only from activity since the enrollment was created, written once and re-read on every retry, so a crash or an overlapping tick takes the same path. Forward-only is enforced three times: Server Actions refuse saves, moves, deletes and launches that break it, a composite FK keeps targets inside the campaign, and at run time `branchTarget` ends the enrollment for any target that is missing or not later. A member who writes a backward target directly through PostgREST gets a completed enrollment, never a loop or a send.

The visited-site condition reads only `site_page_views`, which hold only consented and unpurged views. Two edges are not covered by the decision record: a deleted tracker turns a tracker-specific condition into an any-tracker one, and the stored boolean outlives the views it was derived from.

The form redirect is read only from the stored row. It is checked at save, by a DB `CHECK`, and again in the submit route and on the page before use. Embeds never 303 out of their frame and get a `target="_top"` Continue link instead.

<details>
<summary>Issues (4)</summary>

1. **Deleted tracker widens visited-site conditions** — `branch_tracker_id` is `on delete set null` and `decide_branch` reads null as "any tracker", so deleting a tracker changes who takes the Yes path. Since 003300 is not applied anywhere yet, refuse tracker deletion while a condition references it, or decide such a condition as false, or at minimum document it in README Conditions.
2. **Branch counts capped by max_rows** — the campaign page fetches every `campaign_branch_results` row with `.limit(10000)`, but `supabase/config.toml` sets `max_rows = 1000` (also the hosted default), so Yes/No totals stop growing after 1000 decisions per campaign. Count per step with `count: "exact", head: true` or a small grouped RPC.
3. **Visited-site outcome outlives retention** — a `true` outcome records that a contact visited the site and stays until the enrollment or contact is deleted, past the tracker's retention window. State this in README Conditions under "Website data", or clear `visited_site` results in the purge job.
4. **Claim error wording** — `run.ts` throws `claim_due_enrollments failed` even when `claim_send_batch` was the call that failed. Name the function actually called.

</details>

<details>
<summary>Details</summary>

### Claim split and rollback behavior

```
previous release ──► claim_due_enrollments(batch)  ── skips campaigns with any type::text='branch' step
new release      ──► claim_send_batch(batch)       ── old body, claims everything
                     └─ PGRST202 (before 003300) ──► claim_due_enrollments
```

The enum value is added in the same transaction as its first textual use, so every reference compares `type::text = 'branch'`; pglite applies the file as one implicit transaction too, which is the same condition the hosted apply will hit. The error after the fallback still names `claim_due_enrollments` when `claim_send_batch` failed, which only affects log wording (confirmed, `run.ts` line 49).

### Timing of a condition

A condition is checked the moment the enrollment reaches it, so a condition placed straight after an email will almost always answer No (confirmed by the design: nothing waits at a branch step). The add form tells members to put a wait before it, which is the only mitigation; a launch check that flags a condition directly after an email would catch the mistake earlier.

### Visited site: tracker deletion and retention

```sql
add constraint campaign_steps_branch_tracker_fkey foreign key (branch_tracker_id, organization_id)
  references public.site_trackers (id, organization_id) on delete set null (branch_tracker_id);
...
and (s.branch_tracker_id is null or pv.tracker_id = s.branch_tracker_id)
```

Deleting a tracker cascades its visitors and views away and nulls the step's tracker, after which the condition matches views on every other tracker of the workspace (confirmed by reading the FK and the predicate; the pglite check asserts the null but not the widened meaning). Contacts reaching the step after the deletion can take the Yes path on a site the member never selected. It sends nothing the sequence would not otherwise send, but it changes the condition without any member action, and the campaign page then shows "your site" in the summary, which hides the change.

The stored `outcome = true` for a visited-site condition is a derived fact about website behavior kept beyond the tracker's retention window (confirmed: no purge touches `campaign_branch_results`). The README says the condition "never sees more than the Website page does", which is true at read time but not of what it stores.

### Yes and No counts

```ts
supabase.from("campaign_branch_results").select("step_id, outcome").eq("campaign_id", id).eq("organization_id", org.id).limit(10000),
```

PostgREST caps responses at `max_rows` (1000 in `supabase/config.toml` and by default on hosted projects), so the client-side tally undercounts once a campaign has more than 1000 decisions across its conditions (likely). The same pattern already exists for the enrollment status list on this page. The counts are display only.

### Not tested

The pglite check covers schema, grants, `decide_branch`, both claims and the pure helpers. Not tested: the engine branch path and `PGRST202` fallback in `run.ts`, the Server Action graph guards, the Stop on reply toggle round trip, and `PagedForm` validation across pages. These are verified only by typecheck and reading; tests are opt-in in this repo.

</details>

<details>
<summary>File map</summary>

- `supabase/migrations/20260101003300_campaign_branches.sql`: `branch` enum value, step columns and FKs, widened check, `campaign_branch_results` with RLS, `claim_send_batch`, redefined `claim_due_enrollments`, `decide_branch`.
- `supabase/migrations/20260101003400_form_display.sql`: `forms.theme`, `focus_mode`, `redirect_url` with checks.
- `src/lib/send/branch.ts`: condition and action constants, `branchTarget`, `graphProblems`.
- `src/lib/send/run.ts`: claim switch with fallback, branch step handling.
- `src/app/app/campaigns/actions.ts`: Stop on reply setting, `addBranch`, `updateBranch`, graph guards on move, delete and launch.
- `src/app/app/campaigns/[id]/page.tsx`: condition summary, edit form, Yes/No counts, add condition and end of path.
- `src/app/app/campaigns/settings-fields.tsx`: Stop on reply checkbox.
- `src/lib/input.ts`: `page_break`, `formPages`, `normalizeRedirectUrl`.
- `src/app/app/forms/actions.ts`, `src/app/app/forms/[id]/page.tsx`: theme, focus mode, redirect and page break settings.
- `src/app/f/[slug]/page.tsx`, `src/app/f/[slug]/paged-form.tsx`: themes and the client pager.
- `src/app/api/forms/[slug]/route.ts`: stored-row redirect after a successful or honeypot submission.
- `src/lib/database.types.ts`: new columns, table and functions.
- `README.md`, `docs/ROADMAP.md`: Conditions and form docs, Part 5 decisions, upgrade order, Part 6 plan.

Full diff: `git -C /Users/martondeak/Developer/demail/demail diff 8332423f657998ef6b203b1e1591eae5d695c21c..HEAD -- demail-next`

</details>

## Verification re-run by this review

`pnpm install`, `pnpm typecheck` and `pnpm lint` in `demail-next` exit 0. `node /tmp/demail-check/phase5p5.mjs` exits 0 with no `FAIL` and `OK` as its last stdout line; it covers RLS and the single member SELECT policy on `campaign_branch_results`, service-role-only execute on `claim_send_batch`, `claim_due_enrollments` and `decide_branch`, the trigger-function count still 9, no org table without RLS after 003300 and 003400, and the redirect CHECK accepting `normalizeRedirectUrl` output. An extra pglite run confirmed that deleting a campaign whose branch step targets another of its steps, and deleting the organization, both cascade cleanly. The diff adds only the two new migrations and edits none of the 33 applied ones, touches nothing outside `demail-next/`, adds no env var, and its added lines contain no em dash and no fork-origin name.

`supabase/setup/schedule.sql` needs no new job. Upgrade order: apply `20260101003300_campaign_branches.sql`, then `20260101003400_form_display.sql`, then deploy.
