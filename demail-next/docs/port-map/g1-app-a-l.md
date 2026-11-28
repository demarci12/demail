# Port map G1: `internal/app/` packages a to l

Scope: the 78 directories under `internal/app/` whose name starts with a to l, in the Go stack. Target: demail-next (TypeScript, Next 16, Supabase). This file is read-only analysis of Go; nothing in Go or app code changed.

## How to read this file

Reading depth is stated per package, because the group is about 100,000 lines of Go and not every line was read.

- **Read**: the logic files were read and the rules below are quoted from code.
- **Skim**: the package comment, constants, user-facing error strings and test names were read. Rules marked "(from names)" come from test function names only and must be confirmed against the Go test body before the TypeScript test is written.
- **Listed**: only the package comment and file names were read. The section says what is unknown.

Test cases are given as `Name | input | expected`. Where the Go test body was not read, the expectation is the one the test name states, tagged `(name)`. Where it was derived from code that was read, it is tagged `(code)`. Nothing here was run.

Brand rule: the old product's name is not written. Package paths are quoted as they are. The Go stack's hosted classifier model is called "the pinned classifier model".

Status vocabulary: PORT (rewrite as is), ADAPT (rewrite simpler), IMPROVE (change using competitor practice), SKIP (not for this runtime).

## Runtime constraints that drive most decisions

1. Vercel functions and Supabase Edge Functions cannot hold long-lived connections or in-memory state. Every Go loop (consumer, fleet, sweeps, leases) becomes a `pg_cron` job calling a cron route with a 45 second budget and a `claim_*` SQL function using `FOR UPDATE SKIP LOCKED`. This is already the pattern in `src/app/api/cron/*` and `supabase/setup/schedule.sql`.
2. Redis counters (Go `dailythrottle`, rate windows, caches) become Postgres rows keyed by day, or Supabase-side `*_buckets` tables like `form_rate_buckets` and `site_rate_buckets` already used.
3. Kafka, NATS, the worker fleet and the event codec have no equivalent and no need: events become rows written in the same transaction.
4. Every org-owned table gets RLS with `is_org_member` / `has_org_role`, as in the existing migrations. Every new `security definer` function needs its grants set in the same migration (the round 3 integration review found two grant gaps).
5. AI features use the existing OpenAI-compatible adapter in `src/lib/ai/provider.ts`. The Go stack's classifier returns a confidence per answer; the port asks for JSON with a `confidence` field and keeps the same floors (0.70 act, 0.60 present, 0.80 strong).

## What demail-next already has (checked in this worktree)

- Libraries in `src/lib`: `ai`, `crm` (HubSpot), `crypto/secretbox.ts`, `deliverability` (dns, dnsbl, bands), `email/resend.ts`, `enrichment` (waterfall, consensus, adapters incl. Apollo settings), `forms` (files, token, turnstile), `health` (setup checks), `i18n`, `mail` (Gmail, Graph, manual, oauth, mime), `segments`, `send` (branch, esp, holidays, ramp, rules, run, schedule, variants, test-send), `sync` (classify, gmail, graph, match), `tracking` (classify, rewrite, token), `verify`, `warmup`, `website`.
- Pages in `src/app/app`: agency, campaigns (+ review, rules, promotion), contacts (+ import, export), deliverability, forms, mailboxes (+ connect links), segments, settings (ai, branding, crm, enrichment, health, members), suppression, unibox, website.
- Migrations 000000 to 004300 (organizations, contacts, mailboxes, campaigns, suppression, tracking, deliverability, warmup, variants, AI, HubSpot, forms, agencies, branding, connect links, website tracking, portal domains, branches, cron heartbeats, verification, segments, form mail and files, rules and winner promotion, dnsbl, ramp/holidays/ESP, enrichment).

Not in demail-next: API keys, audit log, advisor, campaign circuit breaker, out-of-office holds, reply opt-out detection, lead finder, Apollo/Clay/Sheets import, Slack/Calendly integrations, automations builder, AI agent and tool registry, client reports, danger zone deletion, human workday per mailbox (it has send days and a window, not randomized hours with lunch), mailbox lifecycle rest/return, credits ledger, notifications.

## Package index (all 78) with decision

| Package | Lines (non-test) | Depth | Decision | Priority |
|---|---|---|---|---|
| admin | 754 | Listed | SKIP (operator panel; use Supabase dashboard) | none |
| admindevice | 296 | Listed | SKIP | none |
| adminoutreach | 146 | Skim | SKIP | none |
| advanced | 5199 | Read (key parts) | ADAPT + IMPROVE | P0 |
| advisor | 3652 | Read (thresholds) + names | IMPROVE | P1 |
| agency | 3174 | Skim | ADAPT (billing parts SKIP) | P2 |
| agencyhome | 638 | Skim | ADAPT | P2 |
| aiagent | 1033 | Skim | ADAPT | P2 |
| aiagentargs | 159 | Skim | PORT | P2 |
| aitools | 8710 | Skim | ADAPT | P2 |
| analytics | 1822 | Skim | ADAPT | P1 |
| apicatalog | 547 | Skim | SKIP (needs OpenAPI index; later) | none |
| apikey | 822 | Skim | ADAPT | P1 |
| apollo | 1376 | Skim | PORT as adapter | P1 |
| appattest | 204 | Listed | SKIP (iOS only) | none |
| appdirectory | 328 | Skim | SKIP (no OAuth apps yet) | none |
| attachmentdownload | 68 | Listed | ADAPT (signed URL via Storage) | P2 |
| audit | 216 | Listed | ADAPT | P1 |
| auth | 3966 | Skim | ADAPT (Supabase Auth owns most) | P1 |
| authrisk | 102 | Read | PORT (small) | P2 |
| balance | 685 | Listed | SKIP (Stripe reload) | none |
| behavior | 582 | Read | PORT | P0 |
| bootstrap | 365 | Listed | SKIP | none |
| bounceclass | 109 | Read | PORT | P1 |
| brandkit | 1191 | Skim | ADAPT (mostly shipped) | P2 |
| campaign | 2535 | Skim | ADAPT | P1 |
| cipher | 342 | Listed | SKIP (secretbox exists) | none |
| clay | 769 | Skim | PORT | P2 |
| cliauth | 305 | Listed | ADAPT (device code for CLI) | P2 |
| clientreport | 887 | Skim | ADAPT | P1 |
| cloudlink | 2703 | Skim | SKIP (hosted pool link) | none |
| compose | 303 | Read | PORT | P1 |
| connectlink | 1180 | Skim | ADAPT (shipped; vendor import open) | P2 |
| consumer | 7965 | Read (open_class) + names | SPLIT: rules PORT, loops SKIP | P0 |
| consumermetrics | 84 | Listed | SKIP | none |
| contact | 2877 | Skim | ADAPT | P1 |
| contactimport | 589 | Skim | ADAPT | P1 |
| copyjudge | 270 | Skim | IMPROVE | P2 |
| correlate | 233 | Listed | SKIP | none |
| credits | 906 | Skim | SKIP (self-host default) | none |
| crm | 859 | Listed | ADAPT | P2 |
| crmmode | 193 | Skim | SKIP | none |
| crossorgcopy | 534 | Skim | PORT | P2 |
| customhost | 165 | Skim | ADAPT | P2 |
| dailythrottle | 84 | Read | ADAPT (Postgres counter) | P1 |
| dangerzone | 778 | Skim | ADAPT | P2 |
| delegation | 2636 | Skim | ADAPT (Google/M365 provisioning) | P2 |
| discount | 559 | Listed | SKIP | none |
| docsearch | 408 | Listed | SKIP | none |
| edgehost | 316 | Skim | SKIP (Vercel domains API instead) | none |
| email | 5801 | Skim | ADAPT | P1 |
| emailsend | 661 | Skim | ADAPT | P1 |
| emailverify | 795 | Skim | ADAPT | P1 |
| eventschemas | 67 | Skim | SKIP | none |
| feature | 578 | Skim | SKIP (plan gates; Demail has no plans) | none |
| fleet, fleetjoin, fleetmetrics, fleetnode, fleetscale | 1759 | Skim | SKIP (worker fleet) | none |
| form | 1470 | Skim | ADAPT (mostly shipped) | P2 |
| group | 60 | Listed | SKIP | none |
| guardrail | 289 | Read | PORT | P0 |
| hubspot | 5356 | Skim | ADAPT (basic shipped) | P2 |
| idempotency | 233 | Listed | ADAPT | P2 |
| importmap | 473 | Skim | IMPROVE | P2 |
| inboxagent | 334 | Skim | ADAPT (drafts shipped) | P2 |
| inboxtag | 2737 | Read (policy) + names | ADAPT + IMPROVE | P0 |
| instancecheck | 1688 | Skim | ADAPT (health page shipped) | P2 |
| instanceconfig | 1558 | Listed | SKIP | none |
| instancesettings | 1611 | Skim | SKIP | none |
| integration | 8488 | Skim | ADAPT | P2 |
| keystatus | 328 | Listed | SKIP | none |
| leadfinder | 6224 | Skim | ADAPT | P1 |
| leadreview | 691 | Skim | ADAPT (review page shipped) | P2 |
| leadsync | 441 | Skim | ADAPT | P2 |
| lifecycle | 73 | Read | PORT | P1 |
| listgate | 102 | Read | PORT | P0 |

The sections below follow the same order. Packages marked SKIP get a short section with the reason and the one rule worth keeping, if any.

---

Note on competitor citations: web research was not run for this file. Competitor practice is cited from the feature list and from memory and is marked "recalled" where it is not confirmed.

## Packages (alphabetical)

### admin, admindevice, adminoutreach

1. Operator admin panel routes, admin device trust, and a platform-mailer composer for the hosted service. Depth: Listed (adminoutreach skimmed).
2. Rules worth keeping: none needed. Admin routes in the Go stack required a second-factor session; the port has no instance admin panel.
3. Section 18 (self-hosting and operations). 4. Already in demail-next: `src/lib/health/setup.ts` and `/app/settings/health` cover the operator view.
5. Decision: SKIP. The Supabase dashboard and the health page replace the panel.
6. Target: none. 7. Tests: none. 8. UX: none.

### advanced (5199 lines, 18 test files)

1. Reply processing, bounce and complaint intake, suppression list, out-of-office holds, A/B variant choice and winners, campaign circuit breaker, and CRM actions fired by engagement. Depth: Read (service.go key paths, step_ab.go, reply helpers), test names.
2. Rules that matter:
   - **Reply opt-out eligibility** (`replyOptOutEligible`): an automated verdict never opts out; a reply inside our own thread always can; a reply outside the thread counts only when it comes from the contact and the headers do not mark bulk mail.
   - **Intent mapping** (`verdictIntent`): positive to positive; negative and unsubscribe to negative; neutral to neutral; out-of-office keeps its own bucket; every other machine reply (autoresponder, ticket acknowledgement, bounce) is "automated". An unknown verdict from the model counts as neutral; an unknown verdict from rules decides nothing.
   - **Out-of-office hold** (`holdForOutOfOffice`): hold days are clamped to 1 to 90 (default 7). A parsed return date holds until the next business day after it; a doubted date or a missing date falls back to now plus the hold days; a return date already in the past also falls back. The hold covers every campaign the contact is still a lead of, not only the one the reply was attributed to. A member's own pause, or a longer existing hold, is left alone.
   - **Campaign circuit breaker** (`evaluateCampaignBreaker`): off unless the campaign setting is on. Rolling 7 day window, with the lifetime counts as a fallback when the window is empty. Never acts below 50 sends. Pauses when bounce rate or complaint rate reaches its configured threshold (a threshold of 0 disables that rule). Emits a warning event at half of a threshold.
   - **Winner statistics** (`stepWinner`): needs at least 2 arms that sent, every arm at least `minSample` delivered (default 30), the leader beats every other arm in a pooled two-proportion z-test, with the worst p-value multiplied by (arms minus 1) as a Bonferroni step. Adjusted p under 0.01 is "high", under 0.05 is "medium", else no winner. Ties give no winner. Metric is replies by default, opens or clicks by rule.
   - Variant draw is weighted random, or deterministic from a seed so one contact always gets the same variant; a step with its own split ignores campaign-level variants (`stepSplitPool`).
   - Lead copies: a copy of the lead's address that opts out suppresses only the copy; an out-of-office from a copy does not hold the lead; a reply down a thread from a copy counts for the lead.
   - Bounce intake retries on lookup failure, acknowledges a genuine no-match, refuses warmup sends, and does not suppress when the failure was not about the address (see bounceclass).
   - Suppressions: values with an `@` are addresses, values without are domains.
