---
title: Port map G4, UI screens
---

Scope: the Go stack's dashboard (`web/src`), operator panel (`admin/`), public forms app (`forms/`), client portal (`portal/`) and marketing site with free tools (`site/`), compared with `demail-next/src/app`. The native iOS app is out of scope by owner decision and is not listed.

How to read this:

- Routes come from `web/src/router.tsx` and the folder listings. Purposes come from route titles, folder names and component file names. I did not open the body of every page, so "key components" lists the files I saw, not everything on the screen. Empty-state text was read only where I name it. Where I did not read it the cell says **not read**.
- "demail-next" is one of: **has** (a screen does the job), **partial** (exists, parts missing), **missing**. Evidence is the route folder and, for the larger screens, line counts I took (campaign page 705 lines, deliverability 341, mailboxes 288, contacts 223, unibox 133, forms 57, segments 49, campaigns list 48).
- UX ideas are mine, informed by how Instantly, Smartlead, Saleshandy, QuickMail, Woodpecker, SmartReach and Salesforge present similar screens. I did not browse those products in this task, so treat each as a design suggestion from general knowledge, not as a verified copy of a feature.
- The demail-next sidebar has 15 links: contacts, segments, unibox, campaigns, forms, website, mailboxes, deliverability, suppression, members, ai, crm, enrichment, health, agency. Keyboard shortcuts: none found (`grep keydown` returned nothing in `src/app` or `src/components`).

## 1. Dashboard screens (`web/src/app`)

### 1.1 Sign-in and first run

| Route | Purpose | Key components | Empty and error states | demail-next | Missing and improvement |
|---|---|---|---|---|---|
| `/auth/login`, `/auth/register` | email and password, SSO, captcha | `components/auth`, `components/captcha` | not read | partial: `(auth)/login`, `signup`, Supabase Auth | no SSO, passkey, captcha. Add inline field errors and a "check your email" screen |
| `/auth/sso`, `/auth/reset-password`, `/auth/confirm` | SSO return, password reset, email code | not read | not read | partial: `auth/callback` route only | add reset and confirm pages |
| `/onboarding` | create the first workspace | not read | not read | has: `onboarding/page.tsx` | add the checklist handoff (section 3 backlog P0 item 1) |
| `/select-org` | pick a workspace | `OrgGate` | not read | partial: select in sidebar | fine for now |
| `/invite` | accept a workspace invite | not read | expired link text not read | has: `invite/[token]` | |
| `/setup` | first-run claim of an empty instance | not read | not read | missing | self-host needs a first-admin path that is not open signup |
| `/connect` | client connects a mailbox from a link | not read | not read | has: `connect/[token]` | |
| `/cli`, `/oauth/authorize`, `/slack/link`, `/cloud-oauth/done`, `/oauth-return`, `/reauth/complete`, `/portal/sign-in`, `/portal/return`, `/auth/partner` | device login, OAuth consent for third-party apps, Slack link, popup hand-backs, agency portal sign-in, reseller login link | `BlankPending` | not read | missing (portal sign-in is branded in `login` for portal hosts) | skip the cloud, Slack and reseller screens. Add OAuth consent only when a public API exists |

### 1.2 Mailboxes and domains

| Route | Purpose | Key components | Empty states | demail-next | Missing and improvement |
|---|---|---|---|---|---|
| `/app/emails` | mailbox list, health, warmup, caps | `components/app/emails`: `AccountsTrendStrip`, `BulkTagPopover`, `BulkWarmupDialog`, `BulkSignatureDialog`, `GmailAppPasswordPanel`, `CloudWarmupCard` | not read | partial: `/app/mailboxes` (288 lines) | no bulk tag, bulk warmup, bulk signature, trend strip. Add multi-select with a floating bar; a per-mailbox "why is my cap X" line that names the clamp; a daily-sent progress bar per row |
| `/app/emails/domains` | sending domains, SPF, DKIM, DMARC, tracking host | not read | not read | partial: domains section in `/app/deliverability` | own page with the exact DNS records to copy and a "recheck" button per record |
| `/app/emails/buy`, `/app/emails/buy/orders`, `/orders/$id` | buy domains and mailboxes | store components | locked state test exists (`buy/locked.test.tsx`) | missing | out of scope until the domain-order epic. Do not build |
| mailbox connect flow (modals) | Google, Microsoft, SMTP, app password | `GmailAppPasswordPanel`, `CertificateTrustOption`, `CloudMailboxPicker` | | partial: connect routes for Google and Microsoft, a connect-link form | add SMTP and IMAP only with the poller. Show "which scopes we ask and why" before the consent screen |

