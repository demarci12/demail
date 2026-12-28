---
title: Port map index
---

# Port map: what the Go stack does, and what Demail still lacks

See the [90-day business and development plan](90_DAY_PLAN.md) for current priorities, owners and release criteria.

The old Go stack (about 662k Go lines and 302k dashboard lines) is the source of every feature in the plan. These files read it and say what to build in demail-next (TypeScript, Next 16, Supabase). Nothing here changes the Go code.

Decisions used everywhere: PORT (same rules), ADAPT (same idea, new shape), IMPROVE (port and fix a known flaw), SKIP (reason given). Marks: `[read]` the file was read, `[skimmed]` or `[digest]` it was only partly read.

See the [build plan](BUILD_PLAN.md) for implementation order and release checks.
See the [hosted mailbox and regional lead plan](HOSTED_MAILBOXES.md) for the domain setup workflow and release criteria.
See the [unsubscribe rollout](UNSUBSCRIBE_ROLLOUT.md) for compatibility requirements for time-limited links and short tickets.

## Maps (package level)

| File | Scope |
|---|---|
| `api-surface.md` | Every REST route under `/v1`, with permission and scope |
| `g1-app-a-l.md` | `internal/app/` packages a to l (78 directories) |
| `g2-app-m-z.md` | `internal/app/` packages m to z (65 directories) |
| `g3-api-models-pkg.md` | `internal/api`, `models`, `repository`, `pkg`, `errx`, `config`, OpenAPI and SDK files, plus test plans |
| `g4-execution.md` | Execution plane: scheduler, tasks, jobs, events, notify, client, infrastructure, sandbox |
| `g4-ui-screens.md` | Dashboard, operator panel, forms, portal and marketing site screens against demail-next |

## Ledgers (file by file, in `ledger/`)

Each ledger lists every file of its manifests with rules, a decision, a target in demail-next and test examples. Manifests are in `.agents/tasks/ledger/manifests/`.

