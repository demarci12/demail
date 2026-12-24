# Implementation Plan: demail-next (Next.js + Supabase), phase 1 and start of phase 2

Root: `/Users/martondeak/Developer/demail/demail`. New directory: `demail-next/` (standalone pnpm project with its own lockfile, no root workspace). Never touch the Go tree, `web/`, `admin/`, `site/`, `docs/`, `install.sh`. The root checkout already shows ` D LICENSE`; do not stage or restore it. Stage only `demail-next/`.

## Decisions (record them in the README "Design decisions" section)

1. **Directory**: `demail-next/`.
2. **Scheduling split**: Vercel Hobby cron runs at most once a day, so it cannot drive sending. `pg_cron` (free on Supabase) runs every minute and calls the Next.js route `POST /api/cron/send` through `pg_net`, with `Authorization: Bearer <CRON_SECRET>`. The URL and secret live in Supabase Vault, set by the user through `supabase/setup/schedule.sql` (run once in the SQL editor), never in a migration. `vercel.json` also declares a daily cron on the same route as a fallback for users who skip pg_cron. Edge Functions and pgmq are not used in phase 1: sending shares code with the app, so one deployment is simpler, and a queue table claimed with `FOR UPDATE SKIP LOCKED` (`claim_due_enrollments`) is enough. Each tick sends a bounded batch (env `SEND_BATCH_SIZE`, default 20) and sets `export const maxDuration = 60`.
3. **Sender**: Resend only in phase 1. One Resend API key per instance (`RESEND_API_KEY`, env only). A mailbox row is a sender identity (from address, name, daily cap, status), not a credential store. SMTP/IMAP/OAuth mailboxes are phase 3.
4. **Long-lived connections (IMAP idle, SMTP pools)**: not possible on Vercel or Supabase Edge Functions. Known limitation, documented in the roadmap: later reply sync uses either provider push (Gmail Pub/Sub, Microsoft Graph subscriptions, Resend inbound webhooks) or an optional small external poller container. Not implemented now.
5. **Auth**: Supabase Auth (email + password, with confirmation setting documented). Org creation and invitation acceptance go through `security definer` RPCs so no client can insert members directly.
6. **RLS**: every org-owned table has `organization_id uuid not null`, RLS enabled, and policies using `public.is_org_member(organization_id)` and `public.has_org_role(organization_id, array[...])`. The service role key is used only in `src/lib/supabase/admin.ts` (`import "server-only"`), for the cron sender and the public unsubscribe route.
7. **Unsubscribe**: HMAC-signed token (`UNSUBSCRIBE_SECRET`) over `org_id.contact_id`; public page `/unsubscribe/[token]`, `POST /api/unsubscribe/[token]` for RFC 8058 one-click, and `List-Unsubscribe` plus `List-Unsubscribe-Post` headers on every campaign mail. Writes `suppressed_recipients` and sets `contacts.subscribed=false`.
8. **Warmup, tracking pixels, replies, AI, CRM**: out of scope, listed in `demail-next/docs/ROADMAP.md`.

## Data model (port of `internal/infrastructure/db/migrations/000001_baseline.up.sql`, simplified)

Source tables read: `campaigns` (l.567), `contacts` (l.672), `email_accounts` (l.942), `sequences` (l.1615), `suppressed_recipients` (l.1713). Go uses `user_id` plus nullable `organization_id`; the port makes `organization_id` NOT NULL and keeps `created_by` for attribution only.

Migrations in `demail-next/supabase/migrations/` (timestamp names, applied in order):

