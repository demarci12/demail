# Operating the Demail pilot

Use with the [90-day plan](90_DAY_PLAN.md). Keep buyer notes, evidence, workspace IDs, quotes and inputs in a private folder outside Git. Run commands from demail-next. No command here sends mail, provisions accounts or collects money.

## Interview and demo

Recruit through introductions and invitations to speak. Aim for ten interviews each with recruiters, software agencies and teams seeking managed setup. Use the same questions in each group. Draft invitations for a permitted channel follow.

**HU** Szia [név]! Azt kutatom, hogyan jutnak el a magyar B2B csapatok egy céglistától az első érdemi beszélgetésig. Mesélnél 15 percben a legutóbbi kampányotokról? Nem kell ügyféladatokat megosztanod. Ha érdekel, a végén megmutatom, hogyan működik a Demail.

**EN** Hi [name], I’m studying how Hungarian B2B teams go from a company list to a useful conversation. Could you walk me through your last campaign in 15 minutes? There’s no need to share customer details. I can show you Demail afterwards if you’re interested.

| English | Magyar |
|---|---|
| What triggered the last campaign? Who ran it? | Miért indítottátok a legutóbbi kampányt? Ki vitte végig? |
| Where did the list come from and who approved its use? | Honnan volt a lista, és ki hagyta jóvá a használatát? |
| Which steps took longest? What did software and staff time cost? | Melyik lépés tartott a legtovább? Mennyibe került a szoftver és a munkaidő? |
| What happened after someone replied or opted out? | Mi történt, ha valaki válaszolt vagy leiratkozott? |
| How many qualified conversations resulted? How did you count them? | Hány érdemi üzleti beszélgetés lett belőle? Hogyan számoltátok? |
| Who decides what you buy next and when? | Ki dönt a következő beszerzésről, és mikor? |

Before pitching, record an anonymous interview ID, date, segment, current tool, actual spend, hours, blocker, decision maker and next step. Count a qualified demo once per buyer with an active need and spending authority. Record objections verbatim where permitted.

1. Ask the buyer to describe a target company. Use fictional records and a draft. Time the same task in their existing tool and Demail. Record missing features, elapsed minutes, usable companies and preference.
2. Show mailbox readiness, permission evidence, a rejected contact and a copy preview. Ask the buyer to find and correct an unsupported figure. Show the human launch decision and stop there.
3. Offer the assisted 30-day pilot for $99 with their own mailbox and permitted list. Explain manual invoicing, no automatic renewal and separate costs for future services. Ask who would approve it and on what date. Record interest separately from an order. Complete the [controlled release](FIRST_SALE_RELEASE_RUN.md) before accepting money.
4. Review outcomes on days 7 and 21. Ask what changed and which conversations progressed. On day 27 ask for an explicit renewal decision. At expiry record payment, delay or reason for leaving. If 15 qualified demos produce no buyers, revisit the offer before adding infrastructure.

## Written review requests

**Counsel draft** Please review our Hungarian B2B pilot separately for company inboxes, named work contacts and sole traders. For each channel and purpose, identify required permissions, evidence, notice timing, objection handling, deletion and retention periods. Review the roles of the customer and Demail, subprocessors, international transfers, tracking, AI processing, enrichment, export and resale. Please mark each use approved, conditional or excluded and provide the approved notice, terms and data processing agreement. Include a decision date, scope, expiry and review owner.

**Provider draft** Please confirm in writing whether the described audience, volume, automatic follow-ups, tracking and warmup are permitted. Identify excluded uses, abuse contacts, complaint telemetry, limits, regions, domain proof, SMTP and IMAP support, account recovery and cancellation. Quote setup, monthly and renewal costs, taxes, minimums and refunds. Specify how to reconcile a lost creation response without a second charge.

Keep both drafts unsent until authorized. Record each response privately with document version, approved countries, source categories, conditions, reviewer, evidence ID and next review. For the pilot, enable owner pause before setup, require fresh DNS and enter only reviewed countries. An empty country list disables that restriction. Keep the pause on for unresolved uses. Verify suppressions and withdrawal separately.

