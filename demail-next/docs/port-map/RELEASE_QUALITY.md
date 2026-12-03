# Demail release quality

## Local baseline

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