### 1.3 Contacts and lists

| Route | Purpose | Key components | Empty states | demail-next | Missing and improvement |
|---|---|---|---|---|---|
| `/app/contacts` | table, filters, import, export, bulk edit | `ContactsTable`, `ContactsEditBulk`, `ViewControls`, `useContactView`, `filters/FilterBar`, `CategoryPicker`, `ImportWizard`, `ExportDialog`, `SheetSyncWizard`, `VerificationBadge` | not read | partial: `/app/contacts` (223 lines), import page, export route, `bulk-actions.ts`, `select-all.tsx`, verify badge | no column chooser, no saved views, no sheet sync. Filters are URL params (label, subscribed, company, verify). Add saved views (section 3), column chooser and inline cell edit |
| `/app/contacts/segments`, `/segments/$id` | rule-based lists | `components/app/segments` | `sg.empty` text exists in demail-next | has: `/app/segments` (49 lines), form, rule fields | add live count and a 10-row preview while editing rules |
| `/app/contacts/labels` | label list | | | partial: labels used in filters, no page found | add a labels page with counts and merge |
| `/app/contacts/suppressions` | suppression list | `AddSuppressionsDialog` | | has: `/app/suppression` | add paste-many and a reason column |
| contact drawer | edit, custom fields, activity | `ContactEdit`, `contact-edit/`, `CustomFieldsEditor`, `LeadStatusPill`, `PauseLeadDialog` | | partial: `/app/contacts/[id]` page | open as a side drawer from the table row (keep the page for deep links) |

### 1.4 Campaigns and templates

| Route | Purpose | Key components | Empty states | demail-next | Missing and improvement |
|---|---|---|---|---|---|
| `/app/campaigns` | list with status, search, folders | `CampaignActionsMenu`, `CampaignFolderField`, `CampaignPeriodPicker`, `status.ts` | not read | partial: 48 lines, no filters in code | add status tabs, search, per-row sent, reply, bounce numbers and a sparkline |
| `/app/campaigns/new` | wizard | `NewCampaignDialog`, `campaigns/new/*`, `RampUpChoice`, `DraftSetupCard` | | partial: `campaigns/new/page.tsx` | add the volume estimate ("N leads take about D days with M mailboxes") |
| `/app/campaigns/$id` | overview and results | `SendPlanCard`, `ContentScore`, `UndeliverableBanner`, `TaskPreview`, `LaunchCampaignDialog` | | partial: 705-line page with steps, variants, preview, rules, promotion | split into tabs; add per-step funnel |
| `/campaigns/$id/steps` | sequence editor | `campaigns/sequences`, `flow/` canvas, `MergeInsert` (demail-next) | | partial: steps editor inside the page, list based | no canvas. Keep the list, add drag reorder and "add branch" inline |
| `/campaigns/$id/leads` | enrolled leads and state | | | partial: inside the page | add lead table with filter by state and "hold" per lead |
| `/campaigns/$id/schedule` | windows, timezone, days | `campaigns/schedule` | | partial: `settings-fields.tsx` | add a weekly grid with a live preview of the next 5 send times |
| `/campaigns/$id/preferences` | tracking, stop on reply, limits | `campaigns/preferences` | | partial: same | |
| `/campaigns/$id/review` | pre-launch check | `campaigns/review` | | has: `review/page.tsx` | |
| `/app/templates` | reusable email templates | `TemplatePicker` (unibox) | | missing | add a template list used by steps and unibox replies |

### 1.5 Unibox

| Route | Purpose | Key components | Empty states | demail-next | Missing and improvement |
|---|---|---|---|---|---|
| `/app/unibox/{-$scope}/{-$threadId}` | threads, reply, compose, labels | `ConversationList`, `ConversationItem`, `ScopeRail`, `ScopeSheet`, `SelectionBar`, `ThreadView`, `ReplyComposer`, `AgentDraftCard`, `ThreadLabelMenu`, `PauseFollowUpsMenu`, `InsertBookingLink`, `ContactContextPanel`, `ScheduledList`; tests for keyboard, select mode, context menu, long press, bulk archive, mark unread, search, rail resize, scroll | `ub.empty` in demail-next ("Nothing here yet. Only replies to Demail campaign mail and mail you send from th…") | partial: `/app/unibox` (133 lines), thread page, compose, live updates, mark read | no select mode or bulk archive, no labels, no context menu, no search, no resizable rail, no keyboard. This is the screen where the missing shortcuts hurt most. Port the test list as acceptance cases |

