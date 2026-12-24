# Hosted mailboxes and regional prospecting

## Release contract

An owner should be able to ask Claude or the CLI for five named addresses, review the cost and DNS changes, approve once, and return after a provider delay to five connected inboxes. A separate approval enables warmup. A campaign remains a draft until launch approval. The first release uses a domain the customer already owns. Registration is a separate purchase.

The existing $99 order covers 30 days of assisted outreach with customer mailboxes. Hosting, registration and paid data are unpriced. Keep their purchase controls unavailable until actual costs, limits, support, renewal and cancellation terms have owner approval. Do not promise inbox placement.

## 1. Plan addresses and verify ownership

Implemented in `src/lib/mail/plan.ts`, the English and Hungarian `/app/mailboxes/plan` screen, `POST /api/v1/mailboxes/plan`, MCP `plan_mailboxes` and `scripts/plan-mailboxes.mjs`. Managers can preview in the dashboard. Workspace keys need `mailboxes:read`. No provider mutations, billing, domain claims or persistent jobs occur here.

Use a workspace API key in DEMAIL_API_KEY through your secret manager. Set DEMAIL_URL for another HTTPS installation and DEMAIL_DKIM_SELECTOR for a known selector.

```sh
node scripts/plan-mailboxes.mjs example.hu anna peter sales
```

For Claude, call `mailbox_readiness`, then `plan_mailboxes` with the following arguments. Repeat after the owner publishes the returned TXT record. Do not reuse a REST idempotency key across DNS rechecks.

```json
{"domain":"example.hu","names":["anna","peter","sales"],"selector":"selector1"}
```

The service adapts Warmbly `internal/pkg/domainproof/domainproof.go` and the binding case in `domainproof_test.go`. Demail uses its own purpose, host and token format. A mailbox key rotation changes the proof, requiring republication. Public TXT values are challenges, never credentials. Recheck independently before any future write. A timeout is inconclusive. The existing `src/lib/deliverability/dns.ts` checks record shape. An explicit selector limits this planner to that selector. MX presence, SPF syntax and DKIM discovery cannot establish alignment or actual delivery.

Local verification covered normalized names, invalid inputs, workspace separation, simulated TXT publication and a mismatched selector. Live domain control and delivery remain open.

## 2. Connect one hosting provider

**Dependency.** Choose the authorized hosting account and one controlled domain. Confirm its API supports creating, inspecting, suspending and recovering an account, SMTP submission, IMAP, DKIM publication and the intended sending use. Record per-seat cost, quotas, provider region and support contact. Use a staging tenant for acceptance.

1. Add tenant-scoped managed domains, provisioning jobs and per-address operations. Keep provider IDs separate from local mailbox IDs. Enforce unique provider domain assignments and one active operation per normalized address. Exclude secrets, ownership proofs and paid entitlements from imports.
2. Store provider credentials in server configuration. Require a direct owner with current MFA and a fresh TXT check for the exact domain. Reject existing addresses, expired quotes, cross-workspace references and capacity overruns before queuing work.
3. Return a quote binding workspace, provider, domain, names, tax, currency, recurring cost and expiry. Require owner confirmation in the dashboard. Issue a durable job ID and audit the actor. Repeating the same request returns that job. Changed inputs invalidate approval.
4. Implement a bounded worker with leases and per-address states for pending, creating, waiting for DNS, connecting, active, review and cancelled. Reconcile using the provider operation ID after timeouts. Never recreate, adopt or delete an ambiguous seat. Report successful and failed addresses separately.
5. Probe both servers through `src/lib/mail/smtp/connect-mailbox.ts`. Preserve its encrypted credential storage and audit trail. Block reconnecting an unrelated existing sender. Keep new mailboxes paused until verification. Provide password reset and an authenticated handoff to webmail when supported.

**Acceptance.** Create two controlled accounts. Interrupt one response and resume without duplicate charges. Confirm the provider inventory matches the workspace, both logins work and another workspace cannot inspect them. Suspend one, stop its queued sends and verify the other remains usable. Deletion requires separate confirmation and a retention decision.

