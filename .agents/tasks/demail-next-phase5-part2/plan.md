# Implementation Plan: demail-next run 6 (Phase 5 part 2: forms, agencies, white-label)

Base sha: 1ee32dd51b12fe4573e1f72d53b3800c390faa73 on `main`. Project: /Users/martondeak/Developer/demail/demail/demail-next (main checkout, no worktree). FEAT artifacts: `task-demail-next-phase5-part2-forms-agencies/` next to this file (`task.json`, `context.json`, `features/FEAT-001..005.json`); the FEAT files hold the exact steps. The ROADMAP is `demail-next/docs/ROADMAP.md`.

## Scope

ROADMAP "Part 2 plan" names hosted lead-capture forms, then agencies with client workspaces, and white-label. Features.md sections 12 and 16 list more than one run can ship, so this run builds a coherent subset:

Shipped in this run:
- Review carry-over: HubSpot replies refused during push are kept in `crm_push_skips` and listed on Settings, CRM until a retry adds them or an owner or admin dismisses them.
- Hosted forms: a builder (fields mapped to contact fields or custom fields, label, optional campaign enrollment, accent color, card or plain layout, consent text, daily limit, publish), a public page `/f/<slug>`, an iframe embed (`?embed=1`), spam protection and rate limits, and a submissions view.
- Agencies: a workspace becomes an agency, creates client workspaces, and every agency member opens every client workspace with their agency role. The switcher is "view as client". An overview page lists clients, and a client with its own owner can leave.
- White-label for agencies: brand name, logo URL, accent color, support, privacy and terms links and a Powered by toggle, applied to the dashboard of the agency and its clients and to their hosted forms.