3. Sections 4, 5, 8, 9. 4. Already in demail-next: `src/lib/sync/classify.ts` (reply, auto_reply, bounce only), `src/lib/send/variants.ts` and migration `003910` (winner promotion by reply rate with a z-test), `src/lib/send/rules.ts` (subsequences), `suppression` tables, bounce notices from mailboxes. Not found: circuit breaker, out-of-office hold, reply opt-out, lead copies, hold-other-campaigns.
5. Decision: ADAPT + IMPROVE. Port the rules above as TypeScript functions over rows. Improve with competitor practice (recalled, not verified here): Instantly-style auto-pause on a bounce spike (the Go comment says this breaker mirrors it) and out-of-office detection with resume on the return date; also add a per-campaign "resume after the hold" log line so a member can see why a lead is waiting.
6. Target: `src/lib/send/breaker.ts`, `src/lib/sync/replies.ts` (intent, opt-out, OOO), `src/lib/send/stats.ts` (z-test, shared with promotion). Migration: `campaign_breaker` columns on `campaigns` (`auto_pause_bounce_pct`, `auto_pause_complaint_pct`, `paused_reason`), `lead_holds` (contact_id, campaign_id, until, reason, source), index on `(until)`.
7. Tests to port:
   - TwoProportionP | x1=50,n1=100,x2=50,n2=100 | p=1 (code)
   - StepWinnerNeedsSampleAndSignificance | one arm delivered below 30 | no winner, confidence low (name)
   - StepWinnerCorrectsForEveryComparison | 3 arms, leader beats one but not the other at raw p<0.05 | no winner after adjustment (name)
   - StepWinnerRatesExcludeBounces | arm with bounces | rate uses delivered, not sent (name)
   - StepWinner tie | two arms with equal rate | no winner (code)
   - StepSplitPool | control inactive, two active arms | pool has the two arms only (name)
   - BuildStepAnalysesIncludesTheOriginalAndDropsDeletedArms | deleted variant | not in analysis (name)
   - BreakerBelowMinSample | 49 sends, 10 bounces, threshold 5 | no pause (code)
   - BreakerRollingWindow | 60 sends, 5 bounces in 7 days, threshold 8 | pause; at threshold 10 no pause (code)
   - BreakerWarnAtHalf | 60 sends, rate 4 percent, threshold 8 | warning event, no pause (code)
   - HoldForOutOfOffice | return date in 3 days | held to next business day after it (name)
   - HoldForOutOfOfficeFloorsAZeroFallback | hold days 0 | uses 1 (name)
   - HoldForOutOfOfficeReadsTheReturnDateCheck | doubted date | now plus hold days, reason "return date unclear" (code)
   - ReplyOptOutEligible | automated class | false; in our thread | true; outside thread from contact with bulk headers | false (code)
   - ReplyOptOutOnlyForPeopleAnsweringUs | reply from a third party | no opt-out (name)
   - ProcessIncomingReplyStoredAutorespondersNeverCountAsHumanReplies | autoresponder | not counted as reply (name)
   - ProcessIncomingReplyRejectsMailboxOwnSentCopy | copy of our own sent mail | not a reply (name)
   - ProcessIncomingReplyRejectsCrossOrganizationThread | thread from another org | rejected (name)
   - HumanReplyHoldsOtherCampaignsWhenEnabled / HumanReplyHoldsNothingElseByDefault | setting on / off | other campaigns held / not held (name)
   - CopyOptOutSuppressesOnlyTheCopy | opt-out from lead copy | copy suppressed, lead not (name)
   - RecordInboundBounceRefusesWarmupSends | bounce of warmup mail | no campaign effect (name)
   - BounceSuppressesOnlyWhenTheAddressFailed | reputation block | address not suppressed (name)
   - KeptBounceLeavesCampaignProgress | kept bounce | lead keeps progress (name)
   - PlainTextOptOutWarnsOnLinkMode | plain-text campaign, link opt-out mode | warning (name)
   - StepPlacingUnsubscribeLinkIgnoresNonEmailSteps | LinkedIn step contains token | not flagged (name)
8. UX: Go dashboard shows the breaker as settings per campaign. Make better: show the breaker state on the campaign header ("Paused by bounce rate 5.2 percent over 61 sends") with one-click resume, and show held leads with their return date in the lead table.

### advisor (3652 lines, 2 test files)

1. Detectors over a snapshot of the workspace (mailboxes, campaigns, lists, copy, warmup) that raise findings with a severity, evidence, a fix action and an optional "fix with agent". Depth: Read (thresholds.go), file names and test names.
2. Thresholds (code): sample floors 100 sends for complaint rate, 50 for bounce rate, 20 warmup deliveries in 7 days for placement. Complaint rate warn at 0.03 percent, critical at 0.10. Bounce warn at 3 percent, critical at 5. Spam placement warn 10, slowdown 20, block 50 percent. Cold cap default 50 per day; new mailbox means younger than 30 days with a safe cap of 20; minimum safe gap 300 seconds. Warmup defaults 10 base, 40 ceiling. Role-address share warns at 15 percent; missing first name share at 10 percent. At most 2 links in a body. A list of 22 spam phrases matched at the start of a word (so "act now" does not match "contact now").
   - Behaviour (names): healthy mailbox gives no findings; unknown auth state is not reported as failing; unverified DKIM alone is not a finding; a throttled mailbox's advice keeps it in the pool; findings are ordered most urgent first; fingerprint is stable per detector and entity (dedupe and mute); muted category and minimum severity filter findings; draft campaigns are ignored by copy detectors; a single spam phrase is not a finding; autopilot only gets reversible safe fixes; every finding offers a way forward.
3. Section 9 (Advisor). 4. Already in demail-next: `src/lib/health/setup.ts` (setup checks), `src/lib/deliverability` (bands, DNS, DNSBL). No findings table or advice.
5. Decision: IMPROVE. Port detectors as pure functions over a snapshot. Competitor practice (from the feature list, not re-checked): Instantly shows mailbox health and Smartlead flags spam words; here the finding should sit on the page where the fix lives (as the feature list says), not on a separate page.
6. Target: `src/lib/advisor/{detectors,thresholds,run}.ts`, cron `/api/cron/advisor` hourly. Migration: `advisor_findings` (organization_id, detector, entity_type, entity_id, severity, fingerprint unique per org, evidence jsonb, status open/muted/snoozed/fixed, snoozed_until, first_seen, last_seen) and `advisor_settings` (min_severity, muted_categories).
7. Tests to port:
   - HealthyMailboxProducesNoFindings | 200 sends, 0 bounces, 0 complaints | none (name)
   - ComplaintRateRespectsSampleFloor | 99 sends, 2 complaints | none (code)
   - ComplaintRateWarnBandIsHighNotCritical | 1000 sends, 0.05 percent | high severity, not critical (name)
   - BounceRateEscalatesAtTheSESBand | 100 sends, 5 bounces | critical (code)
   - UnknownAuthStateIsNotReportedAsFailing | auth unknown | no finding (name)
   - NewMailboxIsFlaggedOnVolumeNotOnItsCap | 10 day old mailbox, 40 per day, cap 50 | volume finding (name)
   - SpamPlacementRespectsItsSampleFloorAndBands | 19 deliveries, 60 percent spam | none; 20 deliveries, 60 percent | block band (code)
   - SingleSpamPhraseIsNotAFinding | one phrase | none (name)
   - MissingFirstNameOnlyFiresWhenTheCopyLeavesAGap | copy with and without a fallback | only the gap fires (name)
   - FingerprintIsStablePerDetectorAndEntity | same input twice | same fingerprint (name)
   - FindingsAreOrderedMostUrgentFirst | mixed severities | critical first (name)
   - MutedCategoryIsSkipped / MinSeveritySettingFiltersFindings | settings | filtered (name)
   - CopyDetectorsIgnoreDraftCampaigns | draft with bad copy | none (name)
   - DetectorsTolerateAnEmptySnapshot | empty snapshot | no throw, no findings (name)
8. UX: the Go dashboard has a strip, group cards and a collapsed one-line card with an overflow menu for dismiss and snooze. Keep that quiet model (never blocks, no motion), add a "why this threshold" line quoting the provider guidance, and put a row flag on the mailbox and campaign tables.

### agency (3174 lines, 8 test files)

1. Agency accounts: staff roles, client workspaces, a shared monthly send pool with per-client caps, shared AI balance with caps and transfers, auto top-up billing, and plan grants. Depth: Skim.
2. Rules (names and pool.go): the pool is per UTC month; a plan without a pool is unlimited, a lapsed plan has no pool; client daily limit is derived from "sent today plus what the pool and the client cap leave" from one read; a low pool (under a percentage) shortens the cache TTL so clients cannot overshoot; alerts go out once per period at 80 and 100 percent; a nested agency, a change of agency and leaving with clients are refused; staff cannot demote a peer; a client cap is keyed by (client, agency). Billing parts (auto top-up, Stripe invoices, refunds) are hosted features.
3. Section 16. 4. Already in demail-next: migrations `002400` (agencies), `002700` (attach), `002800` (pools and caps), `002500` (branding), `src/app/app/agency`. 5. Decision: ADAPT; skip all Stripe top-up and plan-grant code. Keep pool alerts at 80 and 100 percent if not present (not checked).
6. Target: `src/lib/agency/pool-alerts.ts` + `notifications` table (see "Gaps" at the end). 7. Tests: DailyLimitFromPool | pool 1000, used 900, client cap none | remaining 100 (name); DailyLimitClientCap | cap lower than pool | cap wins (name); PeriodRollsUpBeforeSummingPoolDays | day boundary | previous day rolled up first (name); CreateClientWorkspaceCapNeedsAPaidAgency | free agency | refused (name); AddStaffCannotDemoteAPeer | same role | refused (name); LeaveAgencyReleasesTheWorkspace | leave | agency_id null (name).
8. UX: show pool usage as a meter with projection (the Go `Usage` returns size, top-ups, use per client and a projection); competitor agency dashboards show per-workspace usage (recalled, not verified here).

### agencyhome

1. Agency home overview and cross-client inbox; every read limited to what the caller's own membership in each client allows. Depth: Skim.
2. Rules (names): non-member refused before any read; one query per metric limited to permitted clients; overview cached briefly; inbox skips clients without an inbox plan; cursor pagination, bad cursor and limit rejected with 400; attention list puts critical first.
3. Section 16. 4. Not in demail-next (agency page exists, no cross-client inbox). 5. ADAPT: with RLS and `has_org_role` accepting agency members, a union query over `unibox` threads needs no extra permission code. 6. Target: `src/app/app/agency/inbox`. No migration beyond an index on `(organization_id, last_message_at desc)`. 7. Tests: NonMemberIsRefusedBeforeAnyRead | user not in agency | 403 (name); InboxCursorPagination | 3 pages | no duplicates (name); InboxRejectsBadCursorAndLimit | cursor "x" | 400 (name); AttentionPutsCriticalFirst | mixed | critical first (name). 8. UX: Go has one list; add a client filter chip row.

### aiagent, aiagentargs, aitools, apicatalog

1. A dashboard AI agent that runs a registry of tools through a provider loop, streams steps, pauses write and send tools for approval, checks the AI balance each iteration, and charges the real cost. The same registry feeds contact research, automation AI nodes, the inbox agent and an MCP server. `aiagentargs` resolves a model's tag, label and pipeline choices to ids. `apicatalog` indexes the OpenAPI spec so the agent can call any documented endpoint. Depth: Skim (package comments, registry.go header, tool names, test names).
2. Rules (code and names): default run budget 20; tools carry a risk class (read, write, send); `AlwaysAsk` tools (start sending, change access, move money) never fall under a workspace "always allow" policy; `FreshAuth` tools require a recent reauthentication for sessions (API keys pass); tool results withhold secret fields; failures from the server are replaced by one public message; the registry stays within the provider's tool-count limit (test `RealRegistryStaysWithinOpenAIToolLimit`); tools run service-layer code only and in the caller's workspace; a read-only key sees only read tools; research tools need AI access; completed actions are preserved when the provider fails or the run is cancelled. About 130 tool names exist (campaigns, contacts, CRM deals and tasks, forms, inbox, mailboxes, segments, advisor, agency, API keys, automations, placement tests, store orders).
3. Section 13 (AI), section 14 (MCP). 4. Already in demail-next: `src/lib/ai` (draft, classify) only. No agent, no registry, no MCP route.
5. Decision: ADAPT. Build a typed registry in TypeScript (`defineTool({name, risk, alwaysAsk, schema, run})` with zod), a `/api/agent` streaming route (Vercel supports streaming; keep each run under the function limit by running one tool round per request and persisting the transcript), and an MCP route using the same registry. Skip store and billing tools. Competitor view (not verified here): Instantly and Smartlead are reported to expose MCP servers; the feature list wants this for Autopilot (E5), so the registry is the shared base.
6. Target: `src/lib/agent/{registry,tools/*,loop}.ts`, `src/app/api/agent/route.ts`, `src/app/api/mcp/route.ts`. Migration: `agent_runs` (id, organization_id, user_id, status, budget, spent_micro_usd), `agent_steps` (run_id, seq, kind, tool, args jsonb, result jsonb, approval_state, approved_by), RLS by org membership.
7. Tests: AlwaysAskTools | tool start-sending | not auto-approved even with "always allow" (name); FreshAuthTools | session without recent reauth | refused; API key | allowed (name); PublicMessageWithholdsServerFailures | handler throws DB error | caller sees fixed sentence (name); SecretFieldsDeclared | tool result with `api_key` | field stripped (name); APIReadAndWriteKeepToTheirKind | read tool called with POST | refused (name); LeadSurfaceToolsRespectAReadOnlyKey | read-only key | only read tools listed (name); RunMessagePreservesCompletedActionsWhenFinalResponseFails | provider error at end | executed actions kept in transcript (name); CanonicalArgsSortedAndCapped | args with shuffled keys | same canonical string (name); WithholdSecrets | result containing token | redacted (name); AlwaysAllowNeedsSettingsAndANonSendingTool | policy on a send tool | ignored (name); DisconnectToolHonoursTheMailboxLock | locked mailbox | refused (name).
8. UX: no Go page was read for the agent. Ask for approval inline in the chat with the exact payload shown (recipient count, subject), as the Go rule "asks approval before sending" implies.

