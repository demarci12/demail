# Demail release quality

## Demail Next delivery checks

Run commands in `demail-next` using Node 24 and pnpm 12.4.2 with a frozen install. Install the local Git checks with `sh scripts/install-hooks.sh`. The hooks live in Git’s shared hooks directory and skip historical trees without the verifier. The installer refuses custom hooks. Stage only owned changes. Pre-commit checks staged whitespace. Pre-push checks relevant branch updates against the checked-out revision. Local hooks can be bypassed.

Use `npm run verify` for parallel type checking, zero-warning ESLint and Vitest. The report in `.verification/result.json` contains the checked revision, status, timestamp, exit codes, signals and durations. A draft can pass local development checks. Use `npm run verify -- --clean` for final evidence, or let the push hook run it. Compare the report revision with the candidate and reject any result other than verified. This report covers local checks only. Run `sh scripts/test-hooks.sh` to exercise failures in a disposable repository.

The Demail Next workflow runs the same checks, then builds and starts a disposable application with placeholder credentials. The smoke check verifies the revision header, campaign contract, protected-page redirect and rejection of unauthenticated campaign REST, MCP and GET/POST requests to every cron handler. The checks exercise the existing OpenAPI and cron routes without granting any new dashboard, API or MCP access. Keep the signed-in customer journey, provider tests, database recovery and held dispatch checks in the [release run](FIRST_SALE_RELEASE_RUN.md).

Run `npm run verify:build` on a clean candidate with a populated local pnpm store, Google Fonts access and localhost port 3197 available. It archives the committed app, installs offline, exercises the Git hooks and runs the build and smoke checks with placeholder settings in a temporary directory. It rejects revision changes during the run. Use alongside the clean verification report.

After the workflow is available on GitHub and passes, require **Demail Next quality** on main. A local file or report cannot enforce a remote merge rule. Do not promote the deferred pilot as part of CI setup. The production environment separately checks six REST projections for migrations 009600–009900. See `tests/unit/production-schema.test.ts` for missing schema, failed requests and configuration checks.

For read-only worktree triage run `node scripts/worktree-inventory.mjs`. Its private output includes local paths. Ancestry alone does not detect cherry-picked work, ignored files or active agents. Inspect before removing anything.

## Coverage

Run `npm run test:coverage` from `demail-next` for Vitest with V8 coverage. The local verifier and CI also run it. The report includes unimported TypeScript and TSX files in `src` and TypeScript and MJS files in `scripts`. Open `.verification/coverage/index.html` locally. CI uploads `coverage-summary.json` in the `demail-checks` artifact.

The initial coverage gate requires 100% of lines, statements, functions and branches in all API routes, shared API modules and selected campaign, scheduler, poller and dispatch modules. See `vitest.config.mts` for exact paths and whole-project floors. A new route must meet the same gate. When a check fails, inspect the highlighted branch and add an assertion for the behavior it controls.

The first local run with all 41 route files and 19 shared API files fully covered measured 37.49% lines, 36.69% statements, 36.11% functions and 29.00% branches across 530 files. The largest remaining gaps were the send worker, campaign actions and warmup worker. Route tests use simulated dependencies. Real provider delivery, database privileges and signed-in browser workflows still require release checks.

Run `node scripts/check-port-coverage.mjs --check` from a full checkout to verify all legacy manifest paths exist and have exact ledger references. That inventory measures traceability only.

## Historical local baseline

At commit `1feef94cb`, TypeScript and ESLint passed and Vitest passed 814 tests across 40 files. The check used the installed local binaries because the pnpm launcher was unavailable in the shell.

## First release workflow

Prove that a workspace member can connect a mailbox, import contacts, launch a sequence, receive and handle a reply, and see why a follow-up was sent or stopped. Use the existing Warmbly review ledger and tests to resolve behavior questions. Compare the selected Instantly workflows once their acceptance criteria have been recorded.

| Behavior | Local evidence | Release evidence still needed |
|---|---|---|
| Mailbox connection and sync | SMTP and IMAP tests cover transport configuration, cursor reset and message parsing. | Connect a controlled mailbox in staging and verify initial sync, subsequent sync and reconnection. |
| Import and campaign scheduling | CSV mapping, lead, scheduling and branch tests cover individual rules. | Import a small list, launch a campaign and verify the actual provider delivery and recorded activity. |
| Reply and unsubscribe | Inbound classification and unsubscribe ticket tests cover parsing, tenant binding and retries. | Reply and unsubscribe from controlled recipients and verify the deployed worker suppresses the next follow-up. |
| Worker recovery | Local tests establish the baseline above. | Interrupt and retry work around a provider acknowledgement, then verify the visible outcome and confirm there is no duplicate delivery. |
| Workspace isolation | Database RLS and security tests exercise local access boundaries. | Use two staging workspaces and verify that normal product entry points keep campaign, mailbox and contact data scoped to the caller. |

Record the build or commit, environment, test account identifiers and observed outcome for each release check. Use controlled recipients and redact mailbox credentials and message bodies from shared evidence.

## Agent mailbox readiness

`GET /api/v1/mailboxes/readiness` is the first agent-facing setup read. It uses the bearer key's workspace and requires `mailboxes:read`. It returns `state`, `next_action` and `basis` from stored mailbox status. The states are `no_mailboxes`, `no_active_mailbox` and `active_mailbox_available`. Active status is evidence of configuration only. Provider connectivity, campaign sender assignment, and MCP invocation still need verification.

