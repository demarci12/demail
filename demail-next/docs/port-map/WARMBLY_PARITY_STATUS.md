# Warmbly review implementation audit

[Review requirements and acceptance criteria](WARMBLY_SOURCE_REVIEW.md) govern each ID. This is a repository audit of Demail at `b77e9f004`.

**Partial** means the repository contains part of the requested behavior. **Gap** means the requested capability was not found in the audited Demail routes, services, and migrations. **Decision** means an explicit product decision is required by the review item. **Verified** requires evidence for the entire acceptance row, including integrated behavior where applicable. Existing tests cited below are component evidence.

| ID | Status | Demail evidence and remaining work |
|---|---|---|
| WB-001 | Gap | Campaign reporting SQL supports internal analytics. Add workspace-owned report configuration, scoped grants, preview, and revocable sharing. |
| WB-002 | Partial | Branding settings and `src/lib/branding.ts` carry the existing portal identity. Add theme, font, corners and support email with validated defaults and contrast checks. |
| WB-003 | Gap | Public connect and form routes exist. Add the public report route after WB-001, with date windows, tables, printing, and revocation states. |
| WB-004 | Gap | Scheduled jobs and Resend infrastructure exist. Add report schedules, catch-up handling and durable per-recipient delivery after WB-001. |
| WB-005 | Partial | Campaign analytics SQL in migrations 001600 and 001700 provides per-campaign reporting. Add persisted send-time tracking eligibility and shared, correctly scoped dashboard and report analytics. |
| WB-006 | Partial | `/connect/[token]` offers Google and Microsoft. The signed-in SMTP path and `smtp-imap.test.ts` provide connection building blocks. Add public SMTP/IMAP selection, limits and successful-use accounting. |
| WB-007 | Partial | The public connect route redirects for OAuth. Add iframe resize, popup completion, bounded polling and the redirect fallback. |
| WB-008 | Gap | Public connect currently exposes ordinary OAuth. Add vendor authorization, selection tickets, import progress and retry accounting. |
| WB-009 | Partial | Public connect validates token shape and calls `connect_link_lookup`. Define separate request budgets, request/body normalization and the report revocation/cache contract. |
| WB-010 | Partial | Mailbox management creates connect links and public OAuth presents them. Add private connection history, consent-aware defaults and current creator authorization at every claim. |
| WB-011 | Gap | Ordinary connect links exist. Add partner identity, bounded single-mailbox links, expected address and outcome reporting after WB-015. |
| WB-012 | Partial | The sealed public OAuth cookie binds provider, link and workspace. Add expected address, workspace OAuth application binding and a single-mailbox claim before storing credentials. |
| WB-013 | Partial | The mailbox UI has individual SMTP and OAuth connection routes. Add workspace-scoped batches and per-mailbox create or renewal outcomes. |
| WB-014 | Gap | Workspace webhooks have transport tests. Add a partner/mode-scoped feed, durable event identities and overlapping signatures. |
| WB-015 | Gap | Workspace API keys are implemented; `tests/db/api.test.ts` covers workspace rules. Add partner service identities and distinct live/test credentials. |
| WB-016 | Gap | Sending has workspace and mailbox controls. Add reseller standing shared by onboarding and workers, plus durable reconciliation events. |
| WB-017 | Gap | Agency branding and portal settings exist. Add reseller-group ownership, verified domain assignment and group-level rules. |
| WB-018 | Gap | Agency pools exist. Add partner mailbox-day accounting, finalized statements and reference-scoped credits after WB-015. |
| WB-019 | Gap | Signup and agency workspace creation exist. Add transactional reseller provisioning and durable lifecycle notifications. |
| WB-020 | Decision | Invitation and sign-in paths exist. Decide partner login scope before adding external identity mapping, memberships and workspace-bound sessions. |
| WB-021 | Decision | Signup exists. Decide partner-program scope, then verify first-referral capture, checkout correlation and retry of lead reporting. |
| WB-022 | Partial | Public landing and signup routes exist. Add allowlisted acquisition context, carry it through signup, and write the acquisition event once per workspace. |
| WB-023 | Decision | Opt-in public marketing telemetry was not established in this audit. Decide measurement scope and verify SDK omission plus privacy settings when applicable. |
| WB-024 | Decision | No public blog feed route was found. Decide whether to publish a Demail feed and validate metadata and canonical URLs if adopted. |
| WB-025 | Partial | `src/app/page.tsx` contains the public landing page and signup links. Audit and standardize image sizing, loading priority and reusable signup calls to action. |
| WB-026 | Partial | The public landing page provides navigation links. Verify and complete equivalent touch, pointer and keyboard behavior across public pages. |
| WB-027 | Partial | Repository README and the public landing page describe Demail. Audit claims against actual hosted and self-hosted features and entitlements. |
| WB-028 | Decision | A comparable Demail interactive demo surface was not found. Decide which demonstrations to expose, then verify responsive static and motion states. |
| WB-029 | Partial | Demail restores the saved source and category as in Warmbly's `web/src/app/app/leads/page.tsx` and checks circle containment as in `internal/app/leadfinder/geo.go`. The lead table labels inconclusive and unchecked addresses separately, following the explicit verification labels in `web/src/components/app/contacts/VerificationSettings.tsx`. Provider failures identify the selected source. Google Places requires explicit cost consent. Live provider coverage and display of results and errors remain to be verified. |
| WB-030 | Partial | CRM settings, automations and webhooks expose integrations. Add one maintained capabilities catalog with explicit action, trigger and webhook distinctions. |
| WB-031 | Gap | Internal campaign analytics exist. Add preview, image copy and download of the selected analytics. |
| WB-032 | Partial | Campaign analytics and per-campaign views exist. Verify or add an accessible daily chart with keyboard, touch and equivalent data access. |
| WB-033 | Partial | Campaign and contact lists expose workspace views and filters. Add explicit partial-state behavior for campaign/folder selection and search. |
| WB-034 | Gap | Unibox compose and internal campaign analytics exist. Add direct-mail volume and engagement with independent denominators. |
| WB-035 | Partial | Contact detail carries timeline event labels; click-burst tests verify machine classification. Align qualified origin labels across timeline and analytics. |
| WB-036 | Partial | Contact details load a bounded recent timeline. Add searching and paging across selected history and explicit partial-result feedback. |
| WB-037 | Partial | MCP lists campaign enrollments with stored status and send timing. Surface scheduler-backed progress and next actions on contact detail. |
| WB-038 | Partial | Email verification migrations and `verify-syntax.test.ts` cover verification foundations. Audit stale-result rejection for address changes and preserve first-touch acquisition. |
| WB-039 | Partial | Contacts list and bulk actions exist. Verify a shared selection predicate for preview and execution, including counts and filtered selection. |
| WB-040 | Partial | CSV mappings have `csv-mapping.test.ts`; the import action validates parsed rows. Bind the confirmed mapping to the file actually committed. |
| WB-041 | Partial | Contact import writes batches and has a subsequent verification pass. Add durable job identity, checkpoints and restart-safe progress. |
| WB-042 | Partial | `/app/contacts/export` exposes CSV export. Verify bounded memory, explicit partial downloads and consistent cancellation and unknown-count behavior. |
| WB-043 | Partial | Migrations 004400 and 004800 implement contact webhook/automation events. Verify normal and bulk paths and scheduler follow-up, including repeat imports. |
| WB-044 | Partial | Unibox and contact details use linked threads; sync handles incoming classification. Verify identity resolution across address and thread evidence. |
| WB-045 | Partial | Verification and enrichment services can persist derived results. Bind location and mailbox-provider writes to unchanged checked inputs and test concurrent edits. |
| WB-046 | Gap | No social recipient and consent model found in Demail routes and services. Add canonical identity and consent binding before social sends. |
| WB-047 | Gap | The existing campaign step editor and renderer cover email. Add a shared social validation/rendering contract. |
| WB-048 | Gap | No social provider action reservation path found. Add provider reconciliation, stable identities and race-safe outcomes. |
| WB-049 | Gap | Email reply processing exists. Add recoverable social inbox reply handling, outbound attribution and profile identity fencing. |
| WB-050 | Partial | Migration 005800 serializes sender replacement for dashboard and MCP. Add and verify social-only scheduling, time windows, lead caps and mixed email blocking. |
| WB-051 | Gap | Lead discovery components exist. Add durable social import snapshots, checkpoints and worker fencing. |
| WB-052 | Gap | Existing CSV import has row processing; no comparable social selection pipeline found. Add per-selected-result outcomes and preserve consent on enrichment. |
| WB-053 | Gap | Email Unibox and sync exist. Add idempotent social sending, provider reconciliation and resumable social inbox synchronization. |
| WB-054 | Partial | Existing email provider hooks and workspace webhook delivery supply building blocks. Verify durable acknowledgment, retry and quarantine for each provider event, including social. |
| WB-055 | Gap | No social seat renewal workflow found. Add durable settlement, concurrency-safe refunds and retryable billing notices. |
| WB-056 | Gap | Ordinary mailbox onboarding exists. Add purchased mailbox attempts, adoption after an interrupted link, and post-commit defaults. |
| WB-057 | Gap | No store purchase flow found. Add buyer-approved quote changes, stable provider/charge identities and asset/refund reconciliation. |

