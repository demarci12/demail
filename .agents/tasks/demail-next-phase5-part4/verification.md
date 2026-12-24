# Verification: demail-next Phase 5 part 4 (iteration 1)

HEAD: 7444a77bf (FEAT-002) on top of 243e78a59 (FEAT-001), base c153afe85. No integration fix was needed, so this step made no commit.

## Commands and results

| Command | Result |
|---|---|
| `cd demail-next && pnpm install` | `Already up to date`; `git status --short demail-next/pnpm-lock.yaml` empty (lockfile unchanged) |
| `cd demail-next && pnpm typecheck` | `tsc --noEmit`, exit 0, no errors |
| `cd demail-next && pnpm lint` | `eslint .`, exit 0, no problems |
| `cd /tmp/demail-check && node phase5p4.mjs` | exit 0, 387 `ok`, no `FAIL`, last line `OK` (only the harmless MODULE_TYPELESS_PACKAGE_JSON warning on stderr) |
| `git -C /Users/martondeak/Developer/demail/demail diff --name-status c153afe85 -- demail-next/supabase/migrations` | `A 20260101003100_website_tracking.sql`, `A 20260101003200_portal_domains.sql` only |
| `git -C /Users/martondeak/Developer/demail/demail diff --name-only c153afe85 \| grep -v '^demail-next/'` | empty |
| added lines grep for em dash and the fork-origin name (case-insensitive) | no match |

The check script reads every `*.sql` in `supabase/migrations` in sorted filename order (33 files: 31 applied plus the two new ones) and aborts on the first failure. It contains the "Part 4 FEAT-001" and "Part 4 FEAT-002" sections above the final two lines. Both sections rerun the generic "every public table with organization_id has RLS" query (empty after 003100 and after 003200), and the trigger-function check still finds exactly 9 functions with no anon or authenticated EXECUTE.

## Docs agreement (README, ROADMAP, plan.md)

- ROADMAP has "Part 4 shipped" (website tracking; custom portal domain with branded sign-in), "Part 4 decisions" (every Decisions bullet of plan.md; Scope split reworded to stand alone), a "Part 4 upgrade order" line and "Part 5 plan" (forms extras; the visited-site condition). Both "Next:" lines read "Next: Phase 5 part 5." The Phase 5 "Still open" list is unchanged.
- README release line names Phase 5 part 4 with part 5 next. "Not included yet" drops website tracking and the custom portal domain, keeps multi-page forms and submission notifications, and adds the visited-site condition. Upgrading gives the same order as ROADMAP (003100, then 003200, then deploy, no `schedule.sql` re-run) and states the wrong-order and rollback consequences from plan.md's Rollout window.
- README has the Website tracking and Custom portal domain sections, the White-label "Not changed yet" line lists only sender names, and the `TRUSTED_PROXY_HOPS` row and `.env.example` comment cover hosted forms and website tracking. No new env var.

## Cross-FEAT seams reviewed

- `isPublicHostname` and `normalizeHostname` (FEAT-001, `src/lib/input.ts`) back both the collect endpoint and tracker domains and the portal hostname add action and `portalForHost` lookup.
- Links that must keep the main address (website snippet `w.js` URL on the Website page, tracking, unsubscribe, invitation, agency invitation, connect and form links, mailbox OAuth redirect URIs) still use `NEXT_PUBLIC_APP_URL`, as both README and ROADMAP state. The only `publicOrigin()` callers are the signup `emailRedirectTo`, the auth callback base and the portal redirect in the mailbox connect start route.
- The session middleware redirects an unauthenticated `/app` request to `/login` on the request's own host (`nextUrl.clone()`), so the portal host keeps its sign-in page. The matcher skips `w.js`; `/api/w/v` was already excluded by `api/`.
- Old-schema behavior: the collect endpoint logs a fixed message and answers 204, `addVisitMatch` returns the link unchanged on error, `portalForHost` returns null on error, and `runDomainChecks` logs a fixed message and returns `portals: 0` when `portal_domains` is missing, so the sending-domain result is unaffected.
- `/api/cron/domains` returns `runDomainChecks()` as JSON, now `{ checked, portals }` (additive).

