# Demail port build plan

Scope includes the feature list in [Kiro steering](../../../.kiro/steering/features.md) and the applicable legacy behavior in the [port maps](README.md). iOS is out of scope. The steering status marks describe the legacy product. Use the current Next.js source and tests to establish which behavior has already been ported.

| Order | Work | Acceptance evidence |
|---|---|---|
| 1 | Finish the first parity fixes for CSV import and display names. Review the completed ledger branches and integrate those that pass. | Legacy test cases pass through the supported entry points. The ledger coverage script records progress. |
| 2 | Prioritize delivery and reply correctness. Port bounce classification and suppression rules, then review tracking classification, unsubscribe compatibility and warmup pacing against the legacy rules. | Legacy fixtures pass. Existing links and stored data remain usable during rollout and rollback. |
| 3 | Expand the existing developer API and webhooks, then layer MCP and CLI on the same workspace scopes. | Scope, cursor, idempotency and webhook tests cover each added route. |
| 4 | Close the CRM, reporting and agency gaps. Start with contact activity and client reports, then add the remaining adapters and team reporting. | Tenant-scoped access and data portability are covered. Reports and adapters have tests for retries and duplicate events. |
| 5 | Complete the remaining channel, automation, AI, public-tool, localization and operations work. Break each category into separately reviewable releases. | Each steering item has a current code reference and verification evidence. Metered actions and external sends follow configured consent and limits. |

Use at most three workers at a time. A change gets an independent review before integration. Keep the [test gaps](TEST_GAPS.md) and [coverage gaps](COVERAGE_GAPS.md) current as their underlying checks change. Review ledger decisions separately from executable behavior and record any approved scope change.

A release wave is complete when the accepted patches are integrated, typecheck and lint pass, and existing and newly requested tests pass. For hosted releases, verify the production schema, apply the required migrations in order, deploy the reviewed revision, update the scheduler when needed, and verify the affected flows. Record the commit, migration versions, deployment link, and remaining gaps in the handoff.