Warmbly reference: the [agent tool port ledger](ledger/go-004-006.md) describes the shared permission boundary. Demail readiness uses the existing API key and workspace database wrappers so an MCP adapter can retain that boundary.

MCP clients that support a custom bearer header can use `/api/mcp` and an API key with `mailboxes:read`. The endpoint uses stateless Streamable HTTP with JSON responses. Discover `mailbox_readiness` with `tools/list` and call it with empty arguments. The API and MCP share the same workspace-scoped readiness read. Verify initialization, listing and the tool call with a real MCP client in staging, including a key without the required scope.

MCP also exposes `list_mailboxes` with the same page size and opaque continuation cursor as the REST mailbox list. Both transports use the existing public mailbox field allowlist and workspace scope. Staging coverage should include a second page, a malformed cursor and an independent workspace.

MCP exposes `list_campaigns` through the same query and projection as REST. Tool discovery filters by API key scope, and calls enforce the same scope again. A key with only `campaigns:read` can list campaigns independently of mailbox access. Verify discovery and denied direct calls with separate mailbox-only and campaign-only keys in staging.

MCP exposes `get_campaign` under `campaigns:read` with the same workspace-scoped lookup and campaign field projection as REST. Verify a known campaign, an unknown ID and a campaign belonging to an independent workspace in staging.

MCP exposes `list_contacts` under `contacts:read`. It shares REST's exact-email normalization, workspace filtering, public field projection and paging. Include email lookup, continuation and permission denial in the staging MCP checks.

MCP exposes `get_contact` under `contacts:read` with the same workspace-scoped lookup and fields as REST. A contact's subscription flag is stored contact metadata. Sending eligibility also depends on suppression and campaign rules. Verify known, missing and foreign contact IDs in staging.

MCP exposes `list_suppression` under `suppression:read` with the REST projection and cursor behavior. Records include expiration and campaign scope. The list shows stored records, while send-time eligibility evaluates each record in context.

MCP exposes `list_labels` under `labels:read` with the same workspace query, projection and pagination as REST. Verify that label IDs returned to agents belong to the authenticated workspace and can be used by existing contact label operations.

MCP exposes `create_campaign_draft` under `campaigns:write` with the REST validation and draft insert. It rechecks the key creator's current role and requires a caller-supplied idempotency key. The existing replay store covers retries after a response record is saved. Simultaneous retries and interruption between insertion and replay recording still need durable deduplication before claiming exactly-once draft creation.

MCP exposes `update_campaign_settings` under `campaigns:write` with current-role validation and the shared REST update. The write only changes supported settings. The replay hash includes the target campaign ID. Verify a partial schedule update, rejection of an invalid combined schedule, and workspace scoping in staging.

Local MCP route smoke verification passed with a mocked Supabase client. It exercised version negotiation, discovery with a mailbox-only key, denial of a direct campaign draft call, and a successful readiness call with the API key's organization predicate. A deployed client and database are still required for staging evidence.

MCP exposes `pause_campaign` under `campaigns:write` with the shared atomic REST transition from active to paused. It rechecks the key creator's current role. Verify that pending scheduler work observes the pause and that already-submitted sends are accounted for separately.

MCP exposes `create_contact` under `contacts:write` with the shared REST schema and workspace insert. Verify normalized duplicates, denied writes after a creator loses write permission, and recovery by email if insertion succeeded before its response was recorded.

MCP exposes `suppress_recipient` under `suppression:write` with the same validation, workspace insertion, and duplicate handling as REST. Verify that a stored suppression blocks a subsequent worker send to the controlled address.

MCP exposes `create_label` under `labels:write` and `assign_contact_label` under `contacts:write`. They share the REST mutations, including duplicate handling and the workspace ownership check for both sides of an assignment. Verify both tools with a limited key and a label from a second workspace.

MCP exposes `update_contact` and `remove_contact_label` under `contacts:write`. They share the REST contact patch and assignment operations. Verify partial updates, duplicate-email handling, and workspace scoping of the contact and label IDs.

The shared API adapter now enforces its 100,000-byte JSON limit while reading the request stream. It stops oversized requests regardless of whether a client sends a Content-Length header. Verify boundary sizes with UTF-8 content and chunked requests in staging.

MCP mutation replay hashes now ignore JSON object field order and preserve array order. Existing replay records remain readable when the original serialized input is repeated. Campaign detail includes the settings exposed by create and update, so clients can verify tracking, holiday skipping and provider matching after a write.

MCP exposes `inspect_campaign_launch` under `campaigns:read`. It shares the dashboard's structural launch rules for email steps, configured senders and forward-only branch targets. An incomplete sequence read reports incomplete coverage. This check is a snapshot of stored configuration. Live sender connectivity and actual send eligibility remain separate.

Campaign launch inspection reports assigned sender count and active assigned sender count. The active count follows the worker's stored-status requirement and adds a diagnostic when every assigned mailbox is inactive. Verify a workspace with an active unassigned mailbox and only inactive assigned mailboxes.

MCP exposes `list_campaign_steps` under `campaigns:read` with workspace and campaign scoping. It reads stored email copy, waits and branch targets in sequence order. Paging follows step position, so restart the listing after a sequence reorder.