### 1.6 Deliverability and placement

| Route | Purpose | Key components | Empty states | demail-next | Missing and improvement |
|---|---|---|---|---|---|
| `/app/deliverability` | bounce, complaint, placement, auth per domain, view persistence | `useBrowseState` per user and workspace | | has: 341 lines, bands, DNS, blocklists | add the band reason text ("why throttled", next band and when) |
| `/app/placement`, `/batches/$id`, `/$id` | seed inbox placement tests | `components/app/placement` | | missing (placement of warmup mail only) | open until seed mailboxes exist |
| advisor drawer | findings with a "fix" action | `AdvisorFixDrawer` | | missing | a small findings list on `/app/settings/health` first |

### 1.7 CRM, leads, forms

| Route | Purpose | Key components | demail-next | Missing and improvement |
|---|---|---|---|---|
| `/app/crm/pipelines`, `/deals`, `/tasks`, `/meetings` | Kanban deals, tasks, meetings | `components/app/crm`, `meetings` | missing | the CRM epic (features section 11) is mostly open. Start with tasks (manual step needs it), then deals |
| `/app/leads` | map lead finder | `LeadMap`, `LeadDrawer`, `LeadDialog`, `linkedin/Preview` | missing | out of scope for now |
| `/app/forms`, `/forms/$id` | form list and builder | `FormBuilder`, tests for browse schemas | has: `/app/forms` (57 lines), submissions page, files route | add live preview beside the builder and a copy-embed button |
| `/app/integrations` (+ hubspot, pipedrive, salesforce, apollo, clay) | connect CRMs and data tools | `IntegrationDialog`, `InboundUrlDialog` | partial: HubSpot, enrichment, CRM settings | one integrations page with a card per tool and a status dot |
| `/app/automations`, `/automations/$id` | visual builder | `components/app/automations`, `flow` | missing | campaign rules cover reply triggers only |

### 1.8 Reporting and agency

| Route | Purpose | demail-next | Missing and improvement |
|---|---|---|---|
| `/app/analytics` | workspace metrics with browse state | partial: counts on the home page and per-campaign results | add a date range and a campaign filter |
| `/app/reports`, `/reports/$id` | client reports, live link, schedule | missing | after branding (exists), add a public read-only report link |
| `/app/audit` | audit log | missing | add if team use grows |
| `/app/api-keys` | API keys | missing | needs a public API first |
| `/app/agency` and 10 sub-pages (`inbox`, `clients`, `mailboxes`, `store`, `usage`, `billing`, `staff`, `branding`, `api-keys`, `migrate`) plus `agency/settings` | agency operations | partial: `/app/agency` page, branding, attach invite | clients list and usage exist as sections. Split `clients`, `usage`, `branding` into pages |

### 1.9 Settings (`/app/settings/*`, 23 pages in the Go stack)

| Go route | demail-next |
|---|---|
| `profile`, `notifications`, `security` | missing (Supabase Auth account page needed: change password, delete account) |
| `members`, `teams`, `roles` | partial: `settings/members` with invite form. No teams, no custom roles |
| `workspace`, `danger` | missing: rename, export, delete |
| `billing`, `limits` | skip: no billing |
| `sending` (tagging questions, send defaults) | partial: `settings/ai`, campaign defaults |
| `ai-skills`, `inbox-tagging` | partial: `settings/ai` has classification opt-in |
| `social`, `connections`, `oauth-apps`, `mailbox-sign-in`, `webhooks`, `data` (export, import), `migrate` (from other tools) | missing. Export and import is a stated product promise (features section 14) |
| `tracking` | has: `/app/website` |
| `branding` | has: `settings/branding` |
| cloud link (brand-named in the Go stack) | skip |
| not in Go: `settings/crm`, `enrichment`, `health` | demail-next only |

## 2. Operator panel (`admin/src/app/dashboard`)

Instance-wide, behind admin plus a second factor. About 40 files; pages I saw by name:

