# Implementation Plan: demail-next mailboxes and replies

Scope: ROADMAP "Phase 3: more mailboxes and replies" is the next unfinished phase that matches the request (the ROADMAP's Phase 2, richer campaigns, depends on it and is deferred). SMTP/IMAP is out of scope and documented. FEAT files in `features/` hold the step detail; this file holds the decisions and the digest.

## Decisions

1. **Encryption: app-level AES-256-GCM, key in env.** `MAILBOX_ENCRYPTION_KEY` (32 bytes base64), optional `MAILBOX_ENCRYPTION_KEY_PREVIOUS` for rotation. Format `v1.<iv>.<tag>.<ct>`. Tokens go into `mailbox_credentials`, a table with RLS on, no policies and no grants for anon or authenticated, so only the service role reads it. Why not Vault: it needs one RPC per read, is awkward to dump or restore for self-hosts, and a database dump with the Vault key still opens everything, whereas here a database dump alone is useless. Cost: losing the key means reconnecting mailboxes. Resend-only installs need no key.
2. **Push vs polling: polling only.** Gmail watch needs a Google Cloud Pub/Sub topic, IAM and a 7-day renewal. Graph subscriptions need a public validated webhook and renewal every 3 days at most. Both break "easy on free tiers". Gmail uses `history.list` from a stored `historyId`, Graph uses inbox delta with a stored `deltaLink`. Push stays a later accelerator, documented.
3. **Cron fit.** Supabase `pg_cron` is the clock: existing `demail-send` plus a new `demail-sync`, both every minute through `pg_net` with the Vault secrets from `schedule.sql`. Each tick is bounded (`SYNC_BATCH_SIZE` 5 mailboxes, `SYNC_MESSAGES_PER_MAILBOX` 50, 45 s budget, under the 60 s Vercel Hobby limit). Mailboxes with active enrollments are polled every minute, idle ones every 10 minutes, errors back off exponentially up to 60 minutes. Leases (`SKIP LOCKED`, 5 minutes) make overlapping ticks safe. `vercel.json` gets a second daily cron as fallback (Hobby allows two). Token refresh is lazy inside sync and send, so it needs no job.
4. **OAuth state** is a sealed httpOnly cookie with PKCE verifier, no table. Routes live under `/app/mailboxes/connect/...` so the middleware refreshes the session.
5. **Reply storage**: only inbound mail matching a sent campaign message (thread id, then In-Reply-To or References) or an existing thread is stored. The rest of the inbox is never read into the database. Plain text only, 100 KB cap, rendered as text.
6. **Threading**: follow-ups from an OAuth mailbox stay on the first mailbox and thread, subject `Re: <first subject>`, and wait rather than switch mailboxes. Graph cannot carry `List-Unsubscribe` headers (x- headers only), so it relies on the visible footer link and suppression.
7. **Caps**: per-mailbox daily limit and minimum gap apply to every provider through the existing `count_sent_today` and gap logic. `INSTANCE_DAILY_SEND_CAP` applies to Resend only.
8. **Stop on reply**: `stop_enrollments_on_reply` SQL function, sets `stopped_reason = 'replied'`. Auto-replies do not stop; bounces suppress the contact. Sender re-reads enrollment status just before sending.
9. **Realtime**: `threads` and `thread_messages` in `supabase_realtime`; a client component refreshes the server-rendered pages on change. RLS is the guard.

## New env vars (README table and .env.example)

`MAILBOX_ENCRYPTION_KEY`, `MAILBOX_ENCRYPTION_KEY_PREVIOUS`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT` (default `common`), `SYNC_BATCH_SIZE` (5), `SYNC_MESSAGES_PER_MAILBOX` (50). All optional, so existing installs keep working. A provider's connect button shows only when its id, secret and the encryption key are set.

## Ordered items

- [ ] 1. FEAT-001: crypto helper, env, migrations `20260101000700_mailbox_oauth`, `...000800_mailbox_sync_state`, `...000900_unibox`, `...001000_sync_functions`, hand-updated types, OAuth connect routes, credentials module, Mailboxes page.
      Files: `src/lib/crypto/secretbox.ts`, `src/lib/env.ts`, `src/lib/mail/oauth.ts`, `src/lib/mail/credentials.ts`, `src/app/app/mailboxes/connect/[provider]/route.ts` and `callback/route.ts`, `src/app/app/mailboxes/{page.tsx,actions.ts}`, `src/lib/database.types.ts`, migrations, `.env.example`, `README.md`.
      Verify: `cd demail-next && pnpm typecheck && pnpm lint`; migrations apply in pglite, RLS on all org tables, credential and sync-state tables closed to authenticated.
- [ ] 2. FEAT-002 (needs 1): provider send adapters, MIME builder, threading and cap changes in the sender.
      Files: `src/lib/mail/{types,mime,gmail,graph,send}.ts`, `src/lib/send/run.ts`, `README.md`.
      Verify: `pnpm typecheck && pnpm lint`; Resend-only path unchanged on review; CRLF header injection check script outside the repo.
- [ ] 3. FEAT-003 (needs 1, 2): sync engine, classifier, matcher, stop on reply, bounce suppression, cron route, schedule and Vercel cron.
      Files: `src/lib/cron-auth.ts`, `src/lib/sync/{gmail,graph,classify,match,run}.ts`, `src/app/api/cron/sync/route.ts`, `src/app/api/cron/send/route.ts`, `src/lib/send/run.ts`, `supabase/setup/schedule.sql`, `vercel.json`, `README.md`.
      Verify: `pnpm typecheck && pnpm lint`; review for secret-free logs.
- [ ] 4. FEAT-004 (needs 1, 2, 3): unibox list, thread, compose, actions, Realtime client, nav, sync now, docs and ROADMAP.
      Files: `src/app/app/unibox/**`, `src/lib/mail/manual.ts`, `src/app/app/layout.tsx`, `README.md`, `docs/ROADMAP.md`.
      Verify: `pnpm typecheck && pnpm lint`; pglite re-check of RLS and publication.
- [ ] 5. Convergence loop (max 2 iterations): integration verification, then review of the whole diff.

## Digest

- Build/test: `cd /Users/martondeak/Developer/demail/demail/demail-next && pnpm typecheck && pnpm lint`. No test framework, tests not requested. No `go build`, no `pnpm build`.
- `src/lib/send/run.ts` `runSendTick`: sender loop, mailbox choice (`eligible`), `sendMail` call near line 200, `messages` insert after send, `instanceLeft` handling. Changes in FEAT-002 and FEAT-003.
- `src/lib/email/resend.ts` `sendMail`: unchanged, wrapped by `sendThrough`.
- `src/lib/env.ts` `publicEnv`, `serverEnv`: add `mailEnv`.
- `src/app/api/cron/send/route.ts`: bearer check moves to `cron-auth.ts`.
- `src/app/app/mailboxes/{page.tsx,actions.ts}`: `addMailbox` schema has `status` and Resend-only form; keep it, add provider UI.
- `src/app/app/layout.tsx` `nav` array: add Unibox.
- `supabase/migrations/20260101000300_mailboxes.sql`: `provider` check allows only 'resend'; migration 000700 replaces it. `000400_campaigns.sql`: `messages`, `campaign_contacts` get additive columns. `000600_send_functions.sql`: `claim_due_enrollments` pattern reused for `claim_due_mailbox_syncs`.
- `supabase/setup/schedule.sql`, `vercel.json`: add sync job and cron.
- Verified so far: files above read; README states typecheck and lint are the gates; previous run recorded migration check via pglite; node_modules is installed. Nothing has been run in this step.