### analytics (1822 lines, 6 test files)

1. Dashboard and campaign analytics reads, account health and error grouping, warmup placement summaries, and client reports data. Depth: Skim (names).
2. Rules (names): one period resolves for cards and trend (seven calendar days); an unfiltered dashboard is workspace-wide, a filter narrows every campaign section to one set; a restricted member only sees granted campaigns; an unavailable usage count never shows as zero and health is not reported while errors are unavailable; identical account errors group without hiding distinct failures, and each error code counts once at its strongest severity; messages never promise automatic resend when the hold does not retry; mixed placement uses counts, not averaged rates.
3. Section 15. 4. Already in demail-next: campaign analytics per step and mailbox (migrations `001600`, `001700`), deliverability page. 5. Decision: ADAPT. Honest-counting rules are already in tracking; add the error grouping and the "unknown is not zero" rule to the dashboard queries. 6. Target: `src/lib/analytics/*`; no migration. 7. Tests: AccountStatusDoesNotTurnUsageErrorsIntoZero | count query fails | status "unknown" not 0 (name); AccountErrorsGroupIdenticalReportsWithoutHidingDistinctFailures | 3 same, 1 different | 2 groups (name); DashboardHoldsARestrictedMemberToTheirCampaigns | member with 2 campaigns | only those (name); MixedPlacementUsesCountsAndCloudLookbackNotAveragedRates | two sources | sum of counts then rate (name); DashboardUsesTheSameSevenCalendarDaysForCardsAndTrend | any | same range (name). 8. UX: Go dashboard filters by campaign or folder; keep, and add a date-range preset (7, 30, 90 days) as in Instantly.

### apikey

1. Create, list, revoke and authenticate API keys, including agency keys. Depth: Skim.
2. Rules (code): key length constant 32, display shows first 8 and last 4 characters; at most 64 allowed IPs and 128 allowed mailboxes per key; rate limit between 1 and 10000 per minute, default 60; name 1 to 255 characters; at least one permission and no unknown permission bits; expiry must be in the future; usage range at most 90 days and `from` before `to`; an active key cannot be deleted, it must be revoked first; keys are stored hashed; an agency key reaches only current clients and follows its creator's role.
3. Section 14 (REST API). 4. Not in demail-next. 5. Decision: ADAPT with a `text[]` of named scopes instead of a bitmask. 6. Target: `src/lib/api/keys.ts`, `src/app/api/v1/*` middleware, `/app/settings/api-keys`. Migration: `api_keys` (id, organization_id, name, prefix, suffix, hash sha256 unique, scopes text[], allowed_ips cidr[], allowed_mailboxes uuid[], rate_per_minute int check 1..10000 default 60, expires_at, revoked_at, created_by, last_used_at) and `api_key_usage` (key_id, day, count). RLS: owners and admins.
7. Tests: GenerateKeyFormat | generate | 32 chars from the allowed alphabet (name); GenerateKeyUnique | 1000 keys | no duplicates (name); ValidateAllowedIPsCap | 65 IPs | error (name); ValidateKeyIP | IP outside list | refused (name); ValidateKeyPermission | key lacking scope | refused (name); AgencyKeyAuthenticateFollowsItsCreator | creator demoted | key loses access (name); AgencyKeyReachesOnlyCurrentClients | client released | key cannot read it (name); WithinKeyBoundsAKeyByItsCreator | creator has less than key | effective is the intersection (name).
8. UX: show a key once at creation; show last-used and per-day usage chart (90 day cap).

### apollo, clay

1. Apollo: search and enrich contacts through a workspace key, import lists into contacts. Clay: rows posted by a Clay HTTP column become contacts, and events go to a Clay webhook source. Depth: Skim.
2. Rules (code): Apollo enrich cap 5000 contacts per run, chunk 100, import cap 5000, read cap 10000, run timeout 25 minutes, a run stale after 30 minutes, match batch 10, search page size 100; enrichment fills blanks and keeps what exists unless overwrite is set; retry-after backoff is bounded. Clay: at most 100 rows per request, 60 custom keys, 600 requests per minute, tags at most 50 and segments at most 20, dedup is "skip" or "update", the auth token is bounded, the body must be an object or array of objects with at least an email; column spellings are normalized.
3. Section 10. 4. Already in demail-next: `src/lib/enrichment/adapters.ts` and settings page (waterfall and consensus); Apollo has settings there. Clay not found. 5. Decision: PORT both as adapters. Apollo as one more waterfall provider with import; Clay as a signed inbound route `/api/in/clay/[token]` (Vercel is fine, requests are short). 6. Target: `src/lib/enrichment/apollo.ts`, `src/app/api/in/clay/[token]/route.ts`. Migration: `inbound_tokens` (organization_id, kind, hash, campaign_id, label_ids, segment_ids, dedup) if not present.
7. Tests: EnrichCellsFillsBlanksAndKeepsWhatIsThere | existing phone, new email | phone kept, email filled (name); EnrichCellsOverwriteAndNoChange | overwrite on / same values | changed / unchanged flag (name); BackoffHonoursABoundedRetryAfter | Retry-After 3600 | capped (name); ParseBodyAcceptsEveryShapeClaySends | object, array, wrapped | all parse (name); ParseBodyRefusesWhatIsNotRows | string | 400 (name); NormalizeRowReadsClayColumnSpellings | "Work Email" | email (name); NormalizeRowCapsTags | 60 tags | 50 (name).
8. UX: Go has `integrations/apollo` and `integrations/clay` pages; show the Clay URL and token once, with a copy button and a sample column config.

### appattest, appdirectory, attachmentdownload, audit

1. appattest: Apple App Attest check for the native app's auth writes. appdirectory: directory of OAuth apps a workspace publishes (tagline up to 120 characters, description 2000, URL 2048, review note 1000). attachmentdownload: a signer for attachment links. audit: audit log service plus a no-op. Depth: Listed (appdirectory skimmed).
2. Rules worth keeping: audit rows are written for access and ownership changes; attachment links are signed and short-lived (details not read).
3. Sections 17 and 14. 4. Not in demail-next.
5. Decision: appattest SKIP (no native app); appdirectory SKIP (no OAuth apps); attachmentdownload ADAPT with Supabase Storage signed URLs when attachments are built (roadmap Phase 2 open item); audit ADAPT, P1.
6. Target for audit: `src/lib/audit.ts` helper and migration `audit_log` (organization_id, actor_id, action text, entity_type, entity_id, meta jsonb, created_at), insert-only for the service role, select for owners and admins. Do not store secrets in `meta`.
7. Tests: none listed (audit has no Go tests; appattest, appdirectory have names only: Normalize accepts a valid listing, refuses bad input).
8. UX: an audit page with filter by actor and action.

### auth (3966 lines, 15 test files)

1. Registration, login with emailed code, password reset, SSO and federated identity linking, trusted devices, login risk, workspace attribution. Depth: Skim (constants and test names).
2. Rules (code and names): verification code is six digits, 3 attempts per code, 5 emails per address per 30 minutes, session for the code step lasts 10 minutes; at most 50 login failures per hour; password reset link valid 1 hour, at most 2 reset requests per 4 hours, reset session 15 minutes; trusted device lasts 30 days; a repeat-risk flag after 3 events in 14 days; a federated identity is bound by (issuer, subject) and links to a password account only after that password is presented; an identity held by another account is refused; internal addresses are refused for federated sign-in; a new password must differ; an account without a password cannot change one; a banned user cannot sign in, and a failure to read the ban state also refuses (fail closed); attempt budgets refuse when the cache is down (fail closed); an existing address on sign-up answers with a conflict.
3. Section 17. 4. Already in demail-next: Supabase Auth in `src/app/(auth)` and `src/lib/supabase`. 5. Decision: ADAPT. Supabase Auth provides password, magic link, OAuth, MFA and rate limits; port only what Supabase does not: the fail-closed ban check (use `auth.users.banned_until` plus a membership check), the breached-password gate (Supabase has leaked-password protection under Pro; on self-host add a check with the k-anonymity range API behind an adapter) and impossible-travel (see authrisk).
6. Target: `src/lib/auth/*`; migration only for `user_risk_events` if impossible-travel is built. 7. Tests: FederatedSignInRefusesAnIdentityAnotherAccountHolds | identity linked elsewhere | 403 (name); FederatedSignInParksOnAPasswordAccount | same email, password account | link_required (name); FederatedSignInRefusesAnInternalAddress | internal domain | refused (name); SignInRefusesWhenTheBanStateCannotBeRead | read error | refused (name); AttemptBudgetsRefuseWhenTheCacheIsDown | store down | refused (name); PortalSignupNeedsAnInvitation | portal host, no invite | refused (name); ResetLinkPredatesPassword | link older than last password change | refused (name). 8. UX: none beyond Supabase screens; keep the branded sign-in on portal hosts (shipped).

### authrisk

1. Asks whether two sign-ins could physically come from the same person. Depth: Read.
2. Rules (code): speed above 1000 km/h, distance at least 500 km and elapsed at least 2 minutes together mean "impossible"; Earth radius 6371 km (haversine).
3. Section 17. 4. Not in demail-next. 5. Decision: PORT (about 30 lines) if sign-in geolocation is available from the edge (Vercel gives `x-vercel-ip-latitude` and `-longitude` headers). P2.
6. Target: `src/lib/auth/travel.ts`. 7. Tests: ImpossibleTravel | Budapest then New York 10 minutes apart | flagged (code); SameCityRelogin | 5 km apart | not flagged (code); UnderTwoMinutes | 600 km apart, 1 minute | not flagged (code). 8. UX: send an email, do not block.

### balance, credits, discount, feature, instancesettings (billing family)

1. Workspace money: AI balance and charges, automatic reload on a saved card, discounts, plan feature gates (free tier 20 emails per day, plan-dependent contact limits, warmup-only plans), settings stored in the database. Depth: Skim (credits and feature), Listed (balance, discount).
2. Rules worth keeping from credits: price is provider cost plus a markup; spend limits between $0.01 and $50,000, a daily limit default 300 and a short-window limit default 60 per 5 hours for AI; a self-host balance is effectively unlimited; no negative balances and no double charge on retry are enforced in atomic SQL.
3. Section 18 (billing optional). 4. Not in demail-next, and `reserve_ai_call` style daily AI limits exist (default 100 per workspace, see roadmap Phase 5).
5. Decision: SKIP for balance, discount, feature (Demail has no plans). credits: ADAPT only the per-workspace AI spend cap and the idempotent debit ledger if a hosted edition is planned; the existing daily call limit covers self-host. P2.
6. Target: none now. If built: `ai_ledger` (id, organization_id, amount_micro_usd, kind, idempotency_key unique) with a `debit()` function that refuses below zero.
7. Tests (credits): PriceIsProviderCostPlusMarkup | cost 1000 micro, markup | cost times markup (name); ReserveRefusesAIWithTheWorkspacesReason | over cap | reason in the error (name). 8. UX: none.

### behavior (582 lines, 3 test files)

1. Turns a mailbox's behaviour ranges into one workday per local date and answers "when may this mailbox send next". Depth: Read.
2. Rules (code):
   - The roll is deterministic on (mailbox id, local date): FNV-1a seed, splitmix64 stream, salt `plan/v1`. The same mailbox and day always give the same plan, so schedulers can recompute it any number of times.
   - Draw order is fixed (daily limit, hourly limit, work start, work end, lunch start, lunch length) whatever branch is taken, so changing the working weekdays does not reshuffle the hours of days that already worked.
   - `between(lo, hi)` is inclusive; equal bounds return the bound; `hi < lo` returns `lo`.
   - A non-working day returns a plan with `IsWorkingDay=false` and a zero limit but with the rolled start and end.
   - Lunch survives only if it lies strictly inside the day (start after work start, end before work end) and the length is positive.
   - `NextOpen` returns the instant itself when it is already inside a window; otherwise the workday start, the end of lunch or the next working day's start. It searches 9 days ahead and returns "none" when no day works.
   - `AtMinute` builds the time with `time.Date` so a DST day lands on the intended wall clock.
   - `DrawGap` is triangular (mean of two uniform draws) between min and max seconds; equal bounds give exactly the bound.
   - Hour window is the local clock hour, used to count against the hourly ceiling.