# Verification: iteration 2 (review fixes)
HEAD: 8332423f6 on top of 7444a77bf. All five findings of review.md are fixed in that one commit.
## Fixes
1. **Redirect allowlist trust and removal (major).** README "Custom portal domain" gains a "What the redirect URL trusts" bullet (Supabase Auth sends sign-in, sign-up and recovery links to any allowlisted URL for any user; add a hostname only for a trusted agency; remove it from Redirect URLs and the hosting project when the domain is removed, stops verifying or the agency leaves). The README security note on portal domains, the ROADMAP "Free tier and operator steps" decision, the Branding card's redirect URL step and the `removePortalDomain` success message say the same.
2. **Transient DNS failure (minor).** `checkPortalTxt` now returns `found | missing | error`; only `ENODATA` and `ENOTFOUND` are `missing`. On `error`, `checkAndStorePortal` updates only `last_checked_at` (so Check now keeps its one-minute gap) and returns `unreachable`; Check now shows that the lookup failed and the domain keeps its state. README "Keep the TXT record", the Branding card step and the ROADMAP "Verification" decision describe it.
3. **Own-reader cookie on portal hosts (minor).** README "Sessions are per host" explains that `demail_reader` is per host and that portal-only staff should sign in on the main address once a month in the browser they read mail in; ROADMAP Part 4 decisions gains "Own reads on a portal host". No code change.
4. **Website page copy (minor).** The sentence now reads that no IP address or user agent is stored and no cookie is set, and names the `demail_vid` localStorage id written from the first recorded view (the first page load in record mode).
5. **Refusals bypass the bucket (minor).** `record_site_view` in `20260101003100_website_tracking.sql` (added this phase, not yet applied to any database, so edited in place and the migration list still shows only the two added files) now validates `p_bucket`, upserts the hourly bucket and refuses above 120 right after the tracker lookup, before the disabled, invalid, host, consent and daily-limit checks. Unknown keys and a malformed bucket still return before any write. README "Limits" says 120 requests per hour with refusals counted; ROADMAP "Limits" decision says the same.
plan.md is the original plan; its Verification and Limits bullets predate findings 2 and 5, and README and ROADMAP now carry the reviewed behavior. Part 4 shipped, Part 5 plan and the upgrade order (003100, then 003200, then deploy, no `schedule.sql` re-run) are unchanged and agree between README and ROADMAP.
## Commands and results
| Command | Result |
|---|---|
| `cd demail-next && pnpm install` | `Already up to date`; lockfile unchanged |
| `cd demail-next && pnpm typecheck` | `tsc --noEmit`, exit 0 |
| `cd demail-next && pnpm lint` | `eslint .`, exit 0 |
| `cd /tmp/demail-check && node phase5p4.mjs` | exit 0, 394 `ok`, no `FAIL`, last line `OK` (only the MODULE_TYPELESS_PACKAGE_JSON warning on stderr). New "Part 4 review fix" section above the final two lines: 60 consent and 60 host refusals return `consent`/`host`, fill one bucket to 120, the next request is `rate_limited`, no view is stored; a disabled tracker counts in the bucket; an empty bucket gives `invalid` with no bucket row; an unknown key writes nothing. Generic org-table RLS query empty after 003100 and 003200; 9 trigger functions with no anon or authenticated EXECUTE. Backup of the previous script: `phase5p4.mjs.bak-iter2` |
| `git -C ... diff --name-status c153afe85 -- demail-next/supabase/migrations` | `A 20260101003100_website_tracking.sql`, `A 20260101003200_portal_domains.sql` only |
| `git -C ... diff --name-only c153afe85 \| grep -v '^demail-next/'` | empty |
| added lines (c153afe85..HEAD) grep for em dash and the fork-origin name, case-insensitive | 0 matches |
