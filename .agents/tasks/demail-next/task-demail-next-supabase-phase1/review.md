# Next.js + Supabase + Resend rewrite of Demail in demail-next

Four commits add a self-contained `demail-next` project: Supabase Auth, organizations and invitations, contacts with CSV import, a campaign step builder, a Resend sender run by `/api/cron/send`, unsubscribe and suppression handling, a README and a roadmap. The Go tree is untouched: `git status` shows only the pre-existing `LICENSE` deletion and the untracked `.agents/` directory, and `git diff --stat` outside `demail-next` shows only `LICENSE`. Greps of `demail-next` at HEAD and of the commit messages for the Go fork's product name, em dashes and key-shaped strings are empty. No `.env` or `tsbuildinfo` file is tracked. The two findings from the previous pass are fixed in the last commit (ea30f0cc6).

Watch for: the one-click unsubscribe POST route has not been exercised against a live Supabase (possible, the notes record it as not run; the route and header share the token and `applyUnsubscribe`).

**Verdict**: APPROVED

## High-level view

Tenancy is enforced in the database. All 12 org-owned tables carry `organization_id` and have RLS enabled. Organizations and members are created through security-definer RPCs, and no server action takes `organization_id` from form data.

Sending is cron-driven with a suppression check before every mail. `List-Unsubscribe` now carries the `/api/unsubscribe/<token>` POST URL with the `List-Unsubscribe-Post` header, and the footer link stays on the confirmation page. A failed `messages` insert after a successful Resend send is logged with the enrollment and Resend ids.

Setup targets the free tiers of Supabase, Vercel and Resend. The README covers limits, setup steps and env variables, and the roadmap is in `docs/ROADMAP.md`.

<details>
<summary>Issues (1)</summary>

1. **Unsubscribe route not run live** — add a manual POST check against a real Supabase project to the README's verification steps (non-blocking, possible).

</details>

<details><summary>Details</summary>

## One-click unsubscribe and suppression path

`sendMail` in `src/lib/email/resend.ts` sets `List-Unsubscribe` to `oneClickUnsubscribeUrl` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`. The POST route returns 200 or 400 and calls the same `applyUnsubscribe` as the page. In `run.ts` a suppressed or unsubscribed contact stops its enrollment with a `skipped` message. The migration's claim function applies the same suppression filter. Not verified live: the integration notes say a real POST was not run.

## Send record durability

`run.ts` line 263 now logs a failed post-send insert. It still does not retry or compensate. A lost record can undercount daily caps and weaken the idempotency lookup for that one message. That is acceptable for phase 1 and is worth a roadmap line.

## Verification evidence

Integration notes record `pnpm typecheck` and `pnpm lint` clean after iteration 2. All 7 migrations apply in pglite, and all 12 org tables have RLS. The suites were not re-run for this review.

</details>

<details><summary>File map</summary>

Everything lives under `demail-next/`: `supabase/migrations/` (7 files), `src/app` (auth, onboarding, contacts, campaigns, mailboxes, suppression, members, unsubscribe, cron), `src/lib` (send, email, unsubscribe, csv, merge, org, supabase clients), `README.md`, `docs/ROADMAP.md`, `vercel.json`. Full diff: `git diff 6d4b50472..HEAD -- demail-next`.

</details>