3. Section 1 ("Human workday per mailbox"). 4. Partly: `src/lib/send/schedule.ts` does send-day bits and a window in an IANA zone; no randomized hours, no lunch, no hourly ceiling, no gap draw. 5. Decision: PORT. 6. Target: `src/lib/send/workday.ts` (pure, no DB), used by `send/run.ts` and `schedule.ts`. Migration: columns on `mailboxes`: `behavior jsonb` validated with zod (ranges for daily limit, hourly limit, work start and end minutes, lunch earliest, latest, min and max minutes, gap min and max seconds, weekday mask, timezone) and a `daily_plans` table (mailbox_id, plan_date, plan jsonb) as audit trail, unique `(mailbox_id, plan_date)`. Use a pure hash in TypeScript (FNV-1a over UUID bytes, then splitmix64 with BigInt).
7. Tests to port (all Go names, same inputs):
   - RollPlanIsDeterministic | same mailbox and date twice | identical plans (name)
   - RollPlanVariesAcrossDaysAndMailboxes | two dates, two mailboxes | at least one field differs (name)
   - RollPlanStaysInsideConfiguredRanges | 365 dates | every value in range (name)
   - RollPlanSkipsNonWorkingWeekdays | Saturday on Mon-Fri | `isWorkingDay=false`, limit 0 (name)
   - WorksOnUsesMondayIndexedMask | mask bit 0 | Monday (name); note demail-next `send_days` uses bit 0 = Sunday, so keep one convention and test the conversion
   - NextOpenSnapsToWorkdayStart | 06:00 | start minute that day (name)
   - NextOpenPreservesAnInstantAlreadyInsideTheWindow | 10:13:27 inside | same instant (name)
   - NextOpenJumpsTheLunchBreak | during lunch | lunch end (name)
   - NextOpenRollsPastTheWeekend | Friday 18:00 after close | Monday start (name)
   - NextOpenGivesUpWhenNoDayIsWorking | empty mask | ok=false (name)
   - NextOpenHonoursTheMailboxTimezone | Europe/Budapest vs UTC | local window used (name)
   - AtMinuteSurvivesADSTTransition | 2026-03-29 Europe/Budapest, minute 180 | 03:00 local (name)
   - DrawGapStaysInRangeAndVaries | 1000 draws | all within range, more than one value (name)
   - DrawGapWithACollapsedRangeIsExact | min=max | exact (name)
   - ValidateRejectsBadProfiles | lunch longer than the day, min above max | error (name)
   - PlanContainsAndNextOpenMinuteAgree | any plan | contains(minute) iff nextOpen(minute)==minute (name)
   - DefaultPlanIsAroundThirtyAndStable | defaults | daily limit near 30, stable (name)
8. UX: Go has a per-mailbox behaviour editor. Make better: preview "today's plan" next to the ranges (the Go stack persists it for exactly this), and warn when the daily range exceeds the cold cap or the Advisor's new-mailbox safe cap of 20.

### bootstrap, cipher, cliauth, keystatus, instanceconfig

1. First-owner provisioning from env or a claim link (bootstrap); envelope encryption with local key or KMS (cipher); device-code sign-in for the CLI (cliauth, eight-character code, polling); report and reseal of instance-wide keys (keystatus); resolved-environment view (instanceconfig). Depth: Listed (cliauth skimmed).
2. Decision: bootstrap SKIP (Supabase creates users); cipher SKIP (`src/lib/crypto/secretbox.ts` already seals with HKDF per domain); keystatus and instanceconfig SKIP; cliauth ADAPT, P2 (needs a `cli_handshakes` table with a hashed eight-character code, 10 minute expiry, single use, approved by a signed-in member).
3. Section 18. 4. secretbox exists. 6. Target for cliauth: `src/app/api/cli/*`, migration `cli_handshakes`. 7. Tests: none read. 8. UX: a "Connect CLI" page showing the code.

### bounceclass (109 lines, 1 test file)

1. Names the cause of a bounce when the reason text does not (recipient invalid, mailbox full, reputation block, transient, other), so a rejection aimed at the sending server is not held against the recipient. Depth: Read.
2. Rules (code): empty reason makes no call and returns nil; reason capped at 1500 runes; one choice question; confidence floor 0.80; `AddressIsFine` is true only for a confident verdict of reputation block, transient or mailbox full; `NamesAddress` is true only for a confident "recipient invalid" and is the only verdict that may suppress an address; an unknown cause or a missing answer is an error; no asker configured is an error.
3. Sections 8 and 9. 4. Not in demail-next (bounces suppress by notice parsing in `src/lib/sync`). 5. Decision: PORT, P1, as a second pass after deterministic DSN parsing. 6. Target: `src/lib/sync/bounce-class.ts` using `src/lib/ai/provider.ts`. No migration; store `cause` and `confidence` in the existing bounce event metadata.
7. Tests: ClassifyEmptyReasonAsksNothing | "  " | nil, no call (name); ClassifyCapsReason | 3000 runes | 1500 sent (name); AddressIsFine | reputation_block at 0.9 | true; at 0.79 | false; recipient_invalid at 0.99 | false (code); NamesAddress | recipient_invalid 0.8 | true (code); ClassifyErrors | unknown cause | error (name). 8. UX: show the cause on the bounce row.

### brandkit (1191 lines, 4 test files)

1. Resolves the brand a workspace's public pages show (portal, reports, report emails, forms), from the workspace or its agency, with white-label entitlement. Depth: Skim.
2. Rules (names and constants): precedence workspace over agency over deployment; the portal host appears only when verified; hiding "Powered by" needs entitlement; accent colors and website URLs are normalized (website at most 2048 characters); link-shaped names are refused; a resolver failure falls back to the deployment brand; theme values are validated and unknown values dropped; theme comes only from the agency brand; resolver cache 30 seconds, portal host hit cache 2 minutes, miss cache 30 seconds.
3. Section 16. 4. Already in demail-next: `src/lib/branding.ts`, `src/lib/portal.ts`, migrations `002500`, `003200`. 5. Decision: ADAPT, mostly shipped; verify theme and the fallback rule. P2. 6. No migration. 7. Tests: ComposePortalHostOnlyWhenVerified | unverified | host omitted (name); DBResolverFailureShowsDeploymentBrand | DB error | default brand (name); NormalizeInputRefusesLinkNames | "visit x.com" | refused (name); CleanThemeDropsOnlyWhatFails | one bad value | only it dropped (name). 8. UX: none.

### campaign (2535 lines, 6 test files)

1. Campaign create, update, start/stop, duplicate, lead hold, send-plan estimate and snapshot, lead CC suggestions, template copy. Depth: Skim.
2. Rules (code): at most 50 active campaigns; status changes need a 60 second cooldown; start only from draft, paused or completed; stop only from active; a campaign past its end date cannot send until extended; start needs active mailboxes for the campaign's tags; `end_time` after `start_time`, both `HH:MM`; lead hold at most 365 days, reason at most 200 characters, `until` in the future; step waits 0 to 365 days; duplicate names stay within the name cap (the Go test: DuplicateNameStaysWithinTheCampaignNameCap); a copy keeps attachment metadata and bytes; volume estimate looks ahead at most 2 x 366 days; read cache coalesces concurrent identical reads, does not cache errors and recovers from a panic; daily creation is also throttled (see dailythrottle).
3. Section 4. 4. Already in demail-next: `src/app/app/campaigns` with wizard, review, rules, promotion; migrations `000400`, `001500`, `003300`. Not found: lead hold, 60 second status cooldown, volume estimate, 50 active cap. 5. Decision: ADAPT. Add lead hold (shared with the out-of-office hold in `advanced`), the 50 active campaign cap as a DB check in the `start_campaign` function, and the send-plan estimate computed from mailbox caps, workday and remaining leads (Go caches a snapshot per campaign every few minutes; here compute on read, no cache needed under 10,000 leads).
6. Target: `src/lib/send/estimate.ts`, `supabase/migrations/…_lead_holds.sql` (shared). 7. Tests: CheckCreateCopyNamesTheBrokenStep | step with unparsable template | error names step and variant (name); CheckActiveVariantCopySkipsInactiveAndControl | inactive variant bad | no error (name); CanonicalizeCreateCopy | whitespace | trimmed (name); UpdateRejectsMalformedRelationsBeforeRepository | bad id | 400 before DB (name); MigrationCreateSkipsOnlyTheDailyThrottle | imported campaign | throttle skipped, other caps apply (name). 8. UX: show "will take N days to reach every lead" on the wizard (the feature list says shipped as the volume estimate); allow lead hold from the lead row.

### clientreport (887 lines, 3 test files)

1. Saved report scopes over campaigns, folders and mailboxes, a public read-only link on the portal host, and scheduled summary emails. Depth: Skim.
2. Rules (names and constants): link token is 32 random bytes, stored hashed (names: `ShareLinkLifecycle`, `EmailTokenIsStableAndKeyed`); only the portal address builds share links; a report reads only its scope inside its organization, and an emptied scope reads nothing rather than everything; the view leaves out sections turned off; email interpolates only display-safe names; next run keeps the local hour across DST, a run inside the spring-forward gap still runs that day, a fall-back hour runs once, monthly on day 1 to 28; delivery batch 50, 3 attempts, schedule batch 100, 5 campaign rows in the email.
3. Sections 15, 16. 4. Not in demail-next. 5. Decision: ADAPT, P1 for agencies. Cron `/api/cron/reports` hourly sends due reports via Resend; public page `/r/[token]` on the portal host reads through a `security definer` function taking the token hash so no service key is needed. 6. Migration: `client_reports` (organization_id, name, scope jsonb {campaign_ids, label_ids, mailbox_ids}, sections jsonb, token_hash unique, enabled), `report_schedules` (report_id, cadence, hour, tz, day, recipients text[], next_run_at, last_error). 7. Tests: NextRunKeepsTheLocalHourAcrossDST | weekly 09:00 across 2026-03-29 | 09:00 local both sides (name); NextRunInsideTheSpringForwardGapStillRunsThatDay | 02:30 on gap day | runs that day (name); NextRunFallBackRunsOnce | 02:30 on fallback day | one run (name); NextRunMonthly | day 31 requested | refused or clamped per NormalizeScheduleRefusesWhatCannotRun (name); EmptiedScopeReadsNothingRatherThanEverything | scope with all items deleted | zero rows (name); ReportReadsOnlyItsScopeInsideItsOrganization | scope id from another org | not read (name); ReportEmailInterpolatesOnlyDisplaySafeNames | name with link | neutral fallback (name). 8. UX: live branded link, embed, preview before saving; weekly default Monday 09:00 local (a choice, not copied from a competitor).

### clay: see apollo above.

### cloudlink (2703 lines, 11 test files)

1. The self-hosted instance's side of a warmup pool link run by the hosted service (enrollment, standing sync, warmup settings relay, managed mailboxes, consent, placement). Depth: Skim.
2. Rules worth keeping (names): enrollment records intent before calling the remote and retries ambiguous confirmation; removal retains the opt-out after a lost acknowledgement; remote failures show only the vocabulary of the link, not raw errors; the link only accepts allowed URLs; unknown remote status never starts a rest.
3. Section 3 note ("Demail Network" later, opt-in, federated). 4. Not in demail-next. 5. Decision: SKIP. Keep the idempotent "record intent, call, confirm, retry" pattern for the future federated pool. 6. None. 7. Tests worth keeping as patterns: EnrollmentRecordsIntentBeforeRemoteAndRetriesAmbiguousConfirmation; RemovalRetainsOptOutAfterLostAcknowledgementAndCleanupFailure (name). 8. None.

### compose (303 lines, no tests)

1. Picks the sending mailbox for a new outbound email and stores compose drafts. Depth: Read.
2. Rules (code): candidates are the organization's active mailboxes, never another workspace's; each carries sent today, daily limit, history with the recipient (messages and last contact) and reasons; an existing conversation with the recipient dominates, then remaining daily budget, then domain-auth health; sorted by score; the recommended one is the first with budget left, or the top one when all are spent (the send queues for tomorrow); an explicit mailbox must be active and in scope; a tag scopes the automatic pick; an `allowed` list narrows the pool; no active mailboxes returns "connect a mailbox first".
3. Section 8 (compose). 4. Partly: `src/app/app/unibox/compose`. Not found: scoring and reasons. 5. Decision: PORT, P1. 6. Target: `src/lib/mail/pick-sender.ts`; SQL view or RPC `sender_candidates(org, address)` returning `sent_today` and `history`. Migration: `compose_drafts` (user_id, organization_id, payload jsonb, updated_at) if drafts do not exist (not checked). Score weights were not read; define them in the spec task (history first, then budget, then auth).
7. Tests (none in Go; write new): ExistingConversationWins | mailbox A has history, B has budget | A recommended; AllSpentStillRecommendsOne | all at limit | top score; ForeignOrgMailboxNeverListed | mailbox in other org | absent; TagScopesAutoPick | tag with one mailbox | that one. 8. UX: show the reasons next to each mailbox in the picker.

### connectlink (1180 lines, 3 test files)

1. Lets a member give a client a link to connect their own mailboxes (Google, Microsoft, server details or a vendor account) without an account. Depth: Skim.
2. Rules (code and names): token 32 bytes, stored hashed; OAuth state lives 10 minutes, is bound to the link and single use; result held 15 minutes; 30 attempts per link; list max 100; at most 20 tags; a single link covers one mailbox for one hour (`CreateSingleIsOneMailboxForAnHour`); a partner link is single use and returns to the partner; a vendor import is held to the link's mailbox limit, a refused import gives its slots back, and one that may have started keeps its slots and its key; a client cannot touch a mailbox the workspace already has.
3. Section 16. 4. Already in demail-next: migration `002900`, `src/app/connect/[token]`, `connect-link-form.tsx`. Vendor import and partner links are not found. 5. Decision: ADAPT, P2 for vendor and partner parts. 6. No new migration unless vendor import. 7. Tests: OAuthStateIsBoundAndSingleUse | reuse state | refused (name); OAuthStateRefusals | other link's state | refused (name); AClientCannotTouchAMailboxTheWorkspaceAlreadyHas | existing address | refused (name); ARefusedVendorImportGivesItsSlotsBack | vendor 403 | slots restored (name); TokenHashing | token | only hash stored (name). 8. UX: a visible "slots left" on the link row.