## 3. Publish and verify DNS

Use a zone-scoped provider connection. Read the zone, compare its authoritative records to the hosting provider's exact MX, SPF, DKIM and DMARC requirements and display a before/after diff. Flag existing MX routing, multiple SPF records, redirects, stronger DMARC policies and selector collisions for human review. Keep unrelated TXT records intact. Require separate confirmation for mail routing changes.

Bind approval to the zone and existing record versions. On drift, discard approval and refresh. Save provider record IDs, previous values and operation IDs. Re-read authoritative and recursive answers with bounded retries. Roll back only records still matching the job's writes. Check a controlled message's authentication results and reply before marking sending ready. A DNS status alone never authorizes launch.

## 4. Domain purchase and renewal

After hosting works on an existing domain, add a registrar adapter for availability, quotes, registration, status and renewal. Show registration eligibility, registrant handoff, first-year and renewal totals, expiry and auto-renew choice. Enable a suffix only after the registrar's requirements are supported. Verify .hu separately. Recheck the price on approval and reconcile uncertain transactions with the registrar before retrying. Never infer purchase approval from a planning request. Verify availability races, rejected payments, delayed activation, transfer-out and renewal reminders in a sandbox.

## 5. Agent setup, warmup and campaign handoff

Extend the existing MCP route, REST services and CLI with proposed operations to quote, inspect and resume a job. Return the required owner action, its authenticated URL, job ID, per-address state and next check time. Never return credentials. Separate inspection from spending, DNS changes and sending. Recheck permissions after every handoff.

Use the current warmup scheduler only with at least two active consenting workspace inboxes and IMAP support. Show health, limits, pause reasons and placement observations. Verify a controlled reply pauses a sequence, an opt-out blocks future sends and disconnecting a sender stops work. Require the existing campaign readiness review and explicit launch consent. Measure bounces and replies separately from provider acceptance.

## 6. Hungary first, then CEE

The current `/app/leads` page and `src/lib/leads` implement provider searches and saved workspace results. `lead_provider_readiness` reports configuration. A maintained regional directory requires a separate licensed feed.

- Start with one licensed Hungarian company source. Record permitted uses, provenance, source ID, collection and refresh dates, retention and deletion obligations. Keep sources disabled until reuse and outreach terms are reviewed.
- Normalize company identifiers by country, preserve accents, support accent-insensitive search and store city, county, industry, website and business contact channel. Deduplicate by registry identity before domain matching. Review uncertain matches.
- Import incremental batches into staging. Compare additions, changes, expired records and duplicates before publishing a version. Keep private customer notes and exclusions workspace-scoped. Apply suppression on import, export, enrollment and send.
- Verify Budapest and one regional city against a reviewed sample. Report coverage, duplicates, freshness, missing fields and cost per usable record. Test removal and reimport. Expand one country at a time after the same checks.

## Release and rollback

Ship read-only planning first. Gate each provider independently. No production purchase, DNS update, external test mail or campaign launch belongs to deployment verification without explicit authorization. For provider incidents disable new jobs and preserve reconciliation, existing inbox access and customer export. Reconcile outstanding charges and affected customers before resuming. For the planning release revert the application commit only. It adds no tables or workers.

## Read-only seat estimates · Dec 24

The dashboard, REST, MCP and CLI show workspace inventory per requested address. A configured address may be inactive. An unconfigured address could still exist at the provider. Any unknown lookup suppresses pricing. Only unconfigured seats enter the estimate. The server accepts an optional DEMAIL_HOSTING_PREVIEW value with this illustrative format.

```json
{"provider":"Example","monthly_seat_cents":500,"setup_cents":1000,"currency":"USD","valid_until":"2027-01-01T00:00:00Z"}
```

Use a reviewed quote only. Amounts are hundredths of USD, EUR or HUF. Setup applies once. Missing, invalid and expired terms suppress the estimate. purchase_enabled stays false. Before enabling any provider, complete the written review in [pilot operations](PILOT_OPERATIONS.md) and the controlled checks above.
