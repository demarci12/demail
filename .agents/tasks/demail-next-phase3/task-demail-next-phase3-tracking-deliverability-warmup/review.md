# Tracking, deliverability and warmup for demail-next

Adds signed open and click tracking with per-campaign toggles and bot, prefetch, privacy-proxy and own-read filtering. Adds bounce and complaint events, SQL health bands (Healthy, Watch, Throttled, Paused) that the cold sender honours, SPF/DKIM/DMARC checks with publishable records and a deliverability dashboard. Adds warmup between a workspace's own Google and Microsoft mailboxes, using 48 hand-written threads, a 10/day +1/day ramp capped at 40, human-delay replies inside a workday, a per-mailbox toggle and an opt-in filter tag. Evidence comes from the FEAT-001 to FEAT-004 findings (pglite migration runs, typecheck, lint). I did not re-run the suites. The executor, placement, webhook and DNS code were verified by reading only, not against real providers.

Watch for: the library openers are not fully varied (possible); the own-read cookie is the same for every member (possible); the warmup executor has never run against a real mailbox (confirmed gap, stated by the author).

**Verdict**: APPROVED

## High-level view

Tracking is stateless. Tokens are HMAC-signed with a key derived from `UNSUBSCRIBE_SECRET`, so there is no new env var. Classification is a pure module, and every hit is stored with a counted flag and a reason, which keeps the filtered traffic auditable. Click redirects only follow http(s) targets that were signed at send time, so the endpoint is not an open redirect.

Deliverability is computed in SQL (`refresh_mailbox_health`) and read by the cold sender. Paused mailboxes skip sending. Throttled mailboxes get half the daily limit and double the minimum gap. Warmup reads the same band. The Resend webhook verifies the Svix signature with a 5 minute tolerance and answers 503 when no secret is configured.

Warmup is planned in SQL and executed by a per-minute job. Every worker query filters on `organization_id`, so a tenant cannot reach another tenant's mailboxes. Warmup text passes a wording validator that refuses mentions of warmup, tests, automation and the product name. The filter tag is off by default and has the form `dm-xxxxxxxx`.

The Vercel versus pg_cron split holds: `vercel.json` is unchanged (two daily crons) and the per-minute and 5-minute work lives in `schedule.sql`.

<details>
<summary>Issues (3)</summary>

1. **Repeated greeting in library threads** (possible, non-blocking) — about 9 of the 48 opening turns start with the same `Hello {{to_first}},`, and sign-offs repeat `Thanks,` and `Cheers,` with the sender's first name. This is mild against the "no fixed phrases" rule. Vary the openers in a later pass.
2. **Own-read cookie is not per member** (possible, non-blocking) — `readerMarker` is a single HMAC of the secret. It is httpOnly and exposes nothing, but it suppresses opens for any browser that has ever signed in to the instance, including members of other workspaces on a shared instance. Acceptable for self-host.
3. **Executor unverified live** (confirmed, non-blocking) — the warmup executor, placement checks, Resend webhook and DNS lookups were checked only by typecheck, lint and reading. Smoke-test with two real mailboxes before relying on them.

</details>

<details>
<summary>Details</summary>

## Spec coverage

All three areas map to code in the diff.

Tracking has signed tokens, `track_opens` and `track_clicks` per campaign, the classifier (HEAD, Purpose headers, bot user agents, Apple 17/8, minimum time after send), the own-read cookie, the stats card and the contact timeline. The unsubscribe link is not rewritten. Gmail's image proxy is deliberately counted as an open.

Warmup reaches the required ramp: `min(40, 10 + days)`, halved and frozen when throttled. Sending runs Monday to Friday, inside the mailbox workday and outside 12:00 to 13:00. Resend senders never warm. The toggle restarts the ramp only after more than 7 idle days. The self-host single-workspace limit is stated in the README ("Self-hosted limit"). The UI text on deliverability and in the README disclaims guaranteed inbox placement and reputation gains.

## Repository checks

- New org tables (`tracking_events`, `delivery_events`, `mailbox_health`, `mailbox_health_events`, `sending_domains`, `warmup_threads`, `warmup_messages`, `warmup_jobs`) all enable RLS. Service-only tables have select policies only, and writes are revoked from `authenticated`. FEAT-004 reports all 24 org-scoped tables have RLS.
- Migrations are 20260101001200, 001300 and 001400, all after 001100.
- The new env vars `RESEND_WEBHOOK_SECRET` and `WARMUP_BATCH_SIZE` appear in `.env.example` and the README table.
- Server actions resolve the tenant through `getOrgContext` and filter by `organization_id`. They require `canManage`.
- Logs carry only error names or codes. No secrets appear.
- The added lines contain no em dashes and no fork-origin name.
- The diff touches only `demail-next`, and LICENSE is untouched.
- The four commits are single-line `feat:` subjects with no attribution.

## Residual risks

The client IP for privacy-proxy detection comes from the first `x-forwarded-for` entry. That is correct behind Vercel, which sets the header. On other hosts a client could spoof the header, which only affects open counting. The filter tag prefix `dm-` is distinct from other products' tags.

</details>

## File map

<details>
<summary>Files</summary>

46 files under `demail-next/`: tracking lib and two public routes, deliverability lib, dashboard and Resend webhook, warmup lib with 48-thread library and `api/cron/warmup`, three migrations (001200, 001300, 001400), `schedule.sql`, README, ROADMAP, `.env.example`, `database.types.ts`, mailboxes, campaigns and contacts pages. Full diff: `git diff 4ed177fb07c63551e045ba40bbf3396323653deb -- demail-next`.

</details>