MCP exposes `list_campaign_enrollments` under `campaigns:read` with campaign and workspace filtering, stored progression, send timing, and cursor pagination. Verify two pages with tied timestamps and denial on a foreign campaign ID.

MCP exposes `list_campaign_senders` under `campaigns:read` with campaign and workspace filtering. It returns assigned mailbox IDs and stored status. Workspace mailbox configuration and addresses still use the separate `mailboxes:read` tool. Verify continuation and the embedded mailbox lookup against the deployed PostgREST schema.

MCP returns JSON-RPC parse errors for malformed JSON, rejects invalid Origin and protocol-version headers, and preserves the request ID for unexpected tool errors. REST keeps its existing error envelope.

Campaign launch inspection reports total and active enrollment counts and flags an empty or inactive audience. These diagnostics describe whether work is available for sending. The dashboard can still activate a campaign before its audience is enrolled.

Dashboard step edits and the MCP email and wait append share a field validator. All dashboard appends, including branch steps and approved AI drafts, use the same campaign row lock and position allocation as MCP. The dashboard keeps its workspace membership policy, and MCP requires `campaigns:write`.

Apply `20260101005600_append_campaign_step.sql` before deploying these callers. The previous application can run with the migration present, and rows created by the function use the existing step schema. Keep the migration in place on application rollback. Previous application instances still use their original append path during rollout.

An embedded database smoke check applied the migrations and verified positions zero and one across the service and authenticated roles, branch fields, active-campaign and foreign-workspace rejection, and anonymous denial. Verify concurrent appends, concurrent activation and MCP transport in staging.

MCP exposes `enroll_campaign_contacts` under `campaigns:write` for batches of up to 1,000 explicit contact IDs. The organization-scoped draft and paused path in migration `20260101005700_enroll_campaign_draft.sql` shares the dashboard's existing `enroll_contacts` eligibility rules. See the [campaign audience ledger](ledger/repo-003-004.md) for the broader Warmbly rules. Apply the migration before deploying the tool and leave it in place on application rollback. Dashboard enrollment keeps its existing behavior.

The embedded development database verified duplicate, suppressed, unsubscribed and foreign contacts are skipped, foreign campaigns are rejected, active and completed campaigns are rejected, and authenticated database callers cannot invoke the service wrapper directly. Live MCP authentication, replay over HTTP, and sender assignment remain open.

MCP exposes `replace_campaign_senders` under `campaigns:write` for draft and paused campaigns. The dashboard shares the atomic replacement function and keeps its existing campaign-state policy. Apply `20260101005800_replace_campaign_senders.sql` before deploying either caller. Rows retain the existing schema, so leave the migration in place on application rollback.

The embedded development database verified the two caller roles, duplicate IDs, foreign-workspace denial, preserved assignments after a rejected replacement, and the MCP restriction on active campaigns. Live MCP and concurrent replacement checks remain open. See the [campaign data ledger](ledger/repo-003-004.md) for broader sender routing parity.

## First-sale execution checkpoint

Vercel's production alias was rechecked through its deployment API and serves `c94b1650fbea764ed8d59e3c088ee22c5adee168` in Ready state. Production schema, scheduler heartbeats and authenticated MCP remain open.

Warmbly's launch handler in `internal/app/campaign/handlers.go` checks readiness before starting and refuses to start when it cannot read the sequence. Demail now uses one workspace-scoped structural read for dashboard launch, REST resume and MCP inspection. It rejects incomplete graphs and requires an active assigned sender. The dashboard also checks the status update result before recording a launch. Audience diagnostics remain available in MCP, and an empty audience can still be activated so the campaign can wait for leads, as the Warmbly handler describes. Live provider connectivity and concurrency between preflight reads and status updates are still unverified.

OAuth completion follows the failed-attempt capacity rule in Warmbly's `internal/app/mailboxconnect/service.go`. Demail migration `20260101005900_save_oauth_mailbox.sql` commits any public link use, the mailbox row, sealed credentials, and sync scheduling together. Reconnect preserves a paused mailbox and its sync cursor and advances the credential version. Keep the migration installed on rollback, since rows use the existing schema and the previous application still uses its existing callback path. Apply it before deploying the new callback.

The embedded database check proved that a write failure leaves the link usable, a successful save consumes the last slot, a foreign workspace cannot claim it, and authenticated database callers cannot invoke the service RPC directly. It also checked a case-insensitive reconnect preserving the mailbox and cursor. A real Google or Microsoft enrollment and concurrent completion remain release checks.

WB-041 follows Warmbly `internal/app/contact/import.go` lines 273–765 and `internal/app/contactimport/service.go` lines 311–589. Apply `20261229130855_contact_import_checkpoints.sql` before releasing the dashboard import wizard. Each service-only transaction rechecks writer membership and locks one actor/workspace job. The action checks current user permissions including workspace MFA. Contact writes, suppression, label links and counters settle atomically per batch. Only plan and batch hashes, identifiers, timestamps and counts persist in the checkpoint until explicit replacement or account/workspace deletion. The browser supplies pending batches again after reload. There is no background file storage. Verification remains a separate pass. MCP retains its independent 500-row preview and idempotent import path.