### consumer (7965 lines, 46 test files), consumermetrics, eventschemas, fleet, fleetjoin, fleetmetrics, fleetnode, fleetscale, correlate, edgehost, group

1. `consumer` is the control plane's event processor: it reads worker events (new mail, send results, bounces, complaints, tracking hits, mailbox state, warmup health) and runs sweeps (dead worker release, DLQ retry, reply repair, lifecycle and risk rebalancers, warmup placement). The `fleet*`, `consumermetrics`, `eventschemas` packages run the worker fleet and its metrics and schema rollout. `correlate` is a nightly cross-account abuse sweep. `edgehost` registers customer hostnames at an edge provider. Depth: Read (`open_class.go`), file names, test names; the rest Listed.
2. Rules worth keeping from `open_class.go` (code):
   - An engagement is "instant" when it arrives after the dispatch time and before `dispatch + window`. An unknown dispatch time never counts as instant. An event stamped before dispatch (clock disagreement) never counts as instant either; the timing rule abstains.
   - A source network recognized as a mail-filtering network ("scanner") is a certain machine unless marked "probable" (it also carries real people, such as browser isolation). A probable scanner is machine only inside a wider window.
   - Click rules in order: certain scanner is a scanner click; empty user agent is prefetch; probable scanner within the wide window is a scanner click; inside the machine window is "instant"; else a person.
   - Open rules in order: certain scanner; empty user agent is prefetch; probable scanner inside its window; inside the machine window it is "prefetch" if the user agent is an image fetcher (privacy proxy product token or the stripped WebKit signature) and "instant" otherwise; else a person.
   - The event time falls back to "now" when the stamp is missing or unreadable, so consumer lag never turns a delivery-time scan into a human open.
   - Windows are operator-editable and open and click windows are independent (names `MachineWindowsAreOperatorEditable`, `OpenAndClickWindowsAreIndependent`, `ProbableWindowIsOperatorEditable`). A "probable" label never weakens the ordinary window (`AProbableLabelNeverWeakensTheOrdinaryWindow`).
   - Reply repair re-offers every unprocessed campaign reply from the last 45 days; historical reply cleanup looks back twice that.
   - Names that carry rules: lifecycle and risk rebalancers never act on unknown pool evidence; a refused copy is not the lead's bounce; a provider throttle does not deactivate a mailbox; a deleted mailbox's events evict it from workers instead of failing; sender limits spare the lead; kept refusals reopen a completed campaign.
3. Sections 9, 8, 18. 4. Already in demail-next: `src/lib/tracking/classify.ts` (bot agents, prefetch headers, first octet 17 as privacy proxy, 3 second minimum open delay, 10 second minimum click delay), `src/lib/sync/*`. The scanner label from the edge, the probable window and the image-fetcher open reason are not in it.
5. Decision: SPLIT. PORT the engagement rules (they are pure functions) and fold them into `classify.ts` as a second layer: add `scanner` and `probable` inputs, a per-workspace or per-instance window setting, and the reason `prefetch` vs `instant`. SKIP the loops, the outbox, lanes, DLQ, worker health and every fleet package (no workers; cron plus SQL claims replace them). SKIP correlate and edgehost (hosted abuse sweep; Vercel domains API replaces edge registration, already handled for portal domains by the DNS TXT proof).
6. Target: extend `src/lib/tracking/classify.ts`; migration `engagement_settings` columns on `organizations` (`machine_open_window_s`, `machine_click_window_s`, `probable_window_s`) with defaults that keep today's 3 and 10 second behaviour. No scanner network list exists in demail-next; start with an empty list and let the operator add CIDR ranges in a table `scanner_networks`.
7. Tests to port:
   - IsInstantUsesTheDispatchClock | sent T, hit T+3s, window 5s | instant (name)
   - IsInstant unknown sent time | sentAt null | false (code)
   - IsInstant before dispatch | hit at T-1h, window 5s | false (code: requires since >= 0)
   - ClassifyClick certain scanner | scanner label set, probable false | scanner, even outside any window (code)
   - ClassifyClick empty UA | UA "" | prefetch (code)
   - ClassifyClick probable inside wide window | probable true, within probable window | scanner (code)
   - ClassifyScannerSourceOutranksTheUserAgent | scanner + normal Chrome UA | machine (name)
   - ProbableScannerWidensTheWindowInsteadOfDeciding | probable, outside both windows | person (name)
   - AProbableLabelNeverTurnsAnAutomatedEventHuman | probable, UA empty | still machine (name)
   - LateBareWebKitOpenIsNotEnoughToProveApplePrefetch | bare WebKit UA, 10 minutes after send | person (name)
   - BareWebKitNamesBothClientsAndNoDevice | bare WebKit | reason mentions Mac Mail and new Outlook, no device claim (name)
   - PrivacyProxyOpen | Apple MPP UA inside window | prefetch (name)
   - GmailProxyClaimsNoDevice | Gmail image proxy UA | not attributed to a device (name)
   - EventTimeFallsBackToNow | "garbage" | now (code)
   - DeriveOriginKeepsOnlyTheMeaningfulPlace | referrer chain | keeps host only (name)
   - RefusedCopyIsNotTheLeadsBounce | refusal from a CC copy | lead not bounced (name)
   - RetryableFailuresAreNotEvidenceAboutTheAddress | 4xx | no suppression (name)
   - ProviderThrottleDoesNotDeactivateMailbox | 429 | mailbox active (name)
8. UX: the Go dashboard shows engagement reasons in the activity timeline. Show "filtered: scanner" with a tooltip so a member sees why opens are lower than another tool's (competitor tools are widely reported to count scanner opens; recalled, not verified here).

### contact (2877 lines, 5 test files)

1. Contact CRUD, CSV and XLSX import with mapping, export, selection (select-all with filters), created events, campaign state on a contact. Depth: Skim.
2. Rules (code and names): import chunk size 500; an import needs one column mapped to Email; a "custom:" prefix needs a key; dedup strategy must be known; a select-all request must carry the filters it applies to; export needs `contact_ids` for scope selected and filters for scope filtered, rejects unknown fields and formats; contact limit follows the workspace and counts only new addresses, and refuses when the limit cannot be read (fail closed); mapping suggestion gives each target field one column, matches existing custom fields, finds email by its values, keeps location columns; created events batch up to 100 and do not fire for suppressed addresses; the next action for a replied lead asks the router, and terminal leads get no preview.
3. Section 10, 11. 4. Already in demail-next: `src/app/app/contacts` (import, export, bulk actions, select-all), `src/lib/csv.ts`. 5. Decision: ADAPT; verify the fail-closed limit and mapping suggestion rules against the existing import page. P1 for mapping suggestion (see importmap). 6. No migration. 7. Tests: SuggestMappingGivesEachFieldOneColumn | two columns "email", "e-mail" | one maps, the other unmapped (name); SuggestMappingFindsEmailByItsValues | header "col3", values are emails | maps to Email (name); ContactLimitCountsOnlyNewAddresses | import 10 with 4 existing | counts 6 (name); ContactAddRefusesWhenTheLimitCannotBeRead | count query error | refused (name); EmitCreated_OnlyNewRowsAndNotWhenSuppressed | mixed | events for new, unsuppressed (name); FoldCustomFieldKey | "First Name" and "first_name" | same key (name); ResolveMapping | duplicate targets | error (name). 8. UX: Go has a mapping step with preview; add a per-row "will skip" count before applying (recalled from competitor imports, not verified here).

### contactimport (589 lines, no tests)

1. Background imports: upload once as a draft, analyse under a mapping, apply in chunks by a leased runner. Depth: Skim.
2. Rules: mapping up to 2000 entries; a started import cannot be started again (conflict); a cancelled import must be uploaded again; cursor pagination validates input; limit at least 1. 3. Section 10. 4. Partial: `src/app/app/contacts/import` runs in the request. 5. Decision: ADAPT. Files over a few thousand rows need chunking: store the upload in Storage, cron `/api/cron/imports` applies 500 rows per run with a claimed lease, progress visible through Realtime. 6. Migration: `contact_imports` (id, organization_id, status draft/analysed/running/done/cancelled/failed, storage_path, mapping jsonb, options jsonb, total, processed, created, updated, skipped, error_sample jsonb, lease_until). 7. Tests (new): ChunkResumesAfterCrash | lease expired at row 1500 | resumes at 1500; CancelStopsAtNextChunk. 8. UX: progress bar and teammates can watch it move.

### copyjudge (270 lines, 1 test file) and importmap (473 lines, 1 test file)

1. copyjudge: asks a model how a campaign email reads to a recipient (bulk-like, clear ask) and returns numbers the Advisor and editor threshold on. importmap: asks a model which field an import column holds when no header rule placed it. Depth: Skim.
2. Rules (names): copyjudge refuses empty copy without a call, flattens HTML and caps the body, reads every answer into the verdict, rejects a missing or unknown answer, content hash is stable across trailing whitespace, prefers the plain text; "reads as bulk" needs confidence unless a claim is made; "lacks a clear ask" respects a floor. importmap asks only about unmapped columns, never sends values (only headers, value kinds and field names), sends nothing when the header row is data, needs an email column, caps long headers, keeps an existing field to one column, falls back to the code suggestion.
3. Sections 5 (content lint) and 10. 4. Not in demail-next (`src/lib/ai/prompts.ts` has drafts). 5. Decision: IMPROVE both, P2, as optional AI checks; the privacy rule of importmap (send headers and value kinds, never cell values) is the part to keep. Competitor practice (not verified here): Smartlead and Instantly show spam checks in the editor. 6. Target: `src/lib/ai/copy-judge.ts`, `src/lib/ai/map-columns.ts`. No migration. 7. Tests: JudgeRefusesEmptyCopyWithoutACall; JudgeFlattensHTMLAndCapsTheBody; InferSendsNoValues (name); InferNeedsAnEmailColumn (name); InferFallsBackToTheSuggestion | model error | code suggestion (name). 8. UX: show the verdict as a chip in the step editor.

### crm, crmmode, hubspot (5356 lines), idempotency

1. CRM service layer (`crm`), a router between providers (`crmmode`), the HubSpot integration (client, push, pull, drain, webhook, import, mapping), and API idempotency keys (`idempotency`). Depth: Skim (hubspot, crmmode), Listed (crm).
2. Rules from hubspot (code and names): API client allows 90 requests per 10 seconds window, 4 attempts; push drain ticks every 2 seconds up to 50 jobs, job timeout 2 minutes, at most 6 retries; list import capped at 25000; deal, task, note and email associations use fixed association type ids; custom properties live in their own group with status values contacted, replied, interested, not_interested, bounced, unsubscribed, meeting_booked, plus last campaign, last contacted, last replied, reply intent, last opened, last clicked, unsubscribed and link; webhook signatures are verified; a "gone" status only on HubSpot's own word; free-mail domains are skipped when matching companies. Idempotency: records live 24 hours; a request in flight over 10 minutes becomes "uncertain" (neither replayed nor re-run); states started, replay, processing, conflict, uncertain; same key with a different request hash is a conflict.
3. Sections 11, 14. 4. Already in demail-next: `src/lib/crm/{hubspot,map,run}.ts`, migrations `002100`, `002200`. Not found: deals, tasks, notes push, webhook, list import, Pipedrive/Salesforce, idempotency. 5. Decision: ADAPT hubspot, only what the feature list needs next: property group rename (use a Demail-named group, see the rebrand rule), status values above, webhook verification. SKIP crmmode until a second CRM exists. idempotency ADAPT, P1 for the public API: `idempotency_keys` table with the same five states. 6. Migration: `idempotency_keys` (organization_id, key, method, path, request_hash, status, response_status, response_body, created_at; primary key (organization_id, key)). 7. Tests: IdempotencyReplay | same key, same hash | stored response (code states); Conflict | same key, other hash | 409; Uncertain | in flight 11 minutes | uncertain, not replayed; VerifySignature (hubspot) | wrong signature | refused (name); AdvanceNeverSpins | paging with same cursor | loop ends (name); EmailDomainSkipsFreeMail | gmail.com | no company match (name); StageStatus | stage label | status value (name). 8. UX: show push errors and a "retry" per skipped reply (shipped as `crm_push_skips`).

### crossorgcopy