The [full component scope](WARMBLY_COMPONENT_SCOPE.md) records the rest of the takeover requirements.

The WB-029 lead finder layout takes its cues from Warmbly's map workspace in `web/src/app/app/leads/page.tsx`. Demail gives the map the main desktop column, groups search settings and history alongside it, and draws the radius of a saved search around its original center. Before submitting, users can set the center from the map or enter coordinates and preview the radius. Place names still resolve on submission. Signed-in checks at desktop and mobile widths remain open.

The WB-029 readiness operation is also available as `GET /api/v1/leads/readiness`. REST and MCP both require `leads:read` and return the same workspace configuration.

On narrow screens the lead finder provides links to search controls, map and results, and shows each result as a stacked row. A map pin can open its matching result row, which is highlighted for orientation. The result table remains available when the map cannot load.

Google Places readiness reports `enabled` separately from `configured`. Configuration requires the workspace toggle and a stored key the server can decrypt through the same reader used by search. Neither the key nor its hint is returned. A live provider request is still required to establish that Google accepts the key.

Verification for commit `43cfc7af2`: the deployed OpenAPI document listed the endpoint and scope, and REST returned 401 without a bearer key. A local handler check with mock database responses returned identical REST and MCP payloads for two workspace keys with different limits, and both handlers rejected a key lacking `leads:read` before reading workspace settings. Authenticated checks on the deployed Preview remain open.