The import-plan and import-checkpoint unit tests cover bounded UTF-8 payloads, pauses, concurrent progress, identity and validation. The embedded PostgreSQL import-checkpoint test exercises rollback, replay after a lost response, changed labels and stale restart fencing. Before rollout test parallel sessions and workspace limits on a running Supabase stack.

CSV import now uses workspace-scoped batches through `20260101006000_import_contact_batch.sql`. The add-and-merge path uses the unique normalized email key and updates only supplied profile fields and custom values. It preserves current subscription and verification state for the same address. Active suppression is checked by normalized address using the same expiry rule as enrollment. This continues the audience-import work referenced by Warmbly's `internal/app/contactimport/service.go` and the contact review ledger. Each batch commits before its counts are shown. Durable progress across browser sessions remains open under WB-041.

An embedded database check verified case-insensitive suppressions and conflicts, an unsubscribed contact retaining its state and existing fields, accurate retry counts, foreign-workspace denial, and rollback of a failed batch. Install the additive migration before deploying its caller. Older callers continue to use the existing contact schema.

Campaign send admission now fails closed if the worker cannot read required campaign, suppression, sender-health, send-count or prior-send data. Immediately before provider dispatch it checks the lease and step, campaign status, sender assignment, and the recipient address and eligibility again. Enrollment updates match the claimed lease, step and active status so a stale attempt cannot overwrite an unsubscribe or reply stop. The source reference is Warmbly's `internal/repository/send_admission.go` and worker result handling in `internal/app/worker`. This change has no migration. The provider handoff still occurs outside the database transaction. Warmbly-style durable provider-attempt reservation and recovery from an unknown provider outcome remain open before the controlled pilot.

Campaign delivery records a queued message under the existing unique enrollment-step key before provider handoff. A replay of a recorded acceptance advances using its stored mailbox and send time. An interrupted or uncertain attempt holds the enrollment for review instead of issuing another provider request. Explicit temporary refusals and authentication failures can release the reservation for retry. This follows the reservation and result separation in Warmbly's `internal/repository/send_admission.go` and `internal/app/worker/send_result_report_test.go`. Existing message states and columns are reused.

The campaign sender still needs a controlled interruption test and a provider-side reconciliation workflow. During rollout or rollback, pause the campaign sender and let in-flight requests drain before changing the worker version. Resolve queued reservations before enabling an older worker, because it advances when it sees any existing enrollment-step record. Preserve confirmed records and uncertain reservations during recovery.

MCP exposes `list_campaign_sends_needing_review` under `campaigns:read`. It lists stale reservations and attempts whose acceptance was uncertain, scoped to a verified campaign and workspace. Its response is limited to record identifiers, timestamps and the RFC Message-ID when available. Gmail and SMTP campaign messages now persist the generated Message-ID before submission and use it in the wire message. A matching provider record is evidence for review. A missing record alone does not establish that the message was never sent. This is the inspection step for the evidence-based recovery rules in Warmbly's `internal/repository/unknown_send_resolution.go`. Durable application of operator-confirmed outcomes remains open.

Migration `20260101006100_resolve_campaign_send.sql` implements the operator-confirmed outcome path referenced above. A scoped write key belonging to a current workspace owner or administrator can resolve a drained attempt in a paused campaign using a provider evidence reference. Confirmed acceptance records the provider Message-ID and timestamp. Confirmed non-delivery releases the reservation. Both operations audit the decision in the same transaction, preserve already stopped enrollments and leave the campaign paused. Apply the additive migration before deploying the endpoint. Verified locally with both outcomes, unauthorized and foreign workspace denial, rejection on an active campaign and repeat resolution, and committed audit records. Live provider confirmation and a controlled interruption run remain open.

Migration `20260101006200_commit_recipient_stops.sql` commits unsubscribe suppression, subscription state, and enrollment stops in one operation for both long links and tickets. An opt-out makes an existing temporary suppression permanent. A failed one-click database operation returns a retryable response. Human inbound reply storage now commits stop-on-reply in the same transaction. The sync worker keeps its prior cursor when message persistence fails. Warmbly references are `internal/app/unsublink` and the inbound human-reply distinction in `internal/app/consumer/event_new_email.go`. Existing tokens and the old reply-stop RPC remain compatible. Apply the migration before deploying the sync worker or callback.

The embedded check verified human vs automatic replies, campaign scoping, repeated opt-outs, temporary suppression becoming permanent, and foreign workspace denial. Live inbox delivery, a controlled cursor retry, and complete recovery of bounce side effects remain open.

Inbound bounce ingestion now commits the thread message, delivery event, and confirmed hard-bounce suppression and enrollment stops in one transaction through migration `20260101006300_commit_inbound_bounce.sql`. A replay uses the existing thread-message identity. A bounce can suppress a contact only while the confirmed recipient address still matches. This follows the technical-failure versus genuine no-match distinction in Warmbly's `internal/app/consumer/event_inbound_bounce.go`. Apply the additive migration before deploying the sync worker. Existing rows and older consumers keep their schema. The migration does not reconstruct bounce effects missed before deployment.

The embedded check verified rollback after a forced event-write failure, successful replay, duplicate accounting, changed-address protection and workspace and role denial. Verify mailbox cursor retry and provider bounce delivery in the controlled pilot.

