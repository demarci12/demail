# Verification: demail-next Phase 5 part 3

## Iteration 1 (cross-FEAT integration, HEAD 05ef08e5a)

Commits since base 06425d18b: e671c98b6 (FEAT-001 attach), 4e5aa1529 (FEAT-002 pools), 95025fce8 (FEAT-003 brand components and unsubscribe), 05ef08e5a (FEAT-004 connect links and docs).

| Command | Result |
|---|---|
| `cd demail-next && pnpm install` | "Already up to date"; `git status --porcelain` shows only `?? .agents/`, so pnpm-lock.yaml is unchanged |
| `pnpm typecheck` (`tsc --noEmit`) | pass, no output |
| `pnpm lint` (`eslint .`) | pass, no output |
| `cd /tmp/demail-check && node phase5p3.mjs` | exit 0, 291 `ok`, ends `OK` (only the harmless MODULE_TYPELESS_PACKAGE_JSON warning on stderr) |
| `git diff --name-status 06425d18b -- demail-next/supabase/migrations` | only `A` for 20260101002700_agency_attach.sql, 20260101002800_agency_pools.sql, 20260101002900_connect_links.sql; no existing migration modified |
| `git diff --name-only 06425d18b \| grep -v '^demail-next/'` | empty |
| added lines grep for em dash | none |
| added lines grep -i for the fork-origin name | none |

Seams reviewed, no change needed:
- `src/lib/database.types.ts`: the three tables of 002700/002800/002900 and all nine new functions are present once each; return shapes match the migrations (`agency_pool_usage`, `workspace_pool_usage`, `send_pool_state`, `connect_link_lookup`); `"agency"` is in `ai_usage.source`, `reserve_ai_call` and `record_ai_tokens`.
- `src/app/app/agency/{page.tsx,actions.ts}`: FEAT-001 invite card and actions and FEAT-002 Shared limits card, per-client caps rows and actions coexist; the plain-workspace branch carries the new invite sentence; the client branch shows `workspace_pool_usage`.
- `src/app/agency-invite/[token]/page.tsx`: consent text includes the FEAT-002 shared limits sentence.
- `src/components/public-brand.tsx`: used by hosted forms (unchanged markup), the unsubscribe page (`poweredBy={false}`) and the connect page.
- README section order: "Client connect links" follows "Connecting Google and Microsoft mailboxes"; "Shared limits for agencies" follows "White-label"; release line says Phase 5 part 3 and that part 4 is next.
- docs/ROADMAP.md: "Part 3 shipped" (four items), "Part 3 decisions" (eight bullets matching plan.md Decisions), "Part 4 plan" (three moved items), both "Next:" lines read "Next: Phase 5 part 4.", "Still open" unchanged.

Note: README White-label "Not changed yet" lists sender names as planned for part 4 (wording required by plan item 3), while the ROADMAP Part 4 plan does not list sender names (also as the plan specifies). Left as the plan states.

Commits made in this iteration: none (no fix was needed).