## Release and reporting

With the Supabase CLI authenticated to the intended project, run

```sh
node scripts/pilot-readiness.mjs PROJECT_REF
node scripts/pilot-scorecard.mjs PROJECT_REF 2026-12-24 2026-12-31
node scripts/pilot-scorecard.mjs PROJECT_REF 2026-12-24 2026-12-31 /private/path/week.json
```

Readiness exits 2 for open checks. Confirm a restore in isolation even if the backup list is populated. Compare the candidate Git commit with X-Demail-Revision on GET /api/v1/openapi.json after deployment. The header uses DEMAIL_RELEASE_SHA or VERCEL_GIT_COMMIT_SHA. Missing or stale metadata needs investigation. Verify actual behavior separately.

The reporting window is UTC, end exclusive. Use cumulative dates for the 15-demo decision. The database supplies settled order records, including closed paid orders. Reconcile them against receipts. Renewals count the next payment on or after expiry before the reporting cutoff for orders expiring during the window. Reconcile early repurchases manually. Activity is limited to paid service intervals. Workspaces with sends are a proxy for launches. Bounces include all types. Usage counters cover whole workspace days. Confirm qualified conversations and campaign launches separately.

The operator scorecard uses the paid cohort from `scripts/scorecard-queries.mjs`. Workspace send percentage uses all covered workspaces, including customers who paid before this window. Renewal percentage uses expired orders. A missing denominator returns null. Acquisition spending and contribution after acquisition appear separately only with full ledger coverage. Check the missing cost count before using those figures.

The read-only CLI requires a matching project reference and validates cohort totals, counters and the latest answer per order. A failure emits no partial scorecard. Run `npm test -- tests/db/scorecard.test.ts tests/unit/pilot-scorecard.test.ts` for the local SQL and simulated CLI checks. Agents may summarize the aggregate output. Keep the workspace breakdown and ledger private. No API or MCP permission changes are required.

Set DEMAIL_PRIVATE_BREAKDOWN=1 only in a private terminal to obtain workspace IDs. Supply every covered workspace in costs_cents. The following fictional ledger uses USD cents except for minutes and counts. Replace all values with measurements. Omit the ledger when discovery data is unavailable. Omit a workspace cost entry if incomplete. Missing costs suppress aggregate margin. Use full pilot windows to compare cash contribution with the 70% target. Acquisition is separate.

```json
{
  "start":"2026-12-24","end":"2026-12-31",
  "interviews":{"recruitment":1,"software":1,"services":1},
  "qualified_demos":1,"renewal_intentions":0,"qualified_conversations":1,
  "costs_cents":{"12345678-1234-4234-8234-123456789abc":{
    "ai":100,"enrichment":200,"infrastructure":100,"mailboxes":0,"domains":0,
    "processing":300,"support_minutes":30,"hourly_rate":3000,"acquisition":500
  }}
}
```

## Hungarian source comparison

After rights review, run `node scripts/compare-hu-sources.mjs /private/path/comparison.json`. Use opaque company IDs consistently across suppliers. Keep names, email, personal records and keys out. Review references are operator attestations. Confirm independent evidence for the reference sample and each supplier. The fictional example illustrates the schema.

```json
{
  "review_ref":"sample","approved_for_comparison":true,"expires_exclusive":"2027-03-01",
  "max_age_days":60,"excluded":[],
  "reference":[{"id":"a","city":"Budapest"},{"id":"b","city":"Győr"}],
  "sources":[
    {"name":"one","review_ref":"r1","approved_for_comparison":true,"expires_exclusive":"2027-03-01",
     "sample_cost_usd_cents":150,"rows":[{"id":"a","city":"Budapest","business_verified":true,"verified_on":"2026-12-20"}]},
    {"name":"two","review_ref":"r2","approved_for_comparison":true,"expires_exclusive":"2027-03-01",
     "sample_cost_usd_cents":200,"rows":[{"id":"b","city":"Gyor","business_verified":false,"verified_on":null}]}
  ]
}
```