1. Copies a campaign or reply templates from one workspace into others the caller also belongs to, as fresh drafts. Depth: Skim.
2. Rules (names and errors): at least one destination and one template; destinations deduplicated and bounded; the caller needs rights in both; a reference from another workspace is refused; images are copied so the destination owns them and a failed copy removes its images; copied tables carry no sealed columns. 3. Section 4 (copy across workspaces). 4. Not in demail-next. 5. PORT, P2. 6. Target: SQL function `copy_campaign(source, targets[])` as `security invoker` so RLS applies on both sides. 7. Tests: AuthorizeMatrix | role combos | allowed only if member of both (name); CopyRefusesAReferenceFromAnotherWorkspace | step references foreign label | refused (name); CopiedTablesCarryNoSealedColumns | copy | no secret columns copied (name). 8. UX: a multi-select of destination workspaces on the campaign menu.

### customhost, edgehost (see consumer), dailythrottle

1. customhost: one definition of who owns a workspace's custom domain (who may verify it, whose forms and tracked links it serves). dailythrottle: per-day creation rate caps on resources that are unlimited by plan. Depth: Read (dailythrottle), Skim (customhost).
2. dailythrottle rules (code): resources campaign, org, scheduled send; the counter key is (resource, scope, UTC day); the first hit sets a 25 hour expiry; the call fails when the post-increment count exceeds the ceiling; a ceiling of 0 or less means no limit; it fails open when the cache is down or errors (the total caps still apply). customhost (names): a custom host serves only its workspaces; a valid host is checked; a portal verification needs the portal target; no portal domain verifies nothing.
3. Section 18 (abuse limits), section 2. 4. Partly: portal domain proof in migration `003200`. dailythrottle not in demail-next. 5. Decision: ADAPT dailythrottle to a Postgres function `bump_daily(scope, resource, ceiling)` that upserts `daily_counters(scope_id, resource, day, count)` and raises `P0001 daily_limit` over the ceiling; fail open is wrong when the DB is the cache, so let the error propagate. P1 (creation abuse control). 6. Migration: `daily_counters` with primary key (scope_id, resource, day), cleanup in the nightly cron. 7. Tests: CheckAndIncrement over ceiling | ceiling 3, 4th call | error "daily creation limit reached for campaign (4 / 3)" (code); ceiling 0 | any | no error (code); day rollover | UTC midnight | counter restarts (code). 8. UX: surface the error as a clear toast with the limit.

### dangerzone (778 lines, 1 test file)

1. Scheduled deletion of an account or workspace with a grace period, cancellation and email warnings. Depth: Skim.
2. Rules (code and names): grace is 30 days for both account and workspace; typing confirmation must equal the workspace name or the account email; only the workspace owner can schedule or cancel workspace deletion; a second schedule while pending is a conflict; cancel needs a pending deletion; execution batches 50; a tick roughly hourly is enough; ending subscriptions are re-asserted at account deletion.
3. Section 17 (GDPR). 4. Not in demail-next. 5. ADAPT, P2: `deletion_requests` table and a daily cron that runs the delete function; no Stripe parts. 6. Migration: `deletion_requests` (id, kind account/organization, subject_id, requested_by, execute_after, cancelled_at, executed_at, warned_at). 7. Tests: confirmation mismatch | wrong name | 400 (name); already scheduled | 409 (name); non-owner | 403 (name). 8. UX: show the date it will run, and a banner with "Cancel deletion".

### delegation (2636 lines, 8 test files)

1. Connects whole domains of mailboxes through an administrator's grant: Google Workspace domain-wide delegation with the instance's service account, Microsoft 365 application consent. Also purchased mailboxes (profile photo, signature, send-as). No token is stored; one is minted per use. Depth: Skim.
2. Rules (names): Google grant needs the admin's own sign-in; Microsoft needs an administrator's sign-in and the tenant id comes from the consent token; sign-ins require PKCE and a nonce; state ties to an unconsumed grant origin; an access token is issued only for mailboxes covered by the grant of the same workspace; auto-consent approves a tenant idempotently and never repeats a password; vendor grants cover only the vendor's domains; imported mailboxes reopen their Google grant; refusals explain the admin console step; state TTL 15 minutes.
3. Section 2 (buy mailboxes `[E1]`, provision in own Workspace or M365 through Admin SDK / Graph). 4. Partly: OAuth for Gmail and Graph in `src/lib/mail`. Domain-wide delegation is not built. 5. Decision: ADAPT, P2 (E1). A serverless function can mint a delegated token with a service account JWT, so no state is stored. Keep the "token only for covered mailboxes of the same workspace" rule. Skip vendor and purchase flows until E1 starts. 6. Migration: `domain_grants` (organization_id, provider, domain, tenant_id, granted_by, status). 7. Tests: AccessTokenOnlyForCoveredMailboxesOfTheGrantsWorkspace | mailbox of another workspace | refused (name); GoogleGrantNeedsTheAdminsOwnSignin | non-admin | refused (name); SigninsRequirePKCEAndNonce | missing nonce | refused (name); AutoConsentIsIdempotent | twice | one grant (name). 8. UX: show the exact admin-console steps on refusal (Go does this).

### docsearch, instancecheck, instancesettings

1. Docs search for the agent; operator health checks (access, fleet, infra, mail, security, store, updates, URLs); database-backed settings. Depth: Skim (instancecheck), Listed.
2. instancecheck answers "is this instance misconfigured and what is the exact fix". 3. Section 18. 4. Already in demail-next: `src/lib/health/setup.ts` and the health page. 5. Decision: ADAPT instancecheck only by adding missing checks to `setup.ts` (cron heartbeats are done; add: sending domain auth, tracking host, secret presence, Resend key). docsearch SKIP. instancesettings SKIP. P2. 6. None. 7. Tests: write one per check with a fake env. 8. UX: each failing check has one "copy the fix" line.

### email (5801 lines, 31 test files)

1. Mailbox lifecycle: connect (OAuth, app password, server details with validation), reauth, disconnect or delete, tags, sync policy, warmup setting changes, send identity, signature import, tracking-domain sweep, worker load and release. Depth: Skim (constants, names).
2. Rules (names and constants): server validation tries up to 2 attempts, 14 second wait per leg, 2 minute connect budget, names the leg that timed out and the fallback port, refuses a private host and an untrusted certificate; cleartext is allowed only for loopback on self-host; OAuth refuses an untrusted return origin; Google needs full mail access and a partial consent is refused (a broader scope satisfies a narrower one; a missing scope field does not block); Outlook never forces consent; personal Gmail refused unless enabled; reauth must be the same account; reauth keeps the stored refresh token when the provider omits it and refuses when there is none anywhere; an OAuth mailbox cannot have SMTP/IMAP credentials edited and vice versa; deleting a cloud-enrolled mailbox revokes the enrollment first; imported signature is plain-text derived and size-limited; tags validated before the repository; onboarding state lasts 10 minutes, vendor consent 24 hours; diagnostic detail limited to 512 characters and never records a successful payload.
3. Section 1. 4. Already in demail-next: `src/lib/mail/{connect,credentials,gmail,graph,manual,oauth,send,types}.ts`, migrations `000300`, `000700`, `000800`. SMTP/IMAP is open (long-lived connection issue, roadmap Phase 3). 5. Decision: ADAPT; verify these rules in the existing connect flow: partial-consent refusal, same-account reauth, keep-refresh-token, private-host refusal for manual servers (SSRF), diagnostic body limits. SKIP all worker and cloud code. 6. No migration. 7. Tests: PartialConsentIsRefused | Google scopes lack mail | refused (name); BroaderScopeSatisfiesNarrowerOnes | granted mail.full, asked narrower | accepted (name); FinishReauth_WrongAccountIsRefused | other address | refused (name); FinishReauth_KeepsStoredRefreshTokenWhenProviderOmitsIt | no refresh_token in response | old one kept (name); FinishReauth_RefusesWhenNoRefreshTokenAnywhere | none stored, none returned | refused (name); ValidationError_PrivateHost | host 10.0.0.5 | refused (name); ValidateMailSecurity_CleartextIsLoopbackOnlyAndSelfHostOnly | plain port to public host | refused (name); OAuthStartRejectsUntrustedReturnOrigin | return to evil.example | refused (name); UpdateSMTPIMAPCredentials_RefusesOAuthMailboxes | OAuth mailbox | refused (name); DiagnosticBodyNeverRecordsASuccessfulPayload | 200 body | not stored (name); ImportedSignatureTooLargeIsRefused | oversize | refused (name); NormalizeMailPasswords | spaces in an app password | stripped (name). 8. UX: a diagnostics line per failed connect naming the leg (host, TLS, auth) as Go does.

### emailsend, emailverify, listgate (see below)

#### emailsend (661 lines, 4 test files)

1. Compose send, scheduled send, forward, header checks, suppression check. Depth: Skim. 2. Rules: a scheduled send must be in the future and at most 29 days ahead; header values refuse injection (CR or LF) and are tidied; a forward keeps the original in a stored form and is filed without threading; forwarded links are untracked on the way back; direct tracking applies only with a host and a link store; the HTML-only body renders its text part; a suppressed recipient is refused. 3. Section 8. 4. Compose exists (`unibox/compose`); scheduled send, forward not found. 5. ADAPT, P1 for the header check, P2 for scheduled send and forward. 6. Migration: `scheduled_sends` (id, organization_id, mailbox_id, payload jsonb, send_at, status). 7. Tests: CheckHeaderValuesRefusesInjection | "a\r\nBcc: x" | refused (name); MaxScheduleHorizon | 30 days | refused (code: 29 days); CheckSuppression | suppressed address | refused (name); SendEmailRendersTheTextPartOfAnHTMLOnlyBody | html only | text part generated (name). 8. UX: "Send later" with presets.

#### emailverify (795 lines, 3 test files)

1. Pre-send verification: loads due contacts, picks the workspace's verifier (paid provider else in-house probe), stores verdicts, offers re-verify. Depth: Skim + breaker.go read.
2. Rules (code): the in-house probe has a self-check breaker: ring buffer of the last N verdicts (minimum window 10); when the share of "invalid" crosses a percentage threshold, the probe's rejections are filed as "unknown" (which still sends) until a cooldown passes, then the window restarts. Reason: the probe once rejected good addresses wholesale because of its own environment. An exhausted paid account with no balance is held past the lookup cache; an older check cannot clear a newer failure; re-verify says why a verifier was passed over.
3. Section 10. 4. Already in demail-next: `src/lib/verify/{check,lists,run,syntax}.ts` (syntax, MX, disposable, role, typo; no SMTP probe by design). 5. Decision: ADAPT: no probe means no breaker needed; port the paid-provider rules (consensus is shipped in `enrichment/consensus.ts`) and the "older check cannot clear a newer failure" rule. P1 check only. 6. None. 7. Tests: BreakerTripsOnAnInvalidFlood | 20 results, 90 percent invalid, threshold 50 | open (name); BreakerNeedsHalfAWindow | window not half full | closed (name); OlderCheckDoesNotClearANewerFailure | out-of-order results | newest wins (name). 8. UX: none.

#### listgate (102 lines, 1 test file)

1. Projects a campaign's hard-bounce rate before launch from known-invalid addresses. Depth: Read.
2. Rules (code): thresholds block at 4.0 percent, warn at 2.0, minimum audience 50, advise verification when 50 percent or more of the audience was never checked. Deliverable excludes suppressed and unsubscribed leads, counted in SQL once (a contact can be both). Projection counts known-invalid only: an unverified address is never assumed to bounce, because most customers never verify and any weight would refuse every launch. Below 50 deliverable the list is never blocked ("too small to judge; sending anyway"). Nothing deliverable gives a summary and no block. Unverified share alone sets Warn, not Block (so the advice is shown, since a preflight report shows only checks that did not pass).
3. Sections 4, 9 (list quality launch check). 4. Partly: pre-launch review in `campaigns/[id]/review` lists blank merge fields and unsubscribed leads; `src/lib/verify` exists; the bounce projection is not found. 5. Decision: PORT, P0. 6. Target: `src/lib/send/listgate.ts` (pure), called by the review page and by `start_campaign`; the SQL for `{deliverable, invalid, unknown}` counts one query. No migration. 7. Tests to port:
   - ProjectNeverBlocksAnUnverifiedList | 1000 deliverable, 0 invalid, 1000 unknown | no block, warn true, unverified 100 (code)
   - ProjectCleanVerifiedListIsQuiet | 1000, 0 invalid, 0 unknown | no warn, summary "Projected hard bounce is about 0.0%." (code)
   - ProjectBlocksAKnownBadList | 1000 deliverable, 40 invalid | block at 4.0 (code, inclusive)
   - ProjectWarnsInTheMiddleBand | 1000, 25 invalid | warn, no block (code)
   - ProjectNeverBlocksATinyAudience | 49 deliverable, 20 invalid | no block, "too small" (code)
   - ProjectExcludesLeadsThatWillNeverBeSentTo | suppressed leads present | deliverable excludes them (name)
   - ProjectWithNothingDeliverable | 0 | no block, message (code)
   - ProjectUsesTheCountedDeliverableNotASubtraction | contact both suppressed and unsubscribed | counted once (name)
   - boundary 39 of 1000 invalid | 3.9 percent | warn not block (code)
8. UX: show the verdict on the launch dialog with a "Verify list" button (competitors offer verification before launch; recalled, not verified here).

### feature (578 lines, 7 test files)

