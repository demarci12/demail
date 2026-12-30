# First-sale release run

Use the existing Demail Supabase project, a disposable workspace and inboxes that the pilot operator controls. Record the deployment SHA, Supabase project reference, workspace ID, UTC reporting window, timestamps, and resulting counts. Use test API keys with only the required workspace scopes. Keep credentials, bearer tokens, and message bodies out of the evidence.

## Prepare and deploy

The December 24 pilot integration and the follow-up integration of delivery checks through `9fe8159a2` use the same Vercel ignoreCommand matching the exact subject of the release deferral commit. Verify the canceled build for each integration. A different commit subject builds normally. **Before the next production-triggering main push**, verify recovery, hold dispatch, review assignments and compare the remote ledger through `20261228101014_campaign_review_guards.sql`. The December 28 check found 009600 through 009900 applied. The older migration range in the ignoreCommand is a literal build marker. It does not describe the current database. Remove the one-time ignoreCommand in the next release commit after the checks below. Keep the candidate off production until that point.

1. Confirm the Vercel project uses `demail-next` as its root. Verify that the deployment and Supabase project are the intended environment. Compare the entire migration ledger to the candidate tree, including 005600 through 007400 for MCP, onboarding, recovery, reporting, send admission and CSV import.
2. Verify a restorable backup and rehearse recovery in isolation. Review affected sender assignments. On the existing project with migration 006900 installed, set the database dispatch hold and drain sends **before applying migrations**. Run the [pilot readiness check](PILOT_OPERATIONS.md#release-and-reporting). Confirm the hold, zero queued or uncertain attempts and the expected migration difference. Resolve unexpected differences and unhealthy jobs first. Apply the reviewed migrations in order. Repeat readiness checks before deploying the candidate. Keep the hold through signed-in review and sender reconciliation. Leave compatible migrations installed on rollback.
3. Use a protected Vercel Preview for signed-in checks once its Supabase connection is available. Verify the served SHA and sign-in redirect. Keep scheduled traffic pointed at the existing production URL when Preview shares the Supabase project. Use [Setup and upgrade](../../README.md#setup) for the production promotion, then verify the scheduler while dispatch is held.
4. Sign in as the pilot workspace owner or administrator and connect one Google, Microsoft, or SMTP mailbox. Save the verified connection method and test delivery outcome. Add an independent workspace and read-only key for isolation checks.

## Verify sender editing before release

The eight column probes cover the earlier pilot migrations, import checkpoints and CRM cursor columns. Before promotion, require empty pending and unexpected lists from pilot-readiness.mjs. Confirm the ledger includes `20261228101014` (review guards), `20261229124239` (filtered labels), `20261229130855` (import checkpoints), `20261229203312` (CRM cursor) and `20261230110420` (variant history). Column probes cannot detect missing RPCs. Verify the review, filtered-label and variant removal functions on a disposable workspace and refresh the REST schema cache if needed. The dashboard calls `save_reviewed_senders` with the sorted prior assignments. With dispatch held, open the same disposable draft in two tabs, change the sender in one and save the old selection from the other. The stale tab must request a reload. Confirm the first selection survived. Verify that only an explicit confirmation clears the whole list. Save and review must return to the same campaign without activating it.

Check that REST resume and dashboard launch remain blocked during the hold. MCP `inspect_campaign_launch` must report `dispatch_status: held` and no launch handoff. Check the active campaign inventory before lifting the hold. Rollback can leave this migration installed. Older clients still use the original replacement function and lack the stale-form check.

## Compare a backup with a recovery copy

Capture the source report at the backup boundary. Keep this aggregate file private. The report contains a project reference, migration versions and counts. It cannot restore a database. The commands require a Supabase CLI session with read access to both projects.

```sh
node scripts/pilot-recovery.mjs capture SOURCE_REF > /private/path/baseline.json
node scripts/pilot-recovery.mjs compare RESTORE_REF /private/path/baseline.json
```

Before restoring, isolate the destination from production networks, provider credentials and outbound requests. Prevent scheduled jobs from running at startup. Never attach the production app to the copy. Confirm the destination project independently, keep campaign dispatch held there, disable its Demail schedules and confirm the CLI target. The report is read-only. It cannot impose isolation.

The recovery and readiness commands require the CLI to return the matching target project. The scripts reject incomplete counters, duplicate worker samples and partial restore projections. CLI errors are withheld from the aggregate output. Run `npm test -- tests/unit/pilot-evidence.test.ts` to simulate missing metadata, wrong projects, invalid counts and an active scheduler. Agents may review these aggregate results without additional workspace access. The operator must independently verify the backup and isolated destination.

Compare **before** upgrading the copy. The tool requires the same migration history, matching aggregate counts, row-level security on the checked tables, no queued or uncertain messages, a held destination and no active Demail schedules. Exit 2 flags differences or outstanding checks. Exit 1 means evidence could not be collected. The tool expects Supabase migration and cron metadata, including cron.job. Exclude credentials and raw customer data from the release record.

Counts can differ if production accepted writes between capture and backup. Reconcile differences against the exact recovery point. Matching counts cannot prove row contents or access rules. Independently document backup identity, recovery interval, restore duration, application access, encrypted credential usability, object storage and a controlled tenant isolation check. Only then proceed to the upgrade rehearsal.

## Check production schema compatibility

For the December pilot, the reviewed baseline is 009500. Run the Supabase CLI from demail-next. Use the actual target project reference and confirm the environment in the output.

```sh
supabase db push --remote=PROJECT_REF --dry-run --skip-vault
```

On Dec 24 the linked production dry run listed only campaign_health_limits (009600), contact_import_origin (009700), campaign_permissions (009800) and pilot_feedback (009900). No seeds or roles were listed. Reconcile any difference with the migration ledger. Verify backup recovery and hold dispatch before applying changes.

The production build in next.config.ts calls scripts/production-schema.ts during the Next production build phase when VERCEL_ENV is production. It uses the configured Supabase server key for eight HTTPS HEAD requests. Each checks columns needed by the release. Response bodies, keys and URLs are excluded from diagnostics. A missing column, failed request or response without the expected REST range header aborts the build. Investigate the project URL, service role access and REST schema cache before retrying. Do not send credentials in support reports.

This check runs at build time only. Local builds and previews without VERCEL_ENV=production skip it. Promoting an existing preview can bypass the production build step. Always run the full release checks against the intended database before promotion. Column visibility cannot establish that functions, triggers, backups, sender policies or the release hold are correct.

## Production preflight · 30 December 2026

At 09:59–10:02 UTC the production alias pointed to `d7de4a599`. The linked database was at `20261228101014`. The dry run listed only the three December 29 migrations, with no seeds or roles. Review the thread_messages index write lock before applying. The pending checkpoint migration now checks inherited agency access. If an environment already applied the earlier definition, reconcile both import functions before promotion.

The send, sync and warmup counters each advanced twice in 129 seconds with dispatch held at both samples. No queued or uncertain sends appeared. All three campaigns were paused. The two active Resend SMTP mailboxes provided zero eligible outreach senders. Connect a compatible mailbox before a controlled pilot. The linked report showed no listed backup or PITR. Verify hosted recovery availability with the operator. Repeat checks against the release candidate after migration.

## Local upgrade rehearsal · 24 December 2026

At candidate 644695ce6, a disposable PGlite database built through 009500 contained an active campaign, mailbox, step and enrolled contact. Using the fixtures from tests/db/lead-timezone.test.ts, dispatch claimed nothing while held before and after applying 009600, 009700 and 009800 in sequence. The existing subscription remained enabled with no invented import origin. After lifting the local dispatch hold, the original enrollment was claimed. Workspace pause and then missing country approval each rejected reservation. A manager decision for HU permitted one reservation. Retrying the same lease failed and exactly one queued row existed. No provider was called.

This covers a synthetic upgrade only. Hosted lock timing, restore, delivery and provider retry remain open. After replacing incompatible senders in the dashboard or through replace_campaign_senders, repeat mailbox_readiness and inspect_campaign_launch before human review. Keep unresolved campaigns paused.

## Verify the signed-in design

On Preview commit `ed9d78187`, `/api/v1/openapi.json` returned HTTP 200 and documented the reply-thread endpoint, cursor and `campaigns:read` scope. The endpoint returned Demail's JSON HTTP 401 without a key. The inbox returned HTTP 500 and the deployment logs identified missing Supabase URL or key configuration. This confirms route deployment and credential enforcement. Signed-in dashboard and scoped API reads still need a configured deployment.

After adding the linked Supabase project's public URL and publishable key to `first-sale-preview`, Vercel rebuilt the same commit and the inbox reached Demail's sign-in page. The owner and viewer checks still require authenticated sessions. Scoped REST and MCP reads also require a server-side database connection.

On Preview commit `47ad500a3`, direct requests to Lead Finder, Mailboxes, CSV import, Campaigns, and Unibox all reached Demail sign-in. For signed-in visual verification, also check that the lead map center and radius preview match the search form, map pins open the intended result, CSV steps receive keyboard focus, and campaign breakdown metrics agree across narrow and wide layouts.

The public landing page at commit `e985b6774` rendered locally in Chromium at 390 and 1440 pixels without horizontal overflow. The landing headline and sign-in link were present. This check covers the public page only.

Check the centered sign-in and signup forms at the same widths. Verify locale switching, password-manager field labels, inline notices, and the return to the requested workspace route after sign-in.

Open a protected campaign or inbox URL while signed out. The sign-in form should retain the original local route and its filters. Use an account with workspace access to verify that signing in opens the requested page.

The local Chromium check rendered sign-in at 390 pixels and signup at 1440 pixels without horizontal overflow. Both displayed the expected heading and password autocomplete hint. The sign-in form retained the requested campaign route. The check used placeholder Supabase configuration and did not submit either form.

1. Use desktop and mobile widths in one disposable workspace. As owner, open mailbox setup, import a controlled CSV, open the campaign launch review, and inspect results and inbox. Keep the campaign in draft during this check. Compare the saved email preview and missing-field warnings against MCP for the same campaign.
2. Sign in with a separate user assigned the viewer role in the same workspace. Confirm they can inspect the campaign and results. Check that mailbox connection, contact import, campaign approval and inbox reply actions are unavailable. Verify that directly opening the SMTP connection page returns the viewer to Mailboxes.
3. Switch to an independent workspace and open the disposable campaign URL. Record the outcome with the served SHA, role and viewport width.

## Pause and drain campaign dispatch

After migration `20260101006900_campaign_dispatch_hold.sql` is installed, an instance operator can pause both the Supabase cron path and the Vercel fallback through the database:

```sql
update public.campaign_dispatch_control set held = true where singleton;
select held from public.campaign_dispatch_control where singleton;
```

Wait for prior send calls to finish, including requests that started before the hold, and review outstanding reservations. Keep the hold across deployment and rollback. On the intended app version, check the send heartbeat and resolve any uncertain attempts before clearing the hold. Clear it explicitly with `update public.campaign_dispatch_control set held = false where singleton;` and verify the next tick. The hold covers campaign dispatch. Mailbox sync and other scheduled jobs continue.

### Verify the scheduler while dispatch is held

Use the same project and candidate for both samples. The read-only CLI rejects a different commit, duplicate workers or mixed timestamps. Missing counters and stale or future runs cannot establish progress. See `tests/unit/scheduler-observation.test.ts` for simulated evidence. This operator check adds no MCP permissions. With the dispatch hold in place, run the first command and save its JSON output privately. The readiness check can exit 2 while issues remain. Run the second command between two and ten minutes later. Keep the two outputs separate.

```sh
node scripts/pilot-readiness.mjs PROJECT_REF > /private/path/baseline.json
node scripts/pilot-readiness.mjs PROJECT_REF /private/path/baseline.json
```

Check that all three counters advanced, the latest successful runs occurred after the baseline and both samples show the hold. Confirm the hold stayed in place between observations using the operator change record. The comparison checks the scheduled expressions in supabase/setup/schedule.sql against active jobs. It does not expose job commands, secrets or callback URLs. Investigate extra jobs, timing differences or stale workers before releasing the hold.

To inspect the counters directly, record a baseline from the linked database and repeat this query after two scheduled minutes without triggering either route manually.

```sql
select job, runs, last_run_at, last_ok_at, last_ok
from public.cron_heartbeats
where job in ('send', 'sync')
order by job;
```

Both job counters should advance and both latest runs should report success. The Vercel daily fallback cannot establish minute-level scheduler readiness. If the counters stall, inspect the staging scheduler's HTTP results and the Vercel route logs. The scheduler needs access through any Vercel Deployment Protection as well as a matching Demail cron bearer secret. A redirect to Vercel sign-in or a cron authorization error fails this check. Record the status and UTC timestamps without copying response headers or secrets.

## Set up the campaign through MCP

1. Initialize `/api/mcp` and confirm tool discovery reflects the key's scopes. Use `mailbox_readiness` before and after the provider handoff. Confirm the workspace ID matches the workspace selected in the dashboard.
2. Import a small CSV containing controlled recipients, a duplicate, and an invalid row. Suppress one controlled address using a normal product entry point. Check the import counts and verify that the suppressed address cannot be enrolled or sent.
3. Create a campaign draft, append an email, a wait, and a follow-up, assign the connected mailbox, and enroll only the controlled contacts. Use `inspect_campaign_launch`, then compare the same campaign in the dashboard. Verify sequence and sender order using the listing tools.
4. Retry a completed write with the original idempotency key and payload. Verify it returns the same result. Send two overlapping requests with the same unused key and verify only one mutation runs. Confirm an independent workspace and a read-only key cannot mutate the pilot campaign.

## Send, interrupt, and recover

1. Have the authorized user launch the campaign in the dashboard. Observe provider delivery and record the time, recorded send count, and the next step. Check that the campaign stays within its send window, minimum gap, and configured budget.
2. Reply from one inbox, unsubscribe from another using the message link, and use a controlled hard-bounce fixture for a third. Verify that each applicable enrollment stops, that automatic replies behave as configured, and that replaying the sync fetch does not double-count the bounce.
3. With a controlled test campaign and sender, interrupt only that send between provider submission and result persistence. Confirm there is one reservation, a retry cannot dispatch the same step again, and the enrollment appears in `list_campaign_sends_needing_review`. Pause the campaign. Obtain provider confirmation before recording a resolution with the documented send-review endpoint. Confirm the audit entry and verify that already-stopped enrollments stay stopped.
4. Run `get_campaign_outcomes` for the same UTC window and reconcile recorded sends, unique human replies, and bounce events against observed provider and inbox events. Open Campaign replies from the results page and compare thread IDs and status with `list_campaign_reply_threads`. Open a thread, return through its Campaign replies link, and confirm the same campaign is selected. Verify that a key from the independent workspace receives a not-found response for the campaign. Compare the current unsubscribed-audience snapshot separately. Export the controlled contacts and verify their workspace and expected fields.

Give the pilot operator the customer quickstart in [English](../FIRST_PILOT_QUICKSTART.md) or [Hungarian](../FIRST_PILOT_QUICKSTART.hu.md) with the signed scope, workspace invitation, and support contact after the controlled run passes.

The local MCP route probe for Preview commit `9beeab7bb` observed tool discovery with `campaigns:read`, two pages of equal-timestamp thread metadata, a tool-level error for a foreign campaign, and a JSON-RPC permission error for a key without the required scope. The probe used a mock database response. Record signed-in and provider-backed results separately during the controlled run.

## Release decision

Proceed when each step has recorded evidence, database and scheduler checks are green, and the customer has a verified mailbox, agreed price and scope, and support contact. Invoice and provision the pilot only with the agreed customer terms. Use the [release checklist](RELEASE_QUALITY.md) for known open cases and [development plan](FIRST_SALE_DEV_PLAN.md) for the corresponding Warmbly source paths.

## Find blocked senders before rollout

The read-only pilot-readiness script now includes active campaigns without an active sender, assignments with a provider conflict, campaigns where all compatible senders are health-paused, and campaigns without a compatible, active, unpaused mailbox in the same workspace. The last count can overlap the others. It measures configuration only.

In Campaigns, look for the warning under the campaign name. REST campaign lists and MCP list_campaigns include sender_issue. For no_active_sender or replace_provider, pause affected campaigns and use mailbox_readiness and list_mailboxes to identify a permitted replacement. Check health_paused in Deliverability. For check_settings, verify SMTP configuration and retry the lookup. A partial batch produces check_settings. Completed campaigns skip inspection. An empty issue does not establish launch readiness.

Check the workspace selection before connecting a mailbox. Use the dashboard to edit paused campaigns. MCP replace_campaign_senders accepts drafts and paused campaigns. Recheck the campaign after any assignment change. Use a fresh idempotency key for changed inputs. Workspace owners can pause reservations immediately under Settings → Security. The separate release action requires the version of settings shown to that owner. Saving DNS or country settings never clears a hold. The instance dispatch hold remains independent.

## Inspect without launching

Use MCP inspect_campaign_launch or GET /api/v1/campaigns/{id}/readiness with campaigns:read. Both use the same inspection. For the CLI, supply DEMAIL_API_KEY through the secret manager and set DEMAIL_URL to the intended HTTPS deployment.

```sh
node scripts/inspect-campaign.mjs WORKSPACE_UUID CAMPAIGN_UUID
```

The CLI verifies the returned workspace and campaign. Exit 2 means the result has no actionable handoff or checks did not pass. Fix problems and inspect again. unfinished_copy identifies the email step and variant with placeholders. Review figures_to_verify and personalization_warnings even when structural checks pass. Only a person approves launch. REST resume now checks the email graph, active senders, workspace policy and unfinished copy before updating a paused campaign. The worker reads sender health with the assignment, checks domain pauses by workspace and defers on incomplete thread history.

## Reconcile a dedicated delivery run

Use one new disposable campaign for the three scenarios below. Use a separate campaign for interruption and recovery. Install the reviewed migrations first. Enable stop on reply. Provide enough time between the first and second email for evidence to arrive. Use only controlled fixtures and keep mock events out of production. Confirm the provider supports the intended test. Place the following values in a private JSON file outside Git. Each scenario value is a distinct Demail contact UUID.

```json
{
  "project":"PROJECT_REF",
  "workspace":"WORKSPACE_UUID",
  "campaign":"CAMPAIGN_UUID",
  "reply":"REPLY_CONTACT_UUID",
  "unsubscribe":"OPT_OUT_CONTACT_UUID",
  "bounce":"HARD_BOUNCE_CONTACT_UUID"
}
```

Run `node scripts/pilot-delivery.mjs /private/path/run.json` after the initial events and again after the follow-up window. The Supabase CLI reads the entire campaign in one snapshot. Exit 2 indicates incomplete evidence or a failed check. Require three enrollments, at least two email steps, one recorded send per contact, and no queued or failed attempts, duplicate sent steps or recorded complaints. Each recipient must be stopped with no next send. The reply requires a linked inbound reply. The unsubscribe and confirmed hard bounce require permanent suppression and a disabled subscription. Review the provider log independently for actual receipt, duplicates and delivery timing. A clean database alone cannot establish those facts.

### Rehearsal evidence · Dec 24

In isolated PGlite, the source database at 009500 was closed and its data archive restored into a separate instance. The active campaign, enrollment and hold survived. All three upgrades and reservation checks passed after restore. A stale release matched zero rows and a current release preserved the DNS requirement. A separate three-recipient simulation exercised the inbound reply trigger and apply_contact_unsubscribe from 006200 and commit_inbound_bounce from 009600. The report rejected missing events, passed all three simulated stops and rejected an injected repeated send. No live inbox, production restore or signed-in preview was used.

## Find and review sender issues

Use Campaigns → Active → Sender issues. The filter keeps your search and status. Review the indicated campaign, mailbox settings or Deliverability page. A link never pauses, launches or changes a sender. An authorized operator decides whether to pause an active campaign before editing. The dashboard inspects the loaded campaigns, warns about a truncated list and renders 50 matches per page. For large workspaces, page through the API until there is no next cursor.

The campaign search in `internal/app/aitools/tools_campaigns.go` is tracked in [gap 004](ledger/gap-004.md). Demail keeps its existing pagination limits. REST GET `/api/v1/campaigns?status=active&query=Pilot` and MCP `list_campaigns` accept an optional status and literal case-insensitive name query (100 characters). Keep filters unchanged while following the cursor. A `campaigns:read` key receives an optional `sender_handoff` with the workspace, dashboard path, suggested action and retry tool. No mailbox host, secret or write permission is added. Recheck the assignment and run `inspect_campaign_launch` after remediation. An empty issue is not launch approval.

Tests in `tests/unit/campaign-sender-handoff.test.ts` exercise both routes with mocked PostgREST, including scope denial, partial reads, pagination and unsupported inputs. `tests/unit/campaign-list-page.test.ts` renders English and Hungarian results with synthetic workspace data. `tests/db/smoke.test.ts` checks PostgreSQL literal matching. Verify real PostgREST joins, signed-in navigation and a second workspace in staging.

## Delivery evidence checks

Use a dedicated control campaign whose first email step is common to all three inboxes. Keep the step and sender records until verification ends. The report now checks the step ID and requires an inbound reply dated after delivery as well as a matching stored reply. A bounce must have a permanent bounce suppression for this campaign created no earlier than the send. The CLI requires a matching Supabase project reference and prints aggregate counts and issue codes only. Check the first-step assignment and timing if a scenario is unverified. For duplicate steps, complaints or unresolved attempts, keep dispatch paused while checking provider evidence.

The local suite `tests/db/pilot-delivery.test.ts` runs the same query against synthetic rows created through the migration chain. It checks reply and unsubscribe stops, duplicate bounce ingestion, a wrong step, a stale reply, a repeated send and a different workspace. This operator-only report does not grant API or MCP access. Provider and inbox evidence remains outstanding.

### Local agent rehearsal before the controlled run

Run `npm test -- tests/db/sequence-plan.test.ts tests/unit/campaign-brief.test.ts tests/unit/guided-audience.test.ts`. The rehearsal uses the MCP request handler with simulated identity, idempotency storage and REST transport over local Postgres. It creates a draft, resumes a Hungarian five-step sequence, repeats writes, assigns a simulated mailbox, excludes an opted-out contact, previews the first personalized email and checks the dashboard approval handoff. It verifies zero stored sends. The SQL functions for sequence append, assignment, enrollment and readiness run against local migrations. No hosted account is used.

For controlled testing repeat with the intended workspace and authorized test data. Save the aggregate result and campaign reference privately. Record a failure if interrupted setup creates duplicate steps, an altered sequence proposes another append, a withdrawn contact is treated as eligible, or approval is bypassed. Provider consent and delivery evidence remain separate checks.
