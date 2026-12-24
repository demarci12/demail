# First-sale development plan

See the [90-day business and development plan](90_DAY_PLAN.md) for current priorities, owners and release criteria.

The first paid release supports one hosted B2B workspace using its own mailbox. A customer connects a sender with agent assistance, imports contacts, builds a two-email sequence, approves launch, handles replies and opt-outs, and sees the outcome. The first release supports assisted onboarding and manual invoicing. [First-sale priorities](FIRST_SALE.md) define the initial scope. The [full component inventory](WARMBLY_COMPONENT_SCOPE.md) remains the takeover target.

## Rule for every port

Warmbly code at `1feef94cb2527cdf96374abf83e5ac5c2e55b6e7` is the behavioral baseline. Read the actual handler, service, repository or SQL, scheduler path, and existing tests for each change. Include upstream bug fixes if they alter the behavior being ported, and record their revisions. Documentation and the port ledger help locate the code.

Reuse compatible code, schemas, and cases directly where practical. In the TypeScript and Supabase runtime, translate rules that depend on Go or the old infrastructure into shared application services and transactional database operations. Preserve permissions, inputs, defaults, outcomes, side effects, retries, and data ownership. Document intentional deviations with their reason and release impact. Dashboard, REST, MCP, and workers should reach the same rules through their respective entry points. Verify each port against the pinned source cases and the deployed workflow. Keep unresolved behavior open.

Each implementation item records its Warmbly source paths and symbols, the destination entry point and migration if any, the acceptance case, MCP scope and confirmation or consent handoff, and evidence. Use existing checks. Add permanent tests when authorized under the repository test policy. Changes that affect stored data or queued work must preserve compatibility with the previous release during deployment and rollback.

## Sequence and acceptance gates

Start the design port with the workspace shell. Warmbly's `web/src/components/layout/AppNav.tsx` groups destinations, keeps the current section visible on nested routes, and adapts navigation on narrow screens. Demail applies those patterns in `src/app/app/layout.tsx` and `src/components/workspace-navigation.tsx` using Demail's colors, existing workspace switcher, branding, translations, and role gates.

The collapsed mobile navigation shows the active destination. Escape closes the expanded menu and returns focus to its toggle. Verify both on a nested campaign or inbox route.

The workspace provides a keyboard skip link before the navigation. Verify that activating it moves focus to the main dashboard content.

The shared Demail page header adapts Warmbly's wrapping action group from `web/src/components/layout/Page.tsx`. Long titles and multiple actions can move onto separate lines at narrow widths. Verify this with a long campaign name and the review and pause actions.

Next, use Warmbly's campaign and mailbox screens to carry through the pilot workflow in order. Connect a sender, import an audience, configure the sequence, review and approve launch, then inspect the inbox and results. Check each screen with the same workspace and campaign through the dashboard and MCP. Verify the navigation and forms at desktop and mobile widths, and exercise read-only and owner views.

The mailbox screen follows the account-status hierarchy in Warmbly's `web/src/app/app/emails/page.tsx`. Demail separates sending status from reply readiness, keeps connection actions visible at narrow widths, and shows the same reply transport on the dashboard and through MCP. The operator should check a send-only Resend mailbox, an IMAP mailbox awaiting its first sync, and a mailbox that has synced.

The shared reply-transport check now distinguishes a Resend operator setup issue from a mailbox or reply-to address mismatch. The Mailboxes page displays the corresponding instruction and `mailbox_readiness` exposes the same issue under `reply_sync_evidence.resend_setup_issue` when applicable. Run readiness again after correcting the configuration, then verify receipt of a controlled reply.

On narrow screens the Mailboxes page stacks sender identity, sending and reply status, limits, and authorized actions. Wider screens keep the comparison table. Verify both layouts with a long address and each reply transport.

