# Demail first-sale priorities

Target one founder-led paid pilot for a small B2B outreach team using its own mailbox. Assume assisted workspace provisioning and manual invoicing for the pilot. Support one production-proven mailbox provider first, chosen with the pilot customer. New integrations, automation, and self-serve billing can follow observed demand. The [full takeover scope](WARMBLY_COMPONENT_SCOPE.md) remains the product roadmap.

## What must work before charging

1. **Production readiness.** The Vercel deployment, Supabase schema, scheduler, and provider credentials must agree. Verify the deployed commit, migration history, job heartbeats, and a production smoke test. An operator must be able to identify a stalled job and pause sending.
2. **Customer access and sender setup.** The buyer can sign in to a scoped workspace, connect a real mailbox, complete provider consent, run readiness checks, and send a controlled test message. An agent can explain missing prerequisites and resume setup after consent.
3. **Campaign setup.** Import a small contact list, handle duplicate and invalid addresses, preview a personalized email, configure one follow-up, assign the mailbox, and inspect launch readiness. The agent can complete the supported setup with scoped credentials and safe retries. An authorized user approves launch.
4. **Safe delivery and replies.** A scheduled campaign runs within its window and caps. The team can see what was sent, answer a reply, and confirm that replies and unsubscribes stop follow-ups. Verify suppression, duplicate prevention across a worker retry, and pause behavior.
5. **Price and support.** Agree a pilot price, scope, sending limits, support contact, and onboarding schedule. Send the invoice and provision access. Capture a basic outcome report with sent, replied, bounced, and unsubscribed counts. Agree how the customer gets their contacts or data back.

Run this journey with a controlled inbox before onboarding the buyer. Record the deployment SHA, schema checks, MCP results and operator actions in the [release checklist](RELEASE_QUALITY.md). Local tests and a successful build are useful evidence for their respective checks.

## Priority for every component

| Component | Priority | First-sale scope or reason to sequence later |
|---|---|---|
| Mailbox onboarding | P0 | One provider path from consent to verified test email. Add vendor imports, public SMTP links and more providers as the pilot requires. |
| Sender accounts and domains | P0 | Connect and assign a sender, show health, and provide domain-authentication guidance. Custom tracking domains can follow. |
| Contacts and lists | P0 | CSV import, dedupe, verification outcomes, suppression, and a basic export. Rich segmentation can follow. |
| Lead discovery and enrichment | P2 | Pilot customer supplies their contacts. |
| Campaigns and sequences | P0 | Email, one wait and follow-up, personalization preview, enrollment, review, launch and pause. Branches, variants and social can follow. |
| Sending and scheduling | P0 | Timezone/windows, caps, safe retries, scheduler health and sending pause. |
| Warmup | P1 | Offer once verified with customer-owned accounts. Pilot starts with an established sender and agreed pacing. |
| Deliverability and suppression | P0 | Baseline readiness checks, bounce handling, unsubscribe and suppression, plus enforceable guardrails. |
| Unified inbox | P0 | See replies and send a reply. Verify stopping follow-ups. Advanced classification can follow. |
| Engagement and website tracking | P1 | Open, click and website insights can follow. Reply and delivery events ship with the core workflow. |
| Social outreach | P2 | Separate provider workflows and recovery requirements. |
| Accounts and workspaces | P0 | Sign-in, workspace isolation, owner access and supported recovery. Expand role and SSO options after the pilot. |
| Agency and white-label | P2 | Reprioritize when a buyer needs multi-client management. |
| Public client portal | P2 | Onboard the pilot in the regular workspace. |
| Reports and analytics | P0 | Campaign counts and status sufficient to review a pilot. Shared reports, PDFs and schedules can follow. |
| Forms and lead capture | P2 | CSV import supplies the first audience. |
| CRM and integrations | P2 | Reprioritize a named CRM integration when the first buyer requires it. |
| Automations and notifications | P1 | Core stop, suppression and operator health behavior ships at P0. Expand customer-configurable automation after the pilot. |
| Billing and credits | P0 | Quote, invoice and provision the paid pilot. Self-serve checkout, entitlements and usage billing can follow. |
| Partners and resellers | P2 | Additional identity, billing and provisioning model. |
| Store and purchased mailboxes | P2 | Bring your own mailbox for the pilot. |
| Workspace portability | P1 | Basic CSV export and support-assisted access plan at P0. Full workspace export, import and migration remain required for takeover. |
| AI assistant and tools | P1 | Pilot can use an external agent through MCP. Built-in drafting and enrichment are later enhancements. |
| MCP and agent APIs | P0 | Discovery, setup, readiness, verification and retry for the customer workflow. Show explicit handoffs for consent and launch. |
| Public API and webhooks | P1 | Shared scoped services and MCP access at P0. Broad REST coverage and customer webhook setup follow demand. |
| CLI and self-host installer | P2 | The first offer is hosted. Maintain self-hosting as a takeover deliverable. |
| Documentation and public site | P0 | One accurate offer page, quickstart and support contact. Full marketing site and demos can follow. |
| Control plane and dashboard | P0 | Workspaces, contacts, mailboxes, campaign state, and operator visibility. |
| Execution plane | P0 | Reliable sending, sync and jobs with leases, retries, dedupe and provider caps. |
| Fleet and operator console | P1 | Operator health and pause controls at P0. Dedicated fleet management can follow. |
| Data and infrastructure | P0 | Verify production schema, configured providers, backups, logs, scheduler and recovery. |
| Security and reliability | P0 | Workspace isolation, scoped credentials, consent and audit, deployment compatibility and an incident recovery path. |

**P0** is required for the proposed paid pilot. **P1** follows the first sale or moves forward if a buyer specifically requires it. **P2** belongs to later expansion and full Warmbly parity.

See the [detailed development plan](FIRST_SALE_DEV_PLAN.md) for Warmbly source references, dependencies, and acceptance checks.

## Implementation order

- Verify the production schema and scheduler and apply the sender-assignment migration before releasing its caller. Run authenticated MCP and dashboard smoke checks.
- Close the gaps found by running mailbox connection, contact import, draft setup and campaign readiness end to end. Reuse the same service rules for the dashboard and MCP.
- Verify controlled launch, reply, suppression and retry behavior. Publish the scoped offer and onboard the first customer.
