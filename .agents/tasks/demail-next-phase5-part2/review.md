# Hosted forms, agencies with client workspaces and white-label for demail-next, plus persistent HubSpot skipped replies

This range (five commits, dcaa90d6b to cba50c12e on top of 1ee32dd51) ships Phase 5 part 2 as the plan scoped it. Public lead-capture forms write only through a service-only `submit_form` that takes the organization from the form row. Agencies reach their client workspaces through redefined `is_org_member` and `has_org_role`, so every existing policy picks up agency access without edits. Agency workspaces get a white-label row applied to their own dashboard, their clients' dashboards and their hosted forms. HubSpot replies refused during push now live in `crm_push_skips` until a retry adds them or someone dismisses them, which closes the last review's carry-over item. The deferred items (multi-page forms, website tracking, portal domain, connect links, shared pools, attaching existing workspaces) are recorded as ROADMAP "Part 3 plan".

Watch for: the per-IP form limit trusts `X-Real-IP` and the first `X-Forwarded-For` entry, which a client can forge on any host other than Vercel (likely). Custom-field form answers reach campaign merge data without the link check that names get (confirmed). Names that cross tenants are checked only in Server Actions (confirmed). Retry on skipped replies does nothing while "Push replies" is off (confirmed). None of these blocks shipping.

**Verdict**: APPROVED

## High-level view

The HubSpot carry-over keys a `crm_push_skips` row by message, with composite foreign keys to the connection and the message, so deleting either clears the row. `last_error` now carries only real failures. Retry flags the rows and makes the connection due, and `retrySkipped` runs before the normal push. Dismiss deletes the rows. The one gap is that retry runs only when push is enabled.

The submission path has three layers in order: a honeypot, an HMAC fill-time token (3 s to 24 h) and optional Turnstile that fails closed, all checked in the route before the database is touched. `validateSubmission` comes next, followed by `submit_form`, which checks the rate bucket, the daily limit, the find-or-create contact, the label, the opt-in enrollment and the submission row inside one definer function. The route passes only the form id from the slug lookup, and the label and campaign references are composite foreign keys, so a form cannot write outside its own workspace. The pglite script asserts this, including that another org's same-email contact stays untouched. The per-IP limit depends on proxy headers that only Vercel guarantees.

Agency access is two extra `exists` branches in the shared helpers: the caller is a member of the organization named in this workspace's `agency_id`, with the same role. One level only, join-at-creation only, and the column grant (`update (name)`) keep `agency_id` and `is_agency` out of members' reach. The trigger and the definer functions are the only writers. The tests cover an unrelated user getting nothing, an agency member staying a member, an agency owner becoming an owner, nesting and attach being refused, and the column grant.

White-label is one `org_branding` row per agency, guarded to agency workspaces, read by members through `workspace_branding` and on public pages through the service role. Every URL is https-only both in the database and in the action, and everything renders as React text. Brand names, agency names and client names are now shown across tenants, but only the Server Actions apply `isSafeName` to them. The database accepts any text within the length limits.

<details>
<summary>Issues (4)</summary>

1. **Spoofable client IP outside Vercel** — `clientIp` trusts `X-Real-IP` and the first `X-Forwarded-For` entry, so a self-host running `next start` directly or behind an appending proxy (nginx `$proxy_add_x_forwarded_for`) lets one sender rotate buckets past the 5-per-hour limit. The README describes only the opposite case (no header means one shared bucket). Document that the limit relies on a proxy that overwrites these headers, or add an optional trusted-proxy setting in part 3.
2. **Custom-field answers reach campaign mail unchecked** — form answers mapped to a custom field skip the link/address check that names and company get, are merged into `contacts.custom_fields`, and `contactData` exposes them as merge fields that plain-text mail linkifies. With enrollment on and a template using that key, anyone can send their own link from the customer's mailbox to any address. Apply `isSafeCompany` (or a link check) to custom-mapped text answers, or keep form-sourced custom fields out of merge data.
3. **Cross-tenant names validated only in Server Actions** — `create_client_workspace`, the `organizations.name` column grant and the `org_branding` RLS policies accept any text up to the length check. Agency names (created through `create_organization`, never name-checked) are now shown to client members, and client names to agency staff. Add a database check, or run `cleanText` at render for names read from another tenant.
4. **Retry is a no-op while push is off** — `runCrmTick` calls `retrySkipped` only when `conn.push_replies` is on, but Settings, CRM shows Retry regardless and says the replies "will be retried with the next sync, within 5 minutes". The flags then sit until push is turned back on. Hide or disable Retry when push is off, or say so in the message.

</details>

<details>
<summary>Details</summary>

### Form spam layers and the IP they trust

The fill-time token is per form and reusable for 24 hours. One page load therefore yields a token a script can replay, which leaves the rate limits as the real spam bound. Those limits key on `clientIp`:

```ts
const real = req.headers.get("x-real-ip")?.trim();
if (real) return real;
const first = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
```

On Vercel both headers are set by the edge and cannot be forged. On a self-host they come from the client unless a proxy overwrites them, and the common nginx setup appends to `X-Forwarded-For`, which keeps the client's own first entry. Either way a sender can rotate the per-IP bucket on every request (likely). The daily per-form limit (default 200) still caps the damage, but once a sender spends that budget the form refuses its legitimate submitters for the rest of the UTC day. The README line "behind a proxy that sets neither, all visitors share one bucket" covers only the missing-header case.

### Custom-field answers in campaign merge data

Enrollment is where the custom-field gap matters (confirmed). `validateSubmission` checks `first_name` and `last_name` with `isSafeName` and `company` with `isSafeCompany`, but a text answer mapped to `custom` only goes through `cleanText`:

