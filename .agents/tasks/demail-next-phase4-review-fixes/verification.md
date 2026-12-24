# Verification: demail-next phase 4 review fixes

Commit: b10244424 (on main, not pushed). New migration: `demail-next/supabase/migrations/20260101001700_campaign_reports_tuning.sql`.

## Findings

1. Threaded follow-up variant subject. Option chosen: a hint, with the subject input kept. Resend senders do not thread, so on Resend the variant subject is still used; hiding or disabling the input would remove a working feature for them. On every email step that has an earlier email step, the campaign page shows the hint under "Add variant" and above each existing variant's form. README has a new "Follow-up subjects" bullet under A/B variants.
2. Test-send idempotency key is now `test:<step>:<variant>:<first 16 hex of sha256(mailbox id, subject, text)>:<minute>` (`src/lib/send/test-send.ts`). The README test-send line now says identical clicks send once and a changed mailbox, subject or body sends again.
3. In migration 001700, `campaign_message_stats` uses `cross join lateral` on `public.messages` (contact_id, campaign_id, status 'sent', sent_at <= first reply, order by sent_at desc limit 1). This uses `messages_contact_idx` and drops the correlated scan over the `sent` CTE. Results are the same, because a reply with no earlier message now drops out of the lateral join, where before it produced a null that the old version then filtered out. The function stays `security invoker` with `search_path = ''`, and its revoke/grant is restated.
4. In migration 001700, `campaign_missing_merge_fields` treats a value as blank when it matches `^[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*$`, which is the set of characters JS `trim` removes. The function is still `security invoker` and its grants are restated.

Both functions are `create or replace` with unchanged signatures and return types, so the previous release keeps working on this schema and a rollback loses no data.

## Commands run (in demail-next)

- `pnpm typecheck`: pass, no output.
- `pnpm lint`: pass, no output.
- `cd /tmp/demail-check && node phase4.mjs`: OK. All 18 migrations apply in filename order, including 001700. All checks pass, including security invoker and the authenticated/service_role (not anon) grants on all three functions, stats A `1,0,0,0,1` and B `2,1,1,1,0` (same as before), and missing first_name.
- One-off pglite spot check of the new blank regex against JS `trim` for null, '', ' ', tab, newline/CR, NBSP, 'x' and ' a\t': the two agree on every value.
- Added lines: no em dash, no fork-origin name. Only `demail-next/` files changed.
