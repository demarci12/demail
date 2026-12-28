# Demail 90-day business and development plan

24 December 2026 – 23 March 2027 · Day 1 · In progress

Help a Hungarian B2B team go from a brief to qualified conversations. An agent prepares the workflow through MCP, the customer reviews the audience and copy, and an authorized human approves launch. Purchasing, DNS changes and sending require separate approvals. Start with one established customer mailbox, a permitted audience and assisted onboarding. Expand to hosted inboxes, licensed regional leads and domains only after validation.

The live offer is $99 for 30 days with manual invoicing and no automatic renewal. The first milestone is one paying customer. Count cash received separately from requests, renewals and signed intentions. Use 40% of month one for reliability and compliance, 40% for customer acquisition and 20% for differentiation. Review every seven days.

## Schedule and decision points

| Dates | Owner | Deliverable and exit criteria |
|---|---|---|
| Dec 24–30 | Engineering + founder | Block Resend campaigns, inventory other providers and request written Hungarian legal advice. Check release SHA, schema, worker heartbeats, backups and emergency pause. Start interviews immediately. |
| Dec 31–Jan 6 | Engineering + operator | Follow the [controlled release run](FIRST_SALE_RELEASE_RUN.md) with authorized inboxes. Verify authentication, consent, import, preview, approval, delivery, reply, opt-out, pause and retry with no duplicate. Record evidence before taking payment. |
| Jan 7–22 | Founder | Reach 30 interviews, 15 qualified demos, five paid pilots, four launches and three renewal intentions. Target $500–1,000 collected. Five $99 sales yield $495. If no one buys after 15 qualified demos, revise the segment or offer before expanding. |
| Jan 23–Feb 6 | Product + counsel | Prototype a licensed Hungarian company directory only after a rights review. Compare a matched Budapest and regional sample with alternatives on accuracy, freshness, duplicates and cost per usable business. |
| Feb 7–21 | Engineering + operator | If buyers need hosting, follow the [hosting plan](HOSTED_MAILBOXES.md). Verify provider terms, quotes, two controlled seats, DNS, access, recovery, cancellation and no duplicate charges after interruption. |
| Feb 22–Mar 23 | Founder + product | Target 15–25 paying customers. Measure actual renewals among expired pilots, contribution and support load. Expand one country at a time only with a repeatable acquisition channel, positive contribution and local review. |

## Risk register

Scores are planning judgments out of ten, not probabilities. The second score is a target after the controls have been verified. Reassess weekly using observed evidence.