The audience import screen follows the upload, mapping, review, and results order in Warmbly's `web/src/components/app/contacts/ImportWizard.tsx`. Demail previews a small sample and reports duplicate and syntax-invalid entries before writing. Workspace suppression is checked during the import. Verify the preview and final counts with the same CSV used in the MCP acceptance case.

The Contacts list keeps selection, contact identity, subscription and verification visible on narrow screens. Verify long addresses, select-all behavior, and pagination after importing the controlled CSV.

The CSV wizard keeps column labels readable on phones, moves focus to the current step heading, and links the results directly to Contacts. Verify keyboard focus and the results link with the same controlled CSV.

The campaign review uses Warmbly's `web/src/components/app/campaigns/review/CampaignReviewView.tsx` as the reference for keeping checks visible when the operator approves launch. Demail places the launch decision alongside sender, merge field, and audience findings on wider screens. A read-only session can inspect the findings and a failed check load requires a refresh before approval.

The campaign list follows the status cues and filtering in Warmbly's `web/src/app/app/campaigns/page.tsx`. Demail keeps campaign names readable next to their status and distinguishes an empty filter from a load failure. Verify the list with long names and owner and viewer sessions.

On narrow screens the review links directly to the launch decision. On a failed check it keeps the campaign title and back link visible. Verify both states with a long contact address.

The conversation view draws on Warmbly's `web/src/app/app/unibox/page.tsx` and `web/src/lib/uniboxLayout.ts`. On wide screens a conversation rail stays beside the selected thread. Narrow screens use one pane and provide a link back to the current inbox or archive. Unibox mutations require workspace write access.

The inbox distinguishes a failed conversation read from an empty list. The no-mailbox prompt opens Mailboxes for any supported connection method.

The Demail inbox follows Warmbly's date-and-ID ordering from `GetIncoming` in `internal/repository/pg_unibox.go`. The Older link retains workspace filters and includes a tie-breaker so threads with the same timestamp remain reachable across pages. Verify with a fixture spanning a page boundary. MCP `list_campaign_reply_threads` shares that ordering and requires `campaigns:read`. It returns workspace-scoped inbox thread metadata without subjects, snippets or message bodies. Verify a controlled reply against the matching inbox thread and repeat with a key from a different workspace.

The campaign results panel follows the metric hierarchy in Warmbly's `web/src/app/app/analytics/page.tsx`. Demail shows lifetime sends and engagement above the step and mailbox breakdowns, with denominators beside open and click rates. Data errors have explicit states. The campaign screen sends the operator through the approval review before starting a draft or resuming a paused campaign.

On phones, each step and mailbox breakdown displays its metric labels beside the corresponding counts and rates. Wider screens keep the comparison tables. Verify with a campaign containing multiple steps, a variant, and a long sender address.

The workspace overview carries over the current-step emphasis from Warmbly's `web/src/app/onboarding/page.tsx`. Demail shows the next unfinished setup action next to the checklist and validates send and reply-sync scheduler heartbeats for managers. A read-only session can view workspace totals.

The setup action and accessible progress indicator appear before activity totals. This keeps first-run setup above the fold on smaller screens and gives keyboard users the same reading order.

Members who can edit campaigns see an owner or admin handoff for mailbox connection, with a link to inspect existing mailboxes. Verify the setup card as a member and as an owner.

The saved-step preview follows Warmbly's `PreviewCampaignTemplate` in `internal/api/handler/campaign.go`. Demail's dashboard and `preview_campaign_email` share the merge preview. MCP uses a synthetic contact by default and requires `contacts:read` to use a real contact. It returns plain text and any missing fields without sending.

MCP launch review also reports aggregate personalization warnings for each affected email step and active variant. It shares required-field parsing and the audience check with the dashboard. The report contains counts only. The operator can inspect the individual contact issues in the dashboard before approving launch.