- `20260101000000_extensions_and_helpers.sql`: `pgcrypto`, enums (`member_role` owner|admin|member, `mailbox_status` active|paused|disconnected, `campaign_status` draft|active|paused|completed, `step_type` email|wait, `enrollment_status` active|completed|stopped|failed, `message_status` queued|sent|failed|skipped), `set_updated_at()` trigger fn.
- `20260101000100_organizations.sql`: `organizations`, `organization_members (organization_id, user_id, role, pk both)`, `invitations (id, organization_id, email, role, token_hash, invited_by, expires_at, accepted_at)`. Functions `is_org_member`, `has_org_role` (both `security definer`, `set search_path = ''`, `stable`), RPCs `create_organization(name)`, `accept_invitation(token text)` (hashes with sha256, checks email matches `auth.jwt()->>'email'`, expiry, single use), `create_invitation(org, email, role)` returns raw token once. Policies: members select own orgs; admins update org; members select membership rows of their orgs; admin/owner manage members except the last owner; invitations visible to admin/owner only. No direct insert policy on `organizations` or `organization_members`.
- `20260101000200_contacts.sql`: `contacts (id, organization_id, email citext-like via lower() unique index on (organization_id, lower(email)), first_name, last_name, company, phone, custom_fields jsonb default '{}', subscribed bool default true, created_by, timestamps)`, `labels (id, organization_id, name, color, unique(organization_id, lower(name)))`, `contact_labels (contact_id, label_id, organization_id)` with composite FKs so the org must match. Org member policies: select/insert/update/delete for members (delete requires admin).
- `20260101000300_mailboxes.sql`: `mailboxes (id, organization_id, email, from_name, reply_to, provider text check in ('resend'), status, daily_limit int default 50 check 1..5000, min_gap_seconds int default 600, signature_plain, signature_html, timezone, created_by, timestamps, unique(organization_id, lower(email)))`. Admin/owner write, members read.
- `20260101000400_campaigns.sql`: `campaigns (id, organization_id, name, status, stop_on_reply, daily_limit, timezone default 'UTC', send_days smallint bitmask default 62 (Mon-Fri), send_start time default '08:00', send_end time default '18:00', unsubscribe_header bool default true, created_by, timestamps)`, `campaign_steps (id, campaign_id, organization_id, position int, type step_type, name, subject, body_plain, body_html, wait_seconds int, unique(campaign_id, position))` with a CHECK that email steps have subject+body and wait steps have `wait_seconds > 0`, `campaign_mailboxes (campaign_id, mailbox_id, organization_id)`, `campaign_contacts (id, campaign_id, contact_id, organization_id, status enrollment_status, current_step int default 0, next_send_at timestamptz, last_sent_at, mailbox_id, error, unique(campaign_id, contact_id))` plus index on `(status, next_send_at)`, `messages (id, organization_id, campaign_id, contact_id, step_id, mailbox_id, status message_status, resend_id, idempotency_key unique, subject, error, sent_at, created_at)`. All composite FKs `(campaign_id, organization_id)` against a `unique (id, organization_id)` on parents so cross-tenant references are impossible. Policies: member select; member insert/update on campaigns, steps, enrollments; `messages` select only for members (writes only by service role).
- `20260101000500_suppression.sql`: `suppressed_recipients (id, organization_id, email, reason, source text check in ('unsubscribe','bounce','complaint','manual','import'), campaign_id, expires_at, created_at, unique(organization_id, lower(email)))`. Members select/insert/delete (delete admin only). Trigger on insert marks matching `contacts.subscribed=false`.
- `20260101000600_send_functions.sql`: `enroll_contacts(campaign_id, contact_ids uuid[])` (security invoker, skips suppressed or unsubscribed contacts, sets `next_send_at = now()`), `claim_due_enrollments(batch int)` (security definer, execute granted to `service_role` only; selects active campaign + active enrollment where `next_send_at <= now()` with `FOR UPDATE SKIP LOCKED`, pushes `next_send_at` forward 10 minutes as a lease, returns rows), `count_sent_today(mailbox_id)`.
- `supabase/setup/schedule.sql` (not a migration): enable `pg_cron`, `pg_net`, `supabase_vault`; documented placeholders for app URL and cron secret; `cron.schedule('demail-send', '* * * * *', ...)` using `net.http_post`.
- `supabase/seed.sql`: empty-safe, no data. `supabase/config.toml` from `supabase init` (check in).

RLS coverage rule: after the last migration, a query over `pg_class` joined to `information_schema.columns` for tables in `public` with an `organization_id` column must show `relrowsecurity = true` for all. FEAT-001 verifies this.

## File layout

