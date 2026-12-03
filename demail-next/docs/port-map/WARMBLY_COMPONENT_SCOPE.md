# Warmbly component scope for Demail

Build every component below in Demail on Next.js, Vercel, Supabase, and Resend. Preserve the customer workflows and operational guarantees identified in the Warmbly source. Native iOS is outside the current scope. See the [product goals](DEMAIL_GOALS.md) for architectural requirements and [the review audit](WARMBLY_PARITY_STATUS.md) for the initial 57-item backlog.

## Outreach workflows

| Component | Required functionality |
|---|---|
| Mailbox onboarding | Google, Microsoft and SMTP/IMAP connections, OAuth apps and grants, encrypted credentials, reconnection, bulk imports, and vendor-provisioned accounts. |
| Sender accounts and domains | Mailboxes, aliases, avatars, sender assignment, sending and tracking domains, DNS verification, and mailbox health. |
| Contacts and lists | Contact records, tags, custom fields, lists, segments, bulk edits, CSV import and export, deduplication, verification, and activity history. |
| Lead discovery and enrichment | People and company discovery, enrichment, address verification, lead review, and sync into outreach. |
| Campaigns and sequences | Email, wait, condition and social steps, templates, A/B variants, personalization, review, enrollment, schedules, sender rotation, and follow-up rules. |
| Sending and scheduling | Queueing, worker and sender assignment, send windows, caps, volume ramps, health pauses, and interrupted-send recovery. |
| Warmup | Mailbox participation, pools, thread generation, content library, pacing, placement checks, and recovery after spam placement. |
| Deliverability and suppression | SPF, DKIM and DMARC checks, bounce and complaint classification, placement, suppression, unsubscribe, and sender or workspace guardrails. |
| Unified inbox | Mail sync, thread and contact resolution, unread and reply states, compose and reply, and classification of replies, bounces and automated responses. |
| Engagement and website tracking | Opens, clicks, replies and site visits, machine-event filtering, visitor-to-contact matching, and events for campaign conditions and automations. |
| Social outreach | Social accounts, lead imports, campaign steps, provider actions, inbox, consent, event recovery, and seat lifecycle. |

## Customer and business operations

| Component | Required functionality |
|---|---|
| Accounts and workspaces | Signup, sign-in, invitations, organization switching, teams, roles, permissions, sessions, MFA, SSO, and recovery. |
| Agency and white-label | Agency and client workspaces, client access, shared sending or AI allowances, branding, custom portal domains, and delegation. |
| Public client portal | Mailbox connect links, embedded onboarding, client sign-in handoffs, report sharing, and branded public pages. |
| Reports and analytics | Workspace, campaign, mailbox and step analytics, client reports, access grants, date ranges, scheduled delivery, and exports. |
| Forms and lead capture | Form building and hosting, subscriptions and submissions, files, double opt-in, notifications, and downstream workflows. |
| CRM and integrations | Provider connections including HubSpot, Salesforce, Pipedrive, Apollo, Clay and Slack, record sync, mappings, and connection and retry state. |
| Automations and notifications | Triggers, conditions, and actions across contacts, campaigns, forms, and integrations, plus alerts and run history. |
| Billing and credits | Plans, subscriptions, entitlements, trials, usage limits, credits, discounts, balances, and billing notifications. |
| Partners and resellers | Managed workspace and mailbox provisioning, live and test credentials, partner events and sign-in, charges, credits, and monthly statements. |
| Store and purchased mailboxes | Mailbox and domain quotes and purchases, asset provisioning, workspace connection, partial order recovery, and refunds. |
| Workspace portability | Export and import, copying eligible assets, deletion and retention, and secure transfer of encrypted workspace data. |

## Agent and developer interfaces

| Component | Required functionality |
|---|---|
| AI assistant and tools | Outreach and reply drafting, message classification, copy review, lead research, and operator advice under workspace permissions and usage limits. |
| MCP and agent APIs | Capability discovery, readiness checks, workflow configuration and operation, result verification, and resumption after consent or asynchronous jobs. |
| Public API and webhooks | Scoped APIs, API keys, idempotency, rate limits, signed events, delivery retries, and error contracts. |
| CLI and self-host installer | Installation, configuration, upgrades, diagnostics, unattended setup, operator commands, backup, and restore. |
| Documentation and public site | Product pages, developer and customer docs, demos, lead capture, blog content, and public tools. |

## Platform and operator systems

| Component | Required functionality |
|---|---|
| Control plane and dashboard | Customer UI and APIs, authorization, configuration, and realtime updates. |
| Execution plane | Sending, warmup, mailbox sync and background processing, including leases, retries, deduplication, and provider limits. |
| Fleet and operator console | Worker and node management, health and incident inspection, instance configuration, account and outreach administration, releases, and cloud links. |
| Data and infrastructure | Database, event bus, cache, storage, encryption keys, migrations, backups, metrics, and hosted and self-hosted runtime configuration. |
| Security and reliability | Tenant isolation, credential handling, audit logging, request limits, security controls, rollback compatibility, and incident recovery. |

## Completion criteria

For every component, map the relevant source code, tests, and operational documentation to Demail. Record implementation, MCP coverage where relevant, and verification independently. Reuse existing code where it fits and preserve documented behavior, including permissions, defaults, failure handling, and portability, when the runtime changes. A feature is complete once its acceptance criteria are verified through its normal entry points. The full takeover also requires a verified workspace migration and cutover rehearsal.

Use the [application maps](g1-app-a-l.md), [remaining application packages](g2-app-m-z.md), [execution map](g4-execution.md), and [screen inventory](g4-ui-screens.md) to expand each component into acceptance criteria.