For WB-029, MCP clients with `leads:read` can call `lead_provider_readiness` to see the workspace's stored search limits, provider configuration, cost confirmation requirements and setup path. Following Warmbly's category selection in `web/src/app/app/leads/page.tsx`, the tool shares Demail's dashboard category options and reports each provider's custom category format and the supported radius. The read does not probe providers or run a search. Verify discovery, scope denial and limits using two workspaces before counting the MCP path as deployed evidence.

## Next implementation dependency

Start with WB-006 and WB-009 together. Trace public link lookup and claim handling, share the existing SMTP/IMAP validator and credential sealing, and verify that failed connections release capacity without consuming a use. Record the setup actions an MCP client may perform and the consent or credential steps that need the mailbox owner. Follow with WB-010 and the administrative bulk entry point in WB-013 before introducing partner provisioning.

The 57 rows above cover the long review TODO list. Source inventory gaps and runtime rollout evidence are tracked in the [coverage report](COVERAGE_GAPS.md) and [release checklist](RELEASE_QUALITY.md).

## Workspace analytics (WB-005, WB-032)

Following Warmbly's `web/src/app/app/analytics/page.tsx`, `/app/analytics` shows workspace or single-campaign sends, unique opens, clicks, replies and bounces for 7, 30 or 90 UTC days. Open rate reads "Off" when no campaign in scope tracks opens. Machine opens and scanner clicks are listed separately and not counted. The page also shows a daily chart per metric with the same numbers in a table, mailbox health bands, top campaigns by reply rate and the latest replies. `src/lib/analytics.ts` reads the existing tables under RLS with an explicit workspace filter and marks totals as partial beyond 25,000 rows per source. Sharing, export, MCP access and direct-mail volume (WB-031, WB-034) remain open.