`OverviewPage`, `HealthPage` (+ `InstanceHealthPanel`, `InstanceMonitoringPanel`), `FleetPage`, `JobsPage`, `SendsPage`, `SyncPage`, `MailboxesPage`, `PlacementPage`, `EventsPage`, `AuditPage`, `ConfigurationPage` (+ `MailStatusCard`), `OrganizationsPage`, `OrganizationDetailPage` (plan card, overrides, risk card), `UsersPage`, `UserDetailPage` (ban, rate limits, login code), `AdminsPage`, `CampaignsPage`, `OutreachPage`, `DiscountsPage`, `LimitRequestsPage`, `TransfersPage`, `TestersPage`, `DeveloperAppsPage`, `AppListingsPage`, `NotFoundPage`. That is 26 named pages.

demail-next has no operator panel. The only equivalent is `/app/settings/health`.
Decision: SKIP the panel. A self-host operator needs, in order: setup health (exists), a job list with last run and run-now (Go `JobsPage`), mailbox error list, and `demailctl`. Put the first two on `/app/settings/health`, visible to owners.
Empty states: not read.

## 3. Forms app (`forms/src`)

One screen: the public form (`FormPage`, `FormRenderer`, `fields.tsx`, `Turnstile`, themes in `form-theme.css`, `embed.ts` loader, `events.ts`). Empty or error: `NotFound`. demail-next: has `/f/[slug]` with paged form, honeypot, fill-time token, optional Turnstile, file fields. Missing: separate origin (see execution map 2.11), the `embed.js` loader (check: demail-next documents an iframe embed). Improvement: after-submit state with the redirect, a "form closed" state with a reason.

## 4. Client portal (`portal/src`)

| Screen | Purpose | demail-next |
|---|---|---|
| `ConnectPage`, `ConnectVendor` | client connects mailboxes, presets, vendor tile | has `connect/[token]` (Google and Microsoft) |
| `ReportPage` | live branded client report | missing |
| `NotFound`, `Brand` | | partial (brand on sign-in and unsubscribe) |

## 5. Marketing site and free tools (`site/src/pages`)

Pages found: `index`, `about`, `pricing`, `faq`, `contact`, `changelog`, `brand`, `trust`, `privacy`, `terms`, `sending`, `warmup`, `deliverability`, `campaigns`, `inbox`, `crm`, `analytics`, `automations`, `integrations`, `developers`, `404`, blog (`index`, `[...id]`, `tag/[tag]`, `rss.xml`), `use-cases/` (`index`, `agencies`, `recruiters`, `founders`, `fundraising`, `sales`). That is 30 files.

Free tools: **none found** in `site/src/pages` (no `tools/` folder). The features list (section 19) names seven tools to build: email verifier, SPF and DMARC generator, DNS and blacklist checker, spam-word checker, subject-line generator, follow-up generator, email permutator. Reuse in demail-next: `lib/verify/*` (syntax, MX, disposable), `lib/deliverability/dns.ts` and `dnsbl.ts`, `lib/ai/*`. Each tool is a page plus a rate-limited route. Build them as `src/app/(public)/tools/*` and keep them out of the app shell. Tool pages must carry no Go-stack brand or logo.
demail-next marketing: `app/page.tsx` landing only, plus `/login` and `/signup`.

## 6. Screen count

Counted from `web/src/router.tsx`, the admin file list, the forms and portal source folders and `site/src/pages`:

| Group | Screens |
|---|---|
| Dashboard sign-in and one-off routes (login, register, sso, reset, confirm, onboarding, 12 standalone, oauth authorize) | 19 |
| Dashboard app routes (mailboxes 5, contacts 5, forms 2, campaigns 7, reporting 4, placement 3, crm 4, templates and api keys 2, integrations 6, automations 2, audit and leads 2, settings 23, agency 11, unibox 1) | 77 |
| Operator panel pages named in section 2 | 26 |
| Forms app | 1 |
| Client portal | 3 |
| Marketing site files | 30 |
| **Total** | **156** |

The agency settings sub-routes under `agency/settings` were not enumerated. The machine-readable total is in `DONE.json` (`screens_listed`).

## 7. UX improvement backlog (ranked)

Impact is on a self-hoster running one to ten mailboxes. Each item names the screen and the pattern.

**P0 (do before calling the app usable daily)**