Pilot reporting now has a workspace-scoped MCP read, `get_campaign_outcomes`, under `campaigns:read`. It counts recorded sends, distinct contacts with human replies, and recorded bounce events in an explicit UTC window with an inclusive start and exclusive end. The unsubscribed count is a separate current snapshot of enrolled contacts, including addresses stopped by suppression, with no campaign opt-out attribution. This follows the campaign-scoped activity and separate event timing in Warmbly's `internal/repository/pg_analytics.go`. Use the pilot inbox and provider records to reconcile the deployed totals. Apply `20260101006400_campaign_outcomes.sql` before exposing the new caller. The embedded check covered both window boundaries, repeat replies, auto replies, pending sends, and workspace isolation.

Mailbox readiness now reports configured connection methods and the workspace ID to select before opening mailbox settings. It distinguishes an active connected sender from an active system sender. OAuth consent and SMTP credentials stay in their existing user-facing flows. After the owner or admin finishes, the agent can re-run readiness. A provider connectivity test is still required. The in-process checks covered a workspace with only a system sender, a connected sender, and omission of configuration secrets.

The OAuth save checks the creator's current direct or agency owner/admin role when it commits. This follows Warmbly's `RequirePermission` check in `internal/app/mailboxconnect/service.go`. The embedded check verified that another administrator cannot reuse a link bound to its creator, and that role removal blocks completion while preserving the link's remaining capacity.

Keyed REST and MCP writes use the claim-before-execution rule in Warmbly's `internal/app/idempotency/service.go`. Migration `20260101006500_api_idempotency_claim.sql` adds a nullable claim token to the existing replay table. The first caller records its claim, another request with the same input gets a conflict while the write is pending, and a completed request replays its response. A different payload still returns a key-reuse error. An uncertain server failure retains its claim until normal retention cleanup. Reconcile resource state before issuing a new key after an uncertain failure. Existing completed records remain readable. Older replicas read an existing pending claim as a conflict response, but cannot create claims, so simultaneous writers must use the upgraded handler for this guarantee. Apply the migration before deploying the handler.

Campaign activation now executes structural readiness checks in the database on the status transition, following Warmbly's readiness-before-start rule in `internal/app/campaign/handlers.go`. Migration `20260101006600_guard_campaign_activation.sql` covers dashboard and API updates, including callers from the previous release. It requires an email step, an active assigned sender and forward branch targets. Dashboard launch and pause audit only successful status updates. Apply the migration before deploying the updated actions. The worker still rechecks recipient and sender eligibility before handoff. Concurrent edits from legacy paths that do not lock the campaign remain a separate verification case.

Dashboard step moves and deletes now use the transactional `edit_campaign_step_order` function from migration `20260101006700_edit_campaign_step_order.sql`. It keeps the campaign, step and workspace checks together, following the source scoping in Warmbly's `internal/app/sequence` and `internal/repository/pg_sequence.go`. It acquires the same campaign row lock as append and activation. A move either commits both positions or preserves both original positions. Deleting a referenced step fails before compaction. The embedded check covered rollback of a backward branch, referenced-step rejection, position compaction, and workspace denial.

Install the migration before deploying the dashboard caller. Older callers retain their existing paths. Live concurrency remains open.

Step order changes now preserve progressed enrollments by step identity, following Warmbly's sequence-scoped progress model in `internal/repository/pg_campaign_progress.go`. Existing send keys are remapped to the step's new position in the same transaction so position-based readers can still recognize past delivery. A deleted step's historical keys are retired. A paused enrollment targeting a deleted step advances to its surviving successor. Active or unconfirmed sends must be resolved first.

With migration `20260101006800_reserve_campaign_send.sql`, the worker claims an attempt under the same campaign row lock used by pause and reorder. It checks the unexpired lease, chosen step and sender, exact current recipient address, subscription, and suppression before inserting the reservation. An armed provider call can still finish after a pause. A reservation following a committed pause does not start. Apply both migrations before deploying the worker and keep the existing drain procedure when switching worker versions. The local database checks covered remapped history, held-send rejection, duplicate reservation, stale lease and suppression. A controlled provider interruption remains open.

Campaign admission now counts queued and uncertain attempts alongside confirmed sends. The reservation transaction checks the mailbox's daily budget and minimum gap, the campaign's daily budget, and the shared Resend instance budget before dispatch. It serializes those checks on the campaign and mailbox rows and on the Resend budget lock when applicable. This carries over Warmbly's reservation-based budget accounting from `internal/repository/send_admission.go`. The expanded checks are part of the pending `20260101006800_reserve_campaign_send.sql` rollout. Local coverage verifies pending attempts across multiple campaigns and multiple Resend mailboxes. Warmup and operator sends, the agency-wide pool, and live concurrency remain separate verification cases.

## Integrated pilot database rehearsal

The embedded database rehearsal on candidate `2297cdc94` applied the migration chain and exercised workspace-scoped import, sender assignment, email/wait/follow-up setup, enrollment, activation, lease claim, duplicate-reservation prevention, and the reply, unsubscribe, and bounce stop paths in one run. The fixture started with four addresses and skipped one suppressed address. Reporting matched the three simulated accepted sends, one human reply, one bounce event, and two currently unsubscribed contacts. All three enrollments stopped. A second workspace received no campaign report.

