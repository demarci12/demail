# Review fixes for HubSpot push, Sync now, the AI base URL check and AI step drafts in demail-next

This is the second pass over Phase 5 part 1. It checks commit 1ee32dd51, which answers the five findings of the first pass, and re-checks the whole diff from b10244424 against the brief. Push now handles each reply separately: a HubSpot 400, 404 or 422 drops a stale link, retries once by email, and then skips the reply. The pull cursor is saved before push runs. Sync now is gated on the last attempt, `isPrivateAddress` reads the IPv4 embedded in NAT64 and 6to4 addresses, the DNS rebinding window is documented, and an AI step draft is claimed before its step is inserted. `pnpm typecheck`, `pnpm lint` and `node phase5.mjs` (92 ok lines, OK) pass on HEAD 1ee32dd51.

Watch for: a skipped reply shows on the settings page only until the next clean sync clears `last_error`, at most 15 minutes later, and otherwise leaves a record only in the server log (confirmed, minor).

**Verdict**: APPROVED

## High-level view

HubSpot push no longer stalls on one bad record. Auth, scope, rate, network and other provider errors still fail the tick and back off. A per-record refusal costs one relink attempt and then one skipped reply. Because pull progress is written before push starts, a failed push no longer throws away the contacts already read.

Sync now still allows one run a minute while a connection is failing, but the minute now counts from the failed attempt, which it derives from `next_sync_at` minus the backoff. The author kept the documented "at most once a minute" rule instead of blocking for the whole backoff. The first pass offered both options, so either one closes the finding.

The base URL check now also covers IPv4-compatible, NAT64 (including local-use `64:ff9b:1::/48`) and 6to4 forms, and the README states the lookup-then-fetch rebinding limit with a network-level mitigation. `applyAiDraftAsStep` claims the draft with a conditional update before inserting the step and resets the draft if the insert fails, so a double submit adds one step.

What carries over from the first pass is unchanged: RLS and service-only secret tables, migrations 001800 to 002100 with no applied migration edited, additive schema, no AI send without a member's click, opt-in defaults and daily limits, fixed-message errors, org scoping, docs and commit hygiene.

<details>
<summary>Issues (1)</summary>

1. **Skip notice disappears on the next sync**: `runCrmTick` sets `last_error` to `SKIPPED_REPLIES_ERROR` only for the tick that skipped and clears it on the next clean tick, so an admin who is not watching within about 15 minutes never learns that replies were left out of HubSpot. Keep the notice until someone dismisses it, or store a skipped count and the time of the last skip on `crm_connections` and show it on the settings page. Not blocking.

</details>

<details>
<summary>Details</summary>

## Per-record handling in HubSpot push

In `src/lib/crm/run.ts`, a refusal (`CrmError` with status 400, 404 or 422) from the linked HubSpot id leads to one relink by email. A second refusal skips the reply, logs only the organization and message ids, and moves `push_cursor` past it.

```
note to linked id ──ok──► pushed
      │ 400/404/422
      ▼
drop link ─► find/create by email ─► relink ─► note ──ok──► pushed
                                                 │ 400/404/422
                                                 ▼
                                   skipped, cursor advances, last_error = SKIPPED_REPLIES_ERROR
```

The skip is visible on the settings page for a short time only (confirmed). The success update writes `last_error: pushed.skipped > 0 ? SKIPPED_REPLIES_ERROR : null`, and the page renders `conn.last_error` whenever it is set. The next tick with nothing skipped, due 1 or 15 minutes later, clears it. The README says "the settings page says so", which holds only until that next tick. Sync now's own done message reports the count, but scheduled syncs have nobody watching.

## Verification against the brief

Re-run on HEAD 1ee32dd51: `pnpm typecheck` and `pnpm lint` exit 0 with no output. `cd /tmp/demail-check && node phase5.mjs` prints 92 ok lines and OK. That includes the RLS checks on all eight new org tables, the service-only `ai_credentials` and `crm_credentials`, the definer and service-only checks on the four new functions, and nine new `isPrivateAddress` cases for NAT64, 6to4 and IPv4-compatible forms. `git diff --name-status` lists only the four added migration files, 20260101001800 to 20260101002100. Every changed path is under `demail-next/`. Added lines contain no em dash and no fork-origin name. The five commits each have a one-line `feat: ` subject with no body and no attribution. README and `.env.example` list `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` and `AI_INSTANCE_DAILY_CALL_CAP`. ROADMAP has both "Next: Phase 5 part 2." lines and the Phase 5 part 1 shipped, part 2 and still open sections, and the fix commit updated its pull and push rules.

Not tested: nothing exercises the HubSpot relink and skip path, the Sync now gate or the draft claim against a live service. The repo's tests are opt-in, so this is recorded rather than asked for.

</details>

<details>
<summary>File map</summary>

- `src/lib/crm/run.ts`: `rejected()`, `noteForContact` relink-and-retry, skipped counter and `SKIPPED_REPLIES_ERROR`, pull cursor saved before push, shared `crmBackoffMs`
- `src/app/app/settings/crm/actions.ts`: Sync now gate on the last attempt, skipped count in the done message
- `src/lib/ai/shared.ts`: `isPrivateAddress` maps `::/96`, `::ffff:0:0/96`, `64:ff9b::/96` and `2002::/16` to their IPv4, treats `64:ff9b:1::/48` as private
- `src/app/app/campaigns/actions.ts`: `applyAiDraftAsStep` claims the draft first and resets it if the insert fails
- `README.md`, `docs/ROADMAP.md`: base URL rules, address-check limit, push skip behavior, Sync now and pull position notes

Full diff: `git -C /Users/martondeak/Developer/demail/demail diff b10244424ae687a82de37b236c98d4e7b62cd8cc -- demail-next`

</details>
