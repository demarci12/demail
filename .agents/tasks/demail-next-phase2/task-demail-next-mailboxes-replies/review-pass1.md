# Gmail and Microsoft mailboxes, reply sync with stop on reply, and unibox for demail-next

Phase 2 adds Google and Microsoft OAuth mailboxes (tokens sealed with AES-256-GCM in a service-only table), threaded sending through the Gmail and Graph APIs, minute-by-minute reply polling that stops enrollments on a real reply, and an org-scoped unibox with Realtime refresh. Resend stays the default and needs no new env vars. All changes are inside `demail-next`; the Go code and root `web/`, `admin/`, `site/`, `docs/` are untouched, and the diff has no em dashes and no upstream project name. The security core (credential table closed to clients, PKCE and sealed state cookie, header-injection-safe MIME, text-only rendering) holds up. The weak spots are in reply and bounce classification and one over-broad write policy.

Watch for: (1) any "Delivery Status Notification" mail, including temporary delay notices, permanently suppresses the address and stops its sequences (confirmed, `sync/classify.ts`). (2) `threads_update` lets any member rewrite every column of a thread, including the ids that reply matching depends on (confirmed, `20260101000900_unibox.sql`). (3) The unibox reply goes to the last inbound sender even when that is a bounce or auto-reply (confirmed, `unibox/actions.ts`). (4) Reconnecting a mailbox resets the sync cursor, so replies that arrived while it was disconnected never stop their sequences (likely).

**Verdict**: NEEDS_CHANGES

## High-level view

Credentials are sealed in the app and stored in `mailbox_credentials`, which has RLS on, no policies and no grants for `anon` or `authenticated`. `mailbox_sync_state` is treated the same way, and the sync RPCs are revoked from client roles. The OAuth connect flow binds state, PKCE verifier, org and user into one sealed, httpOnly cookie and re-checks the admin role at the callback. Provider error bodies are never stored or logged.

Sending goes through one dispatcher. Follow-ups stay pinned to the first message's mailbox and thread, the instance cap now applies to Resend mailboxes only, and the enrollment status is re-read just before the provider call. MIME headers are stripped of control characters, so CR/LF injection is not possible.

Replies are polled by a second pg_cron job. Only mail that matches a sent message or known thread is stored. Stop-on-reply is a security-definer SQL function scoped by org. The classification rules and the reconnect path are where correctness gaps remain.

The unibox filters every query by `organization_id` on top of RLS, renders bodies in a `<pre>`, and refreshes through Realtime. Reading is RLS-protected, but the update policy on `threads` is wider than the UI needs.

Free-tier fit is sound: Vercel crons are daily fallbacks, the per-minute work runs from pg_cron with a 45 s budget under the 60 s limit. A Resend-only install needs no new env vars (`mailEnv` fields are all optional) and the instance cap query still counts Resend rows. README and `.env.example` list all ten new variables.

<details>
<summary>Issues (9)</summary>

1. **Delay notices suppress valid addresses** (confirmed) — `classify` treats any subject matching "delivery status notification" as a bounce, which includes "(Delay)" notices, and `ingest` then suppresses the address and stops all its enrollments. Require a permanent-failure signal (5.x.x status, "(Failure)", `delivery-status` part) and ignore delay notices.
2. **Unrestricted `threads` update policy** (confirmed) — members can PATCH `subject`, `snippet`, `mailbox_id`, `provider_thread_id`, `contact_id`, `campaign_id` through PostgREST. Revoke table update and `grant update (status, is_unread)` to `authenticated`.
3. **Reply targets bounce or auto-reply sender** (confirmed) — `replyToThread` picks the latest `direction = 'in'` message regardless of `kind`. Pick the latest inbound with kind `reply`, falling back to the contact email.
4. **Reconnect drops the gap** (likely) — the OAuth callback upserts `mailbox_sync_state` with `cursor: null`, and the first sync only records the current position. Keep the existing cursor on reconnect when one exists (Gmail history ids expire and are handled by the 404 path).
5. **Poison message stalls a mailbox** (possible) — an exception from `ingest` for one message (for example a failed thread upsert) leaves the cursor unchanged, so every tick retries the same message and backs off up to 60 minutes. Catch per message, log the mailbox id, and continue so the cursor advances.
6. **Retry can duplicate a sent mail** (possible) — Gmail and Graph sends have no idempotency key, and a timeout after the provider accepted the request is reported as retryable. Treat a timeout after the request body was sent as unknown, check Sent for the generated Message-ID before retrying, or document it.
7. **`X-Auto-Response-Suppress` marks mail as auto-reply** (possible) — `classify` fires on header presence alone. Exchange and Outlook set this on some human-sent mail, which would keep a sequence running after a real reply. Check the value tokens (OOF, AutoReply) instead, and verify against real Outlook replies.
8. **`refresh_sync_hotness` rewrites every row each tick** (likely) — the unconditional `update` produces a dead tuple per mailbox per minute. Add `where hot is distinct from (...)`.
9. **Working tree has `LICENSE` deleted** (confirmed) — `git status` shows ` D LICENSE`. It is not in the committed diff, but the repo rules require keeping it. Restore it before merge.