Vercel Preview built the same revision successfully. Its environment configuration was empty when checked. The rehearsal used synthetic provider acceptance and inbound events. The [live release run](FIRST_SALE_RELEASE_RUN.md) still requires isolated Supabase and controlled mailboxes to verify real authentication, scheduler and provider behavior.

Send reservation rechecks campaign weekdays and the local-time start and end using the database clock after admission locks are acquired. The worker also passes the local date it evaluated for scheduling and holiday rules. If the date changed while the tick was running, the next tick evaluates the new day before reserving. This follows the campaign-window rules in Warmbly's `internal/scheduler/campaign_scheduler.go` and `internal/scheduler/helpers.go`. The update is part of the unrolled migration 006800. Confirm the final migration revision in staging before deploying its caller.

Mailbox readiness now includes the best available stored reply-sync evidence for an active connected mailbox. It reports the mailbox ID, provider, and last successful sync time, or asks the operator to check sync if no successful run is recorded. Mailbox listings expose the timestamp per sender. This keeps credential and consent actions in the dashboard, following Warmbly's boundary in `internal/app/aitools/tools_mailboxes.go`. A successful sync timestamp does not prove that the pilot can receive and attribute a controlled reply. The pilot run still needs that check. No new migration is required.

Migration `20260101006900_campaign_dispatch_hold.sql` adds a private, instance-level campaign dispatch hold. Both schedulers reach the same database claim, so a held instance returns no new campaign work regardless of which scheduler calls it. The hold also blocks the upgraded worker from reserving an item it had already claimed. Existing provider outcomes can still be recorded while held. See the [pilot release run](FIRST_SALE_RELEASE_RUN.md) for the operator procedure. The existing claim signature and default sending behavior are preserved. Older workers can finish previously claimed work, so drain them before switching versions.

The dispatch hold also covers the legacy `claim_due_enrollments` fallback through the same private database function. The older function still skips campaigns with branch steps. This preserves the hold when falling back or rolling back to a version that uses that claim. The embedded check used both entry points and verified that an ordinary workspace member cannot toggle the instance control.

Migration `20260101007000_finish_mailbox_sync.sql` commits the mailbox sync cursor, retry state, and dashboard evidence together, provided the worker still owns the live workspace-scoped lease. This fences out expired work and work from before a reconnect. OAuth and SMTP reconnect clear successful-sync evidence and preserve the cursor. Apply the migration before deploying its caller. The previous application can use the same tables and claim signature, but a drained switch is needed to enforce lease fencing for every running worker. Confirm a fresh recorded sync and a controlled inbound reply after reconnect in staging.

Migration `20260101007100_save_smtp_mailbox.sql` commits the SMTP mailbox, sealed login, TLS server settings, and sync reset in one transaction. It rechecks current workspace or agency owner/admin authority at commit. A reconnect keeps the same mailbox and its paused state and cursor. The worker reads settings and ciphertext together under one database snapshot, retaining the existing credential format. This extends the Warmbly mailbox onboarding guarantees from `internal/app/mailboxconnect` and `internal/app/mailcred` to the SMTP path. Apply migrations 007000 and 007100 before deploying the caller. A controlled SMTP and IMAP connection still needs live verification.

MCP launch inspection now returns the current campaign status and, when its structural checks pass for a non-active campaign, a dashboard approval handoff with the review path and workspace ID. Dashboard launch and pause explicitly require workspace write access. This follows the human launch handoff in Warmbly's `internal/app/aitools/tools_campaigns.go`. Structural checks and the handoff do not attest provider delivery or approve a launch. No new migration is required.

Pilot launch inspection now reports total enrollments, active enrollments, and how many active recipients are currently blocked or eligible. Migration `20260101007200_campaign_audience_readiness.sql` derives those counts from one database snapshot and reuses the dashboard review's existing unsubscribe, suppression and verification rules. Only aggregate counts reach MCP. If every active recipient is blocked, the agent receives an explanation instead of the approval handoff. This follows the campaign audience review in Warmbly's `internal/app/campaign/handlers.go`. Apply the migration before exposing the new caller.

The public OpenAPI route now renders from the configured app URL or a relative server URL, independently of Supabase credentials. REST and MCP reject missing or malformed bearer credentials before constructing the Supabase client. The in-process checks covered a preview without database configuration and a configured canonical API URL. Preview routing can be smoke-tested without issuing a workspace key. Authenticated tool calls still require isolated Supabase configuration.

The setup screen now checks that the configured app URL is an HTTPS origin without embedded credentials, a path, query or fragment, and rejects common loopback and wildcard addresses. This carries forward the app URL checks in the [Warmbly doctor review](ledger/gap-006.md). The controlled release run must still verify that the origin serves the intended deployment and that emailed links reach it.

The Resend webhook accepts signed `email.received` events for an explicitly configured receiving address. It matches the fetched reply to an SMTP campaign message and the workspace contact before reusing the inbound store and stop-on-reply behavior, following Warmbly's inbound consumer in `internal/app/consumer/event_new_email.go`. MCP outcomes use the same stored replies. Confirm the selected inbox emits the event and keeps the original outbound Message-ID on a live reply before marking this path verified.