Remove excluded IDs from the sample. Coverage includes ambiguous matches. A usable match requires a unique record, matching city, independent verification and a recent date. Inspect both regions separately. Zero usable records gives an undefined unit cost. Validate each source on the same business mix before a purchase. Comparison rights alone grant no outreach, import or resale approval.

## Renewal review

On day 27, ask the workspace owner to open Settings → Billing and compare the period’s sends, distinct replying contacts and campaign meetings with the agreed objective. A booking is counted when created during the paid window, excluding canceled meetings and no-shows. Confirm actual conversations and held meetings separately. Owners may update the answer during the paid period. If two owners disagree, a stale submission prompts a review. Repeating the current answer records no duplicate.

The scorecard reports owner_feedback using the latest answer submitted per order inside the selected UTC window. Use a cumulative window for the pilot review. Do not add weekly answers together or combine them with interview-based renewal_intentions. The same owner can appear in both. Null means the feedback migration is unavailable. Zero responses means the feature is present and no answer was recorded in the window. Only settled follow-on orders count toward renewals. Review price, results, setup, timing and other objections before changing the offer.

The owner export includes order references, answer history and timestamps through workspace row policies. It omits the author ID. Responses are separate from invoices and never start a second paid period.

### CLI evidence identity

The linked CLI 3.4 returns SQL rows in JSON and identifies the target in a separate diagnostic line. Backup responses include a JSON target. Readiness, recovery, scorecard and delivery scripts use `scripts/operator-evidence.mjs` to validate the project. SQL may use a single matching CLI target banner when the JSON target is absent. Conflicting, duplicate and unrecognized banners fail closed. Backup evidence requires the JSON identity. No recipient data or diagnostic output is copied into the error. Run `npm test -- tests/unit/pilot-evidence.test.ts tests/unit/pilot-scorecard.test.ts tests/db/pilot-delivery.test.ts` before using a new CLI version.

### Active sender inventory

The read-only readiness result includes `providers`. Each group reports active mailbox count, technically compatible non-paused candidates, paused mailboxes and distinct active campaigns using the group. One campaign may appear in several groups. Resend identities, Resend SMTP, missing SMTP hosts and unsupported providers cannot supply a campaign sender. A technical candidate still needs provider permission, working credentials and controlled tests. No hostnames, addresses or workspace IDs appear in this breakdown.

Use the dashboard campaign sender filters and MCP `list_campaigns` within the affected workspace to review assignments. Check `mailbox_readiness` and obtain consent before changing a sender or pausing a campaign. The operator report neither changes the assignments nor authorizes dispatch. The query in `scripts/pilot-inventory.mjs` works across migrations 009500 to 009900. Run `npm test -- tests/db/pilot-inventory.test.ts tests/unit/pilot-evidence.test.ts` to verify count consistency, isolation and both schema states.

### Paused campaign follow-up

The same report separates `paused_campaigns` from active release blockers. Each paused campaign counts once by assignment status and once by next action. An incompatible assignment takes priority over healthy senders in a mixed set. `unassigned` means no active sender is assigned. `health_paused` means every assigned active sender is compatible and paused for health.

| Next action | Operator or agent workflow |
|---|---|
| `connect` | No compatible active mailbox in that workspace. Use `mailbox_readiness` and ask the mailbox owner to connect an account. `workspaces_to_connect` counts distinct workspaces in this group. |
| `health` | All compatible active mailboxes in that workspace are paused for health. Review Deliverability before reassignment. |
| `reassign` | A technical candidate exists in that workspace. Inspect the proposed sender list and confirm the replacement before saving. |
| `review` | Existing assignments include a candidate and no incompatible active sender. Run `inspect_campaign_launch` for current audience, copy and dispatch checks. |

These totals are informational. A paused campaign never resumes as a result of a readiness check. The operator report omits account identifiers. The dashboard and MCP retain workspace access checks. The local inventory test covers multiple campaigns in one workspace, a separate workspace with candidates, mixed assignments, health recovery and exclusion of drafts.
