# Agency completion for demail-next: attach with consent, shared limits, branded unsubscribe, client connect links

This change finishes the agency story in demail-next across three new migrations (002700, 002800, 002900) and the matching app code. An agency can now invite an existing workspace, and that workspace's direct owner accepts through `accept_agency_attach`. Agencies get a monthly send pool and AI pool with per-client caps, plus an opt-in shared AI key. The unsubscribe page carries the agency brand. Clients without an account can connect Google or Microsoft mailboxes through hashed, expiring, use-counted connect links that reuse the registered OAuth callbacks. Tenant isolation, token hashing and the member OAuth gate all hold up. The findings below are small correctness and documentation gaps.

Watch for: the rollback note in ROADMAP says pools are not enforced after a rollback, but the redefined `reserve_ai_call` stays in the database and keeps applying the agency AI pool (confirmed). A crafted `?error=__proto__` on a valid connect link crashes the public page (confirmed). If the app is deployed before the migration runs, every workspace's campaign sending is held for an hour per enrollment (likely). A connect-link holder reconnecting a mailbox the workspace paused switches it back to active (confirmed).

**Verdict**: APPROVED

## High-level view

Attach consent works by redefining `guard_agency_fields`. The trigger lets `agency_id` go from null to an agency only while the transaction-local `demail.attach_org` equals the workspace id, and `accept_agency_attach` is the only code that sets that value. Authenticated users can still update only `organizations.name`, so the trigger is a second layer behind the column grant. Invitations are single use, last 7 days, are capped at 20 open per agency and are stored as sha256 only.

Shared limits live in `agency_pools` (one row per agency, guarded to agency workspaces) and `agency_client_caps`, whose key is `(client, agency)` so a former agency's caps do nothing under a new one. The send tick reads `send_pool_state` once per workspace and counts down in memory, failing closed on an RPC error. AI calls made with the agency key are recorded as source `agency`, and `reserve_ai_call` takes its locks in the order workspace, agency, instance. Sharing the key is off by default and needs the agency's AI turned on and a stored key.

Connect links have no session, so the middleware no longer forces sign-in on the two exact callback paths. The callback picks the link flow only when the sealed cookie carries a link id and a 64-hex token. Otherwise it runs the unchanged member flow, which still requires a signed-in user who matches the cookie and has an owner or admin role. Lookup and consume are service-role only, and one use is taken before the mailbox is stored. Most of the remaining gaps are in this flow.

The previous release works on the new schema: it never sets `demail.attach_org`, never writes source `agency`, and ignores the new tables. The rollback description overstates one point (AI pool enforcement), and the upgrade order (migrations before app) is not written down anywhere.

Verification run for this review: `pnpm typecheck` and `pnpm lint` in demail-next exit 0 with no output, and `node /tmp/demail-check/phase5p3.mjs` exits 0 with 291 `ok` lines and `OK`. The diff touches nothing outside `demail-next/`, adds no em dash and no fork-origin name, and leaves `pnpm-lock.yaml`, `package.json`, `vercel.json` and `supabase/setup` unchanged.

<details>
<summary>Issues (5)</summary>

1. **Rollback note overstates pool removal**: after a rollback, the redefined `reserve_ai_call` still refuses an agency's own workspace-key calls at the monthly AI pool, and the old release reports that as "The daily AI limit for this workspace is reached." Correct the ROADMAP "Rollout window" decision (and README if it repeats it) to say the AI pool still applies to the agency's own calls.
2. **Prototype key in connect error lookup**: `ERRORS[error]` in `src/app/connect/[token]/page.tsx` returns `Object.prototype` for `?error=__proto__`, which React refuses to render, so a valid link's page returns a server error. Use `Object.hasOwn(ERRORS, error)` or a `Map`.
3. **Deploy order not documented**: new app code against the old schema fails `send_pool_state` for every workspace, so all campaign enrollments are deferred 60 minutes per tick with an error log, and client workspaces without a key get an AI `provider` error. State in the README upgrade steps that migrations are applied before the new app deploys.
4. **Connect link un-pauses a paused mailbox**: `storeConnectedMailbox` sets `status: "active"` when it finds an existing mailbox, so a link holder reconnecting an address the workspace paused resumes campaign sending from it without any member acting. Keep the existing status (only clear `disconnected`) for the link flow, or document it.
5. **Sender names promised but untracked**: the README White-label "Not changed yet" says sender names are planned for Phase 5 part 4, but the ROADMAP "Part 4 plan" does not list them. Add the item to the ROADMAP or drop the promise from the README.

</details>

<details>
<summary>Details</summary>

### Shared limits and the redefined `reserve_ai_call`

```
client AI call (no own key, agency shares key)
  resolveAi -> source "agency" (agency base_url/model, checkHost)
  reserve_ai_call(client, 'agency')
     lock demail:ai:<client>        daily limit (all sources)
     lock demail:ai:agency:<agency> monthly pool, client monthly cap
     (instance lock only for 'instance')
```