## Email templates library

Following Warmbly's `web/src/app/app/templates/page.tsx` and `presets.ts`, `/app/templates` lists the workspace's saved templates with search and category filters and offers eight starter presets in English and Hungarian (`src/lib/template-presets.ts`). Members, admins and owners create, edit and delete templates; viewers read them. The editor previews the saved text with the sample contact. Campaign email steps and each guided-wizard email can start from a saved template; the text is copied, so later template edits never change a campaign. Storage is `email_templates` (migration `20260101007500`) with workspace RLS, and changes are written to the audit log. MCP and REST access and workspace export of templates remain open.

## CRM pipeline: deals, stages and tasks

Following Warmbly's `web/src/app/app/crm/deals`, `crm/pipelines` and `crm/tasks` (tables `pipelines`, `pipeline_stages`, `deals`, `crm_tasks`, plus deal attribution from migration `000022`), `/app/deals` shows the workspace pipeline as a board: one column per stage with per-currency value totals, drag and drop between stages (optimistic, rolled back if refused), and open, won and lost views. Figures show open pipeline value, value won this month, win rate and open tasks. Won and lost are deal outcomes, not stages, as in Warmbly; a lost deal keeps an optional reason. A deal links to a contact (picked by email), the campaign that produced it and the Unibox reply it came from; the reply and contact pages offer Create deal and open an existing one. Deals carry follow-up tasks with due dates, and `/app/deals/tasks` groups every open task by overdue, today, upcoming and no date. `/app/deals/stages` renames, recolours, reorders, adds and removes stages; removing a stage with deals first moves them to a stage the user picks. The first pipeline is created in the workspace's language by `ensure_default_pipeline`. Storage is migration `20260101007600` with workspace RLS on `can_write_org`, and every change is written to the audit log. Not yet ported: multiple pipelines in the UI, deal owners and task assignees, meetings, contact-only tasks, MCP and REST access, and syncing deals to HubSpot.

## In-app notifications

Following Warmbly's notification service (`internal/app/notification`, migrations `000037` and `000076`), each member gets their own notifications for a workspace: a human reply in the Unibox, a mailbox that gets disconnected, a campaign that finishes, a deal a teammate marks as won, and a form submission. Database triggers raise them (`notify_on_event`), so every write path produces them, and a failure to notify never fails the reply ingest, send or form post that caused it. Unread notifications of the same event fold into one with a count (replies in one thread, submissions to one form), like Warmbly's `group_key`. The member who caused an event is not notified about it. The text is rendered in the reader's language from stored values, so names from incoming mail are only ever shown as plain text. A bell in the header shows the unread count; `/app/notifications` lists them with an unread filter, opens and marks one read in one click, marks all read, clears read ones, and stores per-category opt-outs in `notification_settings`. The bell count updates live through Supabase Realtime on the member's own rows (migration `20260101008300`), with a short toast for each new notification; the Unibox list and open conversation refresh the same way. Not yet ported: email digests, push, Slack delivery, and a retention sweep for old read notifications.

## Profile, workspace and password reset