1. **Onboarding checklist that follows the real order** (home). Steps: connect mailbox, check DNS, turn on warmup, import contacts, build a campaign, launch. Each step shows done or not, with one button. demail-next already has a checklist on the workspace home from the usability line. Add: step state computed from data, "skip" per step, a progress ring in the sidebar until finished. Pattern used by Instantly and Smartlead setup flows.
2. **Bulk actions with a floating selection bar** (contacts, mailboxes, campaigns, unibox). Count, "select all N matching", and actions: label, enrol, pause, delete, tag, warmup on or off. The Go dashboard already specifies this bar. Contacts has `select-all.tsx` and `bulk-actions.ts`. Extend to mailboxes and unibox.
3. **Keyboard shortcuts with a `?` help sheet** (global and unibox). The Go registry has `j`, `k`, `g g`, `G`, `Enter`, `Esc`, `x`, `e`, `c`, `/`, `n`, `b`, `?`, `Ctrl k`, and `g` plus a letter to jump to a page. Port the registry pattern (one list drives both dispatch and help) so the help never lies; the Go repo had a bug where help listed keys that did nothing.
4. **Error and empty states with a next action** (every list). Pattern: one sentence of cause, one button. Examples: no mailboxes (connect), campaign blocked (names the clamp or band), mailbox disconnected (reconnect). Saleshandy and QuickMail show the blocker on the row, not in a toast.
5. **"Why is this not sending" panel on a campaign and a mailbox**, listing each clamp in order (mailbox cap, campaign limit, ramp, graduation, risk) with the number that applied, the way the Go send plan reports it. See execution map 2.3.

**P1**

6. **Saved views** (contacts, campaigns, unibox). Name a filter and sort set, pin it as a tab. Store in a `saved_views` table per user and page. Go keeps view state per user and workspace in session storage only, so this goes beyond it.
7. **Filters as chips with counts** (contacts, campaigns). Chip per active filter, remove with one click, URL holds state (contacts already uses URL params), "save as segment" button.
8. **Live preview while editing** (sequence step, form, segment). Step: render with a chosen contact, show spam-word score and unrendered fields. Segment: count plus 10 rows. Form: preview pane.
9. **Inline editing** (contact cells, campaign name, mailbox daily cap, label). Click, edit, Enter to save, Esc to cancel, optimistic update with rollback (the Go rule: predictable actions are optimistic).
10. **Per-lead preview and hold** (campaign leads tab): see the exact email for a lead, hold or skip it. Woodpecker and Salesforge expose this before launch.
11. **Launch summary dialog**: leads, blank fields, mailboxes, days to finish, first send time in the mailbox timezone, then a typed confirm for big lists (SmartReach and Instantly show a launch check).
12. **Unibox triage**: labels, assign, snooze, mark unread, search, resizable rail. Port the Go test list.
13. **Mailbox row detail**: today's sent against cap, warmup day and target, band with reason, last error, a reconnect button.
14. **Date range and campaign filter** on analytics and deliverability with preset ranges (7, 30, 90 days).

**P2**

15. Column chooser and density toggle on tables.
16. Command palette (`Ctrl k`): jump to a page, a contact, a campaign.
17. Weekly send-window grid with drag to paint hours.
18. Template library with folders and merge-field picker everywhere text is edited.
19. Undo toast (10 s) for archive, delete and unsubscribe instead of a confirm dialog.
20. Client report link and scheduled email (agency).
21. Dark theme. The Go rules require every control to be themed, so port tokens first.
22. Touch fallback: every row action reachable without hover (a Go rule).

## 8. Priority build list

1. Selection bar and bulk actions on mailboxes and unibox (backlog 2).
2. Shortcut registry plus help sheet (3).
3. Blocker panel: "why is this not sending" (5), sharing code with execution map 2.3.
4. Empty and error states pass over the 10 main pages (4).
5. Setup progress in the sidebar (1).
6. Saved views and filter chips (6, 7).
7. Workspace settings pages: profile, security, workspace (rename, export), data export and import.
8. Free public tools, starting with the SPF and DMARC generator, DNS checker and spam-word checker, since they reuse code that exists (section 5).
9. Settings and operator job list with run-now on the health page.

## 9. Risks

- This file covers screen structure, not visual design. Page bodies were not read for most Go screens, so empty-state wording and some component lists are marked **not read**.
- The competitor ideas come from general knowledge, not a fresh review of those products.
- Anything in the Go dashboard that reads a realtime socket (presence, live counts) has no demail-next counterpart beyond unibox live updates and Supabase Realtime. Do not promise live collaboration.
- Adding keyboard shortcuts and bulk bars to server-rendered pages needs client components. Keep the data loading on the server and wrap only the interactive parts, or the pages will grow client bundles.
- The unibox and campaign pages are the largest files in demail-next (705 lines for the campaign page). Splitting them is a refactor that should come before adding tabs and bulk actions.
- Free tools are public endpoints. Each needs rate limits and abuse controls before launch, the same rule the forms and website tracking endpoints follow.
