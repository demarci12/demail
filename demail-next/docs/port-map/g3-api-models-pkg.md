# Port map G3: API surface, data model and shared utilities

Scope: the Go stack packages `internal/api`, `internal/models`, `internal/repository`, `internal/pkg`, `internal/errx`, `internal/config`, and the OpenAPI, SDK, integration and skill files under `docs/`, `integrations/` and `skills/`. Target: `demail-next` (TypeScript, Next 16, Supabase). Read-only on the Go code. The route-by-route table is in [api-surface.md](./api-surface.md).

## 0. What was read, and what was not

Read in full or in the parts that matter: `internal/api/routes.go` (2,593 lines), the middleware for API keys, idempotency, rate limits, request ids, security headers, request hygiene, fresh auth, resource scope and organization gates; `internal/models/api_permission.go`, `api_key.go`, `organization_permission.go`, `pagination.go`, `rate_limit.go`, `member_access.go`; `internal/errx` (codes, common, bind, errx); `internal/utils/paging`; `internal/app/apikey`, `internal/app/idempotency`; the docs pages for webhooks, error codes and the API overview; the checked-in `docs/public/openapi.json`; the table registry `internal/app/orgtransfer/spec.go`; the test names and many test bodies for the packages listed in section 9. In `demail-next`: the 46 migrations, `src/lib/*`, `src/app/api/*`, `README.md` and `docs/ROADMAP.md`. Competitor facts come from the public docs of Instantly and Smartlead, linked where used.

Not read, so marked as gaps where they matter:

- Handler bodies. Request and response shapes of the 422 routes absent from OpenAPI were not read, only handler names.
- Most `internal/pkg` packages were read at the level of package comment, exported functions and test names, not line by line.
- The 842 Go migrations were not replayed. The table list comes from the export registry (`orgtransfer/spec.go`), which lists 166 organization-owned tables with their data group, and an excluded list. Tables that are not organization-owned (users, sessions, plans, fleet nodes, admin tables) are named only by what I saw in routes.
- `repository` was read by file list and size, not by query. Key queries are named from the file names and the `FOR UPDATE SKIP LOCKED` grep.
- The OpenAPI file has no generator in the repository that I could find (no Go, script or Makefile target mentions it besides the loader in `internal/app/apicatalog` and the `go:embed` in `docs/embed.go`). Treat it as hand-maintained. 13 of its 523 operations match no route I extracted (possible renames or my script's limit).
- Behaviour of the Go stack was not run.

## 1. Summary

| Area | Go stack | demail-next today | Decision |
|---|---|---|---|
| Public REST API | 932 routes under `/v1`, API keys with a 36-bit scope mask, OAuth 2.1 server, MCP route | none; Server Actions plus 15 route handlers (cron, tracking, forms, unsubscribe, website collect, Resend webhook) | IMPROVE: build `/api/v1` on route handlers, API keys first, P0 |
| Permission model | 16-bit member permissions, 36-bit key scopes, a key never exceeds its creator | fixed enum `owner/admin/member` plus RLS helpers `is_org_member`, `has_org_role` | ADAPT: keep the enum, add scopes for keys only |
| Errors | one JSON shape with stable `code` and `request_id`, about 360 named codes | Server Actions return strings | PORT the shape and the code style, not all codes |
| Idempotency | opt-in `Idempotency-Key`, 24 h, scoped by workspace and credential, outcome states | none | PORT, P0 for POST routes |
| Pagination | opaque versioned cursors `c1_ t1_ o1_ m1_ s1_`, `data` + `pagination` envelope | `contacts_search` RPC, UI paging only | PORT the envelope, IMPROVE cursor format (section 3.5) |
| Rate limits | per-user category limits plus per-key minute window in Redis, fail open | Resend daily cap, form buckets keyed by HMAC | ADAPT: Postgres counter, no Redis (section 3.6) |
| Webhooks out | HMAC `t=...,v1=...`, retries 30 s doubling to 1 h, 8 attempts, verification challenge | none | PORT, P1 |
| Data model | 166 org tables in the export registry, plus about 100 excluded ones | 67 tables | table-by-table in section 5 |
| Shared utilities | 60 packages under `internal/pkg` | 16 `src/lib` areas | section 7 |

Naming: in demail-next the API resource for a mailbox is `/mailboxes` (the Go stack says `/emails`, which collides with message email in every other tool). The workspace is `organization` in SQL (already so in the 46 migrations) and `workspace` in UI copy.

## 2. `internal/api`: what the Go stack does

### 2.1 Route structure

All customer routes live under `/v1` (no unversioned alias; a breaking change would ship as `/v2`). Three kinds of group are mounted on `/v1` by `mountPublicAPI`:

1. `jwtOnly`: dashboard session only (billing, organization governance, mailbox onboarding, websocket bootstrap, CLI approval). Middleware: `AuthMiddleware`, `ResourceScopeGate`, `PartnerReadOnlyGate`.
2. `protected`: session, workspace API key, agency key or OAuth token, via `CombinedAuthMiddleware`. Middleware order: `CombinedAuth`, `ResourceScopeGate`, `PartnerReadOnlyGate`, `APIKeyUsageMiddleware`, `IdempotencyMiddleware`, then the per-group rate limit, `UUIDParams`, `RequireOrganization`, `RequireAccess(orgPerm, apiScope)`.
3. `agency`, `mcp`, `pool-link/instance`: their own authentication.

Global middleware, in order: request logger, panic recovery (reports with request context, answers the same 500), security headers, request id, request-header hygiene, single-valued query, `API-Version: v1` header, CORS, dashboard-origin check, query text validation, a 10 MB body cap (a few upload routes raise it themselves: contact import, org import, social audio).

Outside `/v1`: unversioned public routes (unsubscribe, OAuth bouncers, signed inbound webhooks from Calendly, Cal.com, Clay, Slack, HubSpot, Pipedrive, mailbox push), `/api/v1/internal` (fleet, tracking, forms, portal), `/admin` (210 routes), `/webhook` (task callbacks, Stripe). Counts and decisions are at the end of api-surface.md.

### 2.2 Permission model

Three separate masks, kept apart on purpose:

- Member permissions, `OrganizationPermission`, 16 bits (SMALLINT, stored signed, read back unsigned): `manage_team, manage_billing, manage_campaigns, manage_contacts, manage_emails, view_analytics, send_campaigns, access_unibox, manage_sequences, manage_settings, view_campaigns, view_contacts, transfer_ownership, manage_api_keys, use_integrations, use_ai`. Roles: owner = `0xFFFF`; admin = all but `transfer_ownership`; manager and viewer are fixed sets. Roles are rows per workspace (Admin, Manager, Viewer are seeded and editable); owner is a membership flag, never a role row, and a role may not be called "owner".
- API key scopes, 36 bits, a `uint64`. Read: `READ_EMAILS, READ_CAMPAIGNS, READ_CONTACTS, READ_UNIBOX, READ_ANALYTICS, READ_TEMPLATES, READ_CRM, READ_AUDIT_LOGS, READ_STORE, READ_SOCIAL`. Write: `WRITE_EMAILS, WRITE_CAMPAIGNS, WRITE_CONTACTS, WRITE_UNIBOX, WRITE_TEMPLATES, WRITE_CRM, SEND_CAMPAIGNS, MANAGE_REPORTS, MANAGE_STORE, MANAGE_SOCIAL`. Bulk: `BULK_CONTACTS, BULK_CAMPAIGNS, IMPORT_TOOLS`. Special: `REALTIME_SUBSCRIBE, WEBHOOKS, API_KEYS, INTEGRATIONS, WARMUP_ROUTING, AI_AGENT, AI_RESEARCH, CONNECT_EMAILS`. Agency only: `AGENCY_READ, AGENCY_MANAGE_CLIENTS, AGENCY_READ_USAGE, AGENCY_TRANSFER_AI, AGENCY_MIGRATE`. New bits are appended so no earlier bit moves. Presets: read-only and full access (full access excludes the agency bits and `CONNECT_EMAILS`).
- Admin permissions for the operator panel (not ported).

Rules that matter:

- Every `protected` route names both gates: `RequireAccess(orgPerm, apiScope)`. A session is checked against `orgPerm`; a key or OAuth token against `apiScope`; an OAuth token also against `orgPerm` of the member who granted it.
- A key acts for its creator. The key is dead when the creator leaves the workspace (`api_key_holder_left`, 401), and it never exceeds the creator's current role: `APIPermissionsForMember` maps each scope to the member permission it needs (`apiPermissionRoleNeeds`; a test checks every scope has an entry).
- A key cannot mint a key wider than itself: `WithinKey` refuses extra scopes, more mailboxes, or a wider IP block, with code `api_key_permissions_exceed_caller` (403).
- Apps (OAuth) can be granted every scope except `API_KEYS` and `CONNECT_EMAILS`.
- Optional per-key restrictions: up to 64 allowed IPs or CIDRs (empty list allows any; a malformed client IP fails closed when a list exists), up to 128 allowed mailbox ids, an expiry, a per-minute limit (1 to 10,000, default 60).
- Keys are 32 random bytes, base64url, behind a fixed brand prefix (49 characters for a workspace key), stored as unsalted SHA-256 hex plus a display prefix and last four characters. The secret is returned once. Agency keys carry their own prefix and are held to their agency's current clients.
- A restricted member (limited to selected campaigns and mailboxes) can only call routes in an allow-list (`scopeAwareRoutes`), each of which filters to the member's grants. The gate lists routes by `METHOD /v1/path`, so a new route is denied by default for restricted members. That default is worth keeping.
- Sensitive changes need a fresh sign-in (`RequireFreshAuth`, `POST /auth/reauth`): adding or removing a passkey, changing members and roles, approving a CLI code, charging routes. Key and OAuth callers pass because they present a credential on every call.
- Several routes refuse key callers on purpose (`jwtOnly`), and the key-management routes also refuse agency keys and OAuth tokens (`RefuseAgencyKey`, `RefuseOAuth`).

### 2.3 Pagination

- Envelope: `{ "data": [...], "pagination": { "total": number|null, "next_cursor": string|null, "has_more": bool } }`. A few older list routes return a named array instead (the webhook endpoint list returns `{ "endpoints": [...] }`).
- Cursors are opaque, versioned, base64url tokens, never raw ids: `c1_` (uuid), `t1_` (created_at + id), `o1_` (offset, for faceted searches over nullable sort columns), `m1_` (time + source + id, for feeds merged from several tables), `s1_` (sort key + value + id, for caller-chosen sorts; a token replayed under a different sort is rejected). An empty token is page one. A malformed or wrong-version token is `400 bad_request` "invalid cursor", never ignored. A nil id encodes as `null` (no next page).
- Limits are validated, not clamped: `limit` outside 1..100 (some routes 1..200) is `400 invalid_limit`. Default 50.
- A parameter repeated in the query string is `400 duplicate_query_parameter`, except the documented list parameters (`status` on advisor, `campaign_ids` and `folder_ids` on analytics).

### 2.4 Errors

Response body on every error:

```json
{ "error": "Bad Request", "message": "human text", "code": "bad_request", "reason": "optional finer key", "request_id": "uuid-or-client-id" }
```

- `code` defaults to the HTTP class: `bad_request, unauthorized, insufficient_credits (402), forbidden, not_found, conflict, unprocessable, rate_limit_exceeded, internal_error, not_implemented, service_unavailable`. A specific condition sets its own stable code. I counted 359 distinct `NewWithIdentifier` codes in `internal/` (a few share a name across two statuses). Clients branch on `code` and status, never on message text.
- A 5xx of class Internal answers with one fixed sentence and the request id; the real message is logged against that id. `NewPublic` is the narrow exception for operator-actionable messages. Other 5xx classes keep their messages.
- A client that hangs up during an Internal error is answered 499, not 500.
- An error code outside the table maps to 500, not to 200 (a test guards this).
- `Retry-After` is sent when an error sets `RetryAfter`.
- Body validation errors name the field by its JSON path and the rule, list up to five problems then "and N more", and distinguish: empty body, truncated JSON, syntax error with byte offset, wrong JSON type for a field, non-RFC 3339 time, NUL character in text, bad UUID. Query values are checked for NUL and invalid UTF-8.
- Inconsistency to fix in the port: the two 429 responses written by middleware (`RateLimitMiddleware` and the per-key window) bypass the shared writer. The per-key one includes `code`, `request_id` and `retry_after`; the per-user one has only `error`, `message`, `retry_after_ms`. Use one writer.
- The error catalogue by family (each code is stable and documented in the Go docs' `error-codes.mdx`): sign-in and sessions (`session_ended, reauth_required, reauth_expired, password_breached, password_reused, setup_token_invalid, sso_wrong_browser`), workspace and access (`no_organization, member_access_restricted, owner_access_unrestricted, api_key_holder_left, api_key_permissions_exceed_caller, insufficient_api_key_permissions, admin_mfa_required`), mailboxes (`mailbox_exists, mailbox_allowance_reached, mailbox_is_seed, mailbox_worker_unreachable, mailbox_tls_failed, mailbox_send_as_unknown, invalid_tls_pin`), contacts and imports (`contact_email_taken, contact_limit_reached, storage_limit_reached, duplicate_row, too_many_contacts, import_running`), campaigns (`list_bounce_risk, leads_undeliverable, empty_step_body, social_accounts_required, lead_step_sent, already_sent, scheduled_send_not_pending`), requests (`invalid_cursor, invalid_limit, invalid_sort, invalid_query, duplicate_query_parameter, duplicate_header, invalid_name, idempotency_key_required, idempotency_conflict, idempotency_outcome_unknown`), money and limits (`insufficient_credits, usage_cap_exceeded, rate_limit_exceeded`), integrations (`crm_not_connected, crm_reauth_required, salesforce_*, apollo_*, lead_provider_*, slack_*`), agency (`agency_*`, 40 codes), store, pool link and cloud link (SKIP). Section 6 lists the subset to carry over.

### 2.5 Idempotency

- Opt-in per request through `Idempotency-Key` (1 to 255 visible ASCII characters), on POST, PUT, PATCH and DELETE of the `protected` group. A duplicate header line is `400 duplicate_header`.
- Scope: the workspace (or the agency for an agency key). The key is unique per scope. Without any scope the request is `400`.
- Identity: SHA-256 over version tag `v2`, the credential (`user:id`, `api_key:id`, `oauth_grant:id`), method, concrete path (not the route pattern), raw query and raw body. Same key with a different identity is `409 conflict`; the same identity replays the stored status, body and content type with `X-Idempotent-Replayed: true` and does not run the handler.
- States: `started`, `replay`, `processing` (409 while the first request is still running), `conflict`, `uncertain` (409 `idempotency_outcome_unknown`: the original ended without a definite outcome, so it is neither replayed nor rerun). A processing record nobody finished in 10 minutes is read as abandoned. Records live 24 hours.
- Outcome by response status: 2xx and 4xx other than 401, 403, 429 are stored and replayed. 401, 403 and 429 release the key (the request was refused before it ran). 5xx, 499 and a panic mark it `uncertain`.
- The outcome is written on a context detached from the request, with a 5 s timeout, so a client that hangs up after the side effect still leaves it recorded.
- Agency staff routes check the caller is on the agency's staff before a key is claimed or replayed.

### 2.6 Rate limits

- Per user per minute, by category: read 6,000, write 6,000, bulk 600, unibox 1,200, analytics 600; daily API calls 500,000; bulk operations 1,000 per day; websocket limits. Per-user overrides and per-plan values exist in tables. Headers `X-RateLimit-Limit`, `-Remaining`, `-Reset`; `Retry-After` on 429. The code comment says the defaults were sized to match the throughput Instantly advertises: its docs say 100 requests per second and 6,000 per minute for the whole workspace, shared across keys ([Instantly rate limit](https://developer.instantly.ai/getting-started/rate-limit)).
- Per key: a fixed one-minute window counted in Redis by a Lua script, default 60 per minute, `X-RateLimit-Policy: <limit>;w=60`. Fails open when Redis is down, so a cache outage does not lock customers out.
- Public routes: per-IP budgets, separate budgets for sign-in, CLI polling, passkey challenge and app attest, so polling does not lock a person out of sign-in. Code-lookup budgets guard device codes.
- Gap: the category limits are enforced only for requests that carry a user id; I did not check whether key requests also pass through the per-user category.

### 2.7 Webhooks out

From `docs/content/docs/api/reference/webhooks.mdx` and `internal/app/webhook`:

- Endpoint: HTTPS only, public host only (loopback, private, link-local and metadata ranges refused at dial time; redirects never followed; standard ports only), 15 s timeout, optional `event_types` filter, `enabled`, a signing secret with the `whsec_` prefix returned only on create and rotate. Changing the URL host re-arms verification.
- Verification: a signed challenge (`webhook.test` with a `whcg_` challenge) must get a 2xx. Endpoints registered by an OAuth app must also echo the challenge. Unverified endpoints receive nothing else.
- Payload: `{ id, event_type, organization_id, created_at, data }`. `id` is stable across retries and is the receiver's dedupe key. No version field: a breaking change ships under a new event name.
- Signature: header `t=<unix>,v1=<hex>`, HMAC-SHA256 of `t + "." + raw body` with the secret. Receivers must reject a timestamp more than 300 seconds off, compare in constant time, and ignore any scheme other than `v1`. Other headers: event name, event id, a fixed user agent.
- Retries: any non-2xx (3xx included), error or timeout fails the attempt. Backoff 30 s, 1 m, 2 m, 4 m, 8 m, 16 m, 32 m, then capped at 1 h. Default 8 attempts, then `abandoned`. Statuses `pending, in_flight, delivered, failed, abandoned`. Manual redeliver keeps the event id. Endpoints failing for a sustained window are auto-disabled.
- Throttles: per-endpoint delivery rate and per-workspace per-event-type dispatch throttle, with dropped events recorded in a list route instead of discarded.
- Event catalogue: 65 event names in about 17 families (campaign, template, warmup, deliverability, inbox, email_account, contact, form, crm, automation, meeting, team and role, bulk_operation, lead_sync_source, settings, subscription, custom). "Firehose" events (send, open, click, delivered, inbox updates, health changes) are opt-in per endpoint and are not delivered to an endpoint with an empty filter. Some events are deprecated and never delivered but remain valid subscription values.
- Inbound webhooks (from other tools) authenticate by a secret in the path (Calendly, Cal.com, Clay, automation trigger) or by the provider's signature (Slack, HubSpot v3, Pipedrive).

### 2.8 Request hygiene

- Request id: client `X-Request-Id` kept if 1 to 128 characters of `[A-Za-z0-9._:-]`, otherwise replaced by a UUID; echoed in the response and in every error body.
- Duplicate `Authorization`, `Idempotency-Key`, `Origin` (and the Go stack's own token header) lines are `400 duplicate_header`. `X-Forwarded-For` lines are joined in arrival order and honoured only from `TRUSTED_PROXIES`; for the other forwarded headers the last line wins. Gin trusts no proxy by default.
- Path ids named in `UUIDParams` must parse as UUIDs or the route answers `400 bad_request` before any lookup. Static sibling routes (`/contacts/verification`) are not swallowed. Valid UUIDs are normalized (upper case and hyphen-less forms accepted, returned lower case with hyphens).
- Security headers on every API response: `nosniff`, frame deny, strict referrer policy, same-origin opener, same-site resource policy, an empty permissions policy, `Cache-Control: no-store`, default-deny CSP, HSTS only over HTTPS. A handler may set its own CSP or cache policy and then wins. Page routes use a lighter set.
- CORS allow-list from config; the dashboard origin is checked separately; the realtime socket checks `Origin` against a host list.
- User-supplied URLs (webhook delivery, the HTTP-request automation action, integration action webhooks, dashboard image proxy, web reads) go through an SSRF-hardened HTTP client that resolves and checks at dial time and re-validates redirects (see `safehttp`, section 7).

### 2.9 OpenAPI, SDKs, integrations, skills

- `docs/public/openapi.json`: OpenAPI 3.1, 1.8 MB, 403 paths, 523 operations, 431 schemas, 24 tags, one server (`/v1`), one security scheme (bearer), one shared parameter (`Idempotency-Key`). Operation ids are `resource_action` (`campaigns_create`). Descriptions end with the required scope and member permission. It is the source `apicatalog` indexes so the AI assistant can find, describe and call operations; the catalogue classifies each as read or write and blocks operations that take secrets. 510 of my 932 `/v1` routes match an operation by method and normalized path, so about 45 percent are undocumented (mainly auth, social, store, pool-link, agency, organization, some integrations).
- An AsyncAPI 3.1 file describes the realtime gateway (`docs/public/asyncapi.json`; not read).
- SDKs: JS/TS, Python and Go in separate repositories (not in this tree), with auto-pagination, retries, typed errors and realtime. No code to port.
- `integrations/zapier`: a Zapier CLI app, `src/resources/*` for analytics, inbox, templates, campaigns, groups, mailboxes, meetings, deals, contacts, tasks, with API-key authentication and polling triggers. `integrations/make`: Make custom app with connection, modules (new meeting, start campaign, find CRM task and more), RPCs for dropdowns (campaign, contact, mailbox, pipeline, stage, template lists) and a validate script. Both are thin clients of the REST API. Port after the API is stable (P2).
- `skills/` holds four agent skills as one `SKILL.md` each: api, cli, install, ops. Keep the idea, rewrite for the Demail CLI and API (P2).


## 3. Target design in Next route handlers and Supabase

Goal: a public REST API at `/api/v1` that an outside tool, the CLI, the MCP route and the Zapier or Make apps can use, with the same rules as above, on the free-tier stack (Vercel Hobby, Supabase Free, no Redis).

### 3.1 Layout and one wrapper

- `src/app/api/v1/<resource>/route.ts` and `<resource>/[id]/route.ts`. In Next 16 route handlers `params` is a Promise, so every dynamic handler awaits it.
- One wrapper, `src/lib/api/route.ts`, used by every handler, so no route can skip a gate. It does, in order: request id (same sanitising rule as section 2.8), body size cap (10 MB default, per-route override for import), duplicate-header check on `Authorization`, `Idempotency-Key`, `Origin`, auth, workspace resolve, scope check, rate limit, idempotency claim, zod parse of path, query and body, handler, error mapping, response headers (`API-Version`, `X-Request-Id`, `X-RateLimit-*`, security headers), idempotency completion.
- A route is declared as data: `{ method, path, scope, memberRole, limitCategory, idempotent, query, body, response }`. The same declaration feeds the OpenAPI generator (3.10), so the spec cannot drift from the code. The Go stack's 45 percent undocumented routes are what happens when the two are separate.
- Handlers call the `src/lib/<area>` function that the Server Action already uses. Do not duplicate business logic; the Server Action and the route become two thin callers.
- Runtime: Node runtime (not edge) because of `node:crypto` and the mail libraries. Function time limits on Hobby apply; list and write routes are short, bulk work goes through the existing cron jobs and a job table, with the route answering `202` and a job id.

### 3.2 Authentication and the acting identity

Two credentials, as in the Go stack minus OAuth tokens (SKIP for now):

1. Dashboard session: Supabase cookie session, active workspace from the existing org cookie. Already works in Server Actions through `src/lib/org.ts`.
2. API key: `Authorization: Bearer dm_<random>`; one `Authorization` header only.

A key acts as its creator. Recommended mechanism: after the key checks out, the server mints a short-lived (60 s) Supabase access token for the creator (`role: authenticated`, `sub: creator id`, an extra claim `api_key: <key id>` for audit), and runs the handler with a Supabase client built on that token. Then RLS, `is_org_member` and `has_org_role` decide access exactly as for the creator, and a key can never exceed its creator, which is the Go rule that mattered most. The service-role client stays for system tables only. The alternative (service role plus an `organization_id` filter in every query) turns every missed filter into a cross-tenant leak, because the service role bypasses RLS. Open point to verify before building: how to sign that token with the project's current JWT signing keys (Supabase moved to asymmetric signing keys); if self-signing is not possible, fall back to `SECURITY DEFINER` RPCs that take the creator id and re-check membership.

Authenticate through one RPC, `api_key_authenticate(key_hash)`, callable only by the service role. It returns the key id, workspace id, creator id, scopes, allowed IPs, allowed mailbox ids and rate limit, or nothing when the key is revoked, expired, or the creator is no longer a member (code `api_key_holder_left`, 401, as in the Go stack). Compare hashes in SQL by equality on a unique index; the key has 256 bits of entropy so an unsalted SHA-256 is enough, as the Go stack concluded.

Allowed IPs: read the client address from the platform header and document which one (on Vercel `x-forwarded-for`; not verified here how it handles a client-supplied value, check before trusting it). A malformed or missing address fails closed when a list exists, as in the Go test cases.

### 3.3 `api_keys` and usage tables

```sql
create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  created_by uuid not null references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  description text check (char_length(description) <= 500),
  key_prefix text not null,                 -- display only, e.g. 'dm_live_ab'
  key_suffix text not null,                 -- last 4 characters
  key_hash text not null unique,            -- sha256 hex of the full key
  scopes text[] not null,                   -- names from section 3.4, checked by a trigger
  allowed_ips inet[] not null default '{}', -- host or CIDR, max 64
  allowed_mailbox_ids uuid[] not null default '{}', -- max 128
  rate_limit_per_minute int not null default 60 check (rate_limit_per_minute between 1 and 10000),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_reason text,
  last_used_at timestamptz,
  last_used_ip inet,
  created_at timestamptz not null default now()
);
```

- RLS: owners and admins may `select` and `update` rows of their workspace; `key_hash` has no `select` grant for `authenticated`. Insert only through a Server Action that checks the role, generates 32 random bytes, stores the hash and shows the secret once (same flow as the Go key create). Revoke sets `revoked_at`; delete is allowed after revoke.
- Triggers: `scopes` must be a subset of the known list; `guard_key_within_creator` refuses scopes the creator's role may not delegate (the `apiPermissionRoleNeeds` table of the Go stack, reduced to a SQL function `delegable_scopes(role)`); when a member is removed, their keys are revoked in the same transaction (the Go stack ends keys lazily at authentication; revoking at removal is stricter and cheap).
- Key bounds when a key creates a key: carry over `WithinKey` (no more scopes, mailboxes or IP range than the caller key). Do this in the same function.
- Usage: do not copy the per-request log table. On the 500 MB free tier, store hourly counters: `api_key_usage_hourly(key_id, hour, route, method, count, errors, ms_total)` upserted at the end of each request, purged after 30 days by the existing `purge_old_events`. The Go dashboard needs requests, errors and average latency per key and per endpoint, which hourly buckets give. Add one `last_used_at` update at most once a minute per key.
- `api_key_usage_hourly` and `api_keys` are workspace data and belong in the future workspace export registry, with `key_hash` excluded (a key never travels).

### 3.4 Scope list

Names follow `resource:action`. The first column maps the Go scope so existing docs and tests carry over.

| Scope | Go scope | Gives |
|---|---|---|
| `mailboxes:read` / `mailboxes:write` | `READ_EMAILS` / `WRITE_EMAILS` | list, read, settings, warmup toggles |
| `mailboxes:connect` | `CONNECT_EMAILS` | connect with credentials; excluded from apps and agency keys |
| `campaigns:read` / `campaigns:write` | `READ_CAMPAIGNS` / `WRITE_CAMPAIGNS` | campaigns, steps, variants |
| `campaigns:send` | `SEND_CAMPAIGNS` | start, resume; kept apart because it sends real mail |
| `contacts:read` / `contacts:write` | `READ_CONTACTS` / `WRITE_CONTACTS` | contacts, labels, segments, notes |
| `contacts:bulk` | `BULK_CONTACTS` | import, export, bulk delete |
| `unibox:read` / `unibox:write` | `READ_UNIBOX` / `WRITE_UNIBOX` | threads; reply, archive, labels |
| `analytics:read` | `READ_ANALYTICS` | stats |
| `templates:read` / `templates:write` | `READ_TEMPLATES` / `WRITE_TEMPLATES` | reply templates |
| `crm:read` / `crm:write` | `READ_CRM` / `WRITE_CRM` | pipelines, deals, tasks |
| `audit:read` | `READ_AUDIT_LOGS` | audit log |
| `webhooks:manage` | `WEBHOOKS` | endpoints and deliveries |
| `api_keys:manage` | `API_KEYS` | keys; never granted to apps |
| `integrations:manage` | `INTEGRATIONS` | connect third-party tools |
| `warmup:manage` | `WARMUP_ROUTING` | routing rules |
| `ai:agent` / `ai:research` | `AI_AGENT` / `AI_RESEARCH` | assistant, MCP; research runs |
| `reports:manage` | `MANAGE_REPORTS` | client reports |
| `import:tools` | `IMPORT_TOOLS` | importers |
| `store:read` / `store:manage`, `social:read` / `social:manage` | `READ_STORE` etc. | later, with E1 and E3 |
| `agency:read`, `agency:manage_clients`, `agency:usage`, `agency:transfer_ai` | `AGENCY_*` | agency keys only |

Realtime subscribe is dropped: Supabase Realtime uses the user session, and a key does not open sockets. Presets: `read_only` (all `:read`) and `full_access` (all but `api_keys:manage`, `mailboxes:connect`, agency scopes). Store scopes as text, not as a bitmask: a text array reads in SQL and logs, and appending a name never moves anything, which was the only reason the Go stack documented "append, never reorder".

Member permissions stay the enum `owner/admin/member`. Mapping used by `delegable_scopes`: member gets every `:read`, `contacts:write`, `campaigns:write`, `unibox:write`, `templates:write`, `mailboxes:write`, `campaigns:send` (as the Go "manager" role); admin and owner get all. This is a decision to confirm: the Go "viewer" role (read only) does not exist in the enum, so a read-only person today is an `member` with write access through RLS. Adding a `viewer` value to `member_role` is an additive change; mark as an open question for the team lead.

### 3.5 Pagination

Keep the envelope `{ data, pagination: { next_cursor, has_more, total? } }` and the rules: opaque cursor, malformed cursor is 400 `invalid_cursor`, `limit` outside 1..100 is 400 `invalid_limit` (the Go stack used `bad_request` for a bad cursor and `invalid_limit` for a bad limit; give both their own code). IMPROVE:

- One cursor format instead of five. A cursor is `base64url(JSON { v: 1, k: <sort key name>, a: <sort value or null>, id: <uuid> })` plus an HMAC tag (key derived from `UNSUBSCRIBE_SECRET` like the form tokens do, label `demail:cursor:v1`). The tag stops a client forging a position, and the embedded sort key name rejects a token replayed under another sort (the one property of `s1_` worth keeping). Null boundaries are carried as `a: null`, as the Go test "cursor carries a null value" requires.
- Keyset only (`(sort_value, id) > (cursor)` with nulls last), never offset. The Go `o1_` offset cursor existed because the faceted search sorts on nullable columns; keyset with explicit null handling replaces it. Existing `contacts_search` takes offset today; it needs a keyset variant.
- `total` is optional and off by default (a count over a large table is the expensive part); `?count=true` returns it.
- Instantly list calls take a `limit` query parameter (seen in its quickstart); I did not read either vendor's cursor format, so the point here is only consistency across all lists, which the Go envelope already had.

### 3.6 Rate limits

No Redis. Use a Postgres fixed-window counter with one round trip:

```sql
create table public.api_rate_windows (
  bucket text not null,          -- 'key:<id>', 'org:<id>', 'ip:<prefix>', 'key:<id>:<route>'
  window_start timestamptz not null,
  count int not null,
  primary key (bucket, window_start)
);
-- function api_rate_hit(bucket text, window_seconds int, lim int) returns table(count int, allowed boolean, retry_after int)
-- insert ... on conflict (bucket, window_start) do update set count = api_rate_windows.count + 1 returning ...
```

Purge rows older than one hour in the existing cron. This costs one write per API request, which is fine at the API's expected volume on the free tier and is the honest cost of "no Redis". Fail open on a database error, as the Go stack does for Redis, but log it.

Limits, IMPROVE from competitor practice:

- Per key per minute (default 60, 1..10,000, as the Go stack) and a workspace ceiling shared by all keys and the dashboard, because Instantly applies its limit to the whole workspace regardless of how many keys it has ([Instantly rate limit](https://developer.instantly.ai/getting-started/rate-limit)). Defaults for the free tier should be far lower than the Go stack's 6,000 per minute; make them env settings (`API_WORKSPACE_PER_MINUTE`, default 600).
- A separate, tighter limit on a short list of expensive routes (analytics, lead statistics, verification), as Smartlead does with its 10 per 60 seconds endpoint limits, which stack on top of the account limit ([Smartlead rate limits](https://api.smartlead.ai/guides/rate-limits)). The Go stack has the category idea (read, write, bulk, unibox, analytics) but one budget per category; per-route budgets for the expensive ones add the part that protects the database.
- Always send `X-RateLimit-Limit`, `-Remaining`, `-Reset` and `Retry-After`, and put `scope` (`key`, `workspace`, `route`, `ip`) and `retry_after` in the 429 body through the shared error writer. Smartlead's body carries a `scope` field and `retry_after_seconds`; the Go stack's per-user 429 carries neither a `code` nor a `request_id`.
- Public routes (form submit, unsubscribe, website collect) keep their existing HMAC-keyed buckets; reuse `ipPrefix` (IPv6 cut to /64), which already exists in `src/lib/input.ts`.

### 3.7 Idempotency

```sql
create table public.api_idempotency (
  organization_id uuid not null references public.organizations on delete cascade,
  key text not null check (char_length(key) between 1 and 255),
  principal text not null,         -- 'user:<id>' | 'api_key:<id>'
  method text not null,
  path text not null,              -- concrete path
  request_hash text not null,      -- sha256(v1, principal, method, path, query, body)
  state text not null check (state in ('processing','done','uncertain')),
  status_code int,
  response_body bytea,
  content_type text,
  created_at timestamptz not null default now(),
  primary key (organization_id, key)
);
```

Behaviour is the Go behaviour in section 2.5, with the same outcome table (store 2xx and non-refusal 4xx; release on 401, 403, 429; uncertain on 5xx, 499 and a thrown error). Claim with `insert ... on conflict do nothing`; a claimed `processing` row older than 10 minutes reads as abandoned and answers `idempotency_outcome_unknown`. Purge after 24 hours in cron. Cap stored bodies at 256 KB (bigger responses are stored as hash only and answer `uncertain` on replay), because rows count against the 500 MB limit. Which routes: every POST that creates or sends, plus PUT and PATCH with side effects; PATCH of plain fields is naturally safe, as the Go docs note. Add the `Idempotency-Key` header as a documented, optional parameter on exactly the routes where it is wired; the Go OpenAPI lists it on every write route.

### 3.8 Errors

`src/lib/api/errors.ts`: class `ApiError(status, code, message, extra)` and one `toResponse(err, requestId)`. Shape identical to the Go shape (`error`, `message`, `code`, `reason?`, `request_id`). Rules ported: 5xx internal answers a fixed sentence and logs the real one with the request id; unknown status maps to 500, never 200; `Retry-After` when set; body errors name the field path (zod issues map to `"inner.name" is required` in the same wording, capped at five then "and N more"); one writer for every 4xx and 5xx including 429. IMPROVE: add the `docs_url` field? Not in the Go stack and not needed; skip. Catalogue subset in section 6.

### 3.9 Webhooks out

```sql
create table public.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  url text not null check (url ~ '^https://' and char_length(url) <= 500),
  description text,
  event_types text[] not null default '{}',   -- empty = all non-firehose
  enabled boolean not null default true,
  secret_sealed text not null,                -- sealFor('webhook-secret', ...) so it is readable for signing
  previous_secret_sealed text,                -- kept 24 h after rotate
  verified_at timestamptz,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  last_failure_reason text,
  consecutive_failures int not null default 0,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create table public.webhook_events (      -- the outbox: one row per event
  id uuid primary key default gen_random_uuid(), organization_id uuid not null,
  event_type text not null, payload jsonb not null, created_at timestamptz not null default now()
);
create table public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  endpoint_id uuid not null references public.webhook_endpoints on delete cascade,
  event_id uuid not null references public.webhook_events on delete cascade,
  organization_id uuid not null,
  status text not null check (status in ('pending','in_flight','delivered','failed','abandoned')),
  attempt_count int not null default 0, max_attempts int not null default 8,
  next_attempt_at timestamptz, last_attempt_at timestamptz,
  response_status int, response_body_excerpt text, error_reason text,
  unique (endpoint_id, event_id)
);
```

- Emit: a Postgres function `emit_event(org, type, payload)` inserts the event and one pending delivery per matching, verified, enabled endpoint, inside the same transaction as the change (so no lost event if the app crashes). Call it from the existing RPCs and triggers (reply received, contact created, campaign state changes) and from route handlers.
- Deliver: a new `/api/cron/webhooks` job (every minute, 45 s budget like the other jobs) claims due deliveries with `for update skip locked` (the pattern already used by `claim_send_batch`), signs and posts them with an SSRF-safe fetch, then updates the row. Backoff table and 8 attempts as in section 2.7. A non-2xx, a timeout (15 s) or a redirect is a failure.
- Signature: `X-Demail-Signature: t=<unix>,v1=<hex>`, HMAC-SHA256 over `t + "." + raw body`, secret prefix `whsec_`, same verification rules (300 s tolerance, constant time, only `v1`). Also send `X-Demail-Event`, `X-Demail-Event-Id`. During a rotation sign with the new secret only, and keep the old one readable for in-flight rows (the Go stack signs in-flight deliveries with the old secret until they settle).
- Verification challenge and URL ownership echo: port as is, but keep ownership proof for OAuth apps out until there is an OAuth server.
- Firehose flag per event type in a TypeScript constant `EVENT_TYPES` (also the source for the event picker and the OpenAPI enum). Start with the 12 events the product can already raise; do not copy all 65.
- SSRF: resolve the host, refuse any non-public address, dial the validated address, re-validate redirects (or refuse them, as the Go delivery does). `assertPublicHost` in `src/lib/ai/provider.ts` already does the address check for AI base URLs; extract it to `src/lib/net/safe-fetch.ts`. Node's `fetch` cannot pin the dialed IP, so use `undici` with a custom `lookup` (check that it is allowed on Vercel's runtime; not verified).
- Auto-disable after a sustained failure window (the Go stack does; the exact window was not read: gap). Suggest 50 consecutive failures or 72 hours without a success, whichever first, with an in-app notice.
- Retention: delivery rows 14 days, events 14 days (free tier).

### 3.10 OpenAPI and SDKs

Generate, never hand-edit: declare each route with zod schemas. Zod 4 ships `z.toJSONSchema`, and OpenAPI 3.1 uses the same JSON Schema dialect, so the schemas can feed the spec without a new dependency; only the path registry (method, path, scope, summary, tags) is hand-written, about 100 lines. Check this against the installed zod 4.6.7 before relying on it. Build `public/openapi.json` at `next build` and serve it at `/api/v1/openapi.json`. Keep the Go conventions that worked: operation ids `resource_action`, a description line stating the scope and role, one `Idempotency-Key` parameter, one `Error` schema, `data` + `pagination` list wrappers. CI check: every file under `src/app/api/v1` must be in the registry (a script that walks the folder) so an undocumented route fails the build. SDK: generate a TypeScript client with `openapi-typescript` plus a 150-line fetch wrapper (retries on 429 and 5xx honouring `Retry-After`, auto-pagination helper). Python and Go clients are out of scope until asked.

### 3.11 Decisions with competitor reference

| Topic | Go stack | Competitor practice | Decision |
|---|---|---|---|
| Key scopes | bitmask with 36 bits | Instantly lets you pick scopes when you create a v2 key and answers 403 when a scope is missing ([quickstart](https://developer.instantly.ai/quickstart)) | PORT the idea; named scopes (3.4) |
| Rate limit scope | per key, plus per user category | Instantly counts the whole workspace; Smartlead counts per account key and adds tight per-route limits ([guide](https://api.smartlead.ai/guides/rate-limits)) | IMPROVE: key + workspace + route budgets, `scope` in the 429 body |
| Key in query string | never | Smartlead documents `api_key` as a query parameter (seen in a third-party summary; not read from its own docs) | SKIP: bearer header only, query strings leak into logs |
| API version break | `/v1`, no alias, break = `/v2` | Instantly v2 is incompatible with v1 and needs a new key; v1 was deprecated on 19 January 2026 ([help center](https://help.instantly.ai/en/articles/10432807-api-v2)) | PORT: start at `/api/v1`, additive changes only |
| Idempotency | opt-in header, outcome states | not seen in either competitor's docs I read | keep: a differentiator for agents that retry |
| Webhooks | signed, 8 attempts, firehose opt-in | Both offer webhooks; details not read | PORT |
| Bulk | separate bulk scope and limit | Instantly's own guide recommends batches of 100 with a wait between batches | PORT: `contacts:bulk` plus batch endpoints that accept up to 100 rows and return per-row results |

## 4. `internal/errx`: what else is in it

Besides the HTTP shape (section 2.4), the package carries the vocabulary for mail transport failures. It is the largest piece with no demail-next equivalent, because demail-next sends through Resend or provider APIs and records only a status.

- `MailError` with a type (`CRITICAL`, `WARNING`, `INFORMATIONAL`), a code (`SERVER_UNREACHABLE`, `INVALID_CREDENTIALS`, `AUTHORIZATION_FAILED`, `AUTHENTICATION_FAILED`, `CONNECTION_LOST`, `RATE_LIMIT_EXCEEDED`, `SYNC_FLOOD`, `SYNC_FAIR_USE`, `SENDING_TOO_FAST`, `RECIPIENT_REJECTED`, `GOOGLE_AUTHENTICATION_FAILED`, `GOOGLE_PAYMENT_REQUIRED`, `GOOGLE_FORBIDDEN`, `IMAP_UNKNOWN` and more), a log type (external or internal), a resolve method and a user-facing message (`GetUserErrorInfo`, `IsUserVisible`).
- `SendFailure` and `SendPause`: a refused send is classified (`retry`, `rate_limited`, `daily_limit`, `sender_blocked`, `domain_auth`, `authentication`, `permanent`) from the enhanced status code and the reply text, with causes `sending_limit`, `sender_blocked`, `rate_limited`, and a `RetryAfterAt` parser. `NextSendPause` doubles a pause per strike up to a ceiling and `NextHoldProbe` schedules probes. This is the logic that stops a mailbox from hammering a provider that said no.
- `ProviderCall`: wraps a provider error with an operation name and a scrubbed detail, never shown to a client.

Decision: PORT the send-failure classification as `src/lib/mail/failure.ts` (P1): it is pure, has tests (`send_failure_test`, `send_pause_test`, `provider_call_test`), and demail-next's `sync/classify.ts` and `delivery_events` only record outcomes. I did not read the classification tables line by line (gap); port from the tests. The rest of `MailError` is only needed when SMTP/IMAP mailboxes arrive (P2).


## 5. `internal/models` and the table list

### 5.1 What the package is

About 190 Go files of structs: request and response bodies (`CreateAPIKey`, `Pagination`), database rows, event payloads (`event_*`, with an event schema registry in `event_schema*.go` and `event_variants.go`), permission masks, plan and limit values, and wire formats shared with the Rust and Elixir services. There is no behaviour worth porting except four things: the permission tables (section 2.2), `Pagination`, the rate-limit defaults (section 2.6) and the event schema registry idea (a declared list of event variants that the codec refuses to carry until registered). In demail-next the equivalent is `src/lib/database.types.ts` (generated from Supabase) plus zod schemas next to each route. Decision: SKIP the package as a whole; PORT the four items; the structs are replaced by generated types, not translated by hand.

### 5.2 Table list

Source: `internal/app/orgtransfer/spec.go`, which has to name every organization-owned table either in `Tables` (166, with a data group) or in `ExcludedTables` (97, with a reason). Status against demail-next (67 tables after the 46 migrations): `have` (same job), `part` (some of it), `missing`. Priority is the build order in section 10. `E` numbers are the epics in `.kiro/steering/features.md`.

#### Core (31)

| Go table | demail-next | Pri | Note |
|---|---|---|---|
| organization_members | `organization_members` | have | role is an enum, not rows |
| organization_roles, organization_member_roles, organization_invitation_roles | none | P2 | custom roles; add `viewer` to the enum first |
| organization_invitations | `invitations` | have | |
| organization_member_mailbox_access, (campaign access) | none | P2 | restricted members; needs a default-deny route list as in section 2.2 |
| teams, team_members | none | SKIP | not in the feature list |
| organization_acquisition | none | SKIP | marketing attribution |
| email_accounts | `mailboxes` | have | |
| email_accounts_oauth | `mailbox_credentials` | have | sealed with `MAILBOX_ENCRYPTION_KEY` |
| email_accounts_smtp_imap | none | P1 | README says SMTP/IMAP is not included; a feature-list item; needs an IMAP polling design (section 11, risk 5) |
| email_account_behavior | `mailboxes` columns + `lib/send/schedule.ts` | part | human workday exists for warmup; check cold sending |
| tags, email_tags | none | P1 | mailbox tags are a feature-list item; `labels` is for contacts only |
| mailbox_import_mappings | none | P2 | bulk CSV mailbox import |
| mailbox_vendor_connections, mailbox_domain_grants | none | P2 | vendor import, whole-domain connect (E1) |
| organization_oauth_apps | none | P2 | workspace's own Google/Microsoft OAuth app |
| domain_redirects | none | P2 | root-domain redirect; `sending_domains` has the DNS checks |
| workspace_brands | `org_branding` | have | |
| api_keys | none | P0 | section 3.3 |
| oauth_applications, oauth_access_grants | none | SKIP | no OAuth server in the first release |
| webhook_endpoints | none | P0/P1 | section 3.9 |
| outreach_settings | `organizations` columns | part | check per-setting |
| org_ai_settings | `ai_settings` | have | |
| advisor_settings | none | P2 | |
| website_tracking_settings | `site_trackers` | have | |
| cloud_managed_consents, pool_link_managed_operations | none | SKIP | link to the Go stack's hosted service |

#### Contacts (24)

| Go table | demail-next | Pri | Note |
|---|---|---|---|
| contacts | `contacts` | have | verification and consensus columns exist |
| categories, contact_categories | `labels`, `contact_labels` | have | renamed |
| contact_import_mappings, contact_imports, contact_import_rows | client-side mapping in `lib/csv.ts` | part | add an import job table for big files (P1) |
| contact_verification_evidence | `contacts` columns, `contact_enrichment` | part | |
| contact_notes | none | P1 | |
| contact_activities | derived from `messages`, `tracking_events` | part | add a view `contact_timeline` (P1) |
| contact_social_identities | none | P2 | LinkedIn/WhatsApp ids (E3) |
| contact_research_runs | none | P2 | AI research (E4/E5) |
| segments | `segments` | have | |
| segment_members | computed (`contact_matches_rules`, `sync_live_segments`) | part | manual pins missing (P2) |
| crm_contact_records | `crm_contact_links` | have | HubSpot only |
| lead_searches, leads, lead_search_hits, lead_people, linkedin_saved_searches | none | P2 | lead finder (E4) |
| suppressed_recipients | `suppressed_recipients` | have | |
| forms, form_submissions | `forms`, `form_submissions` | have | |
| form_categories, form_segments, form_links | none | P2 | |
| form_events | none | P2 | funnel counts |

#### Campaigns (25)

| Go table | demail-next | Pri | Note |
|---|---|---|---|
| campaigns | `campaigns` | have | |
| sequences | `campaign_steps` | have | wait, email, branch steps |
| campaign_ab_variants, campaign_ab_assignments | `campaign_step_variants`, assignment on `campaign_contacts` | have | winner promotion exists |
| campaign_leads, campaign_contact_progress | `campaign_contacts` | have | |
| campaign_senders | `campaign_mailboxes` | have | |
| campaign_email_tags | none | P1 | with mailbox tags |
| campaign_segments | live segment link on `campaigns` | have | |
| campaign_advanced_settings | `campaigns` columns | part | |
| campaign_lead_step_overrides | none | P1 | edit one lead's email |
| campaign_lead_cc | none | P2 | |
| campaign_lead_removals | status on `campaign_contacts` | part | |
| campaign_daily_sends | `count_sent_today` function | part | |
| preflight_reports | computed (`campaign_blocked_enrollments`, `campaign_missing_merge_fields`) | have | |
| campaign_attachments | none | P2 | Supabase Storage |
| email_images | none | P2 | |
| folders, campaign_folders | none | P2 | |
| client_reports | none | P2 | live branded link, schedule |
| organization_member_campaign_access | none | P2 | |
| placement_monitors | none | P1 | |
| unsubscribe_links | signed token, no table | have | |
| email_link_clicks, email_opens | `tracking_events` | have | bot and proxy filtering exists |

#### CRM (6), Automations (14)

| Go table | demail-next | Pri | Note |
|---|---|---|---|
| pipelines, pipeline_stages, deals, crm_tasks, crm_task_types, meeting_bookings | none | P2 | whole CRM block missing (feature list section 11) |
| integration_connections, crm_settings, crm_owners, crm_external_links | `crm_connections`, `crm_credentials`, `crm_contact_links` | part | HubSpot only |
| integration_event_subscriptions, integration_field_mappings, integration_sync_runs | none | P2 | |
| automations, automation_runs | none | P2 | visual builder (feature list section 14) |
| lead_sync_sources, salesforce_import_sources/_members, apollo_import_sources/_members | none | P2 | |

#### AI (9), Warmup (9), Inbox (8)

| Go table | demail-next | Pri | Note |
|---|---|---|---|
| org_ai_settings | `ai_settings`, `ai_credentials`, `ai_usage` | have | |
| ai_thread_drafts | `ai_drafts` | have | |
| reply_intents | `reply_intents` | have | |
| reply_templates | none | P1 | |
| compose_drafts | none | P1 | composer drafts in the unibox |
| ai_skills | none | P2 | team playbooks (feature list 13) |
| ai_mcp_servers, ai_tool_policies | none | SKIP | |
| agent_sessions, agent_messages | none | P2 | assistant |
| warmup_routing_rules | none | P1 | weight a pairing up or down |
| warmup_statistics, warmup_placement_daily | `warmup_*`, `recipient_hosts`, `lib/warmup/placement.ts` | part | |
| warmup_pool_participants, warmup_reputation_ledger, warmup_appeals, warmup_spam_reports, warmup_admin_actions, warmup_recovery_identifiers | none | SKIP | the shared pool; a self-hosted instance warms between its own mailboxes; "Demail Network" is a later opt-in item in the feature list |
| unibox_emails, unibox_mailboxes | `threads`, `messages`, `thread_messages` | have | |
| unibox_thread_labels | none | P1 | |
| unibox_snoozes | none | P1 | |
| inbox_tag_results | `reply_intents` | part | relevance, priority, "who owes whom" missing |
| email_message_map, email_history_ids, email_delta_links | `mailbox_sync_state` and provider ids on `messages` | have | |

#### Sending (14), Events (10), Logs (7), Billing (9)

| Go table | demail-next | Pri | Note |
|---|---|---|---|
| tasks, email_tasks, campaign_tasks, warmup_tasks, warmup_tokens, task_execution_keys, outbound_attempts, send_recovery_resolutions | `campaign_contacts` + `claim_*` functions, `warmup_jobs`, `messages` | have | the queue is the table; no separate task system |
| task_failures, task_dead_letters | `delivery_events`, `cron_heartbeats` | part | a dead-letter view is P2 |
| daily_email_counts, email_account_daily_plan | `count_sent_today`, `stamp_mailbox_ramp` | part | |
| email_account_errors | `mailbox_health_events` | part | |
| tracked_links | signed token, no table | have | |
| deliverability_events | `delivery_events` | have | |
| website_visitors, website_page_hits | `site_visitors`, `site_page_views` | have | |
| placement_batches, placement_batch_senders, placement_tests, placement_results | none | P1 | |
| webhook_deliveries, webhook_event_drops | none | P0/P1 | section 3.9 |
| api_key_usage_logs | none | P1 | hourly table instead |
| audit_logs | none | P1 | |
| campaign_logs | `campaign_rule_moves` (partial) | part | activity feed per campaign (P1) |
| notifications | none | P2 | |
| advisor_runs, advisor_findings, advisor_feedback, advisor_narrations | none | P2 | |
| subscriptions, credit_ledger*, credit_auto_topup_attempts, referral_earnings*, discount_redemptions, limit_increase_requests | none | SKIP | hosted billing; optional Stripe adapter later |
| organization_limit_overrides | `agency_client_caps`, `agency_pools` | part | |

#### Excluded by the Go stack (97), and tables outside the registry

Excluded from the archive, with the same status here: `store_*` (domain and mailbox store, 9 tables; P2, E1), `social_*`, `campaign_social_accounts`, `linkedin_imports` (P2, E3), `partner_*`, `pool_link_*`, `cloud_link*` (SKIP), `agency_clients`, `agency_ai_transactions`, `agency_pool_usage_days`, `agency_vendor_connections` (agency; demail-next has `organizations.agency_id`, `agency_pools`, `agency_client_caps`; vendor connections P2), `mailbox_connect_links`, `client_connect_links` and `client_connect_link_uses` (have: `mailbox_connect_links`), `client_report_schedules/_deliveries` (P2), `tool_migrations*` (importers, P2), `org_export_jobs`, `org_import_jobs` (P2), `api_idempotency_keys` (P0, section 3.7), `realtime_events` (SKIP, Supabase Realtime), `sessions`, `login_history`, `mailbox_erasures`, `scheduled_deletions` (Supabase Auth owns sessions; erasure P2), `warmup_conversations`, `warmup_received`, `warmup_thread_messages`, `warmup_spam_moves`, `copy_judgments` (the Go warmup pool internals; demail-next has `warmup_threads`, `warmup_messages`), `salesforce_*`, `crm_sync_*`, `apollo_enrichment_runs`, `lead_enrichment_runs` (P2), `slack_*` (P2), `oauth_authorization_codes`, `oauth_developer_blocks`, `app_directory_listings` (SKIP), `cli_auth_codes` (P2 with the CLI), `user_view_preferences` (SKIP), `organization_encrypted_keys` (SKIP: one instance key plus HKDF domains).

Not in the registry because they are not workspace-owned: `users`, `user_totp_settings`, passkey and identity tables, `plans`, fleet nodes and releases, admin permission tables, instance settings. Supabase Auth replaces the first group; the rest are SKIP.

#### Tables demail-next lacks for the full feature list, in build order

- P0: `api_keys`, `api_rate_windows`, `api_idempotency`, `webhook_endpoints`, `webhook_events`, `webhook_deliveries`.
- P1: `api_key_usage_hourly`, `audit_logs`, `contact_notes`, `tags` + `mailbox_tags` + `campaign_tags`, `reply_templates`, `compose_drafts`, `unibox_thread_labels`, `unibox_snoozes`, `warmup_routing_rules`, `placement_tests` + `placement_results` + `placement_monitors`, `campaign_lead_overrides`, `contact_import_jobs`, SMTP/IMAP credential columns or table, `campaign_activity`, a `viewer` role value.
- P2: CRM block (6), automations (2), `ai_skills`, assistant sessions, `notifications`, folders, attachments, client reports, store and social blocks, vendor and domain-grant tables, lead finder block (5), `contact_social_identities`, workspace export and import jobs, restricted-member access tables, custom roles.

New org-scoped tables must also go into a future export registry (the Go rule: "a migration that adds an organization-scoped table is not done until that table is in the registry"). Recommend creating that registry as `src/lib/portability/spec.ts` when the first of these tables is added, so it is never retrofitted.

## 6. Error codes to carry over

The shape is fixed (section 3.8). Codes are a public contract, so choose the subset now and add the rest only when the feature lands. Carry (stable names kept so existing Go docs, SDK code and agent skills still read right):

| Group | Codes |
|---|---|
| HTTP class defaults | `bad_request` 400, `unauthorized` 401, `insufficient_credits` 402 (AI balance), `forbidden` 403, `not_found` 404, `conflict` 409, `unprocessable` 422, `rate_limit_exceeded` 429, `internal_error` 500, `not_implemented` 501, `service_unavailable` 503 |
| Request hygiene | `invalid_cursor`, `invalid_limit`, `invalid_sort`, `invalid_query`, `invalid_body`, `duplicate_query_parameter`, `duplicate_header`, `invalid_name`, `invalid_email` |
| Idempotency | `idempotency_conflict` (reused key, different request), `idempotency_in_progress` (new), `idempotency_outcome_unknown`; `idempotency_key_required` only on routes that demand the header |
| Keys and access | `insufficient_api_key_permissions`, `api_key_permissions_exceed_caller`, `api_key_holder_left`, `no_organization`, `member_access_restricted`, `reauth_required`, `session_ended` |
| Mailboxes | `mailbox_exists`, `mailbox_allowance_reached`, `mailbox_is_seed`, `mailbox_provider_not_configured`, `mailbox_tls_failed`, `invalid_tls_pin`, `mailbox_validation_timeout` |
| Contacts and imports | `contact_email_taken`, `contact_limit_reached`, `too_many_contacts`, `import_running`, `duplicate_row`, `invalid_column` |
| Campaigns | `list_bounce_risk`, `leads_undeliverable`, `empty_step_body`, `lead_step_sent`, `already_sent`, `invalid_lead_status`, `lead_filter_requires_campaign` |
| Integrations | `crm_not_connected`, `crm_reauth_required`, `crm_provider_rejected`, `crm_sync_running`, `ai_not_configured`, `ai_unavailable`, `usage_cap_exceeded` |
| Workspace | `organization_not_found`, `invitation_invalid`, `invitation_used_or_expired`, `password_breached`, `registration_closed` |

Note: in the Go public middleware a reused key with a different request and a request still processing both answer the plain `conflict` code. The named `idempotency_conflict` and `idempotency_key_required` exist only in the Go reseller API (which requires the header on every write), so a client could not tell the two 409 cases apart. The new names fix that.

Semantics worth keeping: 402 only means a depleted AI balance in the Go stack (the code table says so); 409 `conflict` covers both "already exists" and "still processing"; a missing optional provider is 503 `service_unavailable` with a named code, not 500.

Skip: `agency_*` (40) until the agency API exists, then add the six that a client can act on (`agency_forbidden`, `agency_not_found`, `agency_client_not_found`, `agency_limit_reached`, `agency_pool_exceeds_plan`, `agency_client_taken`); all `pool_link_*`, `cloud_link_*`, `partner_*`, `cli_auth_*`, `slack_*`, `salesforce_*`, `client_link_*`, `connect_*`, `store_*`, `social_*`.

## 7. `internal/pkg`: package by package

60 packages. "Have" names the demail-next file that covers it. Packages marked "not read" were judged from the package comment, exported names and test names only. Pri uses the build order in section 10.

### 7.1 Security and crypto

| Package | Purpose and rules that matter | demail-next | Decision |
|---|---|---|---|
| `crypt` | random nonce, verification code, request id, SHA-256 hex; password rules: 8 to 128 characters plus a case-insensitive refusal of the NCSC breached list (about 46k entries embedded); UUID and hex colour checks | sign-up in `src/app/(auth)/actions.ts` only checks length 8 to 200 | ADAPT P1: add the breached-password check to sign-up and password change. Supabase Auth also has a leaked-password check, which I believe is a paid-plan setting (not verified; check before relying on it); a bundled list works on Free. Random helpers are `node:crypto`; UUID and colour checks are zod |
| `argon2` | Argon2id hash and verify, parameters m=64 MB, t=3, p=2, 16-byte salt, 32-byte key; `CheckParams` refuses weaker hashes | none | SKIP: Supabase Auth hashes passwords |
| `encrypt` | AES-GCM sealing of mailbox credentials, hex output; every bad input returns one `ErrDecrypt` with no detail; instance key plus read-only old keys for rotation (`CREDENTIALS_ENCRYPTION_READ_KEYS`); `Reseal` moves values to the primary key | `lib/crypto/secretbox.ts` (AES-256-GCM, `v1.` and domain `d1.` formats, previous key tried on open) | PORT done. Add: one error for every failure (check what `open` throws), a `reseal` job, and key-length errors that never quote key material (a Go test) |
| `stoken` | wraps an OAuth token source so a refresh is persisted through a callback; a bounded provider HTTP client (45 s) | `lib/mail/oauth.ts` | PORT done (check refresh persistence on every path) |
| `captcha` | Cloudflare Turnstile verify | `lib/forms/turnstile.ts` | PORT done; for sign-in use Supabase Auth's built-in captcha setting |
| `displayname` | the one rule set for a name someone chooses: refuses links, hostnames (after folding full-width and ideographic dots), emails, IPs, control, invisible and bidi characters, markup characters, stacked combining marks; length by kind (person, workspace, heading, message); `Clean`, `CleanOr`, `Displayable` for stored values at render, `FromEmail`, `DefaultWorkspace` | `lib/input.ts` (`cleanText`, `isSafeName`, `isSafeCompany`, `displayName`) and the SQL `is_display_name`, `guard_display_name` | IMPROVE P1: port the rejection reasons (`Empty, Link, Characters, NoLetter, TooLong`), the Kind lengths and the `FromEmail` fallback; today `isSafeName` returns only a boolean |
| `publicip` | `IPv4(raw)`: parse and refuse non-public prefixes | `assertPublicHost` in `lib/ai/provider.ts` | PORT P0 as part of `safe-fetch` |
| `safehttp` | SSRF-hardened client: resolve, refuse if any address is non-public (IPv4 and IPv6 prefix lists), dial the validated IP, re-validate redirects, cap them; a self-hosted instance may allow unsafe targets by env, a hosted one ignores it | partly in `assertPublicHost` | PORT P0 for webhook delivery and the HTTP action (3.9) |
| `secretset` | parse a set of secrets from one env value | none | ADAPT P2 |
| `signuprisk` | score a sign-up by disposable domain, normalized address and source IP; findings are substantive or circumstantial; score is capped; private addresses are not penalized | none | ADAPT P2 (Supabase Auth hook or Server Action) |
| `diagnosticauth` | verify a signed diagnostic message proof against a grant, bounded MIME size (1 MB) and signature count (4) | none | SKIP |
| `appattest`, `appleauth`, `applekey`, `idtoken` | iOS App Attest, Sign in with Apple, ID token verify | none | SKIP: Supabase Auth providers; no native app |
| `oauthrevoke` | return a mailbox's OAuth grant to the provider on removal | none | ADAPT P1: call Google and Microsoft revoke endpoints in the mailbox delete action |
| `whdomain` | allowed webhook domains per OAuth app | none | SKIP |
| `servetls`, `nodeagent`, `nodeauth`, `nodebackend`, `nodeevidence`, `idlepoll`, `climit` | fleet, TLS listener, Redis helper | none | SKIP: no fleet, no Redis |

### 7.2 Mail, DNS and deliverability

| Package | Purpose and rules that matter | demail-next | Decision |
|---|---|---|---|
| `mailhdr` | RFC 2047 encode subjects and display names; `AddressList` drops unparseable and header-injection entries; `ValidAddress` allows one address only; `ValidMessageID`; `CheckHeader`; `References` keeps order and rejects header text; reply subject prefixed once; ancestry chain trimmed in the middle for long threads | `lib/mail/mime.ts` (`parseAddress`, `buildMime`) | PORT P1: the injection cases are security tests. Verify `buildMime` against them first |
| `mailhtml` | render untrusted email bodies safely (10 files, 66 tests; not read in detail) | unibox shows text; no sanitizer in dependencies | ADAPT P2: when HTML bodies are shown, render in a sandboxed iframe with a strict CSP and a server-side sanitizer; do not add a library until then |
| `dsn` | parse bounce notices (RFC 3464): permanent vs transient, status codes, failed recipients, reason text bounded, blame (who caused it) | `lib/sync/classify.ts` only tags bounce, delay, auto-reply, reply by headers and subject | PORT P1: add recipient, status and blame so a bounce can suppress the right address |
| `arf` | parse abuse feedback reports (RFC 5965); never reads the sender as the complainer; bounded MIME traversal | complaints arrive from Resend webhook | ADAPT P2 (needed for mailbox-read complaints) |
| `dnsauth` | check SPF, DKIM, DMARC for a sending domain with authoritative lookups and evidence (35 tests; not read in detail) | `lib/deliverability/dns.ts` (`checkDomain`, `recordsToPublish`) | ADAPT P1: compare test cases below against `checkDomain` |
| `trackdns` | verify a custom tracking subdomain points at the platform (19 tests) | none | PORT P1 (custom tracking domain, feature list section 2) |
| `domainproof` | derive the DNS TXT value that proves domain ownership | `lib/deliverability/dns.ts` `checkPortalTxt` | PORT done |
| `mailhost` | find where a domain's mail is hosted and its IMAP/SMTP settings (autoconfig); classify a recipient's host | `lib/send/esp.ts`, `esp-lookup.ts` (recipient side only) | ADAPT P2 for the autoconfig half (with SMTP/IMAP) |
| `mailcause`, `mailauth`, `mailclient` | stable cause key for a failed mailbox connect; classify OAuth token-exchange failures; read the mail client behind an open | `tracking/classify.ts` has bot and proxy filtering | ADAPT P1 for `mailauth` and `mailclient` ideas; `mailcause` P2 |
| `emailverify` | pre-send verification: syntax, MX, disposable, role, typo, SMTP probe, providers (MillionVerifier, CleanMyList), scoring, fingerprint | `lib/verify/*` (syntax, MX, disposable, role, typo lists), `lib/enrichment/consensus.ts` | HAVE except the SMTP probe. SKIP the probe: outbound port 25 is blocked on Vercel; keep it as an adapter to a provider |
| `listquality` | assess a batch at import: scraped-list signals, role addresses not counted as bad, a sample too small to judge is ignored | `campaign_blocked_enrollments`, `verify/*` | PORT P1 (pure, 5 tests) |
| `spreadsheet`, `boundedcsv` | read CSV, TSV, XLSX into rows with a field limit | `lib/csv.ts` with papaparse (CSV only) | ADAPT P1: add size and field caps; XLSX only if asked (needs a dependency) |
| `tmplfuncs`, `tmplvars` | merge-field language: built-ins bounded (no unbounded loops, output cap, range steps cap), variables vocabulary, `{{if}}`, `default` | `lib/merge.ts` (`renderTemplate`, `requiredFields`) | IMPROVE P1: add bounds and the `if`/`default` forms the feature list names |
| `spamcheck`, `humanlint`, `warmlint` | content lint (spam words, tone) and warmup wording check (35 tests in `warmlint`) | `lib/warmup/library` | ADAPT P1 for the campaign content check; warmup wording only if AI warmup copy is added |
| `generation` | AI provider adapters (OpenAI, Anthropic), batch, search, tools, `ValidateWarmupWording` (16 files, 35 tests) | `lib/ai/*` | ADAPT P2 beyond what exists |
| `warmpersona` | stable per-mailbox personality from its id (bias per axis) | none | ADAPT P2 |
| `geo` | work out a contact's location from its record; timezone; country; GeoIP data (9 files) | `send/holidays.ts` `contactCountry` | ADAPT P2 |
| `casefold`, `textcontent`, `imagetype`, `attachmenttype` | case-insensitive search that can quote its match; classify UTF-8 text; image type from bytes; validate campaign files without rewriting them (21 tests) | none | ADAPT P2 (attachments, uploads); keep the NUL and invalid UTF-8 check from `errx` at the API boundary (P0, zod refinement) |
| `emsg` | binary email blob format for queues (`EMSG`, version 1) | none | SKIP |
| `webread` | fetch a public page through a reader service for the lead finder | none | ADAPT P2 (E4) |
| `mailvendor`, `outreachsource`, `cfsaas`, `graphkit`, `typesafe`, `businesscheckout`, `mcp` | mailbox vendor clients (11 files), other tools' export shapes, Cloudflare for SaaS, closed partner APIs, Stripe checkout terms, MCP client | none | `mailvendor` and `outreachsource` ADAPT P2 (E1 vendor import, importers); `cfsaas` SKIP (Vercel domains); `graphkit`, `typesafe`, `businesscheckout` SKIP (closed partner API of the Go stack, hosted billing); `mcp` client SKIP |

## 8. `internal/repository`, `internal/config`

### 8.1 Repository

234 Go files, about 93k lines, 157 repository interfaces, 197 `pg_*.go` implementations over pgx. Largest: `pg_contact` (4.9k lines: search, filters, bulk), `pg_email`, `pg_campaign_progress`, `pg_warmup`, `pg_campaign`, `pg_unibox`, `pg_crm`, `pg_organization`, `pg_task`, `pg_analytics`. Queries that matter and where they live in demail-next:

| Go query family | Pattern | demail-next |
|---|---|---|
| Claim due work (`pg_task`, `pg_warmup`, `pg_placement*`, `pg_webhook`, `pg_client_report`, `pg_contact_import`, `send_result_effects`) | `FOR UPDATE SKIP LOCKED` with a lease | `claim_send_batch`, `claim_due_mailbox_syncs`, `claim_due_warmup_jobs`, `claim_form_mail`, `claim_reply_classifications`. Same pattern; reuse for webhooks |
| Send admission (`send_admission.go`, `mailbox_send_claim.go`, `campaign_send_plan`) | per-mailbox and per-campaign daily and hourly caps checked in one statement | `count_sent_today`, `claim_send_batch`, ramp functions |
| Contact search with filters, caller sort, keyset | dynamic SQL with a sort cursor and nullable sorts | `contacts_search` (offset); IMPROVE to keyset (3.5) |
| Campaign progress and analytics (`pg_campaign_progress`, `pg_analytics`) | counts per step, variant, mailbox | `campaign_message_stats`, `campaign_engagement` |
| Branch conditions (`branch_conditions.go`) | evaluate opened, clicked, replied, field values for a lead | `decide_branch`, `contact_matches_condition` |
| Suppression and unsubscribe | match by address or domain | `suppress_matching_contacts`, `suppressed_recipients` |
| Org transfer (`pg_orgtransfer`) | table registry export and import in order | none (section 5 recommendation) |

Do not port the repository layer. Port the queries as SQL functions or `supabase-js` calls next to the lib that needs them. The tenant rule from the Go notes carries over unchanged: every read of workspace data is scoped by `organization_id` and the route's permission gate and the data scope must agree (both the organization, not the creating user). With RLS plus the creator-token design in 3.2 this is enforced by the database.

### 8.2 Config

67 distinct environment variables are read through `internal/config` (settings that live in the database are in a separate table in the configuration docs). Families: addresses and origins, trusted proxies, auth secrets (minimum length enforced at boot), captcha, mail transport, encryption keys with read-only old keys, storage, event bus, database, cache, workers, mailbox providers, integrations, AI and search, lead finder, billing, observability, forms, portal, tracking and realtime services. demail-next reads 20 through zod in `src/lib/env.ts` and fails at first use when a required one is missing. Port only the pattern, plus these additions the API needs (all optional, with defaults that keep an install working):

| Variable | Default | Use |
|---|---|---|
| `API_WORKSPACE_PER_MINUTE` | 600 | workspace ceiling (3.6) |
| `API_KEY_PREFIX` | `dm_live_` | brand of keys; not user-visible config in a hosted setup |
| `API_BODY_LIMIT_BYTES` | 10485760 | body cap (2.1) |
| `WEBHOOK_ALLOW_PRIVATE_TARGETS` | `false` | development only; ignored when `VERCEL_ENV=production` (the Go stack ignores its equivalent on the hosted service) |
| `CURSOR_SECRET` | derived from `UNSUBSCRIBE_SECRET` | cursor tag (3.5); no new secret needed |

A boot-time floor on secret length exists in Go (`AUTH_SECRET` at least 32 bytes, "never a warning"); `serverEnv()` already requires 32 for `UNSUBSCRIBE_SECRET` and 16 for `CRON_SECRET`. Raise `CRON_SECRET` to 32.

## 9. Go tests worth porting as test cases

How to run them in demail-next: the repository has no test runner (`package.json` has `typecheck`, `lint`, `i18n:check`, `enrichment:check`). The existing pattern is a script run with `node --no-warnings --experimental-strip-types scripts/check-*.mts`, loading files that have no imports (the comment at the top of `src/lib/input.ts` says so). Follow it with Node's built-in `node:test` and `node:assert`, no new dependency: `scripts/check-input.mts`, `check-api.mts`, `check-mail.mts`. The logic under test must live in import-free files (`src/lib/api/keys.ts`, `cursor.ts`, `idempotency-rules.ts`, `scopes.ts`). Database cases (idempotency states, rate windows, `api_key_authenticate`) run against PGlite on the real migrations, as the Go side and the earlier lines already do. IDs below are for the build tickets. "Source" names the Go test.

### 9.1 Passwords and hashing (`pkg/crypt`, `pkg/argon2`)

| ID | Name | Input | Expected |
|---|---|---|---|
| C1 | password too short | `Sh0rt!` | rejected as too short |
| C2 | exactly at the floor | `Xj7!qm2Z` (8 chars) | accepted |
| C3 | long passphrase | `correct horse battery staple` | accepted |
| C4 | breached | `password123` | rejected as breached |
| C5 | breached, recased | `PassWord123` | rejected as breached |
| C6 | breached, all caps | `QWERTY123` | rejected as breached |
| C7 | over the ceiling | 129 NUL bytes (129 characters) | rejected as too long (the Go test uses 129 zero bytes; also test 129 letters) |
| C8 | list is loaded | count the embedded list | at least 40,000 entries; `password123`, `qwerty123`, `letmein1` present |
| C9 | unique passphrase not refused | `Xj7!qm2Zp9wLv4-unique` | not breached |
| C10 | SHA-256 empty | `""` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| C11 | SHA-256 hello | `hello` | `2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824` |
| C12 | nonce is random | two calls | different values (Go `TestNonce`; port only if a nonce helper is kept) |

Argon2 cases (A1 to A9) apply only if a second password store is ever added; Supabase Auth owns hashing, so they are listed for completeness: reject a hash with m=4096, t=1, p=1, a 16-byte key, an 8-byte salt, `$argon2i`, and a non-PHC string; accept m=131072, t=4, p=4; hash then verify for `""`, `password123` and `🚀🔥unicodeTest123`, wrong password fails without error; `DecodeHash` errors for empty, wrong variant, version 16, non-numeric params, bad base64 salt or key.

### 9.2 Display names (`pkg/displayname`)

Check(input, kind) returns the cleaned text and a rejection. Kinds: person, workspace, heading, message.

| ID | Input | Kind | Expected |
|---|---|---|---|
| D1 | `Ada` | person | OK |
| D2 | `  Mary   Ann ` | person | OK (spaces collapsed) |
| D3 | `O'Brien-Smith`, `J.R.R. Tolkien`, `St. John`, `Zoë`, `李小龙` | person | OK each |
| D4 | `Acme 2.0`, `3M` | workspace | OK each |
| D5 | `""`, `"   "` | person | Empty |
| D6 | `https://www.google.com`, `www.example`, `google.com` | person | Link |
| D7 | `Visit evil.co now` | workspace | Link |
| D8 | full-width `ｇｏｏｇｌｅ．ｃｏｍ` | person | Link |
| D9 | `google。com` (ideographic dot) | person | Link |
| D10 | `a@b`, `javascript:alert(1)`, `mailto:x`, `//evil` | person | Link each |
| D11 | `Big Data: EU` | workspace | OK |
| D12 | `10.0.0.1` | workspace | Link |
| D13 | `xn--80ak6aa92e.xn--p1ai` | workspace | Link |
| D14 | `Ada` + U+202E + `evil`; `Ada` + U+200B; `Ada\nLovelace`; `<b>Ada</b>` | person | Characters each |
| D15 | `Z` + five U+0301 | person | Characters (stacked marks) |
| D16 | `1234` | person | NoLetter |
| D17 | `!!!` | workspace | NoLetter |
| D18 | 51 letters `a` | person | TooLong |
| D19 | `Welcome back` | heading | OK |
| D20 | `Sign in to see how your campaigns are doing. Questions? Ask your account manager.` | message | OK |
| D21 | `a` x heading max; `a` x (heading max + 1) | heading | OK; TooLong |
| D22 | `é` x message max; `a` x (message max + 1) | message | OK; TooLong |
| D23 | `Sign in at portal.agency.com`, `Write to help@agency.com` | message | Link each |
| D24 | `Welcome <b>back</b>`, `Welcome` + U+202E + `back` | heading | Characters each |
| D25 | `Line one\nline two` | message | Characters |
| D26 | `2026` | heading | OK (a heading needs no letter) |
| D27 | `...` | message | NoLetter |
| D28 | CleanOr `Acme Staging` / `demail.acme.com` / `visit https://evil.example` / `""` / 70 x `é` (workspace, fallback `fallback`) | workspace | same string / fallback / fallback / fallback / cut to the workspace max |
| D29 | FromEmail `john.smith@example.com`, `ada+tag@example.com`, `google.com@example.com`, `www.evil.com@x.io`, `12345@example.com`, `no-at-sign` | | `john smith`, `ada`, `google com`, `www evil com`, `""`, `""` |
| D30 | Displayable `https://evil.example`; a 70-character legacy workspace name | | `""`; kept unchanged (stored values are not length-refused, only unsafe ones) |
| D31 | DefaultWorkspace `""`, `"  "`, `Ada`, `evil.com` | | `My Organization`, `My Organization`, `Ada's Organization`, `My Organization` (rename to the Demail workspace default) |

Note on D28: the Go test uses a hostname beginning with the old product name; use any hostname such as `demail.acme.com`. Bound for the workspace kind is 64 characters (the Displayable test names "sixty four").

### 9.3 Pagination cursors (`internal/utils/paging`)

Port the properties, not the formats (3.5 uses one format).

| ID | Name | Input | Expected |
|---|---|---|---|
| P1 | round trip with time zone | encode (time with +02:00 offset, source 7, id) then decode | same instant, source 7, same id |
| P2 | zero id means no next page | encode with nil id | `null` |
| P3 | empty token is page one | decode `""` | no cursor, no error |
| P4 | bare timestamp refused | `2026-06-09T11:42:00Z` | 400 invalid cursor |
| P5 | wrong version refused | a token from another cursor kind | 400 |
| P6 | not base64 | `m1_!!!` | 400 |
| P7 | trailing garbage | valid token + `x` | 400 |
| P8 | sort cursor round trip | sort `created_at:desc`, value `2026-06-09 11:42:00.123456`, id | all three back |
| P9 | null boundary survives | sort `first_name:asc`, value null | decodes with value null, not `""` |
| P10 | empty string is not null | value `""` | decodes with value `""` |
| P11 | separators in the value | value `a\|b\|c` | value unchanged |
| P12 | sort cursor refusals | `s1_`, a bare uuid, an id-only cursor, `s1_!!!`, no sort key, unknown null flag `2`, id `nope` | each 400 |
| P13 | replay under another sort (new, from the 3.5 design) | cursor made for `created_at:desc` used with `name:asc` | 400 invalid_cursor |
| P14 | forged cursor (new) | valid payload with a bad HMAC tag | 400 invalid_cursor |
| P15 | limit bounds (from `invalid_limit`) | `limit=0`, `101`, `abc` | 400 `invalid_limit` each; default 50 when absent |

### 9.4 Errors and request binding (`internal/errx`)

| ID | Name | Input | Expected |
|---|---|---|---|
| E1 | stable code and request id | 400 with message `invalid cursor`, request id `req_test_123` | status 400, `error: "Bad Request"`, `code: "bad_request"`, `request_id: "req_test_123"`, message kept |
| E2 | unknown status is an error | an error with a status not in the table | 500 with `internal_error`, never 200 |
| E3 | internal message hidden | 500 with message `pq: relation x does not exist` | body message is the fixed sentence; the real text is logged with the request id |
| E4 | public internal message shown | a public 5xx with an operator-actionable message | message shown |
| E5 | hang-up | internal error after the client aborted | 499 |
| E6 | body empty | empty body | message says the body is empty |
| E7 | truncated JSON | `{"to": ["a"` | message says it ends before the value is complete |
| E8 | syntax error | `{"to": [}` | "not valid JSON" and `at byte 9` |
| E9 | required fields on an empty object | `{}` for to, subject, inner.name | `"to" is required`, `"subject" is required`, `"inner.name" is required` |
| E10 | oneof | `send_mode: "later"` | `"send_mode" must be one of: instant, smart` |
| E11 | max | `limit: 11` with max 10 | `"limit" must be at most 10` |
| E12 | wrong JSON type | `{"to":"a@b.co"}` | `Field "to" must be a JSON array, not a JSON string` |
| E13 | nested wrong type | `inner.name: 5` | `Field "inner.name" must be a JSON string, not a JSON number` |
| E14 | top-level shape | object where an array is expected, and the reverse | `must be a JSON array, not a JSON object` and the reverse |
| E15 | slice element validation | `[{"email":"a@b.co"},{}]` | `"email" is required` |
| E16 | bad UUID | `campaign: "nope"` | message says it should be a UUID |
| E17 | bad time | `due: "tomorrow"` | not RFC 3339, quotes `"tomorrow"` |
| E18 | NUL in text | subject with `\u0000` | `Field "subject" contains a NUL character` |
| E19 | NUL in map key | metadata key with `\u0000` | `Field "metadata.key" contains a NUL character` |
| E20 | UUID of wrong JSON type | `campaign: 5` | `Field "campaign" must be a JSON string, not a JSON number` |
| E21 | query NUL | `?q=%00` | 400, `Query parameter "q[0]" contains a NUL character, which is not supported.` |
| E22 | query invalid UTF-8 | `?q=%ff` | 400 |
| E23 | list cap | 10 invalid fields | first five named, then `and 5 more` |
| E24 | 429 bodies share one shape | rate limited by key and by user | both bodies carry `code`, `request_id`, `retry_after` (fixes the Go inconsistency) |

### 9.5 API keys and scopes (`internal/app/apikey`, `internal/models`)

| ID | Name | Input | Expected |
|---|---|---|---|
| K1 | key format | generate | prefix, 43 base64url characters after it, display prefix and last-4, hash is 64 hex characters equal to SHA-256 of the key |
| K2 | uniqueness | 100 keys | no duplicates |
| K3 | allowed IPs accepted | empty; `10.0.0.1`; `2001:db8::1`; `192.168.0.0/16`; `2001:db8::/32`; `1.2.3.4` + `10.0.0.0/8`; `  10.0.0.1  `; `10.0.0.1` + `""` | stored in canonical form; blanks dropped; whitespace trimmed |
| K4 | allowed IPs refused | `not-an-ip`; `10.0.0.0/99` | rejected |
| K5 | allowed IPs cap | 65 entries | rejected (limit 64) |
| K6 | IP check | no list + any IP; `10.0.0.1` vs `10.0.0.1`/`.2`; `10.0.0.0/8` vs `10.5.5.5`/`11.5.5.5`; `2001:db8::/32` vs `2001:db8::1`/`2002:db8::1`; mixed list hit on 2nd; client `not-an-ip` or `""` with a list | allow, allow/deny, allow/deny, allow/deny, allow, deny |
| K7 | scope check | key with read campaigns + read contacts | read campaigns allowed, write campaigns denied |
| K8 | mask covers the list | union of all listed scopes | equals the master list; read-only and full presets are subsets; full includes read-only |
| K9 | within creator | caller key {read contacts, api keys, IPs `10.0.0.0/8` + `192.0.2.7`, mailbox A}: narrower key | accepted |
| K10 | within creator, refusals | extra scope; no mailbox list; another mailbox; no IP list; `0.0.0.0/0`; `192.0.2.8`; missing caller | each refused with `api_key_permissions_exceed_caller` |
| K11 | unrestricted caller | key without IP or mailbox limits mints a key with its own scopes | accepted |
| K12 | every scope has a role | each listed scope | has a member-role mapping (test `TestEveryAPIPermissionNamesTheRoleItNeeds`) |
| K13 | delegation by role | viewer-like role; manager-like role; owner; no permissions; nil member | viewer: read scopes only, no write, no send, no api keys, no webhooks, no unibox read, no research; manager: send and contact write but not api keys, webhooks, warmup routing; owner: all; none: only realtime subscribe in the Go stack (nothing in demail-next, which drops that scope); nil: 0 |
| K14 | apps never get key management | grantable scopes for an app | exclude `api_keys:manage` and `mailboxes:connect` |
| K15 | holder left | key whose creator is no longer a member | 401 `api_key_holder_left` |
| K16 | key expired or revoked | `expires_at` in the past; `revoked_at` set | 401, not authenticated |
| K17 | agency key reaches only current clients | agency key, a detached client | refused (when agency keys exist) |

### 9.6 Idempotency (`middleware/idempotency_test.go`, `app/idempotency`)

| ID | Name | Input | Expected |
|---|---|---|---|
| I1 | stores response | POST `/contacts` with key `idem_123`, handler answers 201 | 201 returned; record completed with the body |
| I2 | replay | same key after completion | stored 201 and body returned, `X-Idempotent-Replayed: true`, handler not run |
| I3 | identity | same key: member vs key A vs key B vs OAuth grant A vs B, PATCH `/contacts/aaa` and `/contacts/bbb` | six different identity hashes; the same request again hashes the same; stored path is the concrete `/contacts/aaa` |
| I4 | hash version | hash of the older scheme for POST `/contacts` | never equals the new hash |
| I5 | hang-up | client cancels after the side effect, handler answers 201 | completion written (status 201) on a detached context |
| I6 | hang-up on 500 | client cancels, handler answers internal error | state `uncertain` |
| I7 | outcome table | 201, 204, 400, 409 | complete |
| I8 | outcome table | 401, 403, 429 | key released |
| I9 | outcome table | 500, 502, 503, 499 | uncertain |
| I10 | panic | handler panics | state uncertain; the panic still reaches the recovery layer |
| I11 | processing | second request while first runs | 409 and the handler is not run (Go code `conflict`; use `idempotency_in_progress`) |
| I12 | conflict | same key, different body | 409 (Go code `conflict`; use `idempotency_conflict`, the name the Go partner API already uses) |
| I13 | uncertain | retry of an uncertain request | 409 `idempotency_outcome_unknown` |
| I14 | key rules | empty after trim: not applied; 256 characters; a space or non-ASCII character | 400 for the last two; GET ignored |
| I15 | scope | no workspace in the request | 400 |
| I16 | duplicate header | two `Idempotency-Key` lines | 400 `duplicate_header` |
| I17 | agency scope (when agency keys exist) | agency route without a workspace | scoped to the agency; non-staff gets 404 `agency_not_found` before anything is claimed |
| I18 | abandoned processing | a processing record older than 10 minutes | read as uncertain |
| I19 | expiry | record older than 24 hours | key reusable |

### 9.7 Request hygiene (`middleware/*_test.go`)

| ID | Name | Input | Expected |
|---|---|---|---|
| H1 | repeated query parameter | `?cursor=a&cursor=b`, `?limit=5&q=x&limit=6`, `?status=open&limit=1&limit=2`, `?campaign_ids=a&from=1&from=2` | 400 `duplicate_query_parameter` with `request_id`; handler not called |
| H2 | list parameters | `?status=open&status=snoozed`; `?campaign_ids=a&campaign_ids=b&folder_ids=c&folder_ids=d` | 200 |
| H3 | repeated credential headers | two lines of `Authorization`, `Idempotency-Key`, `Origin` | 400 `duplicate_header` |
| H4 | forwarding headers | trusted proxy `192.0.2.0/24`, two `X-Forwarded-For` lines `203.0.113.66` then `198.51.100.7`, two `X-Forwarded-Proto` `http`, `https` | client IP `198.51.100.7`, proto `https` |
| H5 | untrusted proxy (new) | same headers from an address outside the list | forwarded values ignored |
| H6 | request id kept | `X-Request-Id: client-trace_123` | echoed in header and context |
| H7 | request id replaced | `bad/request/id`; 129 characters; empty | replaced by a UUID |
| H8 | uuid params | path ids `bounces`, `templates`, `import`, `None`, `cro-c6` on `/mailboxes`, `/campaigns`, `/contacts` | 400 `bad_request` before the handler |
| H9 | uuid forms | lowercase, upper case, hyphen-less | handler runs with the normalized lowercase hyphenated id |
| H10 | static sibling | `/contacts/verification` under a group with `:id` | handler runs (200) |
| H11 | query text | NUL and invalid UTF-8 in any query value | 400; valid Unicode and encoded punctuation unchanged |
| H12 | security headers | any API response | `nosniff`, frame deny, strict referrer policy, no-store, default-deny CSP; HSTS only when HTTPS or `X-Forwarded-Proto: https` |
| H13 | handler overrides | a handler sets its own CSP or cache header | the handler's value wins |
| H14 | errors not cached | an error response | `Cache-Control: no-store` |

### 9.8 Mail headers and notices (`pkg/mailhdr`, `pkg/dsn`, `pkg/arf`, `pkg/listquality`)

| ID | Name | Input | Expected |
|---|---|---|---|
| M1 | subject encoding | `Quick question about pricing`; `Café ☕ update` | ASCII unchanged; non-ASCII becomes an RFC 2047 encoded word starting `=?` |
| M2 | address list | `ana@example.com`, `Ana Rodríguez <ana2@example.com>`, `"  "` | `ana@example.com, =?utf-8?q?Ana_Rodr=C3=ADguez?= <ana2@example.com>` |
| M3 | injection dropped | `not an address`, `a@b.com\r\nBcc: c@d.com`, `a@b.com, c@d.com`, `ok@b.com` | only `ok@b.com` |
| M4 | legacy parentheses | `Ana (a@b.com)` | `a@b.com` |
| M5 | valid address | `a@b.com`, ` Ana <a@b.com> `, `"Doe, John" <j@d.com>`, `Ana Rodríguez <a@b.com>` | valid |
| M6 | invalid address | `""`, `nope`, `a@b.com, c@d.com`, `Ana <a@b.com>, Bob <b@c.com>`, `a@b.com\r\nBcc: c@d.com`, `Ana\n<a@b.com>`, `a@b.com\x00` | invalid |
| M7 | message id valid | `<abc@example.com>`, `abc@example.com`, `<CAF+x=y_z@mail.gmail.com>` | valid |
| M8 | message id invalid | `""`, `<>`, `<a@b>\r\nBcc: x@y.com`, `<a b@c>`, `<a@b><c@d>`, `a\tb` | invalid |
| M9 | reply subject | `Re: x`, `x` | prefixed once |
| M10 | references | ancestry in order; header text in an id; a very long chain | order kept oldest first; header text rejected; middle trimmed, ends kept |
| M11 | received evidence | headers with a forged authentication-results line | never trusted as evidence |
| M12 | bounce permanent vs transient | a permanent-failure notice; a transient-failure notice | permanent; not permanent |
| M13 | ordinary body | a normal reply | not a notice |
| M14 | statusless notice | a notice naming failed recipients without a status | recipients read; retries and ordinary mail untouched |
| M15 | blame | the case table in `TestBlame` (many rows) and `TestAddressIsFine` | a stable cause per case; the address is not blamed when the fault is the sender or the receiving server |
| M16 | abuse report | a feedback report with type abuse; a non-abuse type; an unrelated body | parsed; ignored; inert; the sender is never read as the complainer |
| M17 | bounded MIME | deeply nested report | traversal stops at the bound |
| M18 | list quality | ordinary list; scraped list; role addresses; too small a sample; empty or blank | quiet; flagged; role addresses not counted bad; no judgement; no crash |

M9 to M18 inputs are described from the test names and a few bodies only; the fixtures are in the Go tests (`dsn_test.go`, `cause_test.go`, `arf_test.go`, `listquality_test.go`). Copy their literals when porting.

### 9.9 Sealing secrets (`pkg/encrypt`)

| ID | Name | Input | Expected |
|---|---|---|---|
| S1 | one error for every bad input | not hex, odd length, empty, too short, no tag, flipped last character, plaintext, the wrong key | every case fails with the same error text and returns no plaintext |
| S2 | rotation mixed writes | old key as primary; then new key as primary with the old key read-only | both releases read both generations; new writes open only with the new key; a constructor given only the new key cannot read old values; the old key alone cannot read new values |
| S3 | read-key config | invalid read key | error text never quotes key material |
| S4 | reseal | a value sealed with a read-only key | resealed under the primary; unchanged values report no change |
| S5 | domain separation | a value sealed for `ai-key` opened as `crm-token` | fails (AAD and derived key differ) |
| S6 | previous key | demail-next `open` with the old key in `MAILBOX_ENCRYPTION_KEY_PREVIOUS` | succeeds; value sealed after rotation fails with only the old key |

### 9.10 Webhook signing and delivery (derived from the docs, no Go test read)

| ID | Name | Input | Expected |
|---|---|---|---|
| W1 | sign | secret `whsec_x`, body, t | header `t=<t>,v1=<hex HMAC-SHA256 of "t.body">` |
| W2 | verify | valid header, now within 300 s | accepted |
| W3 | stale | t more than 300 s off | rejected |
| W4 | tamper | one body byte changed | rejected |
| W5 | scheme | header with `v2=...` only | rejected; unknown schemes ignored when `v1` is also present |
| W6 | constant time | compare function | uses a timing-safe comparison |
| W7 | backoff | failures 1 to 8 | waits after failures 1 to 7: 30 s, 1 m, 2 m, 4 m, 8 m, 16 m, 32 m; with a higher max-attempts setting the wait is capped at 1 h; failure 8 gives `abandoned` |
| W8 | statuses | 200, 204, 301, 400, 500, timeout | delivered; delivered; failed (no redirect followed); failed; failed; failed |
| W9 | URL rules | `http://x`, `https://127.0.0.1`, `https://10.0.0.5`, a host resolving to `169.254.169.254`, a non-standard port | all refused |
| W10 | firehose | endpoint with empty filter, event `campaign.email_sent` | not delivered; delivered when listed explicitly |
| W11 | event id stable | retry and redeliver | same `id` and `X-Demail-Event-Id` |
| W12 | verification | challenge answered 2xx; echo required for app endpoints | endpoint verified; unverified endpoints get no other event |
| W13 | rotation | rotate secret with a delivery in flight | in-flight uses its original secret until it settles; new events use the new one |

Total listed: 169 cases (some rows bundle several inputs of one Go test). The Go stack also tests webhook private-key handling (`private_keys_test.go`), record sinks and context (`context_test.go`); not read.

## 10. Priority build list

Each item names its section and the tests that gate it. Items inside a tier are in build order. Every migration is additive, as the roadmap's rollout rule requires (the previous release must keep working after the new migration).

### P0: the API foundation and the first resources

1. Request core `src/lib/api/route.ts`, `errors.ts`, `cursor.ts` (sections 3.1, 3.5, 3.8). Tests E1 to E23, P1 to P15, H1 to H14.
2. Input boundary: NUL and invalid UTF-8 refusal in zod, UUID path params, display-name rejection reasons (`displayname` port, `Kind` lengths). Tests D1 to D31, E18 to E22, H8 to H11.
3. `api_keys` table, `api_key_authenticate` RPC, the acting-identity decision (3.2), the key create and revoke Server Actions and a Settings page for keys. Tests K1 to K17.
4. `api_rate_windows` and `api_rate_hit` (3.6). `api_idempotency` and its state machine (3.7). Tests I1 to I19.
5. `safe-fetch` (SSRF guard: `publicip`, `safehttp`), extracted from `assertPublicHost`. Tests W9.
6. Webhooks: `webhook_endpoints`, `webhook_events`, `webhook_deliveries`, `emit_event`, `/api/cron/webhooks`, signing (3.9). Start with 12 events. Tests W1 to W13.
7. First resources, each a route handler over the existing lib function: `/mailboxes`, `/contacts` (incl. batch up to 100 with per-row results), `/campaigns` (create, update, start, pause, resume), `/suppressions`, `/unibox/threads` (read, reply), `/organization/current`, `/api-keys`, `/webhooks`, `GET /api/health`.
8. Rate-limit and error docs page for `/api/v1`, written from this file's sections 2 and 3 (the Go docs pages are the model: overview, authentication, permissions, error codes).

### P1: make it complete and safe

1. OpenAPI generation and the CI route-registry check (3.10). `api_key_usage_hourly` and the key usage panel. `audit_logs` (who did what through UI or key).
2. Password rules: NCSC breached-list check on sign-up and change (C1 to C9). Mailbox deletion revokes the provider grant (`oauthrevoke`).
3. Mail correctness: header-injection tests against `buildMime` (M1 to M11), bounce detail parsing and blame (`dsn`, M12 to M17) so a bounce suppresses the right address, send-failure classification and pause backoff (section 4), trackdns for custom tracking domains, list-quality check at launch (M18).
4. More resources: `/segments`, `/templates` (needs `reply_templates`), `/forms`, `/analytics`, `/placement` (needs the placement tables), `/warmup/routing` (needs `warmup_routing_rules`), `/website-tracking`, `/deliverability`, `/ai` writing routes, `/agency` read routes.
5. Tables for the feature list: mailbox tags, contact notes, unibox labels and snoozes, composer drafts, per-lead step override, import jobs, a `viewer` role value.
6. Keyset `contacts_search` and the unified cursor on every list.
7. Decide SMTP/IMAP mailboxes (see risk 5); if yes, add the credential table and `mailhost` autoconfig.
8. `scripts/check-*.mts` runners and the case lists in section 9 as the first tests in the repository.

### P2: reach and the long tail

1. MCP route `POST /api/mcp` (API-key bearer; tools mapped to the REST routes with the read/write/send risk classes the Go registry uses). `demail` CLI device sign-in that mints an API key. Zapier and Make apps. Agent skills rewritten for Demail.
2. OAuth 2.1 server for third-party apps (only if outside developers ask), with app registry and per-app webhook domain allow-list.
3. CRM block (pipelines, deals, tasks, meetings), automations and runs, lead finder and lead sync, Salesforce, Pipedrive, Apollo and Clay adapters, Slack app, inbound webhooks by secret path.
4. Social channels, domain and mailbox store, vendor import, whole-domain connect (E1, E3 adapters).
5. Agency API keys (`agency:*` scopes), client reports, workspace export and import with a table registry, restricted members and custom roles, notifications, advisor, assistant sessions and skills, importers from other tools.
6. HTML email rendering sandbox (`mailhtml`), attachments (`attachmenttype`, `imagetype`), signup risk scoring, geo.

## 11. Risks and open points

1. **Service role bypasses RLS.** If key requests use the service client with hand-written `organization_id` filters, one missed filter leaks another workspace's data. The creator-token design in 3.2 avoids this but depends on how the project signs its JWTs (not verified). Decide before item P0.3.
2. **500 MB free database.** Idempotent response bodies, rate-window rows, webhook events and deliveries all grow with API traffic. Mitigations in the design: hourly usage counters instead of request logs, 24 hour idempotency purge with a body cap, 14 day webhook retention, rate rows purged hourly. Add all four purges to the existing daily and minute cron jobs.
3. **Rate limiting on Postgres costs one write per request** and a fixed window allows up to twice the limit across a window edge. Acceptable for the free tier; revisit with Upstash only if traffic needs it. Fail open on database errors, as the Go stack does for Redis.
4. **Cron cadence.** Webhook delivery rides the `pg_cron` plus `pg_net` call every minute (Vercel Hobby cron is daily at best). Delivery latency is up to a minute plus retries; the docs must say so.
5. **SMTP and IMAP from serverless.** The feature list marks any SMTP/IMAP provider as inherited, but demail-next supports Resend, Google and Microsoft only. A function cannot hold an IMAP connection open, and outbound port 25 is blocked on common serverless hosts (not checked for Vercel specifically), so it would be polling plus submission ports 465 or 587 and a library that works in the Node runtime. This is the largest piece the Go stack has that is not mapped to a clear design here.
6. **Node `fetch` cannot pin the dialed IP**, so the DNS-rebinding defence of `safehttp` needs `undici` with a custom lookup or a pre-resolve and connect-by-IP with SNI. Not verified on Vercel's runtime.
7. **Contract break from the Go stack.** Keys, signature headers, `whsec_` secrets and event names get new Demail names, so Go-stack SDKs, the Zapier and Make apps and the agent skills do not work against the new API as they are. This is intended (the rebrand rules) but must be in the release notes. Keep event names and error codes unchanged where the product has the same concept, so only the prefixes change.
8. **Error code scope creep.** The Go stack has 359 codes because it has 900 routes. Add a code with its route, never in bulk.
9. **Restricted members.** The Go default-deny route list is a strong idea but a list of routes in code goes stale. In demail-next the equivalent should be RLS policies on mailboxes and campaigns keyed to access tables, so a new route cannot forget the check. That work sits in P2 with the access tables.
10. **Unread material that could change a decision:** handler bodies of the 422 undocumented routes, `dnsauth` and `mailhtml` internals, the webhook service tests, how per-user category limits interact with per-key limits, the auto-disable window for failing webhook endpoints, and Smartlead's and Instantly's pagination and webhook formats.

### Questions for the team lead

- Add a `viewer` value to `member_role` now (additive) so key delegation (3.4) has a read-only role to map to?
- Creator-token versus service-role-with-filters for key requests (risk 1)?
- Keep the resource name `/mailboxes` (this map) or follow the Go `/emails` and the existing OpenAPI tag names?
- Is SMTP/IMAP in scope for P1 (risk 5)?