</details>

<details>
<summary>Details</summary>

## Bounce and auto-reply classification

`classify` runs in order: bounce, auto-reply, reply. The bounce test matches a `mailer-daemon` or `postmaster` local part, a `delivery-status` content type, or a subject containing "undeliverable" or "delivery status notification". Gmail sends temporary failures as "Delivery Status Notification (Delay)" from `mailer-daemon`, so a delayed message is stored as a bounce. `ingest` then inserts the contact's address into `suppressed_recipients` and stops every active enrollment of that contact with `stopped_reason = 'bounced'`, across all campaigns. A transient problem therefore permanently removes a valid lead. There is no hard/soft distinction at all, so a full mailbox suppresses too.

Two related gaps. The `delivery-status` content-type check only sees the top-level type, and DSNs arrive as `multipart/report`, so that branch rarely fires on Gmail and the sender/subject rules do the work. And the auto-reply rule fires on the mere presence of `X-Auto-Response-Suppress` or `X-Autoreply`. `Auto-Submitted` and `Precedence` are handled by value, which is right. The presence rule for `X-Auto-Response-Suppress` is the one to verify against real Exchange traffic, because a false positive here means a person who replied keeps getting follow-ups.

Matching itself is by provider thread first, then by `In-Reply-To` or `References` against stored `rfc_message_id`. Any non-self inbound message in a campaign thread therefore counts as a reply from the contact, including a colleague or forwarder. That is a reasonable stop-on-reply policy, and `stop_enrollments_on_reply` respects `campaigns.stop_on_reply`.

## Write policy on threads

`threads` has an update policy for any org member with `with check` limited to membership, and no column restriction. The UI only changes `status` and `is_unread`. Through the Supabase client a member can also change `provider_thread_id`, `mailbox_id`, `contact_id` and `campaign_id` (the composite foreign keys keep them in the same org). Reply matching and `stop_enrollments_on_reply` take their contact from these columns, so a rewritten `contact_id` makes the next inbound message stop a different contact's sequence. The fix is a column-level grant:

```sql
revoke update on public.threads from authenticated;
grant update (status, is_unread) on public.threads to authenticated;
```

`thread_messages` has select only. Inserts on both tables go through the service role, which is the right shape. `mailbox_credentials` and `mailbox_sync_state` match the brief: RLS on, no policy, `revoke all` from `anon, authenticated`, and the three RPCs revoked from `public, anon, authenticated`. The recorded pglite check in FEAT-001 and FEAT-004 confirms the grants and the Realtime publication membership.

## Unibox reply recipient

`replyToThread` sets `recipient` to the `from_email` of the newest inbound row. When the newest inbound is a bounce notice or an out-of-office reply, the reply goes to `mailer-daemon@...` or the auto-responder. The same row's `rfc_message_id` also becomes `In-Reply-To`. The thread already stores `contact_id`, so choose the latest `kind = 'reply'` sender, then the contact's email. The reply form also does not check `mailbox.status` itself, but `sendManual` does, so there is no bypass.

## Reconnect and sync cursor

