# Verification: demail-next Phase 5 part 2 follow-up

## Iteration 1 (base cba50c12e)

No review.json existed, so this iteration implements the four non-blocking findings from
`.agents/tasks/demail-next-phase5-part2/review.md`.

### Choices

1. **Client IP (`src/lib/forms/token.ts`).** New optional `TRUSTED_PROXY_HOPS` (in `formsEnv`, README env table and Hosted forms section, `.env.example`).
   - Unset (default): only `X-Real-IP` is read. That keeps the Vercel behavior, because Vercel's edge sets it on every request. The fallback to the first `X-Forwarded-For` entry is gone, so a client-written entry is never trusted by default.
   - `0`: no header is trusted, and all visitors of a form share one bucket.
   - `1` to `10`: the Nth `X-Forwarded-For` entry from the right, which is the entry the nearest trusted proxy wrote (nginx `$proxy_add_x_forwarded_for` appends, Caddy replaces, and `1` fits both).
   - A missing header gives one shared bucket.
   - The README states that the per-IP limit relies on a proxy that writes the chosen header, and that a self-host running `next start` with no proxy, or behind a proxy that passes `X-Real-IP` through, is held only by the daily limit.
2. **Custom-field answers (`src/lib/input.ts`).** Answers stay in merge data, and they are checked before they get there. Text and textarea answers mapped to a custom field go through the new `isSafeAnswer`. It refuses `<`, `>`, `{`, `}` and `@`, `://`, `www.`, `http:`/`https:`, hostnames (full-width dots folded) and stacked combining marks. Quotes, square brackets and plain dots in prose stay allowed so forms remain useful, and `cleanText` still strips control, bidi and zero-width characters. A refused answer returns the new `error=link` code, and the form page shows "Answers cannot contain links, web or email addresses." Dropdown answers are the owner's own options and are kept unchanged. An email-type answer mapped to a custom field is kept in the submission answers only and never copied into `contacts.custom_fields`, so it cannot become a merge field.
3. **Cross-tenant names.** New migration `supabase/migrations/20260101002600_display_names.sql` (after 002500; no applied migration edited).
   - `public.is_display_name(text)` (immutable) refuses control characters (U+0001 to U+001F, U+007F to U+009F), invisible and bidi characters (U+200B to U+200F, U+202A to U+202E, U+2060 to U+2064, U+2066 to U+2069, U+FEFF), `<`, `>`, `@`, `://` and `www.`.
   - `public.guard_display_name()` is a security definer trigger function with `search_path = ''`, revoked from public, anon and authenticated. It raises 23514 and checks the column named in the trigger argument.
   - Triggers on `organizations.name` and `org_branding.brand_name` fire before insert, and before update of that column only when the value changes. Every write path is covered: `create_organization`, `create_client_workspace`, the `organizations.name` column grant through PostgREST, `org_branding` RLS writes and the service role.
   - Safety against existing rows: nothing is validated retroactively. A row written earlier keeps working, including updates to its other columns (`set_agency_mode`, `detach_client_workspace`), until its name itself is changed.
   - Clean-at-render: `displayName(value, fallback)` in `input.ts` runs `cleanText` and then `isSafeName`, and shows a neutral fallback when the name fails. It is applied to client workspace names in `getOrgContext` (any workspace with `agency_id` or reached via the agency, fallback "Client workspace"), to agency names from `workspace_agency` (Members page "your agency", Agency page "an agency"), to client names from `agency_clients`, and to brand names in `src/lib/branding.ts` for both the dashboard and public forms (fallback "Demail").
   - Onboarding cleans the name with `cleanText` and maps 23514 to "Workspace names cannot contain tags, links or email addresses."
   - `database.types.ts` lists `is_display_name`.
4. **Retry while push is off.** Retry stays part of the push: `runCrmTick` still calls `retrySkipped` only when `push_replies` is on, because with push off nothing should be written to HubSpot. Settings, CRM now shows Retry only while the connection is enabled and Push replies is on. Otherwise the card says "Retry is available while the connection is enabled and Push replies is on. Until then nothing is sent to HubSpot." `retrySkippedReplies` refuses with "Turn on Enabled and Push replies under Options to retry skipped replies." in that state. Dismiss is unchanged, and the README Push bullet says the same.

### Commands and results

- `cd demail-next && pnpm typecheck` (`tsc --noEmit`): no output, exit 0.
- `cd demail-next && pnpm lint` (`eslint .`): no output, exit 0.
- `cd /tmp/demail-check && node phase5p2.mjs`: exit 0, 193 `ok` lines, no FAIL, ends with `OK`. The script is `/tmp/demail-check/phase5p2.mjs`; the pre-follow-up copy was saved as `phase5p2.mjs.pre-followup`. The script:
  - applies every migration in `demail-next/supabase/migrations` in order, now including 002600;
  - keeps the generic "every org table has RLS" check (empty list) and repeats it after 002600;
  - adds 23 checks:
    - bidi, zero-width, control, tag, address, `https://` and `www.` organization names are refused on insert;
    - `Booking.com "Ltd"` is accepted;
    - a rename to a bidi name is refused;
    - a row whose name predates the check still accepts an update to `is_agency`;
    - brand names with bidi characters or an address are refused on insert and rename;
    - `create_client_workspace` with a bidi name is refused;
    - custom text answers with a hostname, a link, an address, `{{x}}` or `<b>` return `link`;
    - a custom answer with quotes and brackets is accepted;
    - an email-type custom answer stays out of `custom_fields` but stays in the answers;
    - `displayName` cleans and falls back.
- `git status --short`: only paths under `demail-next/` changed. The one migration change is the new untracked file `20260101002600_display_names.sql`; no existing migration was modified.
- Added lines contain no em dash and no fork-origin product name (grep on `git diff`).
- The README was edited after typecheck and lint, and that edit touched prose only.

Not run: `clientIp` imports `server-only`, so the header parsing has no automated check. The Retry UI was not exercised in a browser.