On December 4, 2026, the controlled production campaign recorded three accepted SMTP sends, three stored outbound Message-IDs, and three distinct counted open events. One recipient confirmed inbox delivery. A separate production database transaction with synthetic recipients verified that a human reply stops enrollment, an automatic reply leaves it active, an unsubscribe suppresses and stops the recipient once, and a confirmed hard bounce suppresses and stops the recipient with one event on replay. The transaction rolled back and left no fixture. Live webhook, one-click link, and provider bounce delivery still need their own checks.

The deployed one-click ticket route was then exercised with a disposable production workspace. A GET left the enrollment unchanged, an expired ticket returned HTTP 400, and the valid POST and replay both returned HTTP 200. The contact became unsubscribed, the active enrollment stopped, and only one suppression existed. After cleanup the same ticket returned HTTP 400. This checks live ticket redemption independently of link generation in an outgoing message.

The production click endpoint returned HTTP 404 for an invalid signature. A separate rollback-only database check recorded a counted click against a synthetic sent message and verified the campaign, workspace, recipient and destination attribution. A click on a signed link from a delivered message is still open.

MCP now exposes `import_contacts_csv` under `contacts:write`. It reuses the dashboard parser and import RPC, follows the merge and row validation behavior in Warmbly's `internal/app/contactimport/service.go`, and reports created, updated, suppressed, invalid, and duplicate counts. The agent can import up to 500 rows in one atomic request and reuse its idempotency key on retry. Install migration `20260101007400_mcp_contact_import.sql` before deploying the caller. The dashboard permission and existing records are preserved.

MCP `export_contacts_csv` uses `contacts:read` and the dashboard export columns, with the same spreadsheet formula escaping used by the dashboard and the CSV safety rule in Warmbly's `internal/app/contactimport/service.go`. It returns one workspace-scoped cursor page at a time. When joining pages, keep the header from the first page.

The production SMTP test report for December 4, 2026 UTC was reconciled through `get_campaign_outcomes`. It returned three sends, zero human replies, zero bounce events and zero currently unsubscribed contacts. All three enrollments completed and the UTC window ending on December 4 returned zero sends. The temporary read-only key was revoked and rejected afterward. Reply and bounce counts still need positive provider events in the live rehearsal.

MCP mailbox readiness now identifies the available reply transport for its selected active sender. A Resend SMTP connection without inbound settings asks for Resend inbound configuration. An SMTP connection without either IMAP or that webhook asks for IMAP. Configured Resend inbound still calls for a controlled reply test, following Warmbly's explicit setup handoff in `internal/app/aitools/tools_mailboxes.go`.

The deployed send-review flow was exercised with a paused production fixture. MCP listed both uncertain attempts, and a read-only key was denied resolution. The API recorded synthetic provider acceptance without changing an already stopped enrollment. It released the second reservation after synthetic rejection and made that enrollment retryable while keeping the campaign paused. Replaying the first resolution returned success without an extra audit entry. The fixture and keys were removed. The provider-side interruption and reconciliation test is still open.

MCP `resolve_campaign_send` shares the REST resolution service and the database checks for a paused campaign, current workspace owner or administrator, and valid provider evidence. The client must obtain the operator's confirmation and reuse the idempotency key and evidence when retrying. This follows the evidence requirements in Warmbly's `internal/repository/unknown_send_resolution.go`. No schema change is required.

Shared client reports now follow Warmbly's portal report links (`portal/` `/r/$token`). A writer creates a read-only link from a campaign's Client reports section, for that campaign or for every campaign in the workspace, with an optional 7, 30 or 90 day expiry, and can copy or revoke it there. `/r/<token>` opens without a sign-in, reads through the service role, shows the agency branding from Settings > Branding, and is `noindex`. It shows only counts over a 7, 30 or 90 day UTC window: sent, unique opens, replies, reply rate, positive replies (threads whose intent is interested or meeting) and meetings booked (not canceled), reusing `loadWorkspaceAnalytics`. Unknown, revoked and expired tokens all return not found. Creation and revocation write `report_link.created` and `report_link.revoked` audit rows. Apply `20260101008000_client_reports.sql` before deploying. The pglite migration chain and the RLS suite cover the table; the public page and the agent path (an MCP tool to create a link) are not yet verified or built.

## Pilot upgrade rehearsal

Run `npm test -- tests/db/pilot-upgrade.test.ts` for the local rehearsal. It creates two workspaces at 009500, populates synthetic data, archives and closes the source, then opens the archive in a separate in-memory database. Each step through 009900 checks dispatch hold preservation and runs the production projection checks against service-role SQL with a simulated REST response. The expected missing projection counts are 6, 4, 3, 1 and 0.

The suite covers a historical bounce, a paused sender, permission changes and a paid order. It checks owner feedback retries, stale decisions and isolation. The test grants no new agent access. A hosted restore rehearsal, real PostgREST schema refresh, signed-in review and provider evidence remain separate requirements in the [release run](FIRST_SALE_RELEASE_RUN.md).

## Complete report totals

Campaign branch and rule results, warmup history, deal tasks, won and lost deals and stage counts use `src/lib/read-rows.ts`. The first page requests an exact count. Missing counts, inconsistent pages, errors or more than 50,000 rows produce an unavailable result. The dashboard suppresses the affected totals and hides stage deletion when its deal count is unknown. A truncated board also suppresses the open value. Pagination does not freeze concurrent changes across requests. No agent scope or API contract changed. See `tests/unit/read-rows.test.ts` for page boundaries, empty results, overflow and failure cases.

