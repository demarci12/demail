# A/B variants, campaign reports, pre-launch review and test sends for demail-next, plus varied warmup openers

This run makes two changes. Part 1 rewrites the first message of 27 of the 48 hand-written warmup threads so that no greeting dominates. Each edited thread lists its old derived key in a new `previousKeys` field, so threads already in flight keep resolving and the 60 day repeat window still holds. Part 2 builds ROADMAP Phase 2 part 1 rather than the AI/CRM/forms/agencies set from the user's summary, because the ROADMAP orders richer campaigns first. That part adds A/B/Z variants for email steps (a new `campaign_step_variants` table and a nullable `messages.variant_id`), three security invoker report functions for per-step, per-variant and per-mailbox results, a pre-launch review page that does not block launch, and a test send that goes only to the signed-in member's address. AI, CRM, forms and agencies are pushed into ROADMAP Phase 5 with recorded decisions. No AI is built, nothing spends money, and no env var was added.

Watch for: on Gmail and Microsoft follow-ups that thread onto an earlier message, a variant's subject is replaced by `Re: <first subject>`, so a subject-only A/B test on a follow-up step sends identical mail with no warning (confirmed). The test-send idempotency key ignores the mailbox and the content, so editing and re-testing within the same minute through Resend returns a provider error instead of sending (likely). Neither blocks shipping.

**Verdict**: APPROVED

## High-level view

The warmup opener edit keeps the existing key derivation (`sha256(theme + subject + turns[0])`) and adds alias resolution on top. `findThread` resolves both current and previous keys for `doReply`. `pickThread` counts a thread as seen if any of its keys was seen. `build()` refuses a thread whose previous key collides with a live key. After the edit the most common opener appears 8 times out of 48, followed by Hey 5 and Hello 4, with more than a dozen forms in use. Subjects and replies are unchanged.

Variants follow the `campaign_steps` pattern exactly: the same four `is_org_member` policies, a composite FK `(step_id, organization_id)` with cascade, the same org-immutable and updated_at triggers, and B to Z labels enforced by a check. Variant A is the step itself, so campaigns without variants send exactly as before. The sender picks a variant from a hash of enrollment and step, which keeps retries stable. It does not change the idempotency key, and only variant A uses the step's HTML body. The gap is threaded follow-ups, where the thread subject overrides the variant subject.

Reports are three `security invoker` SQL functions, revoked from anon and granted to authenticated and service_role, so the existing select policies on messages, tracking, delivery, threads and contacts scope every row. Replies are credited to the last campaign message sent to the contact at or before the first reply in a thread. The reply attribution scales with replies times sent messages and runs on every campaign page load.

The review page is informational. It keeps the Launch button and changes nothing in `launchCampaign`, and the sender still fails blank merge fields and stops suppressed contacts. The test send resolves the step, variant and mailbox through org-filtered reads. It sends only to `user.email` from `auth.getUser()`, writes no message row and adds no tracking, and it logs nothing. Its per-minute idempotency key is coarser than the inputs it covers.

Both migrations (`20260101001500`, `20260101001600`) are numbered after the previous highest (`001400`) and are purely additive, so the N-1 app runs on the new schema and a rollback keeps every row. The diff stat shows changes only under `demail-next/`, and the added lines contain no em dash and no fork-origin name. README and ROADMAP are updated, and the env table and `.env.example` are unchanged.

<details>
<summary>Issues (4)</summary>

1. **Variant subject ignored on threaded follow-ups** — when a Gmail or Microsoft follow-up threads onto earlier mail, every variant goes out under `Re: <first subject>` (confirmed). Say so next to the variant subject field and in README, or hide the subject input for variants of steps after the first.
2. **Test-send idempotency key too coarse** — `test:<step>:<variant>:<minute>` leaves out the mailbox and the content, so editing a draft and re-testing, or switching "Send from", within the same minute gets a Resend 409 instead of a send (likely). Add a short hash of the mailbox id, subject and text to the key.
3. **Reply attribution cost on the campaign page** — `campaign_message_stats` runs a correlated lookup over the `sent` CTE for each reply, and it runs on every load of the campaign page (confirmed structure, scale impact likely). Before large campaigns arrive, change the lookup to a lateral join on `messages (contact_id)` filtered by campaign, or cache the result.
4. **Blank check differs between SQL and JS** — the review uses `btrim` (spaces only) while `renderTemplate` uses JS `trim` (all whitespace), so a value made only of tabs or newlines passes review and fails at send (confirmed, low impact). Use `regexp_replace(value, '\s', '', 'g') = ''` or an equivalent.

</details>

<details>
<summary>Details</summary>

### Warmup opener spread and previousKeys continuity

Before the edit, 18 threads opened with "Hi", 16 with a bare name and 11 with "Hello". After it, Hi is 8 (plus 2 "Hi again"), a bare name 8, no greeting 8, Hey 5, Hello 4, and Morning, Good morning, Good afternoon, Evening and Dear 2 each, with single uses of Small favor, Quick one and Hiya.