| Order | Work package | Warmbly source | Demail development and exit evidence |
|---|---|---|---|
| 0 | Deploy and diagnose | `internal/app/instancecheck`, `internal/jobs`, `internal/jobrun`, `internal/scheduler` | Confirm the Vercel production alias and exact SHA. Compare Demail's migration order with the linked Supabase project and check the deployed RPCs and cron heartbeats. Apply required migrations before promoting new callers. Confirm a known operator can pause sending and diagnose a stale job. Record a rollback target and schema compatibility. |
| 1 | Identity and workspace | `internal/app/auth`, `internal/app/organization`, `internal/app/apikey`, `internal/api/middleware` | Map Warmbly tenant and role rules onto Supabase Auth and RLS. Exercise sign-in, owner recovery, API key issuance, revocation and workspace switching. Test two fixture workspaces and verify that read and write routes refuse the other workspace's IDs, including linked objects. |
| 2 | Sender onboarding and test email | `internal/api/handler/mailbox_connect.go`, `internal/api/handler/email_oauth_callback.go`, `internal/app/mailboxconnect`, `internal/app/mailcred`, `internal/app/connectlink`, `internal/app/sendingdomain` | Start with the pilot's provider through `src/lib/mail` and the existing dashboard connect routes. Bind callback state to provider and workspace, preserve credentials securely, and report actionable readiness in MCP. Verify consent, denied consent, reconnect, failed credentials, revoked access, and actual test delivery. Check public connect-link request and use accounting if the pilot uses links. |
| 3 | Audience import and eligibility | `internal/app/contact`, `internal/app/contactimport`, `internal/app/emailverify`, `internal/app/listgate`, `internal/repository/pg_campaign_audience.go` | Use existing CSV, contact, and verification code. Preview fields and import outcomes, distinguish duplicates and malformed rows, and preserve subscription and suppression decisions on updates. Confirm that invalid, unsubscribed, suppressed and foreign contacts cannot enter the pilot send path. Check an export against the same sample records. |
| 4 | Campaign draft and agent setup | `internal/app/campaign`, `internal/app/sequence`, `internal/app/template`, `internal/api/handler/mcp_server.go` | On `src/app/api/mcp/route.ts`, verify discovery, permissions, idempotent draft creation, step appends, sender assignment, enrollment and readiness. Inspect the same campaign through the dashboard after writes. Verify personalization with blank fields, replays with the same and changed payloads, and concurrent edits. Allow an authorized human to approve launch. |
| 5 | Schedule, send and recover | `internal/scheduler`, `internal/app/worker`, `internal/app/emailsend`, `internal/app/guardrail`, `internal/repository/send_admission.go` | Trace the worker admission path in `src/lib/send` and `/api/cron/send`. Preserve the source limits, timezone/window rules, atomic claim and pause semantics. Simulate provider rejection, delayed retry, duplicate delivery attempts, and interruption around provider acknowledgment. Confirm message and queue states converge without duplicate delivery. Verify caps and pause with controlled inboxes. |
| 6 | Replies, bounces and opt-outs | `internal/app/unibox`, `internal/app/worker`, `internal/app/replyclassify`, `internal/app/bounceclass`, `internal/app/unsublink`, `internal/api/handler/unsubscribe.go` | Use `src/lib/sync`, `/api/cron/sync`, and the existing unsubscribe paths. Have separate controlled recipients reply, opt out and produce a bounce. Confirm thread attribution, suppression, correct counts, no follow-up after the stop condition, and safe retries for duplicate events. Check unsubscribe links already issued continue to work after rollout. |
| 7 | Results, support and paid onboarding | `internal/app/analytics`, `internal/app/clientreport`, `internal/app/orgtransfer` | Show campaign totals for sends, replies, bounces and opt-outs with a stated date window. Reconcile them to the controlled run and verify the customer can export contacts. Publish a quickstart with consent and support steps. Agree price, sending limits and support, invoice the pilot and verify provisioning. |