1. Plan-based feature gates (writing assistant paid only, warmup-only plans, premium pool, partner holds, free tier 20 emails a day, contact limit override then plan then cap). Depth: Skim. 2. Self-host keeps AI open ("SelfHostKeepsAIOpen"). 3. Section 18. 4. Not applicable. 5. SKIP: Demail has no plans. Keep only: contact limit resolves override, then plan, then hard cap, if a hosted edition appears. 6. None. 7. Tests: none to port. 8. None.

### form (1470 lines, 5 test files)

1. Hosted lead-capture forms: builder CRUD, public render and submit, custom forms domain, stats, junk triage. Depth: Skim.
2. Rules (code and names): minimum fill time 2 seconds; stats trend 14 days and range 7, 30 or 90 days; stats buckets 8, identified list 25; status draft, published, archived; success message length bounded; a page break is structure only; duplicate `map_to` is refused; a form's redirect goes only to the workspace's own domains; a forms domain is refused when another workspace holds it, needs workspace proof to verify, keeps working after verification without re-proof, and forms stay off the portal domain; a submission without an email field stores data only; public id shape is fixed. Triage: only submissions with at least 12 runes are judged; state capped (4000 runes total, 500 per value, labelled answers only); junk at 0.80 confidence wins over a choice; a choice at or above 0.70 files; low confidence or an unknown choice files as "other"; an error leaves it untriaged; a 5 second timeout.
3. Section 12. 4. Already in demail-next: migrations `002300`, `003400`, `003800` to `003820`, `src/lib/forms/*`, `/api/forms/[slug]`, form builder pages. Not found: triage and stats range. 5. Decision: ADAPT, P2: add the AI triage with the same thresholds, and stats. 6. Migration: `form_submissions.triage jsonb` (label, confidence, junk) additive. 7. Tests: TriageJunkWinsOverChoice | junk 0.85, choice 0.9 | junk (name); TriageChoiceAboveFloor | 0.70 | filed (name); TriageLowConfidenceFilesAsOther | 0.69 | other (name); TriageSkipsShortSubmissions | 11 runes | no call (name); TriageErrorLeavesUntriaged | model error | null (name); TriageStateCapsValues | 900-rune value | 500 (name); FormRedirectGoesOnlyToTheWorkspacesOwnDomains | other host | refused (name). 8. UX: a triage chip on submissions.

### guardrail (289 lines, 1 test file)

1. Auto-pauses a campaign whose engagement rates leave a band its owner set, before a mailbox provider acts. Pure function over counts. Depth: Read.
2. Rules (code):
   - No decision unless `sent >= minSample` and `sent > 0`.
   - Rules are checked worst first and the first breach wins: complaint rate (at or above max), bounce rate (at or above max), reply rate (strictly below the floor). A fourth rule, "placement", is a scheduled placement test under its alert threshold on a monitor set to pause.
   - A threshold of 0 disables its rule. The reply-rate floor is off by default.
   - `rate = part / whole * 100`, zero when whole is not positive.
   - The reason sentence names the rule, the observed rate, the sample size and the threshold. Rates under 1 percent print with two decimals, others with one.
   - Provider guidance in the comments: 0.10 percent complaints is the line, 0.30 percent is never to be reached; 5 percent bounce is review, 10 percent can pause.
3. Sections 4 ("daily budget per campaign; auto-pause with a reason"), 9. 4. Not in demail-next as a rule set (health bands pause mailboxes, not campaigns). This overlaps with the circuit breaker in `advanced`: the breaker is rolling 7 days with min 50; the guardrail is lifetime counts with a per-campaign sample floor and also covers the reply floor.
5. Decision: PORT, P0, and MERGE with the breaker into one module: evaluate on a rolling window when it has enough sends, else lifetime, with the worst-first order and the same reason text. Do not ship two pause mechanisms.
6. Target: `src/lib/send/guardrail.ts` called from the send run after each batch and from the reply/bounce handlers. Migration: on `campaigns`: `guard_complaint_max numeric default 0.10`, `guard_bounce_max numeric default 4`, `guard_reply_min numeric default 0`, `guard_min_sample int default 50`, `paused_reason text`, `paused_rule text check (paused_rule in ('complaint_rate','bounce_rate','reply_rate','placement'))`. Defaults stay inside the provider lines. The Go defaults for these were not read (only the test fixture shows `MinSample: 50`, `ReplyRateMin: 0`); pick the values above and record them in the spec.
7. Tests to port:
   - QuietWhenEverythingIsHealthy | fixture, sent 1000, healthy counts | nil (name)
   - SampleFloorSuppressesNoise | sent 49, minSample 50, 10 bounces | nil (code)
   - ZeroSendsNeverTrips | sent 0, minSample 1 | nil (code)
   - BounceCeiling | sent 1000, bounced 40, max 4 | breach bounce_rate, observed 4.0 (code)
   - BounceCeilingIsInclusive | observed equals max | breach (name)
   - ComplaintCeilingUsesTwoDecimals | sent 1000, complaints 1, max 0.10 | reason contains "0.10%" (code)
   - ComplaintsOutrankBounces | both over | complaint_rate (name)
   - ReplyFloorIsOffByDefault | min 0, replies 0 | nil (name)
   - ReplyFloorTripsWhenConfigured | min 1.0, replies 5 of 1000 | reply_rate (name)
   - ReplyFloorIsExclusiveAtTheThreshold | replies exactly 1.0 percent | nil (name)
   - ThresholdOfZeroDisablesARule | bounce max 0, 900 bounced | nil (name)
   - BreachCarriesTheSampleItWasComputedOver | any breach | `sample == sent` (name)
8. UX: threshold inputs on the campaign settings with the provider lines as helper text; the pause reason shown in the campaign header.

### inboxagent (334 lines)

1. Drafts a suggested reply when an inbound human reply lands, stores it for Approve-and-send, Edit or Discard, and never sends on its own. Depth: Skim.
2. Rules (code and comment): paid and opt-in in the Go stack; draft timeout 45 seconds; at most 20 thread messages passed as context; draft stored awaiting a human. 3. Section 8 (inbox agent; auto-send is `[E5]`). 4. Already in demail-next: AI reply drafts (`src/lib/ai/run.ts`, migration `001900`) with "sent only by a member's click", which matches. 5. Decision: ADAPT, shipped; add the 20-message context cap and the 45 second timeout if missing (not checked). 6. None. 7. Tests: none in Go (no test files). 8. UX: none.

### inboxtag (2737 lines, 13 test files)

1. Classifies inbound mail into workspace labels, relevance and priority, a human-or-automated kind, intent, signals (asks for a call, requests removal, action required), "who owes whom a reply" and out-of-office return dates. Code decides, the model only answers questions. Depth: Read (policy.go header and constants, act.go), test names.
2. Rules (code):
   - One model call per email with all questions together; zero calls for outbound mail; idempotent per message id; direction, sender, campaign context and deterministic automated signals are facts and never asked of the model. Reason: given only a body the model called outbound mail a human reply at 0.94 confidence.
   - Confidence floors: 0.70 to act on a choice (below it the thread is labelled "Needs review" and nothing else happens), 0.60 for a yes/no signal to count as present, 0.80 ("strong") before anything pauses a sequence or suppresses an address. Body sent as state is capped at 4000 characters after quoted text is stripped.
   - Priority bands: score 70 or more "now", 40 or more "today", 15 or more "whenever".
   - Follow-up state: our court after 2 days, follow-up due after 5, going cold after 10.
   - Actions (`PlanActions`): only for a confident human reply (kind confidence at least 0.70, not needing review). Not-now intent with the setting on holds for the configured days. Not-interested or wrong-person with the setting on stops (a 365 day hold, `StopHoldDays`, never permanent). A call request, or a scheduling intent, opens a task ("They asked for a call" or "Confirm the time they proposed"). A removal request read at 0.80 or more with the setting on suppresses the address, and it cancels every other planned action for that contact (a person who asked to be removed is suppressed, not held). The intent "opt_out" alone is not enough to suppress.
   - Return date: asked only when a hold would read it; a failed date call keeps the parsed date; a doubted date falls back (see advanced).
   - Deterministic kinds: bounces, system reports and notices are told from autoresponders without a model; a notification that tells the recipient of a problem with their own account stays in the inbox as "Action required" when the check is on, and is asked only that question offline; German automated mail is decided offline.
   - Sweep: pages through every thread, resumes after the last evaluated thread, replaces rather than accumulates, never moves its mark past a failed read, stops when its lease is taken over, steps past a page that keeps failing.
   - Custom workspace questions (yes/no, pick-one) are validated; a saved label that became built-in is kept.
3. Section 8 (Inbox tagging, act on a verdict, multilingual reading). 4. Already in demail-next: opt-in reply classification with intents and summaries (`src/lib/ai/classify.ts`, migration `002000`). Not found: kinds, signals, priority, actions plan, follow-up states, custom questions. 5. Decision: ADAPT + IMPROVE, P0 for the action plan and kinds, P2 for custom questions and the sweep. Port `decide` and `PlanActions` as pure TypeScript with the same floors; make the model call return JSON. Improve (competitor inboxes use lead status labels such as Interested, Meeting booked, Out of office, Wrong person; recalled, not verified here): keep the label set aligned with those names so users migrating from them recognise the statuses.
6. Target: `src/lib/ai/inboxtag/{policy,decide,plan,run}.ts`, migration `thread_verdicts` (message_id unique, organization_id, kind, kind_confidence, intent, intent_confidence, signals jsonb, relevance, priority, labels text[], actions text[], model, raw jsonb), `org_inbox_tagging_settings` (hold_on_not_now, not_now_hold_days, stop_on_declined, task_on_call_request, suppress_on_removal_request, action_required_check). All actions off by default, matching the safety rule that nothing sends or suppresses without opt-in.
7. Tests to port:
   - PlanActionsDefaultsPlanNothing | default settings, any verdict | empty plan (name)
   - PlanActionsOnlyOnAConfidentHumanReply | kind confidence 0.69 | empty (code)
   - PlanActionsByIntent | not_now, setting on, 30 days | hold 30 (name)
   - PlanActions stop | not_interested at 0.70, setting on | stop true (code)
   - PlanActionsSuppressNeedsStrongAndWins | removal 0.79 | no suppress; 0.80 | suppress, hold 0, stop false, task empty (code)
   - ReplyClassFor | kind/intent pairs | class mapping (name)
   - ActionRequiredKeepsANotificationInTheInbox | notification with account problem | label Action required (name)
   - RoutineNotificationStaysAutomated | newsletter | automated, no review (name)
   - OfflineNotificationWithTheCheckOffMakesNoCall | check off | zero calls (name)
   - OneCallPerEmailWithAllQuestions | any inbound | one call (name)
   - ZeroCallsForOutbound | outbound | zero calls (name)
   - IdempotentPerMessageID | same id twice | one call (name)
   - LowConfidenceStopsAtNeedsReview | 0.5 | label Needs review only (name)
   - DeterministicKindOverridesModel | bounce headers, model says human | bounce (name)
   - DeterministicKindTellsNoticesFromAutoReplies | notice vs vacation | different kinds (name)
   - GermanAutomatedMailIsDecidedOffline | German out-of-office | no call (name)
   - IntentIgnoredForNonHumanKinds | autoresponder with intent | intent dropped (name)
   - SweepNeverMovesTheMarkPastAFailedRead | read fails at thread 5 | mark stays (name)
   - FollowUp | last outbound 6 days ago | follow-up due (code constants)
   - FollowUpToleratesFutureTimestamps | timestamp in future | no negative days (name)
   - SignalLabelsOnlyOnHumanReplies | autoresponder | no signal labels (name)
8. UX: Go has a review page for verdicts and a settings section. Make better: show the verdict beside each thread with the confidence, a one-click "this is wrong" that stores a correction for later calibration, and a per-action toggle that shows the exact outcome in words ("Holds the lead for 30 days").

### integration (8488 lines, 12 test files)

1. Third-party integrations: catalog, OAuth connects, per-provider connect and disconnect, event-driven actions, inbound webhooks (Calendly, Cal.com, Clay), Slack, Google Sheets, the automation graph executor with AI conditions and AI agent nodes. Depth: Skim (constants, file names, test names).
2. Rules (code): an automation graph run has at most 128 hops and a chain depth of 5 (an automation that triggers another stops at 5); an AI node has a 20 second timeout and 512 output tokens (2048 for the stronger tier); an AI agent node runs at most 4 iterations within 45 seconds; AI condition prompts at most 2000 characters; after 20 AI credit failures the automation pauses; inbound signing keys are 8 to 512 characters and requests are signature-verified; public errors do not leak internals.
3. Section 14. 4. Not in demail-next: no automation builder, no Slack, Calendly or Sheets. `campaign_branches` and `rules` cover in-campaign branching only. 5. Decision: ADAPT and split: (a) Slack notifications and approvals, P2; (b) Calendly and Cal.com webhook to "meeting booked" and stop-on-meeting, P1 (the feature list says stop on booked meeting is inherited, so verify what exists); (c) the automation builder, P2, only after the registry in `aitools` exists; reuse its limits above. SKIP the community catalog. 6. Migration: `integrations` (organization_id, provider, config sealed, status), `inbound_hooks` (organization_id, kind, token hash, signing key sealed), `automations`, `automation_runs` (depth, hops). 7. Tests: chain depth | automation A triggers B ... 6th | stops at depth 5 (code constant); hop limit | cycle | stops at 128 (code); inbound signature | bad signature | 401 (name `inbound_signature` file); popularity retry n/a. Go test names were not read for this package; list and confirm before porting. 8. UX: no page was read in detail.

