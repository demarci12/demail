# Demail product goals

See the [90-day business and development plan](90_DAY_PLAN.md) for current priorities, owners and release criteria.

Build Demail as an agent-first outreach SaaS on Next.js, Vercel and Supabase. Use Resend for Demail's transactional email. Campaigns send through the customer's connected mailboxes.

## Product scope

The [Warmbly component inventory](WARMBLY_COMPONENT_SCOPE.md) defines the full takeover scope. Every listed component is a Demail deliverable. The [first-sale priorities](FIRST_SALE.md) define the initial paid pilot and the delivery order.

- Preserve every Warmbly product capability and operational lesson across the agreed source scope. Native iOS is excluded from the current port. Keep compatibility, tenant isolation, consent, sending limits, suppression, recovery and workspace data portability in the port criteria.
- Reuse Warmbly code, tests, schema contracts and documentation wherever they fit. Carry over observable behavior and failure handling when a component needs a different implementation.
- Add selected capabilities from Instantly and Emailchaser using Demail's own design. Record an explicit acceptance criterion for each addition before counting it toward parity.
- Make customer workflows configurable by AI through MCP. The agent should discover requirements, check readiness, apply authorized changes, verify the result and resume after any provider consent or other required human action.

## Architecture

Dashboard, REST API and MCP tools call the same application services. Enforce workspace scope, permission checks, input validation, suppression and audit behavior there. Use stable operation identities for retryable writes. Keep secrets out of tool results and logs.

Keep long-running work in durable jobs. Return a job ID and status for operations that finish asynchronously. Represent required user actions explicitly so an agent can resume the same operation. Use existing authorization for consequential actions such as starting sends and spending money.

## Coverage and evidence

Use the [port map](README.md) as the index. Use its package maps, file ledgers and coverage gaps together with the Warmbly source review. The source review is one inventory. A path missing from it can still have evidence elsewhere in the port map.

For each capability, record the source entry points and tests, the Demail implementation and the verification evidence. Track implementation, MCP access and verification separately. Include settings, defaults, scheduled behavior, error and retry cases, and deployment or rollback constraints. Record every source inventory exclusion with a reason. Treat an unverified claim or missing implementation as open work.

Start with mailbox setup, contacts, campaign launch and reply or unsubscribe handling. Use the [release quality checklist](RELEASE_QUALITY.md) for controlled end-to-end checks. Then expand across the existing port map until every capability is accounted for.