```ts
case "custom":
  custom[f.key] = value;
```

`submit_form` merges it with `v_custom || c.custom_fields`. Existing keys win, but a new contact or a missing key takes the visitor's value. `contactData` in `src/lib/merge.ts` then exposes every string custom field as a merge field, and `renderTemplate` escapes it in HTML mail while plain-text bodies are linkified. A form with enrollment on and a step that uses `{{<custom key>}}` therefore sends attacker-chosen text, including a live link, from the customer's own mailbox to whatever address the attacker typed. Enrollment is opt-in and the template has to reference the key, so this is non-blocking. It is the same abuse the name check exists to stop.

### Agency access in the shared helpers

The redefined helpers keep `stable security definer set search_path = ''` and add one branch each:

```
caller ──member──> agency A ──organizations.agency_id──> client C
is_org_member(C)        = direct member of C  OR  member of C.agency_id
has_org_role(C, roles)  = direct role in roles OR  agency role in roles
```

Nothing grants in the other direction: a client member asking about the agency hits `o.agency_id is null` on the agency row.

### Names that cross tenants

Before this change a workspace name was seen only by that workspace's members. Now the agency name appears to client members (the Members page note and the `optgroup` label), client names appear to agency staff, and the brand name becomes the sidebar label and tab title for every client member (confirmed). `createClientWorkspace` and `saveBranding` run `cleanText` and `isSafeName`, but the checks stop there. `create_client_workspace` only applies `btrim`, the `organizations.name` grant lets an owner rename through PostgREST with only the 1 to 100 length check, `org_branding` accepts any `brand_name` of 1 to 60 characters from an owner or admin, and agency names come from `create_organization`, which never ran a name check. React text rendering rules out markup injection. Bidi overrides, invisible characters and address-shaped text can still reach another tenant's screen. A database `CHECK` against control and bidi characters, or `cleanText` at render for names read through `my_workspaces`, `workspace_agency` and `workspace_branding`, would close it.

### Skipped-reply lifecycle

Retry has one gap, in `runCrmTick`:

```ts
if (conn.push_replies) await retrySkipped(admin, conn, token, result, deadline);
```

If a member turns "Push replies" off, Retry still shows, the action still reports "within 5 minutes", and the flagged rows wait until push is enabled again (confirmed). Nothing is lost, but the message is wrong.

### Verification run for this review

`pnpm install` (up to date), `pnpm typecheck` and `pnpm lint` are clean in `demail-next`. `cd /tmp/demail-check && node phase5p2.mjs` prints 170 `ok` lines and `OK`. The script applies all migrations in order, asserts 002200 to 002500, runs the generic "every org table has RLS" check, and has explicit RLS checks on `crm_push_skips`, `forms`, `form_submissions`, `form_rate_buckets` and `org_branding`. `git diff --name-status` shows only `A` for the four new migrations. Every changed path is under `demail-next/`. No added line has an em dash or the fork-origin name. Both Turnstile variables are in the README table and `.env.example`. The five commits are one-line `feat:` subjects with no body or trailers, and `main` is ahead of `origin/main`, so nothing was pushed.

Not tested: the route itself (honeypot, token window, Turnstile failure, body caps) has no automated check, and the pglite script exercises only the pure validator and `submit_form`. Header-based IP extraction is untested, and so is the `retrySkipped` network path against a HubSpot stub.

</details>

<details>
<summary>File map</summary>

- `supabase/migrations/20260101002200_crm_push_skips.sql`: skip table, composite FKs, member read only.
- `supabase/migrations/20260101002300_forms.sql`: `forms`, `form_submissions`, `form_rate_buckets`, `submit_form`.
- `supabase/migrations/20260101002400_agencies.sql`: agency columns, guard trigger, column grant, redefined helpers, agency RPCs.
- `supabase/migrations/20260101002500_branding.sql`: `org_branding`, agency guard, `workspace_branding`.
- `src/lib/crm/run.ts`: shared `prepareNotes`, skip recording, `retrySkipped`.
- `src/app/app/settings/crm/{page,actions}.ts(x)`: skipped-replies card, Retry and Dismiss.
- `src/lib/input.ts`: pure text, name, URL, IP and submission validators.
- `src/lib/forms/{token,turnstile}.ts`: fill-time token, rate bucket hash, client IP, Turnstile verify.
- `src/app/api/forms/[slug]/route.ts`: public submit route.
- `src/app/f/[slug]/page.tsx`: public and embed form page with branding.
- `src/app/app/forms/**`: builder, field editor, submissions list.
- `src/lib/org.ts`: `getOrgContext` on `my_workspaces`.
- `src/app/app/layout.tsx`: Forms and Agency nav, grouped switcher, branding.
- `src/app/app/agency/{page,actions}.ts(x)`: agency overview, create, open, release, leave.
- `src/app/app/settings/branding/{page,actions}.ts(x)`, `src/lib/branding.ts`: branding settings and readers.
- `src/app/app/mailboxes/connect/[provider]/callback/route.ts`: role check through `has_org_role`.
- `src/app/app/settings/members/page.tsx`: agency access note.
- `src/lib/env.ts`, `src/middleware.ts`, `.env.example`, `src/lib/database.types.ts`: Turnstile env, `/f/` excluded from auth middleware, types.
- `README.md`, `docs/ROADMAP.md`: part 2 docs, decisions, part 3 plan.

Full diff: `git -C /Users/martondeak/Developer/demail/demail diff 1ee32dd51b12fe4573e1f72d53b3800c390faa73 -- demail-next`.

</details>