```
warmup_threads.library_key (stored, old key)
        |
        v
findThread(key) --> matches t.key or t.previousKeys --> doReply continues turns[1..3]
pickThread      --> seenRecently / seenEver checked across all keys of a thread
build()         --> drops a thread whose previousKeys contain a live key
```

The alias scheme puts one obligation on future editors. Editing a thread that has already been edited means appending its current key to `previousKeys` without replacing the old one. The collision guard in `build()` logs and drops a bad thread, so a mistake shrinks the library silently. Nothing in demail-next enforces the 48-thread floor at runtime. Only the out-of-tree `openers.mjs` check does.

### Variant sending and the threaded follow-up gap

Adding or archiving a variant while the campaign is paused changes n in the `sha256 mod n+1` pick, which reshuffles assignments for steps that have not sent yet.

The subject a variant renders is used only when the message does not thread:

```ts
subject: thread && threadSubject ? threadSubject : subject.text,
```

For Google and Microsoft senders every step after the first threads onto the earlier message. A follow-up variant that differs only in subject therefore sends mail identical to variant A, and its results row compares two identical arms. Neither the "Add variant" hint nor README mentions this. Resend senders do not thread, so the variant subject does apply there.

### Reply attribution cost

Replies are credited with this shape:

```sql
replied as (
  select distinct (
    select s.id from sent s
    where s.contact_id = r.contact_id and s.sent_at <= r.at
    order by s.sent_at desc limit 1
  ) as message_id
  from first_replies r
)
```

`sent` is referenced more than once, so Postgres materializes it, and the subquery scans it once per first reply. A campaign with 20k sends and 1k replies does about 20M row comparisons on every campaign page render, because the RPC sits in the page's `Promise.all`. The cost grows quadratically. `messages_contact_idx (contact_id)` exists, so a lateral lookup against `public.messages` filtered by campaign and status would use an index.

`campaign_missing_merge_fields` follows the `contactData` override rules, but its blank test is `coalesce(btrim(...), '') = ''`. `btrim` strips only spaces, while `renderTemplate` trims all whitespace. A tab-only or newline-only value therefore passes review and fails at send.

### Test send idempotency

```ts
idempotencyKey: `test:${input.testKey}:${Math.floor(Date.now() / 60000)}`, // testKey = `${stepId}:${variant}`
```

Resend replays the same key with the same payload. It rejects the same key with a different payload with a 409, which `sendMail` returns as a non-retryable error carrying Resend's message. On a draft campaign, editing the body and pressing Send test again within the minute, or switching the "Send from" mailbox, shows that error instead of sending. README's "Two clicks within the same minute send once" is accurate only for identical clicks.

### Test coverage

The repo has no automated tests, and tests are opt-in. Verification came from `pnpm typecheck`, `pnpm lint` and the out-of-tree pglite script `phase4.mjs`, which applied all 17 migrations and checked RLS, the variant policies, FK and label refusals, `variant_id` set null, the pick spread, the function grants, and the report data. `openers.mjs` covered the opener spread and key aliasing.

Not tested: the threaded follow-up subject path with variants, test sends against real providers (including the Resend 409 case), reply attribution when a contact has several threads in one campaign, and `findThread` resolving a real in-flight `library_key` in `doReply`.

</details>

<details>
<summary>File map</summary>

- `supabase/migrations/20260101001500_campaign_variants.sql`: new `campaign_step_variants` table with RLS, plus `messages.variant_id`.
- `supabase/migrations/20260101001600_campaign_reports.sql`: `campaign_message_stats`, `campaign_blocked_enrollments`, `campaign_missing_merge_fields`.
- `src/lib/database.types.ts`: types for the new table, column and functions.
- `src/lib/send/variants.ts`: `pickVariant`.
- `src/lib/send/run.ts`: variant loading, rendering and `variant_id` on sent messages.
- `src/lib/send/test-send.ts`: untracked test send.
- `src/lib/merge.ts`: `requiredFields`.
- `src/app/app/campaigns/actions.ts`: `addVariant`, `updateVariant`, `deleteVariant`, `sendTestStep`.
- `src/app/app/campaigns/[id]/page.tsx`: variant forms and previews, By step and By mailbox tables, test-send form, Review link.
- `src/app/app/campaigns/[id]/review/page.tsx`: new pre-launch review page.
- `src/lib/warmup/types.ts`, `library/index.ts`, `run.ts`: `previousKeys`, `findThread`, alias-aware `pickThread`.
- `src/lib/warmup/library/*.ts`: opener edits on 27 threads.
- `README.md`, `docs/ROADMAP.md`: Phase 2 part 1 shipped, Phase 5 part 1 plan.

Full diff: `git -C /Users/martondeak/Developer/demail/demail diff c506e7ba81ddf9713eb3da28bd0985bb744cdcfa -- demail-next`

</details>