```
demail-next/
  package.json  pnpm-lock.yaml  tsconfig.json  next.config.ts  eslint.config.mjs  postcss.config.mjs
  vercel.json  .env.example  .gitignore  README.md  NOTICE-pointer in README only
  docs/ROADMAP.md  docs/ARCHITECTURE.md (optional short)
  supabase/{config.toml,migrations/*.sql,setup/schedule.sql,seed.sql}
  src/middleware.ts                      # session refresh, redirect unauthenticated from /app
  src/lib/env.ts                         # zod-validated env, server vs public split
  src/lib/supabase/{client.ts,server.ts,admin.ts,middleware.ts}
  src/lib/database.types.ts              # hand-written or `supabase gen types` output, checked in
  src/lib/org.ts                         # current org resolution (cookie `demail_org`)
  src/lib/merge.ts                       # {{first_name}} {{company|fallback}} renderer, no eval
  src/lib/unsubscribe.ts                 # sign/verify HMAC token
  src/lib/email/resend.ts                # send wrapper with Idempotency-Key + headers
  src/lib/csv.ts                         # papaparse parse + mapping helpers
  src/lib/send/{schedule.ts,run.ts}      # send window math, one tick of the sender
  src/app/layout.tsx  globals.css  page.tsx (landing -> redirect)
  src/app/(auth)/{login,signup}/page.tsx  src/app/auth/callback/route.ts
  src/app/onboarding/page.tsx            # create first org
  src/app/invite/[token]/page.tsx        # accept invitation
  src/app/app/layout.tsx                 # shell, org switcher, nav
  src/app/app/page.tsx                   # overview counts
  src/app/app/contacts/{page.tsx,import/page.tsx,[id]/page.tsx}
  src/app/app/campaigns/{page.tsx,new/page.tsx,[id]/page.tsx}  # [id] has steps builder + sender + launch
  src/app/app/mailboxes/page.tsx
  src/app/app/suppression/page.tsx
  src/app/app/settings/members/page.tsx  # members + invite
  src/app/unsubscribe/[token]/page.tsx
  src/app/api/unsubscribe/[token]/route.ts
  src/app/api/cron/send/route.ts
  src/components/ui/*                    # small Tailwind primitives (Button, Input, Table, Dialog)
```

Server mutations are Server Actions in colocated `actions.ts` files, each calling `createClient()` (user session, RLS applies), validating with zod, and never accepting an `organization_id` from the form: the org comes from `src/lib/org.ts` and RLS re-checks it.

## Sending flow (`src/lib/send/run.ts`, called by `/api/cron/send`)

1. Route verifies `Authorization` equals `Bearer ${CRON_SECRET}` in constant time, else 401.
2. `claim_due_enrollments(SEND_BATCH_SIZE)` via admin client.
3. For each row, in order: load contact, step at `current_step`, mailbox. Skip (status `skipped`, enrollment `stopped`) if contact is unsubscribed or in `suppressed_recipients`. Apply campaign window (timezone, `send_days`, `send_start/send_end`); if outside, set `next_send_at` to the next window start and continue. Apply mailbox `daily_limit` (`count_sent_today`) and `min_gap_seconds`; if over, push `next_send_at`.
4. Wait step: set `next_send_at = now + wait_seconds`, advance `current_step`, no mail.
5. Email step: render subject/body with `merge.ts` (missing field with no fallback aborts that enrollment with `error`, never sends a blank), append unsubscribe footer and link, send through Resend with `Idempotency-Key = enrollment_id:step_position`, `List-Unsubscribe`, `List-Unsubscribe-Post`. Insert `messages` row; advance `current_step`; set `next_send_at` from next step's wait or complete the enrollment.
6. Resend errors: 4xx marks the message failed and the enrollment `failed`; 429/5xx keep the lease and retry next tick (`next_send_at = now + 5 min`, bounded attempts via `messages` count).
7. Free-tier note in README: Resend free is 100 mails/day and 3000/month; the instance cap env `INSTANCE_DAILY_SEND_CAP` (default 100) is enforced in `run.ts`.

## Env vars (all documented in `.env.example` and README table)