| Risk | Initial → target | Action and evidence needed |
|---|---|---|
| Legal and data rights | 9 → 5 | Founder and Hungarian counsel review generic company addresses, named contacts, lawful basis, channel consent, resale and retention. Record source, date, permission and jurisdiction. Require opt-out enforcement through imports, enrollment, agents and sending. Publish privacy notice, terms and data processing agreement. Hold unapproved uses. |
| Delivery and providers | 9 → 5 | Engineering checks provider terms, SPF, DKIM, DMARC, placement and abuse controls. Track complaints and hard bounces by sender. Verify pause, suppression and reply sync with controlled recipients. |
| Unproven demand | 8 → 3 | Founder approaches buyers through introductions, inbound and permitted channels. Record use case, existing tool, cost, objections, paid amount and follow-up date. |
| Competition | 7 → 5 | Product compares the same local prospecting and setup task with [Instantly](https://instantly.ai/pricing). Record verified leads, time to first campaign and buyer preference. Test Hungarian workflows and assisted setup. |
| Margins | 6 → 3 | Operator meters AI, enrichment, hosting, seats, domains, payments and support minutes per workspace. Target at least 70% contribution after variable costs. Price infrastructure separately before purchase. |
| AI and trust | 6 → 3 | Engineering checks source-backed claims, preview, scoped approvals, audit, retry and emergency pause. Block any unauthorized send or charge. |
| Retention | 7 → 4 | Founder reviews positive replies, qualified conversations, meetings, repeat purchases and cancellation reasons weekly. Report renewals against eligible customers only. |

## Pilot scorecard

Test recruitment agencies ($149), software agencies ($99) and B2B teams needing managed setup ($249) with ten interviews each. These are price hypotheses. Only the $99 offer is published. A qualified demo involves a buyer with a current outreach need and authority to spend. A paid pilot requires settled payment. Keep identifiable customer details out of Git.

| Week ending | Interviews | Demos | Paid | Cash | Launched | Renewal intent | Renewed / eligible | Qualified conversations | Contribution | Decision |
|---|---|---|---|---|---|---|---|---|---|---|
| Dec 30 | — | — | — | — | — | — | — | — | — | Pending |

A dash means unmeasured. At $99 with $24 variable cost, contribution is $75 (76%). At $249 with $75 cost it is $174 (70% rounded). These estimates exclude acquisition, fixed overhead and taxes. Verify before scaling. Record actual service hours and acquisition cost.

## Operating controls

Proposed pilot thresholds, pending live verification. Aim below 1% hard bounces and pause at 2%. Aim below 0.1% complaints, investigate at 0.1% and pause at 0.2%. Review every complaint at low volume. Record reporting window, numerator and denominator. Missing telemetry is unknown. Immediately halt affected sending for any duplicate, post-opt-out send or follow-up after a reply when stop-on-reply is enabled. Investigate before resuming.

Reference material includes [Hungarian advertising law §6](https://njt.hu/jogszabaly/2008-48-00-00), [electronic commerce law](https://njt.hu/jogszabaly/2001-108-00-00), [GDPR Arts. 14 and 21](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng), [Google sender requirements](https://support.google.com/a/answer/81126?hl=en) and [Resend acceptable use](https://resend.com/legal/acceptable-use). Recheck current terms before each provider release.

## Engineering log · Dec 24

First change implements the transactional boundary in [Demail goals](DEMAIL_GOALS.md) and Resend's provider policy. Dashboard launch and resume and MCP `inspect_campaign_launch` check active assigned senders. A blocked campaign needs a permitted replacement sender and a fresh review. The scheduler defers affected email steps for 15 minutes without switching accounts. Campaign and saved-step delivery recheck the native provider or configured SMTP hostname. Unrelated mail paths are unchanged. This check cannot identify an undisclosed relay behind a custom hostname.

Implementation lives in `src/lib/send/provider-policy.ts`, campaign actions and review, API campaign readiness, the send worker and mail transports. Existing foreign keys come from migrations 000400 and 004600. No schema change. Hold dispatch during rollout and any rollback to older workers that lack this policy. Check existing assignments before resuming. Verify both direct and SMTP rejection, mixed assignments, controlled allowed delivery, transactional delivery and agent handoff in staging. No live verification recorded yet.

Local verification on Dec 24 passed TypeScript, ESLint on changed files and all 1,087 existing tests. Direct policy checks blocked native Resend and Resend SMTP, including mixed senders and case or trailing-dot variations. Missing SMTP settings and partial results stopped review. A Google and independent SMTP combination passed the provider check. These checks do not establish that a provider permits a particular audience or that production delivery works.

### Dec 24 · Sender setup

Follow-up to the provider restriction above and [first-sale work package 2](FIRST_SALE_DEV_PLAN.md). The SMTP form starts with custom settings. Campaign creation, the guided wizard, sender selection, test selection and the home checklist use the campaign provider policy. Saving the campaign sender list removes unsupported assignments after an on-screen warning. Existing assignments are unchanged until saved.

REST and MCP mailbox lists and readiness expose `campaign_sender_available`. This indicates active status and compatible stored configuration only. Keep the existing connection and reply fields for transactional accounts. If no campaign sender is available, follow `connection_handoff` as owner or admin and repeat `mailbox_readiness`. Choose an available sender from `list_mailboxes`, run `replace_campaign_senders` with a fresh key for changed inputs and repeat `inspect_campaign_launch`. Verify provider terms, inbox delivery and replies separately. No credentials or host fields are added to responses.

Dashboard and MCP writes check workspace-scoped batches before the existing sender replacement RPC. No storage changes. Older clients can ignore the added flag. Retain the launch and worker restrictions during rollback. Local typecheck, changed-file lint and 1,087 existing tests passed. Manual policy checks included missing settings, incomplete reads and a blocked sender last in a 201-sender selection. Signed-in dashboard and hosted MCP verification remain open.

### Dec 24 · Campaign health limits

Local implementation of the pilot thresholds above. Migration 009600 extends the inbound bounce transaction from 006300 and the health calculation from 009100. Inbox sync and the signed Resend webhook retain the existing permanent recipient failure decision. Historical events have no classification. The seven-day window uses at least 20 sends as its denominator. Confirmed campaign hard bounces trigger watch at 1% and pause at 2%. Reported complaints trigger watch at 0.1% and pause at 0.2%. Keep the all-bounce, domain, placement and gradual recovery controls. A lower band can return after 24 hours. An operator should separately pause a campaign requiring manual investigation.

The scheduled health calculation runs every five minutes. The worker and the existing 009000 reservation function check the stored band. The dashboard and MCP inspect_campaign_launch reject a launch when every active sender is paused. Review Deliverability, investigate the source, then inspect again before approval. Mailbox setup flags still describe configuration only. Complaint coverage is limited to Resend webhook events. A missing feed cannot demonstrate a zero complaint rate.

Local verification covered 1,087 existing tests, typecheck and changed-file lint. Disposable Postgres produced watch for one hard bounce among 51 sends and pause at 50. One complaint among 501 sends produced watch and pause at 500. Recovery after 25 hours returned to throttled. Direct checks covered all-paused, mixed and new senders.

Release order is database first. Check lock impact and current assignments, hold dispatch, apply 009600, refresh health and inspect affected mailboxes, then deploy. Verify signed webhook replay, controlled inbox sync, localized dashboard and MCP launch status before releasing the hold. Roll back the app only to a version retaining the Resend restriction. Leave the nullable columns and compatible functions installed. Older webhook writers omit classification. Hosted verification is pending.

### Dec 24 · Contact source and permission at import

The CSV and Excel review screen now offers a source record for newly created contacts. Use one batch per source and permission decision. The optional record includes the source, collection date, two-letter country code, permission category and an evidence reference. Review is the default when recording a source. It creates new contacts with subscription disabled. Consent and other documented permission require a reference. These are declarations. Demail does not verify the evidence, establish a legal basis or automatically authorize outreach by country.

The contacts table keeps the record outside custom fields. The contact page and scoped REST and MCP reads expose it as import_origin. Email changes clear that record and disable subscription for previously documented addresses. Profile updates during re-import preserve the initial record and subscription status. Review applies to new rows only. Existing contacts on the same list can remain eligible. The usual subscription controls still apply, including later changes by authorized writers. This is not a permanent suppression or an approval ledger.

Implementation extends the timezone-aware import from 009000 through migration 009700, using can_write_org from 004510 and existing workspace policies. The shared validator is src/lib/contact-origin.ts. The dashboard contacts actions and MCP import_contacts_csv use the same database operation. The existing worker subscription check and 009000 send reservation exclude unsubscribed contacts. Suppressions and blocked-domain behavior stay independent. No automatic change to imports that omit origin, existing contacts, individual creation or lead discovery.

Apply 009700 before deploying clients that select import_origin. The prior RPC signature remains available. Leave the migration installed on rollback. Check the hosted import screen, scoped agent readback and controlled launch before release. Outstanding work includes consent history, source review for other acquisition paths, country-specific sending rules and legal review.

Local checks passed TypeScript, lint on changed files and 1,087 existing tests. In a disposable PostgreSQL database, re-importing a review contact with a consent declaration preserved the original record and disabled subscription. Changing a documented address cleared its record and disabled subscription. Cross-workspace imports, missing references and a future collection date were rejected.

### Dec 24 · Workspace safety controls

Migration 009800 extends workspace_security, the 003600 blocked-recipient query and the 009000 queued reservation. The owner can pause new campaign reservations, require domain checks within 48 hours and optionally restrict delivery to manager-confirmed countries in Settings → Security. An empty country list keeps the previous behavior. These are operator policy choices. No geography is inferred from email addresses. Pausing cannot recall messages already reserved. DNS record shape does not establish authentication or placement.

On the contact page a manager records a decision, country and evidence reference. This history is independent of subscription and suppression. An import or API subscription update cannot grant manager approval. Withdrawals remain effective even with the country restriction disabled. The history follows the contact and is removed with it. Workspace export includes these records. Imported workspace data cannot restore approvals.

Agents check inspect_campaign_launch and direct members to the dashboard review for blocked recipients. An owner handles settings and managers record evidence outside MCP. Review the audience again before launch. The worker defers restricted submissions, and a database trigger cancels disallowed reservations even for previous workers. Local disposable database checks covered an unrelated owner, missing approval, excluded and approved countries, withdrawal surviving re-subscription, and the workspace pause. Keep schema changes installed on application rollback. If reverting to a version without controls, use the dispatch hold until operators can manage policies again.

### Dec 24 · Pilot operations and evidence

Use [pilot operations](PILOT_OPERATIONS.md) for interviews, demos, written reviews, release checks, a cash and renewal scorecard, and the offline Hungarian supplier comparison. See [hosting estimates](HOSTED_MAILBOXES.md) for optional quote configuration. These tools add no database migrations.

Production read-only snapshot on Dec 24 showed migration 009500, all 11 scheduled jobs present and recent healthy send, sync and warmup heartbeats. Three campaigns were active. Two had incompatible Resend assignments. There were zero active enrollments, queued messages or uncertain sends. Dispatch was open. The backup listing did not establish a recovery point. Verify restore, hold and drain dispatch, reconcile senders and review migrations 009600 through 009800 before rollout. The Dec 24–30 report showed zero paid workspaces and $0 recorded so far. Interviews, margin and renewal intentions remain unmeasured.

Guided AI sequences and single-step drafts reject recognized numeric claims missing from the brief. Campaign review and agent inspection flag figures for human verification. This lexical check can miss wording, HTML and changed context. Verify sources manually. The mailbox planner now checks workspace inventory and shows optional time-limited estimates. No purchasing or provisioning is enabled.

Local production build, TypeScript and 1,088 existing tests passed. Source lint had seven existing warnings. Synthetic checks covered unsupported figures, expired sample approvals, city accents, duplicates and exclusions. Real supplier coverage, live delivery, buyer demand and legal approval remain open.

### Dec 24 · First-sale release checks

The expanded production read-only check found two active campaigns with incompatible assignments and one with no active sender. None of the three had an active, compatible, unpaused replacement in its workspace. There were zero active enrollments and no queued or uncertain attempts. No production settings changed. Resolve assignments, verify hosted recovery and run the [controlled delivery checks](FIRST_SALE_RELEASE_RUN.md#reconcile-a-dedicated-delivery-run) before approving release.

The dashboard, REST and MCP now identify sender issues and unfinished copy. The owner pause is separate from other settings. Local checks covered the three-migration restore, stale hold release, simulated delivery stops, duplicate detection and campaign inspection with mocked workspace reads. These changes use the existing campaign, mailbox, delivery and workspace tables. These sender checks require no additional migration.

### Dec 24 · Scheduler observation

From 11:24:06 to 11:26:17 UTC the production send counter advanced from 37,205 to 37,207, sync from 37,194 to 37,196 and warmup from 37,177 to 37,179. The last run of each worker succeeded at both observations. The active Demail job names and schedules matched the 11 entries in supabase/setup/schedule.sql. Dispatch was open at both samples. Repeat [the scheduler check](FIRST_SALE_RELEASE_RUN.md#verify-the-scheduler-while-dispatch-is-held) under the release hold. No jobs were triggered manually.

The [Hungarian pilot guide](../FIRST_PILOT_QUICKSTART.hu.md) and [English guide](../FIRST_PILOT_QUICKSTART.md) cover mailbox setup, draft inspection, recipient permissions and pausing. The inspection CLI rejected a different workspace and distinguished an actionable handoff from an already active campaign in simulated responses.

### Dec 24 · Renewal feedback and results

The release candidate now has **four pending migrations**, 009600 through 009900. The earlier rehearsal through 009800 remains historical evidence. Apply 009900 before enabling the updated Billing page. Leave this additive migration installed on rollback.

Migration 009900 adds a paid-period summary and optional direct-owner feedback to the manual order flow from 009500. The summary uses workspace campaign messages, linked replies and meeting records, with the exact paid interval as its window. The review question in Settings → Billing distinguishes interest, uncertainty and reasons for declining. It never creates an order or changes service. Agents can review individual campaign outcomes using get_campaign_outcomes and direct the owner to Billing. Feedback and invoice decisions remain with the owner. See [pilot operations](PILOT_OPERATIONS.md#renewal-review) for the reporting convention.

Local checks covered a populated restore through 009900, owner and unrelated workspace reads, second-factor enforcement, stale and repeated decisions, pending and expired orders, exclusion of activity outside the paid period and one current answer per order in the scorecard. The pre-migration production scorecard returned null feedback and no receipts. Verify the signed-in English and Hungarian pages and real payment reconciliation in the controlled release.

### Dec 24 · Sender health during setup and test delivery

The home checklist, automatic draft sender, guided wizard, test selector and mailbox APIs now use campaignSenderAvailable from src/lib/send/provider-policy.ts. It requires active status, a compatible provider and no paused mailbox health band. A missing health row follows the existing worker default. Draft assignments remain editable and can be preserved during recovery. The worker and launch checks remain authoritative. Domain pauses, permission, actual delivery and reply capture need separate review.

GET /api/v1/mailboxes and MCP list_mailboxes expose campaign_health_paused. GET /api/v1/mailboxes/readiness and MCP mailbox_readiness return campaign_sender_id for an available candidate and campaign_sender_issue when none is available. If all compatible active mailboxes are paused, follow review_sender_health to Deliverability and repeat mailbox_readiness after recovery. Keep provider approval and human launch review separate.

Saved-step tests recheck mailbox health on submission. Unibox and saved-step tests now share recipientBlock for exact domain blocks and case-insensitive address blocks. Unavailable suppression data prevents sending. This builds on 000500, 001300 and 008700 with no new migration.

Local verification used simulated transports and workspace reads. A healthy candidate after 100 paused senders was selected. Paused-only results linked to Deliverability. Suppressed domains, addresses, paused health and failed checks made zero transport calls. An expired suppression allowed the mock call. Signed-in provider verification remains open.

### Dec 24 · Prevent a build against the old schema

The [production build check](FIRST_SALE_RELEASE_RUN.md#check-production-schema-compatibility) extends the one-commit deployment deferral on af5e7827f. No schema change or new MCP permission is needed. A metadata query confirmed production at 009500, and a dry run identified exactly 009600 through 009900. In a disposable restore, mocked REST requests backed by service-role SQL checks found six, four, three, one and zero missing projections respectively as the four migrations were applied. Simulated network failures and responses missing REST headers stopped verification. The live Vercel build with the migrated production project remains unverified.

### Dec 24 · Recovery comparison

The [recovery procedure](FIRST_SALE_RELEASE_RUN.md#compare-a-backup-with-a-recovery-copy) uses scripts/pilot-recovery.mjs to compare a source report against a different isolated project before an upgrade. It reads aggregate database state with the operator CLI and grants no MCP access. The production 009500 query returned 25 counts across 18 tables with RLS enabled on all 18. A synthetic archive restore passed and deliberate count drift, same-project comparison, enabled jobs and changed migration history were rejected. After 009900 the report covers 29 counts. A restorable production backup and actual recovery time remain unverified.

### Mailbox selection after provider consent

In Mailboxes, check the per-account campaign label and the workspace candidate count. The dashboard shares the provider rules with REST and MCP. It hides the count if any mailbox, server or health query is incomplete. Follow the campaign issues link to review assignments after connecting an account. Agents repeat `mailbox_readiness` and `inspect_campaign_launch`. These checks do not verify credentials or deliver mail. See `src/app/app/mailboxes/campaign-senders.tsx` and `tests/unit/mailbox-campaign-senders.test.ts`. Live inbox verification remains open.