Moved to a new ROADMAP entry "Part 3 plan" (FEAT-005 writes it):
- Multi-page forms, more themes, focus mode, a redirect after submit, file fields, submission notifications and double opt-in.
- Website tracking snippet, consent modes, visitor to contact matching and the "visited site" condition (still open from Phase 5).
- A custom portal domain, a branded sign-in page and a branded unsubscribe page.
- Client connect links (clients connect mailboxes without an account).
- A shared monthly send pool and a shared AI balance with per-client caps.
- Attaching an existing workspace to an agency (needs that workspace owner's consent).

## Decisions

All were decided by this planner, because ROADMAP records none for part 2. The implementer records them in ROADMAP "Part 2 decisions" (FEAT-005) and in the README sections.
- **Skipped replies.** Each refused reply gets a `crm_push_skips` row keyed by message. The row goes away when a retry pushes the reply, when the message, its thread contact or the connection is gone, or when an owner or admin dismisses it. Retry flags the rows and makes the connection due, so the next `demail-crm` run (within 5 minutes) retries up to 25 of them. `last_error` holds only real errors again.
- **Form writes.** All writes go through the service-only `submit_form`, which takes the organization from the form row. Label and campaign references are composite foreign keys, so a form cannot point outside its workspace. The route passes only the form id from the slug lookup.
- **Contact rules.** A submission finds the contact by email or creates it. It fills blank fields only, merges custom fields without overwriting, never resubscribes, adds the form label and stores the answers. Erasing a contact erases its submissions (cascade).
- **Enrollment off by default.** A form enrolls into a campaign only when a member picks one. The campaign must not be completed and the contact must be subscribed and not suppressed. Addresses are not verified, so the UI and README warn that enrollment sends campaign mail (mailbox limits, Resend quota) to whatever address is typed.
- **Slugs.** A random 16 character slug comes from a database default. Members do not choose it, so nobody can squat a vanity path.
- **Spam checks.** Every form has a honeypot field and an HMAC fill-time token (key derived from `UNSUBSCRIBE_SECRET` with the label `demail:forms:v1`). The token is valid from 3 seconds to 24 hours after render. Cloudflare Turnstile (free) is optional and turns on when both `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are set; it fails closed. A tripped honeypot shows success and writes nothing.
- **Limits.** Each form accepts 5 submissions per hour per IP address (an IPv6 /64 counts as one address) and a per-form daily limit (default 200, 1 to 10000). Both are enforced inside `submit_form` through `form_rate_buckets`. A bucket key is an HMAC of form, address prefix and UTC day, so no IP address is stored, and `submit_form` prunes buckets older than a day itself (no scheduler change). The IP comes from `x-real-ip` or the first `x-forwarded-for`. A self-host without a proxy shares one bucket, which the README documents.
- **Untrusted input.** `src/lib/input.ts` strips control, bidi and zero-width characters. First and last names refuse links, web and email addresses and hostnames, and company names refuse markup, `://`, `www.` and `@`. Member-typed client and brand names pass the same name check. Everything renders as React text. The embed snippet uses a fixed iframe title, so no member text reaches another site's HTML. Public pages build redirects from `NEXT_PUBLIC_APP_URL` and carry only fixed codes.
- **No custom redirect after submit.** The page shows the success message, so a form cannot bounce visitors to an arbitrary site. A custom redirect is a part 3 item.
- **Agency access model.** `is_org_member` and `has_org_role` are redefined with `create or replace` in a new migration. They now also return true for members of the client's agency, and an agency member's role applies unchanged in every client. Every existing policy, RPC and Realtime check gains agency access with no policy edits. `my_workspaces()` feeds the switcher and the effective role.
- **Attach rule.** A workspace joins an agency only when the agency creates it (`create_client_workspace`). A trigger refuses nested agencies, a change of agency and turning agency mode off while clients exist. `organizations` becomes update-able by members only in its `name` column, so `agency_id` and `is_agency` change only through definer RPCs. Release and leave need a direct client owner, so no workspace is orphaned.
- **Branding scope.** Branding belongs to agency workspaces only. It applies to the agency and its clients in the dashboard (sidebar name, logo, accent border, tab title and icon, links, Powered by) and on their hosted forms. The sign-in page, unsubscribe page, custom domains and sender names are unchanged.
- **Logo by URL.** A logo is an https URL rendered with `referrerPolicy="no-referrer"`. No Storage bucket is needed, and the README notes that viewers' browsers load it from its host.
- **Rollout and version window.** All schema changes are additive except the two `create or replace` helpers and the `organizations` column grant. Before any agency exists the helpers return exactly what they did before, and the previous release never updates `organizations`. N-1 app on the N schema works. After a rollback, staff keep RLS access to client rows, but the old switcher lists only direct memberships until the upgrade is back, and no data is lost. New env vars are optional, and `schedule.sql` and `vercel.json` stay unchanged.

## Migrations (after the highest, 20260101002100_hubspot.sql)

- `20260101002200_crm_push_skips.sql` (FEAT-001): `crm_push_skips`.
- `20260101002300_forms.sql` (FEAT-002): `forms`, `form_submissions`, `form_rate_buckets`, `submit_form`.
- `20260101002400_agencies.sql` (FEAT-004): `organizations.is_agency`, `organizations.agency_id`, guard trigger, column grant, redefined `is_org_member` and `has_org_role`, `my_workspaces`, `set_agency_mode`, `create_client_workspace`, `detach_client_workspace`, `agency_clients` (invoker), `workspace_agency`.
- `20260101002500_branding.sql` (FEAT-005): `org_branding`, guard trigger, `workspace_branding`.

RLS is on for every new org-owned table: `crm_push_skips`, `forms`, `form_submissions`, `form_rate_buckets` (service only, no policies) and `org_branding`.

## New env vars (FEAT-003, README table and .env.example)

`TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`, both optional. Turnstile is on only when both are set.

## Check script

`/tmp/demail-check/phase5p2.mjs` is created in FEAT-001 by copying `/tmp/demail-check/phase5.mjs`. It keeps all 92 checks, and each FEAT appends assertions above the final bad and OK lines. It applies every migration in filename order on pglite, so it covers 002200 to 002500 in order, including the generic "every org table has RLS" check. FEAT-004 makes `auth.uid()` settable through `set_config('test.uid', …)` to test the agency helpers. `src/lib/input.ts` must have no imports, so the script can import it by path. Run `cd /tmp/demail-check && node phase5p2.mjs`; it must end with `OK`. If the directory is gone, `context.json` describes how to recreate the harness.

## Items

- [ ] 1. FEAT-001: persist HubSpot skipped replies (migration 002200). Independent.
      Files: supabase/migrations/20260101002200_crm_push_skips.sql, src/lib/database.types.ts, src/lib/crm/run.ts, src/app/app/settings/crm/{page.tsx,actions.ts}, README.md, docs/ROADMAP.md, /tmp/demail-check/phase5p2.mjs
      Verify: `pnpm typecheck && pnpm lint` in demail-next pass; `node phase5p2.mjs` prints OK. Commit.
- [ ] 2. FEAT-002: form schema, `submit_form`, `src/lib/input.ts`, builder and submissions pages (migration 002300). Needs 1 for the script only.
      Files: supabase/migrations/20260101002300_forms.sql, src/lib/database.types.ts, src/lib/input.ts, src/app/app/forms/{page.tsx,actions.ts,[id]/page.tsx,[id]/submissions/page.tsx}, src/app/app/layout.tsx
      Verify: typecheck, lint, `node phase5p2.mjs` OK. Commit.
- [ ] 3. FEAT-003: public page, submit route, spam checks, Turnstile env vars, README Hosted forms. Depends on 2.
      Files: src/lib/env.ts, src/lib/forms/{token,turnstile}.ts, src/app/api/forms/[slug]/route.ts, src/app/f/[slug]/page.tsx, src/middleware.ts, .env.example, README.md
      Verify: typecheck, lint, `node phase5p2.mjs` OK; TURNSTILE_ in .env.example and README. Commit.
- [ ] 4. FEAT-004: agencies (migration 002400). Independent of 2 and 3, uses `isSafeName` from 2.
      Files: supabase/migrations/20260101002400_agencies.sql, src/lib/database.types.ts, src/lib/org.ts, src/app/app/layout.tsx, src/app/app/mailboxes/connect/[provider]/callback/route.ts, src/app/app/agency/{page.tsx,actions.ts}, src/app/app/settings/members/page.tsx, README.md
      Verify: typecheck, lint, `node phase5p2.mjs` OK with the agency checks. Commit.
- [ ] 5. FEAT-005: white-label (migration 002500), README release line, ROADMAP part 2 shipped, decisions and part 3. Depends on 3 and 4.
      Files: supabase/migrations/20260101002500_branding.sql, src/lib/database.types.ts, src/lib/branding.ts, src/app/app/settings/branding/{page.tsx,actions.ts}, src/app/app/layout.tsx, src/app/app/agency/page.tsx, src/app/f/[slug]/page.tsx, README.md, docs/ROADMAP.md
      Verify: `pnpm install && pnpm typecheck && pnpm lint` pass; `node phase5p2.mjs` OK; no em dash or fork-origin name in added lines; migrations diff shows only added files. Commit.

Every commit uses `git add demail-next` only (never `.agents/`), a subject `feat: <long specific one line>`, no body and no attribution. Never push.

## Digest

Verified on base 1ee32dd51: `pnpm typecheck` and `pnpm lint` pass in demail-next with no output. `cd /tmp/demail-check && node phase5.mjs` applies all 22 migrations and prints 92 ok lines and OK; stderr shows only the MODULE_TYPELESS_PACKAGE_JSON warning. The repo has no tests (they are opt-in), so the gates are typecheck, lint and the /tmp script.

- **supabase/migrations/20260101000100_organizations.sql**: `is_org_member(org uuid)` and `has_org_role(org uuid, roles member_role[])` are `language sql stable security definer set search_path = ''` and check `organization_members` with `auth.uid()`. Execute is granted to authenticated and service_role. `organizations_update` policy (owner or admin) has table-level update; insert is revoked. `create_organization` inserts the org plus an owner row. `create_invitation` refuses an owner invite from a non-owner via `has_org_role(org, ['owner'])`. `guard_last_owner` reads `organization_members` directly.
- **supabase/migrations/20260101000200_contacts.sql**: `contacts` (unique `(id, organization_id)`, unique index `(organization_id, lower(email))`, `custom_fields jsonb` object check, `subscribed`, `created_by default auth.uid()`), `labels`, `contact_labels` (PK `(contact_id, label_id)`, composite FKs).
- **supabase/migrations/20260101000400_campaigns.sql**: `campaigns.status campaign_status` ('draft','active','paused','completed'), unique `(id, organization_id)`. `campaign_contacts` has unique `(campaign_id, contact_id)` and `next_send_at`. `messages.status`, `sent_at`.
- **supabase/migrations/20260101000600_send_functions.sql**: `enroll_contacts` predicate: `c.subscribed and not exists (suppressed_recipients s where s.organization_id = c.organization_id and lower(s.email) = lower(c.email) and (s.expires_at is null or s.expires_at > now()))`, `on conflict (campaign_id, contact_id) do nothing`.
- **supabase/migrations/20260101002000_reply_intents.sql**: line 2 adds `thread_messages_id_org_key unique (id, organization_id)`, the target for the `crm_push_skips` composite FK.
- **supabase/migrations/20260101002100_hubspot.sql**: `crm_connections` PK `(organization_id, provider)`, member select policy, service writes. `crm_credentials` is the service-only pattern. `claim_due_crm_syncs` shows the definer, revoke and grant block.
- **src/lib/crm/run.ts**: `push()` (`PUSH_BATCH` 25, `rejected(e)` for 400/404/422, skip branch at the `if (!rejected(e)) throw e; skipped++` block, cursor advance per message), `noteForContact(admin, org, token, contact, external, note)`, `CrmTickResult`, `SKIPPED_REPLIES_ERROR` (used only at line ~210, `last_error: pushed.skipped > 0 ? SKIPPED_REPLIES_ERROR : null`), `runCrmTick` success and failure updates.
- **src/app/app/settings/crm/{page.tsx,actions.ts}**: `when()`, the dl status block that renders `conn.last_error`, `manager()`, `fail()`, `done()`, `syncCrmNow()` done message with the skipped count, and `disconnectCrm()`, which deletes `crm_connections` (cascade target).
- **src/lib/org.ts**: `getOrgContext` (cached) reads `organization_members` then `organizations`, picks the `demail_org` cookie hint, and returns `{ supabase, user, org, orgs, role, canManage }`. Also `setOrgCookie` and `safeNext`.
- **src/app/app/layout.tsx**: static `nav` array, `switchOrg` server action, a sidebar header `<Link href="/app">Demail</Link>`, and the sign-out form at the bottom.
- **src/app/app/mailboxes/connect/[provider]/callback/route.ts**: around line 31, the role lookup on `organization_members` for `pending.org`.
- **src/app/app/settings/members/page.tsx**: lists direct `organization_members` and invitations.
- **src/lib/env.ts**: `aiEnv()` blank-to-undefined pattern. `serverEnv().UNSUBSCRIBE_SECRET` (min 32). `publicEnv().NEXT_PUBLIC_APP_URL`.
- **src/lib/tracking/token.ts**: `trackingKey()` = HMAC(UNSUBSCRIBE_SECRET, label), `same()` with `timingSafeEqual`.
- **src/lib/tracking/record.ts**: the IP comes from `x-forwarded-for` first entry.
- **src/lib/csv.ts**: `EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/`.
- **src/lib/database.types.ts**: hand-written. `Json` type at line 3, `contacts.custom_fields: Json`, tables up to `crm_contact_links` (~1337), and the Functions block at ~1363 (`has_org_role`, `is_org_member`, `claim_due_crm_syncs` …).
- **src/middleware.ts**: matcher `"/((?!_next/static|_next/image|favicon.ico|api/|unsubscribe/).*)"`.
- **src/app/unsubscribe/[token]/page.tsx**: public page pattern (`dynamic = "force-dynamic"`, centered Card).
- **src/components/ui**: `Button` (variants primary, secondary, danger), `Card`, `PageHeader`, `Alert` (tone error or info), `Field`, `Input`, `Select`.
- **eslint.config.mjs**: next core-web-vitals and typescript. A raw `<img>` triggers `@next/next/no-img-element` (warning).
- **/tmp/demail-check/phase5.mjs**: the harness (roles, stub auth with `auth.uid()` null, publication, `create extension` stripped, `q`, `check`, `fails`), 265 lines, ending `if (bad) { console.log(bad, "failed"); process.exit(1); }` and `console.log("OK");`. It imports pure TS by absolute path (`src/lib/ai/shared.ts`, `src/lib/crm/map.ts`).
- **README.md**: "What it includes" ends with the release sentence naming Phase 5 part 1 and "Phase 5 part 2 … is next". Also the env table, HubSpot sync section (Push bullet), Design decisions (Tenant isolation) and Known limitations.
- **docs/ROADMAP.md**: two "Next: Phase 5 part 2." lines (end of Phase 3 and Phase 4). Phase 5 has Part 1 shipped, Decisions ("Pull and push rules" bullet), "Part 2 plan:" and Still open.