The rollback claim "pools and caps are not enforced" is not accurate for AI (**confirmed**). Migrations are not reverted, so the old release calls the new `reserve_ai_call`. For an agency workspace calling with source `workspace`, the function still takes the pool branch and returns false once `monthly_ai_pool` is reached. The old `MESSAGES.limit` then says the daily limit is reached, which misleads the agency. Client caps and the send pool do stop applying, since the old code never sends source `agency` and does not call `send_pool_state`.

In the send tick, `poolHeld` treats any `send_pool_state` error as held. The plan calls for this, and it is the safe direction once the schema exists. In the window where the app is deployed before the migration (**likely**, the README gives no upgrade order), the function does not exist, and every workspace's enrollments, agency or not, are deferred 60 minutes, with one `console.error` per workspace per tick. `resolveAi` likewise throws `provider` for any client workspace without its own key, because `agency_pools` is missing. Both clear once the migration runs. Documenting "apply migrations, then deploy" is enough.

### Connect link flow through the member callback

```
/connect/<token>            page: connect_link_lookup (service role), cleaned names, brand
/connect/<token>/<provider> sealed cookie {state, verifier, provider, org, link, token}
provider -> /app/mailboxes/connect/<provider>/callback   (middleware no longer forces sign-in)
   cookie has link + 64-hex token -> linkFlow: lookup must match id and org,
       exchange, profile, consume_connect_link, storeConnectedMailbox
   otherwise -> member flow: session user == cookie user, has_org_role owner/admin
```

`ERRORS` in `src/app/connect/[token]/page.tsx` is a plain object literal, so `ERRORS["__proto__"]` returns `Object.prototype` (**confirmed**: `typeof` is `object` and it is truthy). `<Alert>{message}</Alert>` then throws "Objects are not valid as a React child", and `/connect/<valid token>?error=__proto__` renders a 500. Inherited keys like `constructor` render nothing. The damage is limited to whoever opens the crafted URL, but the page is public and the fix is one line.

`storeConnectedMailbox` keeps the member flow's update of an existing mailbox, `{ provider, provider_account_id, status: "active", last_error: null }` (**confirmed**). For members this is equivalent to Resume, which they can do anyway. Through a link, someone who is not a member and who controls the address can switch a mailbox the workspace paused back to active, and campaigns resume sending from it. The README notes that reconnecting counts as a use but not that it un-pauses.

### Test coverage

The check script adds 98 assertions for the three migrations (RLS, grants, refusal paths, counting windows, the AI reservation matrix, connect-link use counting), and the 193 phase5p2 checks still pass against the redefined functions.

Not tested: the TypeScript send-tick hold and in-memory countdown, `resolveAi`'s agency branch, the callback's link/member branch selection, and the public pages. Tests are opt-in in this repository, so none are requested here. The callback branch selection deserves a manual walk-through before release: a member flow while signed out, and a link flow while signed in as a different workspace's member.

</details>

<details>
<summary>File map</summary>

- `supabase/migrations/20260101002700_agency_attach.sql`: `agency_attach_invites`, redefined `guard_agency_fields`, create/preview/accept functions.
- `supabase/migrations/20260101002800_agency_pools.sql`: `agency_pools`, `agency_client_caps`, partial index on `messages`, widened `ai_usage` source, `send_pool_state`, `workspace_pool_usage`, `agency_pool_usage`, redefined `reserve_ai_call`.
- `supabase/migrations/20260101002900_connect_links.sql`: `mailbox_connect_links`, create/lookup/consume functions.
- `src/lib/database.types.ts`: three tables, nine functions, `agency` source.
- `src/app/app/agency/{actions.ts,page.tsx,attach-invite-form.tsx}`: invite card, shared limits card, per-client caps, client usage card.
- `src/app/agency-invite/[token]/page.tsx`: accept page.
- `src/lib/send/run.ts`: pool hold and countdown.
- `src/lib/ai/{run.ts,provider.ts}`: agency key resolution, limit message.
- `src/app/app/settings/ai/page.tsx`: agency key line.
- `src/components/public-brand.tsx`, `src/app/f/[slug]/page.tsx`, `src/app/unsubscribe/[token]/page.tsx`: shared brand components, branded unsubscribe.
- `src/lib/mail/connect.ts`: `storeConnectedMailbox` moved out of the callback.
- `src/app/app/mailboxes/connect/[provider]/callback/route.ts`: link flow.
- `src/lib/supabase/middleware.ts`: callback paths not protected.
- `src/app/connect/[token]/{page.tsx,[provider]/route.ts}`: public connect page and start route.
- `src/app/app/mailboxes/{actions.ts,page.tsx,connect-link-form.tsx}`: connect links card.
- `README.md`, `docs/ROADMAP.md`: release notes, decisions, Part 4 plan.

Full diff: `git -C /Users/martondeak/Developer/demail/demail diff 06425d18bce35085684d516a5f511a5dfc16badb -- demail-next`

</details>