The callback upserts `mailbox_sync_state` with `cursor: null` for both new and existing mailboxes. For a mailbox that was disconnected after an `invalid_grant`, the first sync after reconnect reads only the current historyId (Gmail) or restarts from the last seven days (Graph). Gmail replies received during the outage are never read, and their enrollments continue to send. Preserving a non-null cursor on reconnect lets the existing expiry handling (404 on Gmail, 410 on Graph) cover the stale case.

A related failure mode in `runSyncTick`: `ingest` throws `SyncError` on a failed thread upsert or message insert, which aborts the whole mailbox before the cursor update. The same message is retried on every tick, with exponential backoff to 60 minutes, and later messages are blocked behind it. Handling errors per message and continuing would keep the cursor moving.

## Send retries without idempotency on OAuth mailboxes

Resend sends carry `Idempotency-Key`. Gmail and Graph sends do not, and both adapters return `retryable: true` on any thrown fetch error, including the 20 s abort after the request was already accepted. `run.ts` then reschedules the enrollment five minutes later and sends again. The README states the Resend behavior but not this one. The mailbox daily cap and gap limit the blast radius to one duplicate per failure.

## Sync scheduling cost

`refresh_sync_hotness` updates every `mailbox_sync_state` row each minute without a `where` clause, so each tick writes a new tuple per mailbox even when nothing changed. With a handful of mailboxes this is small, but it is avoidable bloat on a free-tier database. The scheduling itself fits: batch 5, a 5 minute lease so overlapping ticks never double-claim, 45 s budget inside `maxDuration = 60`, and `pg_net` timeout 55 s. With more than 5 hot mailboxes each one is read less often than every minute.

## OAuth connect flow

State and the PKCE verifier live in one AES-GCM sealed cookie (`httpOnly`, `sameSite=lax`, path-scoped to the connect routes, ten minutes, `secure` on https). The callback verifies provider, state, the signed-in user and the admin role before exchanging the code, never surfaces provider response bodies, and refuses a missing refresh token. Two small observations: an existing mailbox with the same address in the org is converted to the OAuth provider in place, including a former Resend sender, and the `message=` query parameter on the Mailboxes page is shown as banner text, so a crafted link can show arbitrary text (it is escaped, so this is cosmetic).

The Google scopes are `gmail.send` and `gmail.readonly`, both restricted. The README states the 100-user cap and seven-day refresh-token expiry in Testing, and the Workspace trusted-app route.

## Verification evidence

The four feature records report `pnpm typecheck` and `pnpm lint` passing, a pglite migration check (RLS on every org table, closed credential tables, Realtime membership), and a throwaway MIME check confirming CR/LF in From, To, Subject and In-Reply-To cannot inject headers. I did not re-run any of them. What was not exercised: `schedule.sql` (pg_cron and pg_net unavailable locally), live Gmail and Graph calls, and any classification against real bounce or Exchange mail. No tests were added, which matches the repo rule that tests are opt-in.

</details>

<details>
<summary>File map</summary>

Full diff: `git diff ea30f0cc6127c13de7a1cc637f461edab6f77e61...HEAD -- demail-next`

- `supabase/migrations/20260101000700..001000_*.sql`: OAuth columns and service-only credential table, sync state, unibox tables with RLS and Realtime, sync RPCs
- `supabase/setup/schedule.sql`, `vercel.json`: `demail-sync` pg_cron job, daily Vercel fallback for sync
- `src/lib/crypto/secretbox.ts`, `src/lib/env.ts`: AES-256-GCM sealing with key rotation, optional mail env schema
- `src/lib/mail/*`: OAuth helpers, credential refresh, MIME builder, Gmail and Graph senders, dispatcher, manual send
- `src/lib/send/run.ts`: provider dispatch, thread pinning, per-provider instance cap, outbound thread recording
- `src/lib/sync/*`, `src/app/api/cron/sync/route.ts`, `src/lib/cron-auth.ts`: Gmail and Graph readers, matching, classification, tick runner, shared cron auth
- `src/app/app/mailboxes/*`: connect and callback routes, disconnect with Google revoke, provider display
- `src/app/app/unibox/*`, `src/app/app/layout.tsx`: inbox, thread, compose, actions, Realtime refresh, nav badge
- `src/lib/database.types.ts`, `README.md`, `.env.example`, `docs/ROADMAP.md`: types, docs, env vars

</details>
