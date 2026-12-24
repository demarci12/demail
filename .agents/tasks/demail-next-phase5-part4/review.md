# Website tracking and agency custom portal domains for demail-next (pass 2)

Phase 5 part 4 ships website tracking and the agency custom portal domain with branded sign-in, and moves the forms extras and the "visited site" condition to a Part 5 plan. This pass reviews follow-up commit 8332423 against the five pass 1 findings and re-reads the full diff from c153afe85 against the brief's rules. All five are resolved: refusals count in the hourly bucket, a DNS timeout or resolver error keeps a portal domain's state, the operator steps say what a Supabase redirect URL trusts and when to remove it, the per-host reader cookie is documented, and the Website page names the `demail_vid` localStorage id. The brief's checklist holds: no record before consent in ask mode, GPC honored, no raw IP, per-tracker retention, writes only in the tracker's org, RLS on every new table, only 003100 and 003200 added, no new env var, no fork-origin name or em dash, three one-line `feat:` commits, nothing outside `demail-next/` and `.agents/`.

Watch for: nothing blocking. The hourly bucket now writes a keyed-hash counter row for ask-mode requests refused for missing consent, which only a caller that bypasses the snippet can produce (confirmed, accepted trade-off below).

**Verdict**: APPROVED

## High-level view

Website tracking gates in three places: the snippet sends only when its mode allows, the collect endpoint drops GPC, bots, own readers and malformed input behind a uniform 204, and `record_site_view` counts the request in the hourly bucket right after the tracker lookup, then re-checks enabled, fields, host, consent and the daily limit before writing under the tracker's org.

The portal domain trusts `Host` only after it matches a verified row of an agency workspace. Verification now separates a missing TXT answer (`ENODATA`, `ENOTFOUND`), which turns a domain off, from a timeout or resolver error, which only updates `last_checked_at`, so the daily recheck retries it instead of dropping it. The operator-facing risk of allowlisting an agency hostname in Supabase Auth is now stated in README, ROADMAP, the Branding card and the remove message.

Editing 003100 in place is within the rules because it was added in this phase and has not been applied anywhere; the migration list still shows two added files only. The verification record covers the fix with a new check section (394 `ok`, `OK`).

<details>
<summary>Issues (0)</summary>

No open issues. The bucket row for consent-refused requests is an accepted trade-off with no action needed.

</details>

<details>
<summary>Details</summary>

### Bucket counting before the consent check

Moving the bucket upsert ahead of the `disabled`, `invalid`, `host` and `consent` checks closes the pass 1 gap: a caller with a public key can no longer send unlimited refused requests. The cost is that a request refused for missing consent in ask mode now writes or increments a `site_rate_buckets` row. That row holds an HMAC of tracker key, IP prefix and UTC day, carries no visitor id, path or host, and is pruned after a day by both `record_site_view` and `purge_old_events`. `w.js` never posts in ask mode before `demail('consent', true)`, so a real visitor who has not consented produces no row; only a hand-built request does (confirmed in `public/w.js` `allowed()` and the reordered `record_site_view`). README "Limits" documents that refused requests count.

### Verification evidence

FEAT-001, FEAT-002 and both iterations of `verification.md` record `pnpm install` with the lockfile unchanged, clean `pnpm typecheck` and `pnpm lint`, and `node /tmp/demail-check/phase5p4.mjs` ending `OK` (387 `ok` at iteration 1, 394 at iteration 2). The new "Part 4 review fix" section asserts that 60 consent and 60 host refusals fill one bucket so the next request is `rate_limited` with no view stored, that a disabled tracker counts, that an empty bucket gives `invalid` with no row, and that an unknown key writes nothing. The generic org-table RLS query is empty after 003100 and 003200, and the nine trigger functions have no anon or authenticated EXECUTE. README and ROADMAP agree on the upgrade order (003100, then 003200, then deploy, no `schedule.sql` re-run) and on the revised Limits and Verification behavior; `plan.md` predates those two revisions, which the verification record notes.

Not tested: `w.js` in a browser (consent replay, `dm` stripping, GPC no-op), the collect route's header filters, `addVisitMatch`, portal host resolution and the `ENODATA`/`ENOTFOUND` versus error split in `checkPortalTxt`. The check script covers SQL only, which the repo's no-new-tests rule makes expected.

</details>

<details>
<summary>File map</summary>

- `supabase/migrations/20260101003100_website_tracking.sql`: four tracking tables with RLS, `record_site_view` (bucket counted before refusals), redefined `purge_old_events()`.
- `supabase/migrations/20260101003200_portal_domains.sql`: `portal_domains` with column insert grant, verified-only unique index, agency guard.
- `public/w.js`: browser snippet with consent modes, GPC, `dm` handling.
- `src/app/api/w/v/route.ts`: public collect endpoint.
- `src/lib/website/token.ts`, `src/lib/website/match.ts`: visit match token, rate bucket hash, click-time `dm` append.
- `src/lib/tracking/record.ts`, `src/app/api/t/c/[token]/route.ts`: click verdict returned and used for matching.
- `src/app/app/website/{page.tsx,actions.ts}`, `src/app/app/layout.tsx`: Website page with localStorage copy, nav entry.
- `src/app/app/contacts/[id]/page.tsx`: visits on the contact timeline.
- `src/lib/input.ts`: `isPublicHostname`, `normalizeHostname`, `hostMatches`, `cleanPath`.
- `src/lib/portal.ts`: host-based portal resolution, `publicOrigin`, `portalBranding`.
- `src/lib/deliverability/{dns.ts,run.ts}`: three-state TXT check, `unreachable` result, daily portal recheck.
- `src/app/(auth)/*`, `src/app/auth/callback/route.ts`, `src/app/page.tsx`: branded auth pages, portal-aware redirects.
- `src/app/app/mailboxes/connect/[provider]/route.ts`: OAuth start refused on portal hosts.
- `src/app/app/settings/branding/{page.tsx,actions.ts}`: Custom domain card with redirect-trust warning, unreachable message, removal reminder.
- `src/middleware.ts`: matcher skips `w.js`.
- `src/lib/database.types.ts`, `README.md`, `docs/ROADMAP.md`, `.env.example`: types, docs, upgrade order.

Full diff: `git -C /Users/martondeak/Developer/demail/demail diff c153afe85 -- demail-next`

</details>