| File | Scope |
|---|---|
| `go-001-003.md` | `cmd/*` binaries, start of `internal/api` |
| `go-004-006.md` | `internal/api/handler`, `agent_api.go` to `mcp_server.go` |
| `go-007-009.md` | `internal/api/handler` (rest) and `internal/api/middleware` |
| `go-010-012.md` | Middleware tail, `internal/app` admin, advanced, advisor, agency, aiagent, aitools, analytics |
| `go-013-015.md` | `internal/app` apicatalog to connectlink |
| `go-016-018.md` | `internal/app/consumer`, contact, contactimport, crm, credits and more |
| `go-019-021.md` | `internal/app` docsearch to inboxagent |
| `go-022-024.md` | `internal/app` inboxtag to mailcred |
| `go-025-027.md` | `internal/app` mailpush to referral |
| `go-028-030.md` | `internal/app` releases to stripe (sequence, social, segment, skills) |
| `go-031-033.md` | `internal/app` team to websitetracking |
| `go-034-036.md` | `internal/app/worker`, `mailmanager`, `wmail` |
| `go-037-039.md` | Worker mail runtime, `bitmask`, `internal/cli`, provider clients, IMAP |
| `go-040-042.md` | SMTP client, `config`, `email`, `errx` and neighbours |
| `go-043-045.md` | `internal/infrastructure`, `jobrun`, `jobs`, `leader` |
| `go-046-048.md` | `internal/models` (`admin.go` to `partner_referral.go`) |
| `go-049-051.md` | `internal/models` (rest), `notify`, `observability`, `pkg` appattest to dnsauth |
| `go-052-054.md` | `internal/pkg` domainproof to nodebackend |
| `go-055-057.md` | `internal/pkg` (rest) |
| `go-058-060.md` | PARTIAL: 10 files of `internal/repository`. Superseded by the `repo-*` ledgers; kept for its cross-cutting notes |
| `go-063-065.md` | `internal/sandbox`, `scheduler`, `seed` |
| `go-066-068.md` | `internal/tasks`, `tasksched`, `updater`, `utils`, `version` |
| `repo-001-002.md` | Data layer: admin, advisor, advanced outreach, agency, partner send gate |
| `repo-003-004.md` | Data layer: campaigns and related |
| `repo-005-006.md` | Data layer: campaign and client data access |
| `repo-007-008.md` | Data layer: contacts, imports, credits, CRM |
| `repo-009-010.md` | Data layer: CRM mirror, domains, billing codes, deletion, mailbox data |
| `repo-011-012.md` | Data layer slices 011 and 012 |
| `repo-013-014.md` | Data layer slices 013 and 014 |
| `repo-015-016.md` | Data layer: `pg_partner_mailbox.go` to `pg_sequence.go` |
| `repo-017-018.md` | Data layer: signin switch to tool migration |
| `repo-019-020.md` | Data layer: `pg_totp` to `pg_warmup_partner_load` (includes the unibox mirror finding) |
| `repo-021-022.md` | Data layer: warmup tables and the rest |
| `ui-001-003.md` | Old operator panel `admin/` |
| `ui-004-006.md` | Old admin API layer, forms, portal, realtime, site |
| `ui-007-009.md` | Old marketing site: scenes, blog, layouts, helpers |
| `ui-010-012.md` | Old dashboard pages, marketing site, settings |
| `ui-013-015.md` | Dashboard settings, templates, unibox, auth, shared components |
| `ui-016-018.md` | Dashboard campaign settings, review, schedule, sequence builder, contacts |
| `ui-019-021.md` | Dashboard components: CRM, mailboxes, import, forms, leads, placement, flow builder |
| `ui-022-024.md` | Dashboard components: popups, presence, reports, segments, social, unibox, auth |
| `ui-025-027.md` | Dashboard shell, UI primitives, router, hooks |
| `ui-028-032.md` | Dashboard hooks, providers, lib helpers, typed API client |
| `ui-033-037.md` | Dashboard API client layer and analytics hooks |
| `ui-038-042.md` | Dashboard data hooks under `web/src/lib/api/hooks/app` |
| `ui-043-047.md` | Dashboard `web/src/lib`: models, buy, email, helpers, unibox, stores |
| `gap-001.md` | API handlers through CLI sign-in |
| `gap-002.md` | Client reports, contacts, CRM, and workspace and mailbox handlers |
| `gap-003.md` | Fleet, forms, integrations, and leads handlers |
| `gap-004.md` | Mailbox handlers, MCP handlers, and AI tools |
| `gap-005.md` | AI tools, authentication, branding, campaigns, and client-report tests |
| `gap-006.md` | Connect links, inbox tagging, and instance checks |
| `gap-007.md` | Instance configuration and settings, provider integrations, and automation actions |
| `gap-008.md` | Integration connections, credential rotation, and lead finder |

[Source inventory](COVERAGE_GAPS.md) covers 5,979 source paths and five documentation references. Grouped entries include source links and declaration samples. Original read and skim labels still apply. Run `node scripts/check-port-coverage.mjs --check` to validate references and source existence. Re-run `node scripts/check-port-coverage.mjs --write` to refresh it. The iOS app is out of scope.

## How to use this when building

1. Pick the feature. Find its Go package in the map (`g1`, `g2`, `g3`, `g4`) and its routes in `api-surface.md`.
2. Open the ledger entries for those files. Search the Go path, for example `internal/app/inboxtag/`.
3. Read the rules list and the decision. PORT and ADAPT entries are your spec. IMPROVE entries name the flaw not to copy. SKIP entries say why.
4. Use the "target" line for where the code goes (migration, `src/lib/<area>/`, route, page).
5. Turn the given / when / expect examples into vitest tests in `tests/unit` or `tests/db`.
6. Check "what demail-next lacks" lists before inventing a new table. Many tables already exist.
7. An entry marked `[skimmed]` or `[digest]` was not read line by line. Open the Go file before relying on a detail.
8. Ledger text quotes old identifiers verbatim. Use the Demail name in everything you build.