Packages 1–3 can be implemented independently after the production baseline is identified. Package 4 depends on workspace and mailbox state. The live campaign exercise in package 5 depends on 1–4, and the reply/opt-out exercise in package 6 uses messages from that run. Use the same run to verify package 7. After the pilot, apply this process to the rest of the [57-item review backlog](WARMBLY_PARITY_STATUS.md) and the [component inventory](WARMBLY_COMPONENT_SCOPE.md).

## Verified baseline and open release gates

The campaign results link opens a filtered inbox for the same campaign. Like Warmbly's campaign filter in `internal/app/unibox/search.go`, the dashboard validates campaign ownership before listing threads. Open and archived threads are included by default, matching the MCP view. Verify both views against the same controlled reply.

REST clients can use `GET /api/v1/campaigns/{id}/reply-threads` with `campaigns:read`. The route calls the same workspace-scoped operation as MCP and accepts the same page limit and cursor. The OpenAPI document describes the response and scope.

1. Production was verified at `d470708dc` on December 4, 2026. Supabase had 78 migrations through `20260101007400`, fresh successful send and reply-sync heartbeats, and campaign dispatch enabled.
2. The production SMTP test accepted three sends and an inbox owner confirmed receipt. The production MCP run covered 29 tools, including workspace isolation, import and export, sender assignment, enrollment, and operator-confirmed recovery with disposable records.
3. Review the Warmbly-inspired design build and new preview tool in a signed-in workspace. Exercise owner and read-only views. The Vercel Preview build is ready, and the production tool verification applies to its earlier production revision.
4. Use an active campaign-compatible mailbox with a working reply path for the controlled reply test. Check Resend inbound separately for transactional mail. Verify one-click unsubscribe from a delivered message, provider bounce handling and a provider-side interruption. The database and synthetic HTTP recovery checks are recorded in the [release checklist](RELEASE_QUALITY.md).
5. Agree the price, sending limits and support with the first buyer. Verify workspace access and provisioning, then record the invoice and customer outcome.

Use the [first-sale release run](FIRST_SALE_RELEASE_RUN.md) to collect the deployed workflow evidence and carry out the pilot.

## When the first-sale milestone is met

The public homepage at `src/app/page.tsx` links to account creation and sign-in. Both languages show the same offer. See [order operations](../../README.md#manual-invoice-orders) and migration 009500. The signup, onboarding and settings screens share the offer in `src/lib/outreach-plan.ts`. After workspace creation, direct owners can request an invoice and review its status. The operator confirms payment. No access is charged, provisioned or revoked by the order record. Existing agency client and portal workflows stay separate. MCP clients can prepare a campaign and inspect launch readiness. Purchases require the owner in the dashboard. The Claude and CLI illustrations use sample data.

First-sale checks used the repository’s in-process Postgres harness with all migrations. The owner requested one order, a second insert conflicted, forged prices and owner payment updates failed, other tenants and sessions below required MFA could not read or insert, and an operator promotion to paid was visible to the owner. Local browser checks covered English and Hungarian pricing, signup and the protected billing redirect. A disposable preconfirmed account created a live workspace and requested a $99 invoice for 30 days. The account and workspace were removed. The operator-only Demail script `scripts/outreach-orders.mjs` uses migration 009500 and the Supabase CLI independently of customer MCP credentials. Production queue review was read-only. In-process checks covered invoicing, settlement, expiry, cancellation and rejection of early payment and early closure. Signup email delivery, actual settlement and controlled mailbox delivery still require operator verification.

A customer can pay and be onboarded, and the release has production evidence for packages 0–7. Keep the broader takeover active until the source inventory is accounted for, all agreed components meet their acceptance criteria, and a workspace migration and cutover rehearsal succeeds. Warmbly remains the behavior reference throughout.

See the [hosted mailbox and CEE implementation plan](HOSTED_MAILBOXES.md) for ownership checks, provisioning, DNS, registration and agent handoffs.