### leadfinder (6224 lines, 4 test files)

1. Finds local businesses on a map through swappable place providers (OpenStreetMap, Foursquare, Google, Outscraper), reads their websites for owners, emails, phones and socials, finds people, scores reachability, and turns leads into contacts. Depth: Skim (constants, provider interface, error strings, test names).
2. Rules (code):
   - Search area: radius at most 50 km, polygon at most 200 points; OSM returns at most 1000 results with a hedged retry after 10 seconds; Outscraper pages of 20 with a maximum skip of 400; selection and map points capped at 5000; search timeout 55 seconds; search text under 120 characters, a search name 1 to 120 characters.
   - Providers implement `Search(query) -> page + cursor`; a provider is "available" when free or a key exists, key source is none, workspace or instance; page size, max pages and cost per page are shown to the user.
   - Website crawl: at most 7 pages, 12 second page timeout, 8 emails and 60 addresses per site, at most 4 pages through the reader service.
   - Enrichment runs in chunks of 24 leads, 6 in parallel, at most 3 verification calls per lead, 50 seconds per lead (2 minutes for slow sites), 45 minutes per run.
   - People: at most 25 people per site; guessed emails try at most 15 probes per lead and 8 per person, at most 10 guessed people. Email confidence scale: published and verified 100, pattern and verified 95, published 80, entered by hand 80, known pattern 60, a guess 25.
   - Lead data: at most 20 tags (40 characters each), notes 5000 characters, status from a fixed list, at least one lead selected for actions.
3. Section 10. 4. Not in demail-next (`src/lib/enrichment` is for existing contacts, not map search). 5. Decision: ADAPT, P1: free OSM provider first (no key, self-host friendly), then Foursquare and Outscraper adapters through the same interface; site reading through plain `fetch` with a hard page cap and the same SSRF rule as webhooks; skip the map polygon editor at first (radius search) and use MapLibre with OSM tiles (no key). Competitor note (not verified here): the other tools in the feature list search a contact database by filters; the map is Demail's own angle, so keep it. Verification at three calls per lead reuses `src/lib/verify`. Long runs (45 minutes) must become a chunked cron job.
6. Target: `src/lib/leads/{providers/*,crawl,people,score}.ts`, `src/app/app/leads/*`, `/api/cron/leads`. Migration: `lead_searches` (organization_id, name, query jsonb, provider), `leads` (organization_id, provider, provider_id, name, address, lat, lng, website, phone, emails jsonb with confidence and source, people jsonb, status, tags text[], notes, score, enriched_at, unique (organization_id, provider, provider_id)), `lead_enrichment_jobs` (lease, cursor, processed). RLS by org; `lat/lng` with a plain btree and a bounding-box query (no PostGIS needed at this size).
7. Tests to port: names only were read (leadfinder_test.go, people_test.go, sitefind_test.go, websearch_test.go); the bodies must be read before porting. Cases defined from the constants: RadiusTooLarge | 50001 m | 400; PolygonTooBig | 201 points | 400; CrawlCaps | site with 20 pages | 7 fetched; EmailsCapped | 20 emails on a site | 8 kept; ConfidenceOrder | published verified vs guess | 100 vs 25; PeoplePerSiteCap | 40 people | 25; TagLimit | 21 tags | 400; DedupByProviderId | same place twice | one row. (code constants)
8. UX: the Go page has a map with pins or heatmap, color by reachability or score, saved searches, a lead drawer, a people tab and an enrichment progress bar. Keep these; make better: show cost per page before running a paid provider and a running total, because a paid search can spend money (the feature list says anything that spends money is off by default and needs a toggle).

### leadreview (691 lines, 2 test files) and leadsync (441 lines, 1 test file)

1. leadreview: the Review tab: campaign readiness, each lead's rendered emails, per-lead copies, approving leads before their first email, and a write-ahead renderer. leadsync: on-demand Google Sheets to leads sync ("Sync now"). Depth: Skim.
2. Rules (code and names): batch actions take at most 500 contact ids, never both ids and "all"; list limit 1 to 200 (default 50); the "missing" filter must be a known merge field name; review mode must be on to hold leads; status filter all, waiting, ready, held or started; an edited email needs a body and a bounded length; write-ahead renders 10 leads per pass, 4 in parallel, every 30 seconds, 5 passes, 100 campaigns per tick. leadsync: needs sheet id, a non-empty column mapping, and a connection that belongs to the same organization; an empty sheet or tab is refused.
3. Section 4 (approve leads, per-lead preview, edit). 4. Already in demail-next: `campaigns/[id]/review` (blank merge fields, unsubscribed and failed-verification leads, per-lead preview). Not found: approve-before-send hold, 500-id batches, Sheets sync. 5. Decision: ADAPT. Approval hold, P2; Sheets sync, P2 (uses the Google connection that Gmail OAuth already stores only if the Sheets scope is requested; this needs a separate consent). Skip the write-ahead renderer: render at send time (cheap in TypeScript). 6. Migration: `campaign_leads.review_state` (waiting, ready, held, started) additive; `lead_sync_sources`. 7. Tests: batch of 501 ids | 400 (code); ids and all together | 400 (code); sheet from other org's connection | 400 (code). 8. UX: preview a lead's rendered subject and body in a side panel; edit one lead's email (shipped in the feature list).

### lifecycle (73 lines, 1 test file)

1. Decides when a cold mailbox rests and when it returns after probation; resting removes it from cold rotation while warmup keeps its reputation. Depth: Read.
2. Rules (code):
   - Only auto-managed states change (a mailbox a member holds or locks is left alone).
   - Warmup health "quarantined" or "blocked" means rest. Watch and throttled never rest: they slow cold volume only.
   - If the pool gave no current report (unknown), a mailbox never starts a rest, and a resting one has its probation clock restarted (time without a report is not probation).
   - No warmup signal at all (health empty): never rest; a mailbox already resting resumes once the rest window has passed.
   - Back in the pool (any other health): a resting mailbox resumes only when the rest window and probation are served, otherwise it stays; a non-resting mailbox is active.
   - `RestartProbation` re-stamps the clock without a state change, so probation measures healthy time.
3. Sections 1 (lock, rest), 3 (health bands), 9. 4. Partly: demail-next has health bands that throttle or pause (`src/lib/deliverability/run.ts`); no rest and probation clock. 5. Decision: PORT, P1 (after the warmup health bands in this repo are stable). Note: the Go "Next" for unknown evidence stays in the current state; keep it. The rest duration lives in `models.SendLifecycleState.ReadyToResume`, which was not read: set rest 7 days and probation per the existing bands (quarantine 7 days, blocked 30 days in the feature list) and write the spec.
6. Target: `src/lib/deliverability/lifecycle.ts` (pure), called by the deliverability cron. Migration: `mailboxes.send_state text check (send_state in ('active','resting','held','locked'))`, `send_state_since timestamptz`.
7. Tests to port (cases from code; Go names are the listed ones):
   - QuarantinedRests | active, health quarantined | resting, reason mentions health (code)
   - BlockedRests | active, blocked | resting (code)
   - RestingAndStillQuarantinedRestartsProbation | resting, quarantined | resting, restart true (code)
   - WatchAndThrottledNeverRest | active, throttled | active (code)
   - UnknownCloudNeverStartsARestOrServesProbation | active, unknown report | active no change; resting, unknown | restart true (name)
   - UnknownHealthWithNoClockStaysResting | resting, health empty, since nil | stays resting (name)
   - UnknownHealthResumesOnlyAfterTheRestWindow | resting, health empty, window passed | active (name)
   - ResumesAfterProbation | resting, healthy, window served | active, "recovered and served its rest" (code)
   - StaysRestingBeforeProbation | resting, healthy, window not served | resting, no change (code)
   - HeldMailboxIsNotAutoManaged | held, quarantined | unchanged (code)
8. UX: show "Resting until (date), because the warmup health is quarantined" on the mailbox row, with a manual "return now" for owners.

---

## Packages with no further detail

`appattest`, `admin`, `admindevice`, `adminoutreach`, `consumermetrics`, `fleet`, `fleetjoin`, `fleetmetrics`, `fleetnode`, `fleetscale`, `eventschemas`, `keystatus`, `instanceconfig`, `group`, `discount`, `docsearch`: SKIP as stated in the index. For each the Go package is operator, hosted or worker-fleet code with no equivalent in a serverless target.

Not covered in depth (honest list): `agency` (billing and AI top-up files were not read), `aitools` (tool bodies not read, only names, risk flags and test names), `analytics` (query bodies not read), `auth` (service bodies not read), `cloudlink` (names only), `delegation` (names and constants only), `email` (service bodies not read), `hubspot` (mapping.go and constants only), `integration` (constants and file names only), `leadfinder` (constants, provider interface and errors only), `form` (constants and names only). The rules listed for those come from constants, error strings and test names, and each is marked "name" where a test body must still be read.

---

## Build list for this group

### P0 (rules that protect sending and the sender's reputation; all pure functions)

1. `listgate` projection at launch (`src/lib/send/listgate.ts`). Smallest, fully specified, 9 test cases.
2. `guardrail` plus the `advanced` circuit breaker merged into one campaign auto-pause (`src/lib/send/guardrail.ts`, migration with thresholds and `paused_reason`).
3. `behavior` human workday and next-open (`src/lib/send/workday.ts`, mailbox `behavior jsonb`, `daily_plans`).
4. `advanced` reply handling: intent mapping, reply opt-out eligibility, out-of-office hold with return date, lead holds table (`lead_holds`).
5. `inboxtag` kinds and action plan with floors 0.70, 0.60, 0.80 and all actions off by default.
6. `consumer` engagement rules: scanner label, probable window and prefetch vs instant reason, added to `tracking/classify.ts`.

### P1

7. `lifecycle` rest and probation for cold mailboxes.
8. `bounceclass` second-pass cause with 0.80 floor.
9. `compose` sender scoring with reasons.
10. `dailythrottle` as a Postgres counter (`daily_counters`).
11. `apikey` keys, scopes, IP allowlist, rate limit, `idempotency_keys`; `audit_log`.
12. `analytics` honest "unknown is not zero" and error grouping; `clientreport` scheduled reports.
13. `advisor` detectors and findings table (hourly cron).
14. `leadfinder` with OSM first; `apollo` as an enrichment adapter.
15. `email` rule check against the connect flow (partial consent, same-account reauth, keep refresh token, private host refusal, header injection check in `emailsend`).
16. `contact` import mapping rules and `contactimport` chunked background imports.

### P2

17. AI registry, agent and MCP (`aiagent`, `aitools`, `aiagentargs`), after P0 and P1 so the tools wrap real services.
18. `integration`: Slack, Calendly/Cal.com (check first what stop-on-meeting does today), automations.
19. `agencyhome` cross-client inbox, `agency` pool alerts, `crossorgcopy`, `dangerzone`, `cliauth`, `authrisk`, `delegation` for E1, `copyjudge`, `importmap`, `form` triage, `leadreview` approval hold, `leadsync`, `hubspot` extras (webhook, deals, tasks, notes), `clay`.

## Risks

1. **Hosted classifier dependence.** `inboxtag`, `bounceclass`, `copyjudge`, `importmap` and form triage were calibrated against one pinned model (the Go comments say tuning the thresholds is tuning the product). An OpenAI-compatible model with a JSON `confidence` will give different calibration. Keep floors in one policy file, store raw answers and model name on every verdict (Go does, "RawProbabilitiesPersisted"), and re-tune on real data before enabling any action.
2. **Silent permanent actions.** Suppression from a reply is irreversible in practice. Keep the 0.80 floor, the "removal signal only, not the intent alone" rule and the opt-in default.
3. **Two pause systems.** The Go stack has both the breaker (rolling) and the guardrail (lifetime). Shipping both would pause for two reasons in two places. Merge them (P0 item 2).
4. **Day numbering.** `behavior` uses a Monday-indexed weekday mask; demail-next `send_days` uses bit 0 = Sunday. One conversion function and a test, or the first week of every mailbox is wrong.
5. **Serverless limits.** Lead enrichment (45 minutes), imports and sweeps must be chunked cron jobs with leases (`FOR UPDATE SKIP LOCKED`), and every cron route needs a heartbeat (already built).
6. **Grants and RLS.** Every new `security definer` function needs its grants set in the same migration; the previous round had two gaps found only in review. Add a migration check that lists functions executable by `anon` or `authenticated`.
7. **Cost and consent.** Lead finder providers, AI calls and verification spend money; keep them off by default with a workspace toggle and show cost before running. LinkedIn-style channels are outside this group.
8. **Test bodies not read.** Many test cases above are tagged "(name)". Read the Go test body before writing the TypeScript test, or the case may assert something different from what the name suggests.
9. **Unread code.** The "Not covered in depth" list above is where hidden rules most likely remain (billing, delegation purchase flows, hubspot mapping, integration actions, leadfinder providers). A second pass on those packages is needed before their section is treated as a spec.
