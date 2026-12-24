# Integration verification, iteration 1

HEAD a0437aac6 (FEAT-001 193292538, FEAT-002 974cf85b0, FEAT-003 d1e89ba57, FEAT-004 a0437aac6), base c506e7ba.

## Commands run
- `cd demail-next && pnpm install`: already up to date, lockfile unchanged.
- `pnpm typecheck` (tsc --noEmit): pass, no output.
- `pnpm lint` (eslint .): pass, no output.
- `node /tmp/demail-check/openers.mjs`: OK (27 edited threads, every changed key listed in previousKeys, no greeting form above 8).
- `cd /tmp/demail-check && node phase4.mjs`: OK. All 17 migrations 000000 to 001600 apply in filename order; no public table with organization_id lacks RLS (list empty, includes campaign_step_variants); 4 policies on campaign_step_variants; label/blank/cross-org/duplicate/org-change refusals; messages.variant_id nullable with set null on variant delete; step delete cascades variants; pickVariant deterministic and even; the three report functions are security invoker, executable by authenticated and service_role, not anon; stats, blocked and missing-field data checks; requiredFields.
- README env table vs `.env.example`: same 20 names (diffed sorted lists); neither file adds a variable since base.
- README release line: "This release builds roadmap Phase 2 part 1 (...); Phase 5 part 1 is next." ROADMAP: Phase 2 "Part 1 shipped" with "Still open", "Next: Phase 5 part 1." under Phases 3 and 4, Phase 5 "Part 1 plan".
- Added lines in the diff since base: no em dash, no fork-origin name.

## Seams checked
- `campaign_missing_merge_fields` matches `contactData`/`renderTemplate`: standard fields override custom fields, only string custom fields count, blank after trim is missing.
- Review page checks variant A's subject, body_plain and body_html (the sender renders HTML only for variant A) and each active variant's subject and body.
- Sender loads only active variants; the results table loads all variants, so archived ones keep their label; unknown variant ids fall into "Removed variant", null steps into "Removed step".
- `messages.step_id` FK is `on delete set null (step_id)` and `variant_id` likewise, so deleting a step keeps its messages under "Removed step".
- Review page band strings ('paused', 'throttled') match the `mailbox_health.band` check constraint.
- database.types.ts rows and function returns match both migrations.

## Result
No fixes needed; no commit made.