## Reply reporting and shared reports

The shared reports above and the signed-in analytics page both use `loadWorkspaceAnalytics`. Filter the inbound reply join by workspace and campaign before pagination. A positive reply is a distinct thread with a human reply in the UTC window and a current interested or meeting label. A later outbound message does not qualify the thread. Automated intent is a signal for review, not a confirmed qualified conversation. This differs from MCP `get_campaign_outcomes`, which counts contacts. No new MCP data or permission is needed.

The aggregate reply projection skips subjects, sender names and addresses. A failed meeting count displays as unavailable. A missing selected campaign in Analytics never silently changes to the workspace total. `tests/unit/analytics-report.test.ts` covers the Supabase request shapes, paging, deduplication, navigation fallback and report output using fixtures. On staging, compare authenticated and public reports against the same controlled campaign with an interested reply and a later outgoing message.

### Campaign review completeness

The signed-in review, launch action, REST readiness and MCP `inspect_campaign_launch` share the saved email and variant projection from `src/lib/campaign-copy-review.ts`. Migration 001500 limits each step to unique labels B through Z. Require a complete email count and nested variant list, ignore inactive alternatives and repeat the copy check before changing status. A failed or truncated copy read stops launch. Retry the review after restoring access. The status change still uses the database guards.

The dashboard and agent checks reuse each distinct set of required merge fields within one request, with at most five lookups in flight. Only the dashboard displays recipient details. An inconsistent audience summary produces an incomplete agent result with no launch handoff. Run `npm test -- tests/unit/campaign-copy-review.test.ts` for simulated read failures, status write counts, bounded lookups and aggregate output. These fixtures never contact a provider.

## Send worker regression checks

Run `node_modules/.bin/vitest run tests/unit/send-tick.test.ts` to exercise `src/lib/send/run.ts` with simulated Supabase responses and mail providers. The scenarios cover suppression, sender eligibility, pinned threads, permission and capacity holds, lease loss, confirmed rejections, uncertain outcomes and failure to persist acceptance. The coverage gate requires every worker line and function, 99% of statements and 93% of branches. No mail is sent by these tests. They do not establish atomicity across overlapping database transactions or delivery through a real provider.

## Contact import and export

WB-040 follows the preview and mapping checks in `internal/app/contact/import.go`. Demail validates mappings in `src/lib/csv.ts`. The dashboard reviews the parsed file in memory and clears the review when a new file is selected. MCP uses `src/lib/api/contact-import.ts` for both preview and commit. The preview fingerprint detects input changes and grants no authorization. See the [pilot workflow](../FIRST_PILOT_QUICKSTART.md) for scopes and retries. The existing import RPC remains the write boundary. No new migration is needed.

WB-042 follows `internal/app/contact/export.go`, `internal/models/contact_export.go`, `internal/repository/pg_contact.go` and the Warmbly contacts export dialog. Demail's `/app/contacts/export` requires the existing workspace session and second-step confirmation. The dashboard binds the active workspace to the download and refuses unresolved filters. A checked selection of up to 50 distinct IDs is intersected with the current filters. Missing selected contacts or exclusion labels abort the download. It pages through `contacts_search` with the list filters. It retains up to 50,000 rows or 24 MiB of serialized row data and encodes the output in chunks. CSV includes 200 custom fields and Excel includes 191 alongside the nine standard columns. JSON preserves nested custom fields. Truncated files use a partial filename and a visible count warning. Narrow the filters and retry. Concurrent edits can shift rows across pages. The download does not provide a database snapshot. Agent exports retain the existing `export_contacts_csv` scope and cursor contract.

Local evidence includes `contact-import-preview.test.ts`, `mcp-route.test.ts`, `xlsx.test.ts` and `contact-download.test.ts`. The tests cover the row limit, malformed and conflicting records, input changes, filter errors, cancellation, formula safety and an Excel round trip. Before release, exercise the authenticated dashboard on mobile and desktop, verify Excel compatibility and repeat maximum-size exports with real tenant data in controlled staging.

## Filtered contact labels

WB-039 follows Warmbly's `internal/app/contact/selection.go` (`ResolveSelection`) and `internal/app/contact/handler.go` (`BulkUpdate`). The dashboard form in `src/app/app/contacts/filtered-label-form.tsx` and the MCP tools share `src/lib/segments/filtered-label.ts` and the invoker-rights function in `20261229124239_filtered_contact_labels.sql`. Install this migration before releasing the UI and tools. Older clients can continue using checked rows. Roll the application back first if withdrawing the function.

The preview and write resolve the same list filters through `contacts_search`. At least one filter is required. More than 1,000 matches before exclusions stops the operation. The fingerprint binds the workspace, target, operation, filters, selected IDs and changes. Applying a stale preview fails. A successful response reports the changed row count. The dashboard requires a writable current workspace. MCP requires `contacts:write` and the normal write claim. Other bulk operations retain their existing permissions and checked-row scope.

Local evidence includes `tests/db/filtered-labels.test.ts`, `tests/unit/contact-bulk-actions.test.ts` and `tests/unit/mcp-route.test.ts`. Check authenticated large lists, concurrent edits and role changes on staging before rollout. Adding or removing labels may trigger existing workspace automations.