`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only), `RESEND_API_KEY`, `CRON_SECRET`, `UNSUBSCRIBE_SECRET` (min 32 chars), `NEXT_PUBLIC_APP_URL`, `SEND_BATCH_SIZE`, `INSTANCE_DAILY_SEND_CAP`. `src/lib/env.ts` refuses to boot the server parts when a required one is missing.

## README outline

1. What Demail is, what phase 1 includes, what it does not. 2. Free-tier stack and limits table. 3. Setup: fork or clone, create Supabase project, `supabase link` + `supabase db push` (or paste migrations in SQL editor), auth settings (site URL, redirect URLs), Resend account, verify domain, API key, deploy to Vercel (root directory `demail-next`, env vars), run `supabase/setup/schedule.sql`, create first account and org. 4. Env var table. 5. Local development (`pnpm dev`, optional `supabase start`). 6. Design decisions (items above). 7. Known limitations (IMAP, Resend free caps, Vercel timeouts). 8. Self-host notes. 9. Link to roadmap and root NOTICE. No em dashes, no mention of the prior product name.

## Roadmap doc outline (`demail-next/docs/ROADMAP.md`)

Phase 2 remainder: A/B variants, branching, attachments, test send, pre-launch review. Phase 3: SMTP/IMAP and OAuth mailboxes, reply sync, unibox, bounce and complaint webhooks (Resend), stop on reply. Phase 4: warmup, DNSBL, tracking domain, open/click tracking. Phase 5: AI, verification, lead finder, CRM sync, LinkedIn adapters, agencies. Each with the dependency it needs (for example reply sync needs the long-lived connection answer).

## Ordered items

- [ ] 1. Scaffold `demail-next` (Next.js latest stable, App Router, TypeScript strict, Tailwind, ESLint flat config, pnpm), add deps `@supabase/ssr @supabase/supabase-js resend zod papaparse server-only`, scripts `dev`, `build`, `typecheck` (`tsc --noEmit`), `lint` (`eslint .`; do not use `next lint`, removed in newer Next). Add `.env.example`, `.gitignore` (`.env*` except example), `src/lib/env.ts`, Supabase clients, middleware, `vercel.json`. Files: above. Verify: `cd demail-next && pnpm install && pnpm typecheck && pnpm lint` exit 0.
- [ ] 2. Write the seven SQL files plus `supabase/setup/schedule.sql`, `config.toml`. Depends on 1 only for directory. Verify: apply every migration in filename order to an in-memory Postgres (`@electric-sql/pglite` run once with `pnpm dlx`, preloading a stub `auth` schema with `auth.users`, `auth.uid()`, `auth.jwt()` and roles `anon`, `authenticated`, `service_role`), expect zero errors; then run the RLS coverage query and expect no org-owned table without RLS. If pglite is not usable, review SQL by hand and record that in FEAT findings. Also confirm no policy references a nonexistent column by running a select per table as `authenticated`.
- [ ] 3. Auth and orgs: `database.types.ts`, login, signup, callback, onboarding (calls `create_organization`), app shell with org switcher, members page with invite (shows copyable link, optionally emails it through Resend), `/invite/[token]` accept. Depends on 1, 2. Verify: `pnpm typecheck && pnpm lint`.
- [ ] 4. Contacts: list with search and pagination, edit page, labels, CSV import (parse in browser with papaparse, mapping UI, server action upserts in batches of 500 on `(organization_id, lower(email))`, reports created/updated/skipped/invalid, skips suppressed). Depends on 3. Verify: typecheck, lint.
- [ ] 5. Mailboxes and suppression pages, campaign CRUD, steps builder (add/reorder/delete email and wait steps, merge-field insert with preview from a sample contact), select mailboxes, enroll contacts (by label or all), launch/pause. Depends on 4. Verify: typecheck, lint.
- [ ] 6. Sending: `merge.ts`, `unsubscribe.ts`, `resend.ts`, `send/*`, cron route, unsubscribe page and API route. Depends on 2, 5. Verify: typecheck, lint; run a one-off `tsx` smoke call of `renderTemplate` and sign/verify round trip (not committed).
- [ ] 7. README, `docs/ROADMAP.md`, env table. Depends on 6. Verify: `pnpm typecheck && pnpm lint`, grep-free manual read that no em dash and no prior product name appear (`rg -n "—|arm(bly)" demail-next` must print nothing, case-insensitive for the second pattern).
- [ ] 8. Commit locally (`git add demail-next`, subject `feat: ...` one long line, no body, no attribution), never push.

## Digest

Verified in exploration: root has no `pnpm-workspace.yaml` covering `demail-next`; `demail-next/` does not exist yet; Go migrations live at `internal/infrastructure/db/migrations` (421 `.up.sql` files, baseline `000001_baseline.up.sql`); node v24.16.0, pnpm 12.4.2 and `supabase` CLI are installed at `~/.local/bin/supabase`; `docker` and `psql` are NOT installed, so `supabase start` and `supabase db reset` are unavailable and migration checking uses pglite or manual review. Go tests were not run (not relevant). Root `git status` shows a pre-existing ` D LICENSE`.

| File (new unless noted) | Block | Covered by |
|---|---|---|
| `demail-next/package.json` | scripts typecheck/lint | `pnpm typecheck`, `pnpm lint` |
| `demail-next/supabase/migrations/*.sql` | seven files above | pglite apply + RLS coverage query |
| `src/lib/send/run.ts` | `runSendTick()` | typecheck, lint |
| `src/app/api/cron/send/route.ts` | `POST` | typecheck, lint |
| `src/app/api/unsubscribe/[token]/route.ts` | `POST` | typecheck, lint |
| `README.md`, `docs/ROADMAP.md` | outlines above | manual read |