Following Warmbly's `settings/profile` and `settings/workspace`, Settings opens with two new tabs. Profile sets the member's name (checked like every other display name), changes the sign-in email through a confirmation link sent to the new address, and changes the password only after the current one is confirmed. Workspace shows the member's role, lets owners and admins rename the workspace (audited as `workspace.renamed`), and lets a member leave after typing the workspace name; the database refuses to let the last owner leave. The sign-in page gains Forgot password: the request always answers the same way so it does not reveal which addresses have accounts, and the reset page only accepts a new password from a session a reset link opened in the last 30 minutes. Not yet ported: avatar, timezone and per-member notification email, scheduled workspace deletion, and a fresh sign-in requirement before changing the email.

## Meetings

Following Warmbly's `crm/meetings` (table `meeting_bookings`, lifecycle from migration `000032`), Deals has a Meetings tab. A meeting has a title, a start time entered and shown in the viewer's own timezone, a length, a guest (linked to the workspace contact when the address matches), a video link (https only), a location and notes, and links to the deal, campaign and Unibox reply it came from. Its status follows Warmbly's lifecycle: booked, rescheduled (set automatically when a booked meeting's time is moved), canceled with an optional reason, held, and no-show. The tab shows calls in the next seven days, upcoming calls, calls held in the last 30 days and the show rate, and lists calls that have started but have no outcome yet with one-click Held and No-show. A deal lists its meetings with Schedule meeting, and a Unibox reply offers Schedule meeting prefilled from its contact, campaign and deal. Storage is migration `20260101007800` with workspace RLS on `can_write_org`, a trigger that rejects a contact, campaign, deal or reply from another workspace, and every change written to the audit log. Booking webhooks (Warmbly's Calendly and Cal.com intake): Settings, CRM has a Booking links card. Cal.com gets a per-workspace webhook URL and secret to paste in; Calendly takes a personal access token once, creates a user-scoped webhook subscription with a signing key, and keeps no token. `/api/webhooks/booking/[provider]/[token]` verifies `X-Cal-Signature-256` (hex HMAC-SHA256 of the body) or `Calendly-Webhook-Signature` (`t=`, `v1=` over `t.body`, five-minute window) with a timing-safe compare, then writes created, rescheduled and canceled bookings as meetings idempotently on (workspace, source, external id), matching the guest to a contact by email and linking that contact's most recent open deal. Rotate replaces the URL token and secret; disconnect removes the link and keeps the meetings. Storage is migration `20260101007900` (`booking_integrations`, signing secret readable by the service role only). Not yet ported: calendar sync, reminders, meetings on the contact timeline, and MCP or REST access to booking links.

## Inbox placement tests

Covering the core of Warmbly's placement tests (`internal/repository/pg_placement.go`), Deliverability has a "Run placement test" card. A member picks a sending mailbox, and up to 10 of the workspace's other readable mailboxes (Google, Microsoft, or SMTP with IMAP) each receive one short email from the hand-written warmup library, carrying the test's token in an `X-Demail-Ref` header. `src/lib/placement/send.ts` sends through the normal `sendThrough` path. After each recipient's next sync, `src/lib/placement/record.ts` stores inbox, spam or other folder: Google and Microsoft are looked up by Message-ID and then by token across all folders, while IMAP uses the folder the sync read (inbox or spam only, so mail filed elsewhere shows as not arrived). Results are grouped by recipient provider; a copy not found within 48 hours shows as not found. A sender can run one test an hour, and not while its health band or a blocklist listing pauses it. Each start is audited as `placement_test.started`. Storage is `placement_tests` and `placement_test_results` (migration `20260101008400`), readable by workspace members, written by the service role only, and included in the workspace export without the token. Results describe those few emails and never claim to guarantee placement. Verified with typecheck, lint, and a check of the migration, its access rules and the IMAP header path; not yet run against live Google or Microsoft mailboxes. MCP and REST access remain open.
