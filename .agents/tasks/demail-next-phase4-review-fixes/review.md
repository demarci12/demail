# Review: demail-next phase 4 review fixes (commit b10244424)

Verdict: APPROVED. No blockers.

## Evidence per finding
1. Threaded follow-up subjects. The coder chose a hint and kept the subject input. `page.tsx` computes `followUp` as "an earlier step is an email step" and shows the hint above each existing variant and under "Add variant". This matches `src/lib/send/run.ts:245-267`, where threading and `Re: <first subject>` apply only when earlier sent messages carry a `provider_thread_id` (Gmail/Microsoft), so Resend variant subjects still apply. README adds a "Follow-up subjects" bullet. The choice and the reason are stated in the report.
2. Test-send key. `test-send.ts` now builds `test:<step>:<variant>:<sha256(mailbox.id, subject, text)[0:16]>:<minute>`. A mailbox switch or an edit yields a new key. The README line was updated to match.
3. Reply attribution. New migration `20260101001700_campaign_reports_tuning.sql` (after 001600; 001600 untouched) replaces the correlated subquery over the `sent` CTE with `cross join lateral` on `public.messages` filtered by contact_id, campaign_id, status 'sent' and `sent_at <= r.at`, `order by sent_at desc limit 1`. The predicates match the old `sent` CTE plus the old inner filter. The old null rows (replies with no earlier message) were filtered out later. In the new version those rows drop out of the lateral join, so the results are the same. `messages_contact_idx (contact_id)` exists in 000400.
4. Whitespace blank. `campaign_missing_merge_fields` now tests the coalesced value against `^[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*$`. That is the set JS `String.prototype.trim` removes, which `renderTemplate` (`src/lib/merge.ts:33`) uses. The coder's pglite spot check agreed with JS trim on null, empty, space, tab, newline/CR, NBSP and non-blank values.

Both functions are `create or replace` with unchanged signatures, `security invoker`, `search_path = ''`, and the revoke from public/anon plus the grant to authenticated/service_role restated. The previous release keeps working on the new schema, and a rollback loses no data.

## Constraints and verification
- Only `demail-next/` files changed (README, campaign page, test-send, the new migration). The added lines contain no em dash and no fork-origin name.
- The commit subject is one `feat:` line with no body and no attribution. The commit is local only; origin/main is behind HEAD.
- Recorded in verification.md: `pnpm typecheck` passed, `pnpm lint` passed, and `phase4.mjs` passed with all 18 migrations applied in order, the grant and invoker checks passing, and stats unchanged (A `1,0,0,0,1`, B `2,1,1,1,0`).
