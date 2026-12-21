# Port map G2: the Go stack, `internal/app/` packages m to z

Scope: every directory under `internal/app/` whose name starts with m to z (65 packages). There are no `.go` files directly in `internal/app/`. Target: demail-next (TypeScript, Next 16, Supabase, Vercel, pg_cron). Read-only on the Go code; this file is the only output.

## How to read this file

Each package has eight parts: 1 purpose, 2 rules, 3 feature-list sections served, 4 already in demail-next, 5 decision, 6 target module and migrations, 7 Go tests worth porting, 8 UX notes.

Decision words: PORT (rewrite as is), ADAPT (rewrite simpler, the change is stated), IMPROVE (competitor-informed change, stated), SKIP (reason given).

Test lines use `name | input | expected` and end with a tag:
- `[read]` the test body was read and the input and expected value are quoted from it.
- `[name]` only the test name was read. The input and expected value are inferred from the name and must be confirmed against the Go test before porting.
- `[derived]` no Go test exists. The case is derived from code that was read, and the file and symbol are named.

Packages that are skipped, small, or already covered are grouped in compact sections or tables that keep only the parts that apply (purpose, rules read, decision, tests). Reading depth is stated per package. A package marked "survey" had its package comment, constants, exported function list and test names read, not every line. Nothing here is guessed beyond that; where a rule was not read, the section says so.

Platform constraints that drive most decisions (from `demail-next/docs/ROADMAP.md` and `README.md`): Vercel and Supabase Edge Functions cannot hold long-lived connections, so IMAP and SMTP mailboxes are not supported today; there is no Redis, Kafka or worker fleet; jobs are `pg_cron` plus `pg_net` calling `/api/cron/*` every minute; outbound mail is Gmail, Microsoft Graph or Resend; secrets are sealed with `src/lib/crypto/secretbox.ts`.

What demail-next already has (checked in `src/lib`, `src/app`, `supabase/migrations`): mailboxes with OAuth and connect links, sync by polling, unibox with reply and compose, tracking, deliverability bands, DNSBL, warmup between own mailboxes, placement probing (`src/lib/warmup/placement.ts`), campaigns with variants, branches, rules and winner promotion, AI drafts and classification, HubSpot sync, forms, website tracking, agencies and branding, portal domains, email verification, segments, enrichment, i18n (en, hu). Not present: SMTP/IMAP, outbound webhooks, notifications, Salesforce, Pipedrive, Zoho, social channels, placement test product, vendor import, tool importers, workspace export, Slack app, teams, API keys and OAuth apps, billing.

## Summary table

| Package | Lines (non-test) | Decision | Priority |
|---|---|---|---|
| social | 4484 | ADAPT (LinkedIn first, adapter based) | P1 |
| salesforce | 4977 | ADAPT | P1 |
| pipedrive | 6364 | ADAPT | P1 |
| vendorconn | 2624 | ADAPT | P1 |
| mailboximport | 3502 | ADAPT | P1 |
| unibox | 1506 | ADAPT and IMPROVE | P0 |
| replyclassify | 2460 | PORT and IMPROVE | P0 |
| warmup (health bands) | 1081 | ADAPT, placement rule only | P1 |
| warmupramp | 405 | ADAPT, freeze and reply gate only | P0 |
| webhook | 1070 | PORT | P1 |
| placement | 3615 | ADAPT | P1 |
| sendingdomain | 1812 | ADAPT | P1 |
| toolmigrate | 2457 | ADAPT | P1 |
| notification | 1061 | ADAPT | P1 |
| template | 184 | PORT | P1 |
| owndomain | 298 | PORT | P1 |
| mailpush | 407 | ADAPT | P2 |
| store | 8830 | ADAPT (adapters, off by default) | P2 |
| slackapp | 4804 | ADAPT | P2 |
| orgtransfer | 4878 | ADAPT | P2 |
| research | 582 | ADAPT | P2 |
| skills | 147 | ADAPT | P2 |
| oauth, oauthapp | 1660, 318 | ADAPT | P2 |
| orgrisk | 579 | PORT (pure scoring) | P2 |
| viewprefs | 183 | ADAPT | P2 |
| portalhandoff | 216 | ADAPT | P2 |
| mailboxavatar | 257 | ADAPT | P2 |
| team | 115 | ADAPT | P2 |
| ratelimit | 224 | ADAPT | P2 |
| opsnotify | 658 | ADAPT | P2 |
| sequence, segment, unsublink, websitetracking, mailcred, tz, user, sendingdomain parts | | already covered, verify | P2 |
| worker | 12065 | SKIP (rules extracted) | n/a |
| poollink, partner, partners, planoffer, referral, stripe, subscription, trial | | SKIP (hosted-only or billing) | n/a |
| token, twofa, passkey, oidcauth, socialauth, socket | | SKIP (Supabase Auth and Realtime) | n/a |
| monitoring, nodelogs, nodescope, nativeactions, releases, updates, settings, sysstatus, mcp | | SKIP | n/a |

---

## social

1. Purpose. Runs LinkedIn, Instagram, WhatsApp, Telegram and Facebook accounts through a partner API (GraphKit): connect accounts, run campaign steps as queued actions, mirror conversations into the inbox, search LinkedIn for leads and import hits as contacts. Billing for seats is bolted on (store balance, one monthly charge per seat).

2. Rules that matter. Read depth: `service.go`, `channels.go`, `campaigns.go`, `errors.go`, `link.go`, parts of `connect.go`, `billing.go`, `conversations.go`, `search.go`, `import.go`, and the matching `internal/models/social.go`, `internal/models/social_step.go`, `internal/pkg/graphkit/fake_social_channels.go`. The package has no Go tests.
   - Channels and actions (`models.SocialChannelSpecs`):
     - LinkedIn: invite, message, inmail, voice_note, profile_visit, follow, like_post, comment_post, endorse, withdraw_invite. Auth by password or the `li_at` cookie (optional `li_a`). Signals: replied, connected, invite_pending, open_profile. No consent required.
     - Instagram: message, voice_note, follow, like_post, comment_post. Auth by password or cookie (`sessionid`). Signal: replied. No consent required.
     - WhatsApp: message, voice_note. Auth by QR or pairing code. Consent required.
     - Telegram: message, voice_note. Auth by QR. Consent required.
     - Facebook: message, follow, like_post, comment_post. Auth by password or cookies (`xs`, `c_user`, `datr`, optional `sb`, `fr`). Consent required; the `friend` basis is accepted only here.
   - Consent bases: `opt_in`, `existing_conversation`, `imported_with_consent`, plus `friend` on Facebook. A step on a consent channel with no valid basis is skipped with reason `consent_missing` before any provider call.
   - Text limits: LinkedIn message 8000, comment 1250, invite note 300, InMail subject 200 and body 1900, voice script 840, voice note 60 s, post age up to 365 days, reactions like, celebrate, support, love, insightful, funny. Instagram message 1000, comment 2200, voice note 60 s, script 840, reaction like. WhatsApp and Telegram message 4096, voice note 300 s, script 4200. Facebook message 2000, comment 8000, reaction like.
   - Default daily limits per account in the Go stack's simulator (`fakeDefaultLimits`; the real provider's numbers are not in this repo and must be confirmed): LinkedIn invite 15, message 50, inmail 20, profile_visit 40, follow 30, like_post 30, voice_note 10, endorse 15, comment_post 20, withdraw_invite 30, search 1000; weekly invite 80. Ceilings the user may raise to: invite 25 (weekly 100), message 100, inmail 40, profile_visit 80, follow 60, like 60, voice 20, endorse 50, comment 50, withdraw 100, search 2500. Instagram daily message 20, follow 15, like 20, comment 10, voice 10. Facebook message 15, like 15, comment 10, follow 0 (follow is marked unsupported by the provider for Facebook). WhatsApp and Telegram message 20, voice 10.
   - Step validation (`SocialStep.Validate`): action must exist on the channel; `if_missing` is skip or stop; invite note at most 2 times the channel note limit when saved (cut to the exact limit at send time); body, subject and comments checked against channel limits as written, because merge fields usually shorten them; at most 10 comments; `max_skills` 1 to 3 and endorse only; voice only on voice_note, mode `recording` or `written`, duration within the channel limit, audio id at most 100 characters; at most 4 variants, only invite, message and inmail take variants, ids unique, at most 16 characters, weights 0 to 100, the base copy takes the weight the variants leave of 100; a `winner` must name an existing variant. `Incomplete()` is separate so a half-written step can be saved but not run: message and inmail need a body, comment needs one non-blank comment, voice needs a recording id or a script.
   - Handle normalisation (`NormalizeSocialHandle`): LinkedIn accepts a `/in/<slug>` URL or a bare slug (lowercased, up to 200 characters). Instagram accepts `@name` or a URL, 1 to 30 characters of letters, digits, dot, underscore, stored lowercase. WhatsApp must be E.164 (`+` then 7 to 15 digits, `00` prefix is converted, spaces and punctuation removed). Telegram accepts a username (5 to 32 characters, starts with a letter), a t.me link or a numeric id, never a phone number. Facebook accepts numeric ids, `profile.php?id=` and `/people/<name>/<id>` only; vanity names are refused. Anything over 500 characters is refused.
   - Step execution (`RunCampaignStep`): reserve an action row before calling the provider; the request carries an idempotency key derived from campaign, contact and step, so a retried pass queues once. A step the release does not know holds the contact for 1 hour. No handle skips with `no_handle`. No sender on that channel skips with `no_account`. Copy that renders to nothing fails with `empty`. Queued actions expire after 72 hours. If the step is older than 1 minute or has attempts, the provider is asked by reference before creating (keys are forgotten after a day).
   - Retry: backoff is 2 minutes doubling, at most 1 hour (`socialBackoff`). A refusal (4xx) fails the step at the attempt cap. An outage never burns the cap; it fails only after the step is older than 72 hours.
   - Account choice (`pickAccount`): a contact stays on the account that already messaged or connected with them (sticky). New contacts go to the account with the most daily allowance left for that action (limit minus used minus open actions today). A sender that is unpaid, removed or not active makes the step wait 15 minutes.
   - Binding actions (invite, message, inmail, voice_note) bind the contact to the sending account for the rest of the campaign.
   - Inbound: messages older than 7 days do not run the reply path. A reply stops the contact's social steps and cancels queued actions in batches of 100. An accepted invitation records the connection and wakes campaigns waiting on it. Open Profile reads (25 per pass) record "not open" when a profile cannot be read, so a branch never waits forever.
   - Conversations: preview 140 characters, list pulled from the provider at most once a minute per workspace, voice replies only on channels that take them (Instagram voice goes through actions only). Message bodies are stored sealed with the workspace key.
   - Search and import: hits kept in memory for import (5000 hits per workspace, 2000 workspaces cached), prompt at most 2000 characters, import at most 500 people, at most 20 pages. A contact needs an email, so profiles with none are counted as `no_email` and an email finder (paid per found address) can run in a background job (stale after 10 minutes, saves every 10).
   - Error codes worth keeping: `social_unavailable`, `social_sign_in_failed`, `social_too_many_sign_ins` (retry tomorrow), `social_session_expired`, `licence_required`, `search_limit_reached`, `search_busy`, `stale_cursor`, `recipient_invalid`, `account_unavailable`, `consent_required`, `capability_unavailable` (with a reason).
   - Billing rules (SKIP in Demail): seat charged monthly ahead, unpaid seat paused at month end and removed 7 days later, a removed unstarted month is refunded. Demail has no per-seat billing; keep a plain `status` and `paused_reason`.
   - Credentials are never stored: sign-in secrets are passed once; only session state lives at the provider. Keep that.

3. Feature list sections: 6 (LinkedIn), 7 (other social channels), 8 (social conversations in the unibox), 10 (LinkedIn lead search), 5 (steps).

4. Already in demail-next: none. Consent basis per contact and channel is listed as inherited in the feature list but has no table here (`supabase/migrations` has no social or consent table). `src/lib/segments/csv.ts` and the contacts import can take the leads.

5. Decision: ADAPT. LinkedIn automation breaks LinkedIn's terms of service, so it stays off by default with a UI warning (feature list rule). Build a `SocialProvider` interface with the same action vocabulary and ship two adapters: `unipile` style hosted API (HTTPS, works on Vercel) and a `manual` adapter that turns each step into a task for a human. Skip the seat billing, the partner-link flow (`link.go`), and the AI search builder until an AI provider adapter exists (it already does in `src/lib/ai`).
   - IMPROVE, citing practice: Salesforge documents strict daily action limits of 30 per action type, plus proxies and no stored passwords ([Salesforge help](https://help.salesforge.ai/en/articles/10333578-protect-your-linkedin-account)), and puts a safe invite number at about 15 to 25 per day for a warmed account and far lower for a new one ([Salesforge blog](https://www.salesforge.ai/blog/linkedin-connection-request-limit)). The Go defaults above (invite 15 a day, 80 a week) fit that range. Add what the Go code does not have in this package: a new-account ramp (feature list says "warm-up of new LinkedIn accounts" is `[E3]`), for example invite cap 5 on day 1 rising by 2 a day to the default, and rotation of several LinkedIn senders in one campaign (the sticky binding rule above keeps one contact on one sender).

6. Target module and migrations. `src/lib/social/{provider.ts,channels.ts,handles.ts,step.ts,run.ts,limits.ts}`, `src/app/api/cron/social/route.ts` (every minute, 45 s budget like the other jobs), `src/app/app/settings/social/`, inbox panel in `src/app/app/unibox/`. Migration `20260101004400_social.sql`:
   - `social_accounts` (organization_id, channel, provider_account_id, status, status_reason, display_name, profile_url, public_id, daily_limits jsonb, usage_snapshot jsonb, connected_at, removed_at, created_by).
   - `contact_social_identities` (contact_id, channel, handle, normalized, consent_basis, consent_recorded_at; unique (contact_id, channel); check on consent_basis values).
   - `social_actions` (organization_id, campaign_id, contact_id, step_id, channel, type, status check pending, queued, running, succeeded, skipped, failed, cancelled, expired; reference unique; skip_reason; error_code; attempts; account_id; provider_action_id; created_at, completed_at).
   - `social_conversations`, `social_messages` (body sealed with `secretbox.ts`).
   - `campaign_social_accounts` (campaign_id, account_id).
   - `campaign_steps` gets a `type = 'social'` value plus a `social jsonb` config validated by a zod schema that mirrors `SocialStep.Validate`. Remember the enum rule from the branches migration: add the value in one migration and use it in the next.
   - RLS: `organization_id` predicate on every table, writes by service role only for provider state. The Go stack's invariant (route gate and data scope both the organization) applies.

7. Go tests worth porting. All `[derived]` because the package has no tests.
   - TestNormalizeLinkedIn | `https://www.linkedin.com/in/Ada-Lovelace-1234/?x=1`, bare `ada-lovelace` | both give lowercase slug; `linkedin.com/company/x` gives no handle `[derived: models.LinkedInPublicID]`
   - TestNormalizeWhatsAppE164 | `00 44 7700 900123`, `+1 (555) 010-9999`, `07700900123` | `+447700900123`, `+15550109999`, refused (no country code) `[derived: models.E164]`
   - TestNormalizeTelegram | `@Alice_Bot`, `https://t.me/alice_bot`, `12345`, `+447700900123`, `abc` | `@alice_bot`, `@alice_bot`, `12345`, refused, refused (under 5 characters) `[derived: NormalizeSocialHandle]`
   - TestNormalizeFacebookNumericOnly | `https://facebook.com/profile.php?id=123`, `https://fb.com/people/Ada/456/`, `ada.lovelace` | `123`, `456`, refused `[derived]`
   - TestNormalizeInstagram | `@Ada.L`, `https://instagram.com/ada.l/?hl=en`, 31-character name | `ada.l` (shown `Ada.L`), `ada.l`, refused `[derived]`
   - TestStepValidateInviteNote | LinkedIn invite with 601-character note | refused; 600 accepted (slack of 2 times 300); at send the note is cut to 300 at a word boundary `[derived: Validate, cutRunes]`
   - TestStepValidateChannelActions | Instagram `invite`; WhatsApp `like_post`; Facebook `follow` | all refused with "does not offer" `[derived]`
   - TestStepValidateVoice | WhatsApp voice 301 s; LinkedIn voice 61 s; voice on a message step | refused for each; 300 s on WhatsApp accepted `[derived]`
   - TestStepValidateVariants | 5 variants; duplicate id `b`; weight 101; winner `z` not present; variants on `follow` | each refused `[derived]`
   - TestIncompleteSteps | message with blank body; comment step with `["", " "]`; written voice with empty script | "has no message", "has no comment", "has no script" `[derived]`
   - TestCopyForIsStablePerContact | same contact and step twice, weights base 60 and variant b 40 | same copy both times; over 1000 contacts roughly 60/40 `[derived: CopyFor]`
   - TestConsentGate | WhatsApp step, contact has handle but no basis | action row skipped with `consent_missing`, no provider call `[derived: RunCampaignStep]`
   - TestConsentFriendOnlyFacebook | basis `friend` on WhatsApp | not accepted by `ConsentBasisFor`; accepted on Facebook `[derived]`
   - TestNoHandleSkips | contact without a LinkedIn handle, `if_missing` skip vs stop | skip continues the sequence; stop removes the contact `[derived]`
   - TestBackoff | n = 0,1,2,5,6,10 | 2 m, 4 m, 8 m, 64 m capped to 60 m, 60 m, 60 m `[derived: socialBackoff]`
   - TestAttemptFailedOutageNeverBurnsCap | 5 attempts, all 503, step 1 hour old | still retry; at 73 hours fail `unavailable` `[derived: attemptFailed]`
   - TestPickAccountSticky | contact has an earlier action on account B, B has no allowance left | stays on B and waits, does not switch to A `[derived]`
   - TestPickAccountMostAllowance | accounts A (limit 15, used 14) and B (limit 15, used 3), new contact | picks B `[derived]`
   - TestIdempotentReserve | same (campaign, contact, step) reserved twice | one row, one provider call `[derived: ReserveAction, stepReference]`
   - TestReplyWindow | inbound message 8 days old | stored, reply path not run `[derived: replyWindow]`

8. UX notes. The Go dashboard has `web/src/app/app/settings/social/page.tsx`, `web/src/components/app/social/{SocialSetup,ConnectDialog,AccountDrawer,GraphKitLinkCard}.tsx` and a social conversation view under `web/src/components/app/unibox/social`. Read only the file list, not the components. Build notes: show per-action daily usage against the limit on the account card (the provider returns `usage` per action); show the automation warning in the connect dialog and require an acknowledgement (error code `social_acknowledgement_required` exists for this); show skip reasons in plain words (`skipReasons` and `errorReasons` maps in `campaigns.go` are good copy to reuse); expose "contacts with no handle on this channel" before launch (`LeadsWithoutHandle`), which belongs in the pre-launch review that already exists in `src/app/app/campaigns`.

---

## salesforce

1. Purpose. Native two-way Salesforce sync: REST client, matching of a contact to a Lead or Contact, activity outbox that logs campaign events as Tasks, status and opt-out writeback, incremental pull, a contact panel, and imports from list views and Salesforce Campaigns.

2. Rules that matter. Read depth: `client.go` (head and helpers), `settings.go`, `service.go` (budget, settings), `drain.go` (leasing, retry, tasks), `link.go` and `pull.go` (comments and signatures), `importer.go` (constants), `recorder.go` (signatures), and both test files in full.
   - API version `v62.0`, 200 records per batch call. A 401 triggers one forced token refresh. `Sforce-Limit-Info: api-usage=18/15000` is parsed; `per-app-api-usage` readings are ignored because they are not the org budget.
   - Ids are stored in the 18 character form (a 15 character id is expanded with the case-safe suffix), so comparisons are stable. SOQL strings are escaped (backslash before quote). LIKE patterns escape `%`, `_` and quotes.
   - Settings document (jsonb with a Go struct as the type boundary, validated on every write) with defaults: sync enabled; matching prefer `contact`, create when `reply`, create as `lead`, lead source stamp (the product name), owner `connected_user`; activity logged for sent, replied, bounced, unsubscribed and meeting_booked, never opens or clicks by default (each costs an API call), include body, assign Task to record owner, relate to the open opportunity; writeback never moves a Lead status backwards; opt-out `both`; field map defaults first_name, last_name, phone both ways if_empty on Lead and Contact, company on Lead both ways, `Account.Name` pull only on Contact.
   - Validation: at most 100 field rules; no duplicate (object, field, direction); engagement fields push only; related fields (dotted names) pull only; Salesforce field names `[A-Za-z0-9_.]` up to 120 characters (blocks SOQL injection such as `Company FROM User`); `owner=fixed` needs a valid Salesforce id; at most 50 pause statuses; unknown reply intents refused (allowed: any, positive, negative, neutral, question, out_of_office).
   - A connection that never saved settings stays OFF and creates Contacts (legacy behaviour); saved settings without the flag default to ON. Rules that cannot be saved are dropped on read instead of failing the load.
   - Create rule (`mayCreate`): `send` creates on sent, replied or meeting_booked; `reply` only on replied or meeting_booked; `never` never. Bounces, opt-outs and opens never create a person.
   - Creation: required fields fall back to what the address says (a Lead needs LastName and Company); restricted picklists drop unknown Lead Source or Status values so one value never blocks all creation; assignment rules and "alert-only" duplicate rules are honoured through headers; a queue cannot own a Task, so a Lead in a queue gives the Task to the connected user; a Task refused over its owner is retried once owned by the connected user.
   - Matching: a converted Lead never matches (its Contact does); when an address is both, the `prefer` setting decides.
   - Outbox drain: batch 500, lease 10 minutes (replicas never log the same event twice), max 6 attempts, backoff `1 minute << attempt` capped at 6 hours, description cap 32000 characters. Reauth needed holds the activity for 1 hour. API limit reached holds until 00:05 UTC next day. A send whose email never left is settled after dispatch is recorded. Dedupe keys: `sent:<task id>`, `replied:<message id>`.
   - Daily API budget: configured, else one fifth of the org allocation with a floor of 1000, else 5000. Background work stops when Demail's share is used or the org is at 95 percent or more in the last hour.
   - Pull: at most 6000 changed records per pass per connection; the cursor advances to the latest timestamp, and steps a whole second when a full page sits inside the cursor's second (SOQL compares whole seconds), so it never stalls. Reading from the cursor inclusive re-reads the boundary record on purpose.
   - Import: at most 10000 people per run, 50000 read, recurring sources every 30 minutes, list view SOQL is rewritten to add the needed fields while keeping filters, scope and order; a subquery in the select list falls back to the id path.
   - Panel: live reads cached 90 seconds, misses remembered 10 minutes so browsing costs no API calls; the first panel open links an unlinked contact by address.
   - Nothing in Salesforce changes on Unlink.

3. Feature list sections: 11 (two-way sync HubSpot, Salesforce, Pipedrive), 14 (webhooks as event source).

4. Already in demail-next: HubSpot only (`src/lib/crm/hubspot.ts`, `map.ts`, `run.ts`, tables `crm_connections`, `crm_credentials`, `crm_contact_links`, `crm_push_skips`, jobs `demail-crm`). The roadmap lists Salesforce, Pipedrive and Zoho as open.

5. Decision: ADAPT. Reuse the existing `crm_*` tables and the `run.ts` loop; add a provider interface so HubSpot, Salesforce, Pipedrive and later Zoho share matching, outbox, skip and cursor logic. Drop the Redis claim, the live panel cache (use a short row cache in `crm_contact_links`), the legacy-connection paths and the Salesforce Campaign import in phase one. Keep: settings document and validation, outbox with lease and backoff, daily budget, cursor rule, never-create-on-open rule, safe field names.
   - IMPROVE: keep opens and clicks off by default, as the Go defaults do (each one costs an API call). Smartlead and Instantly both keep a lead category or status per reply ([Smartlead lead categories](https://helpcenter.smartlead.ai/en/articles/51-lead-categories), [Instantly lead status](https://help.instantly.ai/en/articles/9712488-automatically-tag-leads-based-on-replies)); map the reply intent to the Salesforce Lead status through the existing `reply_intents` table, with a dropdown of the org's own picklist values (the Go `Metadata` call already reads picklists) instead of free text.

6. Target module and migrations. `src/lib/crm/salesforce/{client.ts,settings.ts,link.ts,drain.ts,pull.ts}`, `src/app/api/cron/crm/route.ts` (extend), settings under `src/app/app/settings/crm/`. Migration `20260101004500_crm_outbox.sql`: `crm_activity_outbox` (organization_id, connection_id, kind, dedupe_key unique, payload jsonb with body sealed, status check pending, done, skipped, failed, attempts, next_attempt_at, lease_id, lease_until, detail), `crm_sync_state` (connection_id, cursor per object, api_used, api_max, calls_today, seen_at), a `settings jsonb` column on `crm_connections` with a check that it is an object. OAuth: Salesforce Connected App with authorization code flow; tokens sealed with domain `crm-token`.

7. Go tests worth porting (all `[read]` unless noted).
   - TestNormalizeID | `001A0000006Vm9r`, `003000000000001`, an 18 char id, `""` | `001A0000006Vm9rIAC`, `003000000000001AAA`, unchanged, `""` `[read]`
   - TestQuoteEscapesBackslashBeforeQuote | `o'neil\` | `'o\'neil\\'` `[read]`
   - TestParseLimitInfo | `api-usage=18/15000`; `per-app-api-usage=1/2(appName=x)` | used 18 max 15000; not accepted `[read]`
   - TestIdentityIDs | `https://login.salesforce.com/id/00Dxx0000001gPLEAY/005xx000001SwiUAAS` | org `00Dxx0000001gPLEAY`, user `005xx000001SwiUAAS` `[read]`
   - TestRecordStringFollowsRelationships | `{Owner:{Name:"Ada"}, Amount:1200.5, IsWon:true}` | `Owner.Name`=`Ada`, `Amount`=`1200.5`, `IsWon`=`true`, `Missing.Name`=`""` `[read]`
   - TestDefaultSettingsAreValid | defaults | validate passes; opens and clicks off `[read]`
   - TestValidateRefusesWhatTheSyncCannotRun | six bad settings (engagement pulled, related field write, `Company FROM User`, fixed owner without id, unknown intent `spam`, duplicate rule) | each fails validation `[read]`
   - TestParseSettingsKeepsOtherConfigAndFillsDefaults | `{"signing_secret":"x","salesforce":{"enabled":false,"matching":{"prefer":"lead"}}}` | enabled false, prefer lead, create_as `lead`, assign_to `record_owner` `[read]`
   - TestAConnectionThatNeverSavedSettingsStaysOff | `{"signing_secret":"x"}` vs `{"salesforce":{"matching":{"prefer":"lead"}}}` | off; on `[read]`
   - TestWantsRecordsWritebackEvenWhenTheTaskIsOff | Task for sent off, `LeadStatusOnSent` set | the sent event is still recorded; with opt-out `from_salesforce` an unsubscribe is not recorded `[read]`
   - TestStatusForReplySkipsAutoRepliesUnlessMapped | map `{any: Working, positive: Qualified}` | positive gives Qualified, neutral gives Working, out_of_office gives `""` until it is mapped explicitly `[read]`
   - TestListViewSOQLKeepsFiltersAndScope | list view SOQL with `USING SCOPE mine WHERE IsConverted = false ORDER BY ...`; and one with `(SELECT Id FROM Tasks)` | rewritten to start `SELECT Id, Email,` and keep the tail; second falls back `[read]`
   - TestPushChangesHonoursPolicy | if_empty phone already set, overwrite company, if_empty custom empty, engagement field, and a field never read | phone not sent; the others sent; a field never read is never written blind `[read]`
   - TestMayCreate | defaults; then `never` | sent no, replied yes, meeting yes; never means never `[read]`
   - TestHTMLToText | `<style>p{}</style><p>Hi Ada,</p><p>Worth a chat?<br>Thanks &amp; regards</p>` | `Hi Ada,\nWorth a chat?\nThanks & regards` `[read]`
   - TestRecorderDedupeKeys | sent with `_task_id=t1`; reply with `_message_id=<m@x>` | keys `sent:t1`, `replied:<m@x>`; body text not kept in the payload `[read]`
   - TestAdvanceNeverStallsInsideOneSecond | cursor 10:00:05, page ends 10:00:05.4 | cursor becomes 10:00:06; later timestamp moves to it; nothing read keeps it `[read]`
   - TestSafeOverridesNeverRetarget | `{Id, Account.Name, Tier__c, "bad field"}` | only `Tier__c` kept `[read]`
   - TestLikeQuoteEscapesWildcards | `50%_o'k` | `'%50\%\_o\'k%'` `[read]`
   - TestParseSettingsDropsRulesThatCouldNotBeSaved | one rule with `Phone FROM User`, one valid | only the valid one kept `[read]`
   - TestLegacyConnectionKeepsItsBehaviour | no settings, legacy mappings incl. a transformed one | create_as `contact`; transformed mapping not carried `[read]`

8. UX notes. Go page: `web/src/app/app/integrations/salesforce/` with tabs Overview, Sync rules, Field mapping, Import, Activity log (`_components/*.tsx`). Overview shows health, API usage (used of max), counts, and a permission check list (`useSalesforcePermissionCheck`). Keep the permission probe list because it turns a cryptic 403 into a named missing permission. Improve: one setup wizard for the zero-question default instead of five tabs on first connect (the Pipedrive flow already seeds defaults and runs the first pull before the wizard closes), and show the "opens and clicks off" reason next to those toggles.

---

## pipedrive

1. Purpose. Pipedrive as the workspace CRM: rate limited client, write-through for deals, tasks (activities) and notes, activity log of sends and replies, pull plus webhooks to keep a local mirror, filter import, and an in-Pipedrive panel and modals signed by Pipedrive.

2. Rules that matter. Read depth: `client.go` head, `settings.go`, `mapping.go` (field and status constants), `app.go` head, `pull.go` and `push.go` comments, `activity.go` signature, and the test file in full; `internal/models/crm_provider.go`.
   - Client limits: 30 requests per 2 second window, 4 searches per window (Pipedrive allows at least 80 and 10), shared through Redis; 4 attempts per request.
   - Pull cadence: every 5 minutes without webhooks, every 15 with them; metadata (users, pipelines) refreshed every 6 hours; 10 pages per pull; cursors for deals, activities and persons by update time, oldest first, advanced only when a pass completes (a long pass continues from Pipedrive's own page cursor); first activity window 90 days. The first pull does not apply exit rules, so deals that existed before the switch stop nobody's campaigns. The deal exit rule applies only to recently created deals.
   - Write-through: a dashboard change goes to Pipedrive first so a refusal reaches the person who made it; automation writes go through the outbox (`EnqueuePush`). Bulk writes up to 25 happen while the request waits, more are queued (Pipedrive has no batch endpoint). Outbox drain every 2 seconds up to 10 seconds idle, 50 per tick, 2 minute job timeout, 6 retries. Pipelines and task types are managed in Pipedrive, so edits are refused locally.
   - Default config for Pipedrive: log sent, replies, bounces, unsubscribes, meetings (not opens, clicks); create contacts and organisations; write the Demail fields; exit rules on deal created and opted out; guards skip open deals and opted-out persons; field map first_name, last_name, company to `org_name`, phone, direction both.
   - Fields it creates on persons by name (matched by name, created when missing): status (Contacted, Replied, Interested, Not interested, Meeting booked, Bounced, Unsubscribed), last campaign, last contacted, last replied, reply intent, last opened, last clicked, and a link back. Rename these to the Demail names. Pipedrive has no lifecycle stages, so person labels stand in for them and their ids are seeded at the switch.
   - Webhooks: registered only when the public URL is HTTPS; the endpoint uses HTTP basic auth where the password is derived per connection from the client secret and the user name is fixed; without a client secret nothing verifies. Event bodies come in two shapes (`meta.entity_id` or `meta.id`, `entity` or `object`) and a non-numeric id is no id.
   - Panel and modals: JWT in `?token=`, HS256 over the client secret, user and company must match the query, token age at most 15 minutes, expiry-only tokens at most 24 hours ahead, 1 minute skew.
   - API domain guard: the company API host must be a Pipedrive host (SSRF guard, `TestAPIDomainGuard`).
   - Dates: a midnight due date is a whole day with no time; both v1 (`2026-03-04 10:11:12`) and v2 (RFC 3339) timestamps parse; enum and set fields read as labels.
   - Import by filter: at most 25000 people.

3. Feature list sections: 11 (two-way sync), 14 (activity sync as automation).

4. Already in demail-next: only the HubSpot form of the same tables. No Pipedrive code.

5. Decision: ADAPT, after Salesforce, sharing the provider interface and the outbox. Drop Redis rate sharing (use a per-connection token bucket row or sleep inside the 45 second cron budget), drop the in-Pipedrive panel and modals in phase one (they need a public signed endpoint; keep as P2), keep webhooks as an accelerator only when the app URL is HTTPS.
   - IMPROVE (a scope choice, not a competitor claim): start with push (contact, reply note, status label, deal on positive reply) and pull of opt-outs, and add the deal mirror only when someone asks. The Go package mirrors deals, pipelines and activities, which is the bulk of its 6364 lines.

6. Target module and migrations. `src/lib/crm/pipedrive/{client.ts,fields.ts,pull.ts,push.ts,webhook.ts}`, `src/app/api/crm/pipedrive/webhook/[connection]/route.ts`. Reuses `crm_activity_outbox` and `crm_sync_state` from the Salesforce migration. If deals are mirrored: `crm_pipelines`, `crm_stages`, `crm_deals`, `crm_external_links (object_type, local_id, external_id)`, which map to the Go `crm_external_links` object types pipeline, stage, deal, task, note, meeting, email.

7. Go tests worth porting (all `[read]`).
   - TestVerifyWebhookPassword | password derived for connection A | verifies for A with the fixed user; not for another connection; not for a wrong user or empty password; nothing verifies without a client secret `[read]`
   - TestHookURLNeedsHTTPS | public URL `http://localhost:8080`; `https://api.example.com/` | no webhook URL; `https://api.example.com/api/v1/integrations/pipedrive/webhooks/<conn>` `[read]` (path will change)
   - TestWebhookEventIDs | `{"meta":{"action":"change","entity":"deal","entity_id":"42"}}` and `{"meta":{"action":"updated","object":"deal","id":42}}`; id `"abc"`, nil | id `42` and entity `deal` for both; `""` for the others `[read]`
   - TestDueDates | 2026-03-04 15:30 UTC; midnight | `due_date=2026-03-04`, `due_time=15:30`; no `due_time` for midnight; round trip equal; `2026-03-04 10:11:12` and `2026-03-04T10:11:12Z` parse, `""` does not `[read]`
   - TestFieldValue | enum option id 7, set `[7,8]` | `Hot`, `Hot, Cold` `[read]`
   - TestPersonEmailAndLabels | person payload with emails and labels | primary email and label names read `[name]`
   - TestClientPagesAndRetries | paged responses with a 429 or 5xx | pages joined; retried up to 4 attempts `[name]`
   - TestAPIDomainGuard | non-Pipedrive host, userinfo, http | refused `[name]`
   - TestConfigBelongsTo | config with `for` empty vs `pipedrive` | empty belongs to the original CRM only; `pipedrive` only to Pipedrive `[read: models.BelongsTo]`
   - TestVerifyAppToken | HS256 token with matching user and company; wrong company; old iat; no secret | true; false; false; false `[name]`

8. UX notes. Go page: `web/src/app/app/integrations/pipedrive/page.tsx` (one page, no tabs). Setup wizard seeds rules from the company's own labels. Improve: preview what will be written to a sample contact before enabling write-through, and show the skipped-reply list (the HubSpot `crm_push_skips` pattern already exists here and applies unchanged).

---

## vendorconn

1. Purpose. Connects a workspace to inbox vendors it buys mailboxes from (Zapmail, InboxKit, Maildoso, ScaledMail, CheapInboxes, Forge), lists their mailboxes, imports them without a CSV, and reconnects them when the vendor rotates a password or the Google sign-in lapses. An agency can hold one vendor account and share it with client workspaces.

2. Rules that matter. Read depth: `service.go`, `authorize.go`, `consent.go`, `hold.go`, `reconnect.go`, `domains.go`, `signin_switch.go` (constants and comments), `agency.go` head, and the test names plus `signin_switch_test.go` in full. Vendor clients are in `internal/pkg/mailvendor` (not in this group).
   - A vendor key is verified against the vendor on create and update, then stored sealed with the workspace key. A refused key is recorded on the connection so the list shows it. Delete forgets the key; imported mailboxes stay, without automatic reconnects.
   - Clients are cached 15 minutes so one list serves many rows; a changed or deleted key drops the cache at once. Domain lists cached 5 minutes. Some vendors' DNS APIs replace the whole record set, so only forwarding is used there ("noDNSWrites").
   - A key typed by someone who is not a member (a client on a connect page) is held sealed under a ticket for 15 minutes, bound to the workspace and to what it was made for, and read exactly once (`hold.go`). It is never returned to the page.
   - Import: credentials are read from the vendor when each row is worked, never earlier. The importer asks the vendor to authorize the instance's app on a domain: Google by domain-wide delegation (or the vendor "trusting" the instance's OAuth client and signing in as each mailbox), Microsoft by tenant-wide consent. Shared state per domain in Redis: start TTL 2 minutes, pending 24 hours, failed 1 hour, settle 15 minutes after a fresh consent, max wait 2 hours, a request unchanged for 20 minutes reads as stalled and the row says who to ask.
   - Consent sign-in: poll every 5 minutes, max wait 6 hours, trust-done cached 7 days, state kept 25 hours, a failure 1 hour, a budget failure 24 hours. Never send a second request while one may still be open.
   - Reconnect: only when the vendor now has a different password; cooldown 6 hours for a mailbox whose new password still fails; at most 1000 mailboxes per request; statuses queued, trusting, signing_in, connected, failed; a driver runs every minute.
   - Sign-in switch (`decideSignin`): offers only switches that can succeed. See the test below for the matrix: a vendor that cannot sign in, an invalid key, personal Gmail, a mailbox held by the hosted cloud, an Outlook mailbox and an app-password mailbox each get fewer options.
   - Agency accounts: the key lives once sealed with the instance key; a client connection holds no key and reads the agency's each time, only while the workspace is still that agency's client; only agency staff browse or import from it; a new key reaches every client that uses it.
   - Errors a client can branch on: `mailbox_vendor_unknown`, `mailbox_vendor_invalid_fields`, `mailbox_vendor_rate_limited`, `mailbox_vendor_unavailable`, `mailbox_vendor_reconnect_*`, `mailbox_vendor_domain_not_found`, `mailbox_vendor_domain_unsupported`, `agency_vendor_managed`, `agency_vendor_staff_only`.

3. Feature list sections: 1 (mailbox vendor import), 2 (buy mailboxes, via vendors).

4. Already in demail-next: Google and Microsoft OAuth connect and connect links only (`src/lib/mail/oauth.ts`, `connect.ts`, `src/app/app/mailboxes/connect`). No vendor code.

5. Decision: ADAPT. Vercel cannot hold the poller, but vendor APIs are plain HTTPS, so this fits a cron. Keep: key verify and seal, one-time held ticket for non-member keys (reuse the `mailbox_connect_links` pattern), list and mark connected, import queue, per-domain authorization state in a table instead of Redis, reconnect with a 6 hour cooldown. Skip in phase one: Microsoft tenant consent automation, the sign-in switch UI (keep the decision function), agency-held accounts (P2, needs the agency tables that already exist).
   - Because SMTP/IMAP mailboxes are unsupported, import only the vendor mailboxes that can connect through Google or Microsoft OAuth or domain-wide delegation. For vendor mailboxes that only offer IMAP credentials, store them `needs_poller` until the optional external poller exists.
   - IMPROVE (a UX choice): show the import as a one-screen picker with a search box and "select all on this domain", and show what the vendor is doing per domain in words (the Go `pendingNote` copy is a good source).

6. Target module and migrations. `src/lib/vendors/{registry.ts,zapmail.ts,inboxkit.ts,...}` (one file per vendor, shared `VendorClient` interface: `verify`, `listMailboxes`, `getCredentials`, `listDomains`), `src/app/app/mailboxes/vendors/`, `src/app/api/cron/vendors/route.ts`. Migration `20260101004600_vendor_connections.sql`: `vendor_connections` (organization_id, vendor, label, status check active, invalid, key sealed text, last_error, created_by), `vendor_mailbox_links` (mailbox_id, connection_id, vendor_mailbox_id), `vendor_domain_auth` (connection_id, domain, state check, started_at, updated_at, note), `vendor_reconnect_jobs` (mailbox_id, status, attempts, next_attempt_at). Seal with a new `secretbox` domain `vendor-key`.

7. Go tests worth porting.
   - TestDecideSigninOffersOnlySwitchesThatCanSucceed | 13 cases, for example: older OAuth sign-in with unknown scopes; OAuth through a vendor with only `gmail.modify`; full-mail scope; legacy delegated grant through a vendor; automatic switch off; no Google client configured; personal Gmail; vendor that cannot sign in; invalid vendor key; app password through a vendor; switched off by owner; hosted-cloud held; Outlook mailbox | each case gives the exact method and which of google sign-in, app password, vendor, move-to-grant options are offered and whether auto switch applies (full table in `signin_switch_test.go` lines 19 to 79) `[read]`
   - TestGroupSwitchCandidatesKeepsEachConnectionTogether | candidates m1 (conn a), m2 (conn b), m3 (conn a) | two groups; first has a with [m1, m3]; second b `[read]`
   - TestConsentStepWaitsThenEnds | a pending vendor sign-in polled before and after the max wait | waits until 6 hours, then ends with a reason `[name]`
   - TestCreateVerifiesAndSealsTheKey | create with a key the fake vendor accepts | key is verified once, stored sealed, never returned `[name]`
   - TestReconnectOnlyWhenTheVendorPasswordChanged | vendor password equal to the stored one; different one | no reconnect; reconnect `[name]`
   - TestClientIsReusedAcrossRows | two rows on one connection | one vendor client built `[name]`
   - TestPendingNoteNamesTheStepOrWhoToAsk | pending trust vs stalled 20 minutes | the Admin step wording vs "ask <who>" wording `[name]`
   - TestAgencyAccountIsVerifiedSealedAndForManagersOnly | agency member (not manager) tries to create | refused; manager succeeds; key sealed `[name]`
   - TestUsingAnAgencyAccountIsHeldToTheAgencysClientsAndTheCallersAccess | workspace that is not the agency's client | refused with `agency_client_not_found` `[name]`
   - TestANewKeyReachesEveryClientThatUsesTheAccount | agency rotates key | clients read the new key at next call `[name]`
   - TestAKeylessRefusalRecordedByAnOlderReleaseDoesNotStick | previous release recorded a keyless refusal | not treated as a permanent failure `[name]`
   - TestAClientsKeyIsHeldSealedAndReadOnce | hold then redeem twice | second redeem returns the expired error `[name]`
   - TestAnImportForSomeoneOutsideTheWorkspaceLeavesConnectedMailboxesAlone | row for an address not in the workspace | no change to connected mailboxes `[name]`

8. UX notes. Go UI: "Add account > Inbox vendor" inside the mailbox import dialog (`web/src/components/app/emails/import/`). Not read in detail. Improve: a per-vendor card showing key status, mailbox count and last reconnect, because the Go stack records the failure but the list view is the only place it shows.

---

## mailboximport

1. Purpose. Connect many mailboxes from one file or pasted text: read any spreadsheet shape, work out what each column means and where each domain's mail is hosted, show a preview, then connect rows in the background and group failures by cause with a fix.

2. Rules that matter. Read depth: `causes.go` in full, `input.go`, `mapping.go` head, `service.go` and `runner.go` comments and signatures, and the tests (names, plus bodies for build, security, Google password and paste tests).
   - Limits: at most 5000 rows per import (`MailboxImportMaxRows`), the file reader takes `max+2` rows and refuses more. Detection of mail hosts waits at most 30 seconds. SPF, DKIM and DMARC lookups in a preview are capped at 40 domains. A row is claimed at most 3 times before a crash loop is called a failure.
   - Input: file (spreadsheet) or pasted text. Paste accepts tabs (spreadsheet copy), CSV, semicolon tables (three or more columns, or the same count on every line), or one `address:password` pair per line where the password may contain commas or semicolons. A first row is a header only if it holds no email address.
   - Column meaning comes from strongest source first: saved mapping for this header signature (a hash of the normalised headers, so spelling variations match), user choice, vendor preset, alias list, value shape, and an optional LLM guess applied only at confidence 0.7 or more. Shapes include email, host, integer, Google app password, security word, boolean.
   - Row outcome statuses: ready, invalid, needs_signin, duplicate (same address earlier in the file, case-insensitive, first row wins), existing (already a mailbox in the workspace).
   - Causes (stable keys and copy): `missing_email`, `invalid_email`, `duplicate_row`, `missing_password` (retryable), `unknown_servers`, `invalid_value`, `microsoft_signin`, `google_signin`, `provider_unsupported`, `allowance_reached` (retryable), `no_worker` (retryable), `creator_removed`, `vendor_unauthorized` (retryable), `vendor_unreachable` (retryable), `vendor_authorizing`, grant causes `mailbox_grant_not_configured`, `google_delegation_unauthorized`, `microsoft_consent_missing`, `mailbox_grant_mailbox_unreachable`, `mailbox_grant_domain_mismatch`, `mailbox_grant_inactive`, and `internal`. A cause stays retryable only if both the import and the shared catalogue say so.
   - Google rule: an IMAP password for Google must be a 16 letter app password (spaces removed: `abcd efgh ijkl mnop` becomes `abcdefghijklmnop`); an account password is refused with `google_app_password_required`, or turned into a "needs sign-in" row when Google sign-in is configured. Rows covered by an administrator grant skip the password check. Microsoft 365 and Outlook.com always need sign-in (passwords no longer work for IMAP).
   - Defaults: SMTP port 587 and IMAP 993 when absent; security words `ssl`, `tls`, `ssl/tls`, `implicit` mean TLS, `starttls` and boolean `true` on 587 mean STARTTLS, anything else is not parsed. One shared password can be entered for all rows. Per-leg (SMTP and IMAP) passwords are normalised separately.
   - Per-domain review step: tracking host and root redirect chosen once per domain (validated), applied once after the first mailbox of the domain connects.
   - Batch settings (tags, daily limit, warmup on and its window) are laid over row values; tags named in the file are created if missing; settings that fail do not fail the row, the message says what did not apply.
   - Safety: passwords are sealed in the stored import, never shown in row fields; the failed-rows CSV drops secrets and neutralises cells that begin with `=`, `+`, `-`, `@` (formula injection, `csvSafe`). The "creator removed" cause stops an import from acting for someone who left.
   - Runner: checks a mailbox through a worker; a connect no worker answered is retried with backoff starting at 30 seconds tripling while the row lease allows; a deploy stops claiming, hands back rows still waiting and lets running rows finish on a context the shutdown does not cancel. Progress events are published at most once a second per import.
   - Fix and retry: a failed row can be fixed (servers, password) and requeued; retry with one new password for all fixable rows; cancel stops unstarted rows; dismiss hides the import for everyone.

3. Feature list sections: 1 (bulk mailbox import CSV, vendor import, whole-domain connect), 2 (bulk domain setup).

4. Already in demail-next: CSV contact import (`src/lib/csv.ts`, `src/lib/segments/csv.ts`) and per-mailbox OAuth connect plus connect links. SMTP/IMAP import: `src/lib/mailbox-import/` (column aliases, rows, provider detection from the domain and its MX records) and `src/app/app/mailboxes/import/` (add, match, check, import). Each row goes through `connectSmtpMailbox` in `src/lib/mail/smtp/connect-mailbox.ts`, the same path as the single connect. Nothing is stored for the import itself, so it needs no migration and stops when the page closes. Google and Microsoft rows point to sign-in. Not ported: XLSX, background runs, saved column mappings, autoconfig, ISPDB and SRV lookup, per-row limits, warmup and tags, the failed rows file, vendor imports and whole-domain grants.

5. Decision: ADAPT. Build the file and paste reader, column suggestion by alias and shape (skip the LLM guess at first; it is optional in the Go stack), the preview with statuses and causes, the failed rows CSV, and the retry loop. A row can only finish in demail-next as: a Google or Microsoft mailbox connected through a connect link or a delegation grant, or a Resend sender, or `needs_poller` for SMTP/IMAP rows. So in phase one the import creates one `mailbox_connect_links` row per address and shows a "send these links" screen; this is the honest equivalent of the Go "needs sign-in" status. Keep the cause catalogue (rename the product in the copy) and the formula-safe CSV.
   - IMPROVE (a UX choice): add a one-click "copy all connect links" and "email each mailbox owner" action, and group failures by cause with a fix, as the Go stack does. Competitor import screens were not inspected for this map.

6. Target module and migrations. `src/lib/mailbox-import/{input.ts,columns.ts,rows.ts,causes.ts,run.ts}`, `src/app/app/mailboxes/import/` (wizard), `src/app/api/cron/mailbox-import/route.ts`. Migration `20260101004700_mailbox_import.sql`: `mailbox_imports` (organization_id, created_by, status check queued, running, done, cancelled, settings jsonb, row_count, dismissed_at), `mailbox_import_rows` (import_id, line, email, status, cause, message, payload sealed, attempts, claimed_until), `mailbox_import_mappings` (organization_id, header_signature, mapping jsonb). RLS by organization.

7. Go tests worth porting.
   - TestParsePaste | tab-separated, CSV and `address:password` lines | rows split correctly `[name]`
   - TestPasteKeepsPairsWhosePasswordHasAComma | `a@x.io:pa,ss` | password `pa,ss` `[name]`
   - TestPasteReadsASemicolonTable | `email;password;daily` rows | three columns `[name]`
   - TestHasHeaderRow | row with an address vs a row of names | no header vs header `[read as rule: a header never holds an email address]`
   - TestHeaderSignatureIgnoresSpelling | `E-mail`, `email`, `EMAIL` | same signature `[name]`
   - TestSuggestAliasesAndVendor | headers `email,password,smtp_host` and a vendor preset | mapped by alias and vendor `[name]`
   - TestBuildRowGoogleAppPassword | `alex@acme.io`, `abcd efgh ijkl mnop`, Google Workspace | ready; `smtp.gmail.com`/`imap.gmail.com`; password `abcdefghijklmnop`; auth app_password `[read]`
   - TestBuildRowGoogleAccountPassword | same address, `Hunter2!pass` | invalid `google_app_password_required`; with Google sign-in on: needs_signin `google_signin` `[read]`
   - TestBuildRowMicrosoftNeedsSignin | `sam@contoso.com`, `pw`, Microsoft 365 | needs_signin, cause `microsoft_signin`, signin flag set `[read]`
   - TestBuildRowUnknownServers | domain with unknown host | invalid `unknown_servers` `[read]`
   - TestBuildRowFileServersAndSharedPassword | headers email, smtp_host, smtp_port 465, smtp_security SSL, imap_host; shared password | ready; SMTP 465 TLS; IMAP 993 TLS; username is the address `[read]`
   - TestBuildRowBadValues | `daily_limit=lots`; `not-an-address` | `invalid_value`; `invalid_email` `[read]`
   - TestBuildRowsDuplicatesAndExisting | `a@acme.io`, `A@acme.io`, `b@acme.io` with b existing | second duplicate, third existing; no password in shown fields `[read]`
   - TestParseSecurity | `SSL`, `STARTTLS`, `ssl/tls`, `true` on 587, `maybe` | `tls`, `starttls`, `tls`, `starttls`, not parsed `[read]`
   - TestCheckGooglePassword | app password; account password on SMTP; on IMAP; grant row; non-Google host | accepted; refused; refused; accepted; accepted `[read]`
   - TestCSVSafe | cell `=SUM(A1)`, `+1`, `@x` | prefixed so a spreadsheet will not run it `[name]`
   - TestReadInputRejectsTooMany | 5001 rows | refused `[name]`
   - TestFixableRows | failed rows with fixable and unfixable causes | only fixable ones returned `[name]`
   - TestMergeSettingsWarmupPrecedence, TestMergeSettingsBatchOffIgnoresRowWarmupValues | batch warmup off, row says on | batch wins `[name]`
   - TestRetryUnansweredRetriesOnlyASilentFleet | no worker answered vs a worker refused | retry only the first `[name]`

8. UX notes. Go wizard has four steps: Source, Map, Review, Run (`MailboxImportWizard.tsx`, `SourceStep`, `MapStep`, `ReviewStep`, `RunStep`) plus a recent imports menu. Keep four steps, but make the Map step show only columns it was unsure about, and make the Run step show causes grouped with their fix and a "retry fixable" button. Not read: the step components themselves.

---

## unibox

1. Purpose. The unified inbox service layer: list, search, thread read, read state, filing (archive, trash, move), labels, snooze, scheduled sends, forwarding, overview counts for the scope rail, and relaying read and folder changes to the mailbox provider.

2. Rules that matter. Read depth: all `config.go`, `snooze.go`, `search.go`, `labels.go`, `scheduled.go` comments, `seen.go` relay, `overview_cache.go` (structure), `email.go`, `forward.go`, `grounding.go`, and the test files for folder relay and forwarding.
   - Page size: min 1, max 100, default 50. Thread page max 500 messages (default 500), "whole thread in one request".
   - Search: collapses messages into one row per thread with per-thread counts and labels; `campaign_id` and `contact_id` filters are checked against the organization and answer "not found" otherwise.
   - Snooze: set for a list of thread ids (max 500 per press), `until` must be at least 5 seconds in the future (grace for a click that takes time) and at most 90 days ahead (longer is "mute", not snooze); blank ids are dropped; per user and workspace.
   - Scheduled sends list: at most 200 rows; per thread at most 50 (more means runaway client behaviour); preview snippet 240 characters, "(no body)" when empty. Cancel is two steps: flip status to `cancelled` in Postgres (the source of truth, answers as soon as it commits), then a best-effort delete of the queued task with a 1 second bound; a cancel that loses to execution answers "not pending".
   - Read state relay: a read or unread change made in the app is relayed to the mailbox provider so it is also read in Gmail. Detached and best effort; what is relayed is the state the row now holds, read back, so two people toggling in opposite directions relay the winner's answer. Events are grouped by mailbox and read state and chunked (`SeenRelayChunk`); a relay times out after 2 minutes.
   - Folder relay (archive, delete, move to inbox): store is filed first, the provider folder follows the worker's answer; grouped by mailbox and destination; a sent copy stays in the IMAP Sent folder; a row already in the destination is not relayed unless this filing moved it; an Undo right after Archive must travel even though the provider folder still reads inbox; a row reported twice (by thread and by id) keeps the first report, so an undo is not dropped.
   - Labels: replace the label set of a conversation with categories; only categories the workspace owns are attached; unknown and inaccessible conversations answer the same ("uniform not found").
   - Overview counts are shared per scope and organization, kept fresh for a short window, never shared across organizations, computed once for concurrent callers, a caller who leaves does not cancel the shared flight, a flight nobody waits for is cancelled, a panic becomes an error, and any unibox write forgets the cache (opening an unread message forgets it; peeking without changing read state does not).
   - Forwarding reads the stored body with the HTML kept, falls back to the preview when the stored body is missing, drops legacy plain text that was saved as HTML, and does not mark the original read.
   - Missing stored body is a degraded read: return the preview as text and flag truncated, except for fixture rows.
   - AI grounding: at most 20 messages per surface; oldest first; quoted history stripped; newest messages get the budget.
   - Body text backfill: batch 100, every 30 seconds, resumable by id, records itself done.

3. Feature list sections: 8 (unified inbox), 8 (social conversations in the same inbox), 13 (AI grounding for the inbox agent).

4. Already in demail-next: `threads`, `thread_messages` tables (migrations 000900, 001100); `src/app/app/unibox/{page.tsx,actions.ts,live.tsx,mark-read.tsx,compose,[threadId]}` with open and archived status, mailbox filter, intent filter, reply, AI draft, compose, mark read, sync now.

5. Decision: ADAPT, P0 for the missing parts. Port: snooze (table, 5 second and 90 day rule), labels on threads, search with one row per thread, scheduled-send list and two-step cancel (`pg_cron` replaces the task queue, so cancel is just a status flip), read-state relay to Gmail and Graph by API (works on Vercel), folder relay (archive and trash) by API, overview counts as one RPC with a short cache, AI grounding limit. Skip: the singleflight overview cache (use one SQL function and `unstable_cache` for a few seconds), body text backfill (add the text column and fill on write; backfill with one cron if old rows exist), fixture-row flag.
   - IMPROVE: Smartlead's Master Inbox adds AI reply categories, bulk actions and an agency dashboard ([Smartlead blog](https://smartlead.ai/blog/master-inbox-new-features)); Instantly's Unibox filters by lead status with custom labels, can save auto-replies or hide them ([Instantly help](https://help.instantly.ai/en/articles/6576561-how-to-manage-unibox-best-practices-for-replying-to-leads)). Demail already has reply intents; add a lead status per contact (interested, meeting booked, not interested, wrong person, do not contact, out of office) that the intent sets and a person can override, and a "hide auto replies" toggle that defaults to hide.

6. Target module and migrations. `src/lib/unibox/{search.ts,snooze.ts,relay.ts,overview.ts}`, extend `src/app/app/unibox/actions.ts`. Migration `20260101004800_unibox_triage.sql`: `thread_snoozes` (organization_id, user_id, thread_id, until, unique (user_id, thread_id), check until > created_at), `thread_labels` (thread_id, label_id; reuse `labels`), columns on `threads`: `folder` check inbox, archive, trash, spam, `provider_folder`; function `unibox_overview(org uuid, mailbox_ids uuid[])`. Cron job `demail-snooze` (every minute) clears due snoozes and re-surfaces the thread as unread.

7. Go tests worth porting.
   - TestFolderRelayGroupsByMailboxAndDestination | 5 targets: boxA gmail Archive twice, boxB imap Archive from inbox, boxB archive with a Sent copy, one already in Archive and not moved | 2 events (one per mailbox), boxA has 2 messages, boxB has 1, folder Archive, each sent to its mailbox's worker `[read]`
   - TestFolderRelaySendsAnUndoTheProviderFolderHasNotCaughtUpWith | row with provider folder inbox, moved true (an undo) | event sent `[read]`
   - TestFolderRelayChunks | `FolderRelayChunk + 10` rows in one mailbox | two events, sizes chunk and 10 `[read]`
   - TestFolderRelayKeepsTheMoveWhenARowComesBackTwice | same row reported moved true then false | one event sent `[read]`
   - TestRelaySeenGroupsByMailbox, TestRelaySeenChunks, TestRelaySeenSkipsWhenNothingChanged, TestRelaySeenWithoutAPublisher, TestRelaySeenSplitsOnStoredState | read and unread mixes across mailboxes | one event per (mailbox, state), chunked, none when no row changed, no failure when no publisher `[name]`
   - TestForwardSourceReadsStoredBody / FallsBackToThePreview / DropsLegacyPlainAsHTML / UnknownMessageIsNotFound | stored body, missing body, legacy row, bad id | body, preview as text with truncated flag, plain not treated as HTML, not found `[name]`
   - TestListThreadLabelsWithinPreservesVisibilityAndUniformNotFound | thread in a hidden mailbox vs missing thread | same not-found answer `[name]`
   - TestOverviewCacheNeverSharesAcrossOrganizations, SharesOneComputationPerScope, RecomputesOnceStaleOrForgotten, TurnsAPanicIntoAnError | concurrent calls, two orgs | one compute per scope and org; panic becomes error `[name]`
   - TestOpeningAnUnreadMessageForgetsTheOverview / OpeningWithoutChangingReadStateKeepsTheOverview | open unread; peek | cache cleared; cache kept `[name]`
   - TestSnoozeBounds | until now plus 4 s; now plus 6 s; now plus 91 days; 501 ids; blank id in list | refused; accepted; refused "too far"; refused (`ErrSeenMax`); blank dropped `[derived: snooze.go]`
   - TestSearchScopeNotOwned | `campaign_id` of another org | not found, not an empty list `[derived: search.go]`
   - TestSearchPageSize | 0, 500 | 50, 100 `[derived: config.go]`
   - TestCancelScheduledAfterFiring | cancel after the send ran | "not pending" error, no state change `[derived: scheduled.go]`

8. UX notes. Go dashboard (`web/src/components/app/unibox`, 12k lines with tests): left scope rail (`ScopeRail.tsx`) with sections Compose drafts, Favorites, Mail (All mail, Inbox, Unread, Awaiting reply, Agent drafts, Snoozed, Drafts, Sent, Scheduled, Archive, Spam, Trash), Views, Mailboxes, Labels, Tags; sections fold and move; rows can be hidden, reordered, starred into Favorites and renamed; collapsible lists are searchable past 8 items; counts come from one overview request. Selection bar for bulk actions, shift-extend selection, "select all" rounds that clear for good and put a failed round back once, keyboard (`/` focuses the list search, `c` labels the open conversation only when one is open, arrows move and jump to the ends), row actions that do not open the row, right-click and long-press menus, resizable rail, per-user layout (`viewprefs`). Port the information architecture and the keyboard map; demail-next's current page is a filter form (`status`, `mailbox`, `intent`, checkbox). Build order: rail with counts, selection bar, snooze, labels, keyboard. Reading was of file names and test names, not the component code.

---

## replyclassify

1. Purpose. Classifies an inbound reply as positive, negative, neutral, auto_reply, out_of_office, unsubscribe or unknown through three layers (headers, lexicon, optional model), with multilingual vocabulary, return-date parsing for out-of-office replies and quoted-history stripping.

2. Rules that matter. Read depth: `classifier.go` head, `headers.go` head, `returndate.go` head, the test names for every file, and the bodies of the out-of-office subjects, negation and return-date tests.
   - Classes: `positive`, `negative`, `neutral`, `auto_reply`, `out_of_office`, `unsubscribe`, `unknown`. Source: `header`, `lexicon`, `model`.
   - Layer 1 (headers, offline, decides alone): system reports and delivery failures first (a bounce also carries `Auto-Submitted: auto-replied` and would otherwise read as a vacation responder; bounces map to `auto_reply`, confidence 0.95, never `out_of_office`); known out-of-office subjects in many languages, matched on the subject only, never the body (confidence 0.98); `Auto-Submitted` other than `no`: `auto-replied` gives `out_of_office` (0.95), other values give `auto_reply` (0.95); `X-Autoreply` or `X-Autorespond` gives out_of_office (0.93); `X-Auto-Response-Suppress`, `Precedence: bulk/auto_reply`, null return path, mailer-daemon senders, delivery status content type give auto_reply.
   - Layer 2 (lexicon): compliance words (unsubscribe, stop, remove me) always win, quoted history is stripped first so a quoted opt-out line from our own mail never counts; an opt-out command reply is limited by `commandMaxLines = 4` in `optout_command.go` (its use was not read, so confirm that it means the first four lines); interest and rejection phrases decide only when the typed model has no answer; phrases match whole words; negation and hedging are not positive ("not interested", "we would be interested if the price is right", "if interested, we will get in touch" in German, French, Spanish, Dutch, Italian, Portuguese); a subject negator does not reach the body; our own subject echoed back is never an auto reply.
   - Layer 3 (model): optional; the typed verdict is read before the lexicon's sentiment; an LLM prompt only after both; with no provider configured it never calls out and returns `unknown`; model timeout 8 seconds; body up to 4000 characters; reply quotes are not sent; a gate (`ModelGate`) is consulted once and only after the cheap layers are inconclusive, so a reply flood cannot burn the AI budget.
   - Languages: a workspace's tagging languages add vocabulary; unknown languages use the base set.
   - Return date (`ReturnWindowDays = 92`): finds the date an out-of-office reply says the person is back, as midnight UTC; only the span right after a cue word counts (48 characters); a date beyond 92 days or in the past is not a return date; cues like "back on", "until", "wieder erreichbar am", "ab dem" name the return day; cues like "through" and "bis einschliesslich" name the last day away, so the return is the next day; "bis KW 41" gives the Monday after that week.

3. Feature list sections: 8 (multilingual reply reading, act on a verdict), 4 (stop on reply).

4. Already in demail-next: `src/lib/sync/classify.ts` (26 lines: bounce vs auto_reply vs reply from sender local part, content type, subject words, `Auto-Submitted`, `Precedence`, `X-Autoreply`, `X-Auto-Response-Suppress`, subject regex `automatic reply|out of office`) and `src/lib/ai/classify.ts` (80 lines, AI intent). Missing: out_of_office as its own class, return date, opt-out lexicon, any language beyond English, quoted-history stripping, the model gate.

5. Decision: PORT the offline layers (pure TypeScript, no I/O, easy to test) and IMPROVE the use of the result. Hungarian is `[E8]` in the feature list; add it in the first pass.
   - IMPROVE, citing practice: Instantly's AI pauses an out-of-office lead until the return date and resumes when they are back ([Instantly help](https://help.instantly.ai/en/articles/9713093-ai-smart-pause-resume-for-out-of-office-replies)); Smartlead can re-activate an auto-categorised out-of-office lead after a delay and exclude out-of-office replies from campaign metrics ([Smartlead help](https://helpcenter.smartlead.ai/en/articles/99-auto-reactivate-ooo-replies-with-a-delay), [exclude from metrics](https://helpcenter.smartlead.ai/en/articles/95-marking-out-of-office-adjusts-your-replies)). Do both: when a return date parses, hold the lead until that date plus 1 business day; when none parses, hold a configurable default (7 days); never count an out-of-office reply as a reply in stats or for stop on reply.

6. Target module and migrations. `src/lib/reply/{classify.ts,headers.ts,lexicon/*.ts,returndate.ts,quote.ts,languages.ts}`; keep `src/lib/sync/classify.ts` as the thin caller. Migration `20260101004900_reply_class.sql`: `messages.reply_class` check in the seven values plus `reply_source`, `return_date date`, and a `campaign_contacts.held_until timestamptz` if not already there (check `20260101003900_campaign_rules.sql` first). The sync job calls `classify` before `stop on reply`.

7. Go tests worth porting.
   - TestClassifyOutOfOfficeSubjects | subjects `Automatic reply: Quick question`, `Out of office`, `Abwesenheitsnotiz`, `Automatische Antwort: Ihre Nachricht`, `Abwesend bis 15.09.2026`, `Réponse automatique : votre message`, `Respuesta automática`, `Risposta automatica: la tua email`, `Automatisch antwoord`, `Autoreply`, `Auto: away until Monday`, `Automatyczna odpowiedź` | class `out_of_office` for each `[read]`
   - TestParseReturnDate | `...on my return on the 8th September.` (now 2026-09-04) | `2026-09-08`; `back on 2026-09-21` gives `2026-09-21`; `until September 15` gives `2026-09-15`; `wieder erreichbar am 09.09.2026` gives `2026-09-09`; `ab dem 10.9.` gives `2026-09-10`; `bis einschließlich 30. September` gives `2026-10-01`; `Away through 18 September` gives `2026-09-19`; `until 18 September` gives `2026-09-18` `[read]`
   - TestNegatedAndHedgedInterestIsNotPositive | `Ich bin nicht interessiert.`, `Klingt gut, aber wir haben keinen Bedarf.`, `Wir wären interessiert, wenn der Preis stimmt.`, `Ça m'intéresse pas.`, `Je ne suis pas intéressé.`, `No estoy muy interesado.`, `Si me interesa, les aviso.` | none classified `positive` `[read: lines 266 to 290]`
   - TestBounceIsNeverOutOfOffice | bounce with `Auto-Submitted: auto-replied` | `auto_reply` `[name]`
   - TestVacationResponderStaysOutOfOffice | `Auto-Submitted: auto-replied`, normal sender | `out_of_office` `[name]`
   - TestClassifyLeavesHumanRepliesAlone | "I'm on holiday next week, call me Monday" in a human reply | not auto `[name]`
   - TestClassifyNeverCatchesOurOwnSubjectEchoedBack | reply subject echoing our subject that contains "automatic" | not auto `[name]`
   - TestOptOutIgnoresQuotedHistoryInEveryShape | reply "Thanks!" quoting our footer "unsubscribe" | not unsubscribe `[name]`
   - TestIsOptOutCommandReply | "STOP" alone vs "stop by my office" | opt-out vs not `[name]`
   - TestOptOutCoversEveryTaggingLanguage / TestEveryOptOutPhraseMatchesItsReply | each phrase | each matches `[name]`
   - TestStripQuotedGermanOutlook / ...AttributionsByLanguage / ...KeepsProseInEveryLanguage | quoted blocks in de, fr, es, it | stripped, prose that mentions "wrote" kept `[name]`
   - TestOOOSubjectsNeverMatchAReply | `Re: Quick question` | not out_of_office `[name]`
   - TestLocalizedBounceSubjects | `Undeliverable`, `Zustellung fehlgeschlagen` | bounce `[name]`
   - TestTypedVerdictOutranksKeywordSentiment | typed layer says negative, keywords say positive | negative `[name]`
   - TestOfflineNeverAsksTheTypedLayer, TestGateIsConsultedOnce, TestGateHoldsBackOnlyANewQuestion | model off; gate false | no model call; unknown `[name]`
   - TestNextBusinessDay, TestFindReturnDatePhrase | Friday return | phrase and day returned `[name]`
   - TestLanguagePhrasesMatchWholeWords | "intéressant" inside a longer word | no match `[name]`
   - TestFrenchInterestWithUnicodeWhitespace | non-breaking space before `?` or `!` | still positive `[name]`

8. UX notes. Unibox and campaign branch editor show `reply_class`. Add a visible badge for out of office with the return date and a one-click "resume now". Not read: the Go dashboard component for the badge.

---

## warmup

1. Purpose. Warmup health for pool mailboxes: reads placement, complaint, bounce and tampering signals and puts each mailbox in a band (healthy, watch, throttled, quarantined, blocked) that sets how hard it warms. Also decides who may join a pool.

2. Rules that matter. Read depth: constants and `evaluateMetrics`, `evaluateTampering` and the start of `evaluateRateBands` in `service.go`; test names; the spam threshold test body.
   - Final state is the most severe of three readings: rate bands, placement, tampering. Ties go to the one with the later `BlockedUntil`.
   - Placement only slows, never removes: sample at least 20 warmup sends in 7 days; spam rate 10 percent gives watch, 20 percent or more gives throttled for 3 days (even at 100 percent it stays throttled). A watch or throttle lifts only when the rate falls below 0.75 times the line that set it, so a mailbox near a line does not flap.
   - External complaint rate (needs 100 delivered in 30 days): 0.03 percent watch, 0.10 percent quarantine, 0.30 percent block. Warmup-internal complaints: 0.5, 1.5, 3.0 percent. Bounce rate: 5 percent quarantine, 10 percent block.
   - Durations: throttle 3 days, quarantine 7 days, block 30 days; each lapses on its own.
   - Tampering (deleting or spam-moving warmup mail the mailbox received, 7 day window, counted only within a set number of hours of arrival and only after a search found the message in trash or gone): 1 strike warns (watch), 2 quarantine, 4 block. One strike is housekeeping or a provider filter until proven otherwise.
   - Pool join: a mailbox outside the pool has a named reason (`CanParticipate`), a mailbox always evaluates against its own pool.

3. Feature list sections: 3 (health bands, fraud detection, quarantine and appeals).

4. Already in demail-next: cold-send bands in `supabase/migrations/20260101001300_deliverability.sql` (`mailbox_health`: watch at bounce 2 percent or complaint 0.1 percent, throttled 5 and 0.3, paused 8 and 0.5, one band at a time up, 24 hours in a band). Warmup between own mailboxes (Google, Microsoft, SMTP with IMAP) in `src/lib/warmup/*` with placement checks (`placement.ts`, `imap-placement.ts`). No warmup health bands, no tampering, no appeals. The pool is own mailboxes only, so quarantine and appeals have no counterpart yet.

5. Decision: ADAPT. Do not port quarantine, block, appeals or tampering until a shared pool (the planned opt-in "Demail Network") exists; those protect strangers from each other. Do port the placement rule (watch 10, throttle 20, exit at 0.75 of the line, sample floor 20) as input to the existing warmup plan, because it changes warmup volume (see warmupramp).

6. Target module and migrations. `src/lib/warmup/health.ts` (pure function `evaluate(metrics, prior, now)`), call from `src/app/api/cron/warmup/route.ts`. Migration: add `warmup_band` and `warmup_band_until` columns to `mailbox_health` (new migration, next free number), or a small `warmup_health` table.

7. Go tests worth porting.
   - TestEvaluateMetricsSpamThresholds | sample 20 and rate 10, 20, 50, 100 | watch (no block); throttled for 3 days for the other three `[read]`
   - TestEvaluateMetricsThrottleBand | `[name]` exit factor | stays throttled until rate under 15 `[name]`
   - TestEvaluateMetricsIgnoresSmallSamples | placement sample 19 at 100 percent | healthy `[name]`
   - TestEvaluateMetricsComplaintRateWatch / Quarantine / Block | 100 delivered, complaint rate 0.03, 0.10, 0.30 percent | watch, quarantine 7 days, block 30 days `[name]`
   - TestEvaluateMetricsComplaintBelowSampleIgnored | 99 delivered, high rate | healthy `[name]`
   - TestEvaluateMetricsBounceRateQuarantine / Block | 5 percent, 10 percent | quarantine, block `[name]`
   - TestEvaluateMetricsTamperingLadder | 1, 2, 4 strikes | watch, quarantine 7 days, block 30 days `[name; thresholds read in code]`
   - TestEvaluateMetricsTamperingBlockLapses | block older than 30 days | healthy again `[name]`
   - TestEvaluateMetricsTamperingCombinesWithRates | strikes plus 20 percent spam | the more severe `[name]`
   - TestPlacementBandsHoldUntilClearlyRecovered | rate falls from 21 to 16 | still throttled; 14 clears it `[name]`
   - TestPlacementAtSmallHostsDoesNotSlowAHealthyMailbox | tiny sample at one host | healthy `[name]`
   - TestHealthPlacementWindowMatchesReportingWithoutShorteningOtherSignals | placement window 7 days, other windows 30 | windows differ per signal `[name]`

8. UX notes. Go admin and mailbox drawer show the band and a reason sentence (`PlacementReasonExplains`). Show the band as a chip with the reason text and the date it lifts. Not read: dashboard code.

---

## warmupramp

1. Purpose. Pure functions for warmup and cold-send volume: today's target, how placements freeze the climb, the graduation ceiling for cold sending, and the reply chance of pool partners.

2. Rules that matter. Read depth: `ramp.go`, `cold.go` (full), test names, `TestColdStartDoesNotRewardSyntheticAge` and `TestColdCeilingClimbsAndClamps` bodies.
   - A mailbox that also backs a live campaign warms at 5 a day at most (`ActiveCampaignCap`).
   - A placement in the last 48 hours cuts volume to 0.75 (any placement, no rate threshold, because the bands need a sample floor a new mailbox has not reached). A placement freezes the ramp for 72 hours; days frozen are subtracted from elapsed days, not held at a level; overlapping freezes are a union, not a sum; placements before the warmup start are ignored (restarting resets the ramp); look back at most 60 days.
   - Boosted reply: a recovering or campaign-backing sender gets a partner reply chance of at least 60 percent.
   - Cold ceiling: first cold day starts at 5 whatever the warmup age (synthetic age earns nothing); then +5 per clean day, but the climb is capped by the number of confirmed real replies (`min(replies, cleanDays x 5)`), clamped to the mailbox's own cap; a low mailbox cap still binds. A placement after the ramp started freezes the climb the same way. Readiness stays unknown without fresh human replies.
   - One builder (`Notice`) feeds both the mailbox drawer and the campaign send plan so the number and the reason cannot disagree.

3. Feature list sections: 1 (cold ramp-up `[E2]`), 3 (gradual ramp, ramp held on early bad signal).

4. Already in demail-next: `src/lib/send/ramp.ts` (weekly step: start + step x weeks, never above the cap, enabled flag, `startedAt`) and `src/lib/warmup/plan.ts` (10 a day, +1 a day, ceiling 40, throttled halves it).

5. Decision: ADAPT. demail-next's weekly step is simpler and predictable. Adopt the Go stack's two safety ideas without the daily climb: (a) a placement freeze (72 hours, union of windows, subtract frozen time) and (b) confirmed-reply gating, which stops a mailbox from graduating on volume alone. Keep the weekly UI.
   - IMPROVE (a UX choice, no competitor claim): show "held until <date> because of a spam placement" next to the ramp number, as `ColdHeldUntil` does, so the number and the reason cannot disagree.

6. Target module and migrations. `src/lib/send/ramp.ts` gains `placements` and `confirmedReplies` inputs; reads `placement_results` from existing deliverability tables; no migration if `placement.ts` already stores results (check), else one table.

7. Go tests worth porting.
   - TestColdStartDoesNotRewardSyntheticAge | warmup days 0, 6, 7, 13, 14, 90 | 5 each `[read]`
   - TestColdCeilingClimbsAndClamps | 30 warmup days, cap 50: no ramp start gives 5; day 0 gives 5; day 2 with 100 replies gives 15; day 90 gives 50; cap 12 gives 12 `[read]`
   - TestColdCeilingFreezesOnPlacement | placement on day 4, read on day 6 | ceiling lower than the clean run `[read]`
   - TestDaysIsMonotonicInPlacements, TestDaysNeverExceedsRealElapsed | more placements never give more days; days at most elapsed `[name]`
   - TestFrozenUntilCoversTheWholeFreeze | placement 10 hours ago | frozen until placement + 72 hours `[name; value read in code]`
   - TestSoftAdjustCutsOnAnyPlacement | 0 and 1 placements | 1.0 and 0.75 `[derived: SoftAdjust]`
   - TestTargetClampsToBaseCeilingAndCampaignCap | base 40, campaign-backing | 5 `[name]`
   - TestColdReadinessRemainsUnknownWithoutFreshHumanReplies | 0 replies | unknown, not ready `[name]`
   - TestReplyDue, TestReplyChance | boosted sender | at least 60 percent `[name]`

8. UX notes. Go shows `ColdRampInfo {ceiling, mailbox_cap, days_to_full_cap, held}` in the mailbox drawer and in the campaign send plan. demail-next already has ramp settings in `src/app/app/mailboxes/actions.ts` (`setRamp`); show the held state there.

---

## warmupcontent

1. Purpose. Offline generator of warmup threads with an AI client: each result is linted and the accepted threads are cached in a bank the send path draws from. Never runs on the send path.

2. Rules that matter. Read depth: package comment, constants and test names only.
   - Batch size at most 250 per scheduled run; adaptive bank between 200 and 5000 threads; the review judge accepts a pitch at 0.60, flags a template at 0.80, needs confidence 0.70; judge state limit 6000.
   - Batches reject repeated subjects and openings, and content that duplicates the hand-written library; a stopped generation drains and cancels outstanding batches; a provider download outage keeps an accepted job retryable.
   - Wording rule from the repo notes: warmup mail never describes itself (no "test", "warmup", "automated"); the opt-in filter tag is the only exception.

3. Feature list sections: 3 (AI-generated human-like warmup content).

4. Already in demail-next: `src/lib/warmup/library` (hand-written library), `wording.ts` (wording validator), `tag.ts` (filter tag).

5. Decision: SKIP the generator for now (needs batch AI jobs and a review judge); the library plus the wording validator is enough for own-mailbox warmup. Revisit if repeated content shows up in placement results. Port the repeat-avoidance rule if the library draw does not already avoid recent threads (check `plan.ts`).

6. Target module. None now. Later `src/lib/warmup/bank.ts` plus table `warmup_bank_threads`.

7. Go tests worth porting (for the wording and repeat rules only).
   - TestBatchRejectsRepeatedSubjectsAndOpenings | two threads with the same subject | second rejected `[name]`
   - TestBatchCountsPriorLibraryDuplicatesAsRejectedContent | candidate equal to a library thread | rejected `[name]`

8. UX notes. None.

---

## webhook

1. Purpose. Customer-facing outbound events: endpoints subscribe to event types, each event is fanned out to a delivery queue, a worker signs and posts it, retries with backoff, and disables a dead endpoint.

2. Rules that matter. Read depth: signing, header names, backoff, URL validation, auto-disable, tests (`service.go` sections).
   - Signature: header value `t=<unix>,v1=<hex>`, where hex is HMAC-SHA256 of `"<unix>." + body` under the endpoint secret. Rename the headers for Demail: signature, event, event id and challenge headers carry the product name in the Go stack (`X-<old name>-Signature` and friends); use `X-Demail-Signature`, `X-Demail-Event`, `X-Demail-Event-Id`, `X-Demail-Webhook-Challenge`.
   - Endpoint verification: a challenge delivery is sent; the receiver must echo the token in the body or the challenge header; at most 3 attempts.
   - Backoff after failure n: 30 seconds doubling, capped at 1 hour (30 s, 1 m, 2 m, 4 m, 8 m, 16 m, 32 m, 60 m); default 8 attempts, about 2 hours in total; then the delivery is abandoned.
   - Auto-disable only after sustained failure: at least 5 consecutive failures and a minimum duration since the first failure; a brief outage never trips it.
   - URL rules: https only (http only when the instance opts into unsafe URLs for development), host required, no userinfo, public hosts only (localhost, `.localhost`, private, loopback, link-local refused).
   - Response handling: read at most 64 KB, keep 1024 characters as the excerpt; dial timeout 10 s; lease timeout 5 minutes for a row stuck `in_flight`; claiming uses `FOR UPDATE SKIP LOCKED` so several workers never double send.
   - Automation depth is stamped on map payloads to stop an automation that triggers a webhook that triggers the same automation.
   - Private keys are stripped from payloads (`WithoutPrivateKeys`).

3. Feature list sections: 14 (outbound webhooks, signed), 14 (inbound webhook trigger is separate).

4. Already in demail-next: inbound only (`src/app/api/webhooks/resend`, form notifications). No outbound endpoints.

5. Decision: PORT. It is plain HTTP and Postgres, a good fit for `pg_cron` every minute plus a 45 second budget.

6. Target module and migrations. `src/lib/webhooks/{sign.ts,dispatch.ts,deliver.ts,url.ts}`, `src/app/api/cron/webhooks/route.ts`, `src/app/app/settings/webhooks/`. Migration: `webhook_endpoints` (organization_id, url, secret sealed, event_types text[], status, disabled_reason, consecutive_failures, first_failure_at, verified_at), `webhook_deliveries` (endpoint_id, event_id, type, payload jsonb, status check pending, in_flight, delivered, abandoned, attempt_count, max_attempts, next_attempt_at, last_status, last_excerpt), claim function using `for update skip locked`. Use `dns.lookup` to refuse hosts that resolve to private ranges (the Go list check is by name; resolve too, and re-check on every attempt).

7. Go tests worth porting (all `[read]`).
   - TestSign_DeterministicForSameInputs | secret `whsec_test`, ts 1700000000, body `{"hello":"world"}` | same output twice; 64 hex chars
   - TestSign_DiffersBySecret | two secrets | different
   - TestSign_DiffersByTimestamp | ts 100 vs 200 | different
   - TestFormatSignatureHeader_Shape | ts 1700000000, `abc123` | starts `t=1700000000,v1=`
   - TestBackoffFor_GrowsAndCaps | attempts 1, 2, ... 10 | 30 s, 1 m, ... 60 m cap
   - TestValidateURL_RejectsBadInput | empty, `http://x`, no host, `https://u:p@host`, `https://localhost`, `https://10.0.0.1`, `https://[::1]` | each refused `[name; refusals read in code]`
   - TestValidateURL_AllowsUnsafeLocalDevelopmentWhenEnabled | dev flag on, `http://localhost:3000` | accepted `[name]`
   - TestAutomationDepth_RoundTrip, TestStampAutomationDepth_CopiesMapPayloadsOnly | depth stamped on a copy of a map payload; non-map untouched `[name]`
   - TestWithoutPrivateKeys | payload with `_`-prefixed keys | removed `[name]`
   - TestWireRecordSinkKeepsEverySink | two sinks wired | both receive events `[name]`

8. UX notes. Go page under API settings. Show the last 20 deliveries with status, excerpt, attempt count and a "resend" button; show the secret once. Not read: the dashboard component.

---

## placement

1. Purpose. Inbox placement tests: send a template or a campaign step from a real sender mailbox to a panel of seed mailboxes, read where each copy landed (inbox, a Gmail tab, spam, never arrived) by Message-ID, report rates; scheduled monitors per campaign; batches that test a whole fleet of senders.

2. Rules that matter. Read depth: constants (`config/constants.go`), `service.go` and `batch.go` signatures and key branches, `monitor.go` and `tick.go` comments, test names, `allocate` test and two test bodies.
   - Panels: the instance panel (operator), the workspace's own seed mailboxes (at most 50 per workspace), and the hosted cloud panel (SKIP).
   - Seeds per test: default 20, max 100, minimum 5 (below this a test is "noise", so it is refused instead of shrunk). Seeds are picked across provider families and never include the sender's own domain; a comparison test (two variants) sends both variants to the same seeds and needs at least 5 per half.
   - Pace: spaced (default gap 60 s between probes from one sender, range 5 to 600) or quick (8 s gap, sends in minutes); a batch refuses quick pace.
   - Daily budget: a test shrinks to the sender's remaining daily sends (44 used of 50 leaves 6 seeds) and is refused with `placement_daily_budget` if the remainder is under the 5 seed floor.
   - A copy not seen in the seed within 120 minutes after sending counts as missing.
   - At most 3 tests running per workspace.
   - Allowance: monthly free tests (trial 3, paid 40 by default), then credits per test (25); a test that delivered no copy at all is refunded once (keyed so a crash never double refunds).
   - Monitor: per campaign; interval 1 to 30 days (default 7); alert when the inbox rate falls below a threshold (default 70 percent); can pause the campaign; tests the first email step from the campaign's mailboxes in turn, skipping any that cannot send; a new or re-enabled monitor runs its first test within minutes.
   - Batches (fleet tests): `allocate(total, sizes)` splits a seed budget across groups by largest remainder; stratified sampling by provider; per-domain caps; stagger rotates providers; at most 10000 senders per batch (default), 20 senders sending at once per workspace, 200 across the instance, 10 starts per minute, a deferred sender retried for 7 days then skipped, at most 5 open batches per workspace, 5 unexpected errors per sender, a claimed sender with no test after 10 minutes goes back to the queue.
   - Masking: summaries show seed addresses masked.

3. Feature list sections: 9 (inbox placement tests from one mailbox or a fleet, own seed inboxes), 1 (seed mailboxes that never warm).

4. Already in demail-next: `src/lib/warmup/placement.ts` (finds a message by RFC Message-ID in Gmail or Graph, returns inbox, spam or other) used by warmup. No test product, no seed mailboxes table.

5. Decision: ADAPT. Build the single test, own seeds only, and the campaign monitor. Skip the instance panel, credits and the cloud panel (a self-hosted instance has no operator panel unless the owner supplies seeds). Fleet batches are P2; if built, keep `allocate` and stratified sampling since they are pure.
   - IMPROVE (a scope choice): keep tests free with the workspace's own seeds, since a self-hosted instance has no operator panel to meter. Reuse the existing finder in `src/lib/warmup/placement.ts` (one search call and one read call per seed in the Gmail path).

6. Target module and migrations. `src/lib/placement/{allocate.ts,sample.ts,run.ts}` (reusing `warmup/placement.ts`), `src/app/api/cron/placement/route.ts`, `src/app/app/deliverability/placement/`. Migration: `seed_mailboxes` flag on `mailboxes` (`is_seed bool` plus a check that a seed has no campaign links and warmup off), `placement_tests` (sender_mailbox_id, campaign_id, step_id, variant, pace, status check running, completed, cancelled, failed, created_at), `placement_results` (test_id, seed_mailbox_id, message_id, status check pending, inbox, tab, spam, missing, checked_at), `placement_monitors` (campaign_id, interval_days, alert_below, pause_campaign, next_run_at, last_rate).

7. Go tests worth porting.
   - TestAllocateSplitsBySizeByLargestRemainder | allocate(135, [800,400,147]); allocate(3,[100,1,1]); allocate(10,[2,3]) | [80,40,15]; sums to 3 within each size; [2,3] `[read]`
   - TestCreateTestsShrinksToTheSendersDayAndRefusesBelowTheFloor | 3 seeds, policy 8 seeds per test, 44 of 50 sends used | sends to 6 seeds; a comparison test (3 per half) is refused with `placement_daily_budget` and writes no test rows `[read]`
   - TestBatchRefusesQuickPace | batch with pace quick | refused `[read]`
   - TestPreviewCountsSendersBeforeTheCopyIsChosen | 12 senders, compare mode | 12 selected, 24 tests, and creating without copy is refused `[read]`
   - TestSampleSendersPercentIsStratifiedByProvider | 800 Google, 400 other, a percent sample | each provider represented in proportion `[name]`
   - TestSampleSendersPerDomainCapsEveryDomainAlike | cap per domain | no domain over the cap `[name]`
   - TestStaggerSendersRotatesProviders | mixed providers | consecutive starts alternate provider `[name]`
   - TestCreateTestsPicksAcrossFamiliesAndSkipsTheSendersDomain | seeds on the sender's own domain | excluded `[name]`
   - TestCreateTestsCompareSendsBothVariantsToTheSameSeeds | two variants | same seed set for both `[name]`
   - TestCreateTestsRefusals | no seeds, over the running limit of 3, empty body | refused with codes `[name]`
   - TestSettleCreditsRefundsOnlyWhatDeliveredNothing | test with zero delivered copies vs one delivered | refund only the first, once `[name]`
   - TestFinishedBatchStatus, TestBuildBatchDetailGroupsWorstFirst | mixed sender results | status and ordering by worst first `[name]`
   - TestBatchSenderWithoutDailyHeadroomIsDeferredOrSkipped | sender at its daily cap | deferred, skipped after 7 days `[name]`
   - TestSummaryAndMasking | seed `alice@gmail.com` | shown masked `[name]`

8. UX notes. Go has `web/src/app/app/placement` (list, `[id]`, `batches`) and `components/app/placement/tests/{NewPlacementTestDialog,SeedChooser,SeedInboxes}.tsx`. Improve: a campaign pre-launch card "Run a placement test before sending" that links the monitor, and a plain-language reading of the result ("12 of 20 reached the inbox, 6 went to Promotions, 2 went to spam").

---

## sendingdomain

1. Purpose. The workspace's view of its sending domains: a custom tracking host, an optional redirect of the bare domain to the company website, DNS proof, and a reach probe that says what a visitor actually gets.

2. Rules that matter. Read depth: package comment, test names (all of them), no implementation read beyond that. Behaviours below come from test names and must be confirmed.
   - Behind an edge (a proxy that serves the redirect), the root record follows the tracking host and `www` follows the root; without an edge the root records are unchanged `[name]`.
   - `www` pointing at another root is not accepted `[name]`.
   - A redirect verifies only with ownership proof and an address `[name]`; it is refused for foreign and shared domains (for example a shared provider domain) `[name]`; the proof is not the one another workspace published `[name]`.
   - Reach probe names what a visitor gets (what answered, a proxy that answered instead, a Cloudflare refusal read as a DNS fix) and does not blame a redirect it could not open `[name]`. It runs only once DNS verifies `[name]`.
   - A redirect goes only to the workspace's own domains (`owndomain`).
   - A website is its registrable domain; a shared provider is never offered as a website `[name]`.
   - Bulk setup takes each domain's easiest path: a domain held at a vendor uses the vendor API `[name]`.
   - Teammates are told when a redirect starts or stops reaching visitors `[name]`.
   - The cloud-served redirect cases (many tests) are SKIP.

3. Feature list sections: 2 (custom tracking domain, root redirect, bulk domain setup, advisor DNS records).

4. Already in demail-next: `sending_domains` table with SPF, DKIM, DMARC checks (`src/lib/deliverability/dns.ts`, cron `domains`); portal domains with TXT proof (`portal_domains`, `src/lib/portal.ts`). The custom tracking domain and root redirect are listed as still open in `ROADMAP.md`.

5. Decision: ADAPT. Tracking host: one CNAME per domain to the app host; app resolves the tracking host by `Host` header against a verified table; Vercel needs each hostname added to the project, which is a manual step or an API call with a token the operator supplies (no token means manual with polling, as the portal domain does today). Root redirect: P2.

6. Target module and migrations. `src/lib/tracking/hosts.ts` (host lookup, same trust rule as portal host: used only after it matches a verified row), `src/lib/deliverability/reach.ts`. Migration: `tracking_hosts` (organization_id, domain_id, hostname unique, verified_at, last_checked_at, state), `domain_redirects` (domain_id, target_url, verified_at, reach_state, reach_note).

7. Go tests worth porting (all `[name]`; confirm bodies first).
   - TestRedirectVerifiesOnlyWithOwnershipAndAddress | redirect with and without TXT proof | verified only with both
   - TestRedirectRefusesForeignAndSharedDomains | target on another workspace's domain; `gmail.com` | refused
   - TestRedirectProofIsNotTheOneAnotherWorkspacePublished | two workspaces, same domain | each needs its own token
   - TestWWWPointingAtAnotherRootIsNotAccepted | `www.a.com` CNAME to `b.com` | refused
   - TestTrackingSuggestionFindsAnExistingRecord | domain already has a CNAME | suggestion reuses it
   - TestReachProbeNamesWhatAVisitorGets | probe responses 200, 301 to elsewhere, 403 from a proxy | each named
   - TestReachDoesNotBlameARedirectItCouldNotOpen | probe timeout | "could not open", not "wrong"
   - TestReachReadsCloudflareRefusalsAsADNSFix | 1000-series refusal | DNS fix hint
   - TestSameTargetIgnoresOnlyWhatAVisitorWouldNot | `http` vs `https`, trailing slash, case | same target
   - TestCleanTarget | messy URL input | normalised
   - TestAWebsiteIsItsRegistrableDomain, TestASharedProviderIsNeverOfferedAsAWebsite | `blog.acme.co.uk`; `acme.wixsite.com` | `acme.co.uk`; not offered
   - TestBulkSetupTakesEachDomainsEasiestPath, TestVendorDomainsTakeTheEasyPath | vendor domain vs plain | vendor path

8. UX notes. Go has a domains page (`web/src/app/app/emails/domains`, `buy`). Show the exact DNS record to paste with a copy button and a live "checking" state; show the reach result in words.

---

## toolmigrate

1. Purpose. Bring a workspace's data over from another outreach tool: blocklist, mailboxes (without passwords unless the tool gives them), campaigns with steps and variants, and leads; for a workspace or for an agency's client workspaces.

2. Rules that matter. Read depth: `service.go`, `runner.go`, `apply.go` and `access.go` comments, `internal/pkg/outreachsource` (type list and `template.go` head), test names.
   - Providers read through `internal/pkg/outreachsource`: Apollo, Instantly, lemlist, Mailshake, QuickMail, Reply.io, Saleshandy, Smartlead, Snov.io, Woodpecker. Each provider package reads its own API into neutral types (Account, Workspace, Inventory, Campaign, Step, Variant, Schedule with IANA timezone, Lead with status, Mailbox with servers, BlockEntry) and knows nothing about the target.
   - Merge tokens are translated by a dialect (`{{first_name | fallback}}`, spintax tokens like `{{RANDOM | a | b}}`); a token mapped to empty is dropped (for example a signature the target adds itself); unknown tokens become custom fields of the same normalised name.
   - Create step: the key is checked against the provider before anything is stored; a refused key stores nothing; the key is sealed and a scan lists what is available.
   - Run: lease 3 minutes (longer than one provider page with retries), 5 attempts, idle window 7 days; a lost lease stops every write; a heartbeat stops provider work once the lease is gone; a resumed run never creates anything twice (item kinds are recorded per target); dismiss refuses only while running, and dismissing mid page stops quietly.
   - A key-started migration never uses mailbox passwords (it creates mailboxes needing sign-in); only a user-supplied file can bring passwords.
   - Permissions: keys narrow to their scopes (`actorFor`); the migration target fails if its creator lost permission or is no longer an admin; an agency start checks every target before creating any client workspace and a retry reuses the clients it created.

3. Feature list sections: 14 (importers from other tools).

4. Already in demail-next: CSV contact import only. No tool importers.

5. Decision: ADAPT. P1 because switching cost is the adoption barrier. Start with Instantly and Smartlead (the two named most in the feature list) for contacts, campaigns (steps, variants, schedule) and blocklist; mailboxes map to "needs connect link" rows (see mailboximport). Keep the neutral type layer so each provider is one file. Run as a resumable cron job that does one provider page per tick.

6. Target module and migrations. `src/lib/migrate/{types.ts,registry.ts,template.ts,apply.ts,run.ts}`, `src/lib/migrate/providers/{instantly.ts,smartlead.ts,...}`, `src/app/app/settings/import-from/`. Migration: `tool_migrations` (organization_id, provider, status check scanning, ready, running, done, failed, cancelled, key sealed, inventory jsonb, cursor jsonb, lease_until, attempts, notes jsonb limited to 200), `tool_migration_items` (migration_id, kind, source_id, target_id, unique (migration_id, kind, source_id)).

7. Go tests worth porting.
   - TestTranslate (outreachsource) | provider tokens such as `{{first_name | there}}`, spintax token, signature token | `FirstName` with fallback, spintax converted, signature dropped `[name]`
   - TestFieldKey (outreachsource) | `First Name`, `first-name`, `FIRSTNAME` | same key `[name]`
   - TestCreateRefusesARejectedKeyAndStoresNothing | provider says 401 | error and no row `[name]`
   - TestCreateSealsTheKeyAndScans | valid key | stored sealed, inventory scanned `[name]`
   - TestRunBringsEverythingOver | fake provider with blocklist, mailboxes, campaigns, leads | all four kinds applied once `[name]`
   - TestResumedRunCreatesNothingTwice | run, stop mid way, resume | no duplicate campaigns or leads `[name]`
   - TestALostLeaseStopsEveryWrite | lease taken by another runner | writes stop `[name]`
   - TestKeyStartedMigrationNeverUsesMailboxPasswords | provider returns passwords | not used `[name]`
   - TestStartRefusesContinueAndMissingPermissions | caller lacks permission | refused `[name]`
   - TestActorForNarrowsKeysToTheirScopes | API key with campaigns only | cannot migrate leads `[name]`
   - TestAgencyStartChecksEveryTargetBeforeCreatingAClient | one target not permitted | no client created `[name]`
   - TestAgencyStartRetryReusesTheClientsItCreated | retry after partial failure | same client workspaces reused `[name]`
   - TestDismissRefusesOnlyWhileRunning | dismiss during run vs after | refused; allowed `[name]`

8. UX notes. Go page lists providers with the key fields each needs and a link to where to find the key; shows scan counts before starting. Port that; add a "dry run" that lists what would be created.

---

## notification

1. Purpose. Per-user notification preferences and the in-app feed. `Notify` checks the user's preference for a category and, when enabled, stores a feed row and pushes a realtime event; also email, push and Slack channels, group keys, and durable delivery.

2. Rules that matter. Read depth: package comment, interface list in `service.go`, test names.
   - Best effort: `Notify` never fails the caller's hot path (runs inside inbox ingest) and swallows errors; a `NotifyDurable` variant exists for the few that must not be lost.
   - Org-level notify goes to members who hold a given permission, can exclude one user (the actor), and carries a group key so a burst collapses.
   - Message-related notices check the message again before sending (after claiming): a message that was since deleted, read or hidden is not notified; pending push re-checks but keeps action alerts.
   - Email body leaves an inbound subject out (untrusted text, injection) `[name]`; a user's emails are retried as one batch `[name]`; emails are partitioned (per user and workspace) `[name]`.
   - Every channel is gated by the preference for the category `[name]`.

3. Feature list sections: 17 (notifications in-app, email, Slack with preferences), 14 (Slack).

4. Already in demail-next: none (no notifications table). Form notification mail exists (`form_mail_jobs`).

5. Decision: ADAPT, P1: needed by DNSBL pauses, health bands, form submissions and placement alerts, which currently have no home beyond a page banner. Build in-app feed and email through the existing sender path; push and Slack later.

6. Target module and migrations. `src/lib/notify/{notify.ts,categories.ts,email.ts}`, `src/app/app/notifications/`, bell in `src/app/app/layout.tsx` using Supabase Realtime on the user's rows. Migration: `notification_prefs` (user_id, category, in_app bool default true, email bool default false), `notifications` (organization_id, user_id, category, title, body, link, meta jsonb, group_key, read_at, created_at; RLS user_id = auth.uid()), `notification_emails` outbox.

7. Go tests worth porting (all `[name]`).
   - TestWorkspaceNotificationIngress | org notice with permission and exclude | only holders, not the actor
   - TestNotifyAboutMessageGatesEveryChannel | category disabled | nothing stored or sent
   - TestEmailRechecksTheMessageAfterClaiming | message deleted between queue and send | email not sent
   - TestEmailBodyLeavesAnInboundSubjectOut | hostile subject | not in body
   - TestPendingPushRechecksTheMessageButKeepsActionAlerts | read message vs action alert | first dropped, second kept
   - TestPartitionEmails, TestEmailRetriesAUsersBatchTogether | mixed users | one batch per user
   - TestDeferredNotificationRevocation | permission removed before delivery | not delivered

8. UX notes. Go page under settings for preferences per category and channel. Bell with unread count and "mark all read".

---

## template

1. Purpose. Reply templates (subject, HTML body, plain body) for the unibox composer: CRUD, duplicate, reorder, render with variables.

2. Rules that matter. Read depth: `service.go` render functions and test names.
   - Placeholders are `{{.Key}}`; unknown keys render empty so a preview never shows the syntax; one pass left to right, an inserted value is never rescanned (no recursive injection); the HTML body escapes every value.
   - Name is trimmed and must not be empty, with a length cap (test `Update_RejectsEmptyAndOverlongName`).
   - Duplicate copies a template; reorder takes an ordered id list.

3. Feature list sections: 8 (compose, reply).

4. Already in demail-next: `src/lib/merge.ts` (merge fields with fallbacks). No reply templates table.

5. Decision: PORT, P1, using `merge.ts` for rendering, with the single-pass and escape rules checked against `merge.ts`.

6. Target module and migrations. `src/app/app/settings/templates/`, a picker in the unibox reply form. Migration: `reply_templates` (organization_id, name, subject, body_html, body_plain, position, created_by).

7. Go tests worth porting.
   - TestRenderString_BasicSubstitution | `Hi {{.name}}`, `{name: Ada}` | `Hi Ada` `[name]`
   - TestRenderString_MissingPlaceholdersStripped | `Hi {{.name}}`, `{}` | `Hi ` `[name]`
   - TestRenderString_NoPlaceholdersUnchanged / _Empty | plain text; empty | unchanged; empty `[name]`
   - TestRenderHTML escapes | value `<b>x</b>` | `&lt;b&gt;x&lt;/b&gt;` `[derived: RenderHTMLString]`
   - TestRenderNoRescan | value `{{.other}}` | stays literal `[derived: renderVars comment]`
   - TestService_Create_TrimsAndRejectsEmpty, TestService_Update_RejectsEmptyAndOverlongName, TestService_Update_NotFound | `"  "`, 300 characters, unknown id | refused, refused, not found `[name]`

8. UX notes. Go has `TemplatePicker.tsx` in the unibox. Insert at cursor, search by name, keyboard to pick.

---

## owndomain

1. Purpose. Decides which hosts belong to a workspace so any redirect it configures (form after-submit page, a domain's root redirect) only sends a visitor to a domain the workspace has proved.

2. Rules that matter. Read depth: package comment and test names.
   - A host is within a domain if it is the domain or a subdomain (`TestWithinMatchesOnlyTheDomainAndItsSubdomains`); `evil-acme.com` is not within `acme.com`.
   - Internationalised names compare in ASCII (punycode) form.
   - A target must be an absolute web address (`http` or `https`); anything else has no host.
   - The workspace's domains are its mailbox domains and its verified forms domain.

3. Feature list sections: 12 (form redirect), 2 (root redirect).

4. Already in demail-next: form `redirect_url` is accepted only as `https://` on a public hostname with no userinfo (ROADMAP Part 5). It does not yet require the host to be one of the workspace's domains.

5. Decision: PORT (small, pure). Apply to form redirects as a tightening, and to the root redirect later. Note this changes behaviour for existing forms; make it a warning on save first and a refusal after one release.

6. Target module. `src/lib/own-domain.ts` (`within(host, domain)`, `targetHost(url)`, `ownedDomains(orgId)`).

7. Go tests worth porting.
   - TestWithinMatchesOnlyTheDomainAndItsSubdomains | `a.acme.com`, `acme.com`, `evilacme.com`, `acme.com.evil.io` of `acme.com` | true, true, false, false `[name; examples are standard cases]`
   - TestWithinComparesInternationalNamesInASCII | `bücher.de` vs `xn--bcher-kva.de` | equal `[name]`
   - TestTargetHostReadsOnlyAbsoluteWebAddresses | `javascript:alert(1)`, `//acme.com`, `ftp://acme.com`, `https://acme.com/x` | no host, no host, no host, `acme.com` `[name]`
   - TestDomainsAreMailboxDomainsAndTheVerifiedFormsDomain | org with 2 mailboxes and a verified forms domain | those three domains `[name]`

8. UX notes. When the redirect is refused, say which domains are allowed and link to "add a domain".

---

## mailpush

1. Purpose. Lets Gmail and Microsoft announce mailbox changes so replies are seen in seconds instead of at the next poll: chooses a push channel per mailbox, authenticates what providers send, wakes the worker.

2. Rules that matter. Read depth: package comment, `push.go` constants, `gmail_push.go` and `graph.go` signatures, test names.
   - Gmail: Pub/Sub push subscription posts to one backend route; the request carries a Google-signed token, verified against Google's issuers (`Verify`); the body names the mailbox address. A watch needs the topic in the caller's own Google project and an HTTPS push address; a malformed topic or key skips that grant. Watch renews 6 days before expiry.
   - Graph: a notification POST is matched to a mailbox by a per-mailbox `clientState` derived with a key; items with the wrong client state are ignored, so a forged POST wakes nothing; lifecycle events (renew, reauthorize) renew the subscription, a `missed` event only needs the ordinary sync pass. Subscription renews 48 hours before expiry.
   - A refused channel is retried after 30 minutes, 6 hours if the provider refused, never later than 24 hours, and reported at most once a day.
   - Polling stays as the safety net; push is an accelerator.
   - IMAP IDLE (login pacing, 30 minute backoff cap) is the third channel.

3. Feature list sections: 1 (push sync, instant reply detection).

4. Already in demail-next: polling only (`demail-sync` every minute, `src/lib/sync/*`). ROADMAP lists provider push as open.

5. Decision: ADAPT, P2. Gmail Pub/Sub push and Graph change notifications are plain HTTPS callbacks that work on Vercel. Skip IMAP IDLE. Gain: replies in seconds and fewer polling calls; cost: a Google Cloud project topic per instance, which a self-hoster must create, so keep it optional.

6. Target module and migrations. `src/app/api/push/gmail/route.ts`, `src/app/api/push/graph/route.ts`, `src/lib/sync/push.ts` (register, renew, verify). Migration: `mailbox_push_channels` (mailbox_id, kind check gmail, graph, external_id, expires_at, client_state_hash, last_refused_at, retry_after). Cron renews channels within their renew window. A push wakes the existing sync for that one mailbox.

7. Go tests worth porting.
   - TestGmailPushVerify | valid Google-signed token; wrong issuer; expired | accepted; refused; refused `[name]`
   - TestGmailPushAddress | Pub/Sub body with `emailAddress` | address read; malformed body not `[name]`
   - TestGmailPushNeedsAccountAndHTTPS | `http://` push address | refused `[name]`
   - TestGraphClientStateIsPerMailboxAndKeyed | two mailboxes | different state; wrong key differs `[name]`
   - TestParseGraphIgnoresForgedItemsAndFlagsRenewal | item with wrong state; `reauthorizationRequired` lifecycle | ignored; renewal flagged `[name]`
   - TestGmailWatchNeedsTheTopicInTheCallersProject | topic in another project | refused `[name]`
   - TestForHandsBackAStaleChannelSoTheWorkerClosesIt | channel changed | old one returned for closing `[name]`

8. UX notes. None needed; show "Live" versus "Checking every minute" on the mailbox card.

---

## mailboxconnect

1. Purpose. Connects mailboxes for a workspace that drives the product through its API: SMTP/IMAP rows with warmup started, and single-use sign-in links a Google or Microsoft mailbox owner opens.

2. Rules that matter. Read depth: package comment, constants, test names.
   - Link lifetime default 72 hours, max 168 hours; list page default 25, max 100.
   - A link validates before storing (`TestCreateLinkValidatesBeforeStoring`); a link's status is expired only if unfinished (`EffectiveStatusExpiresOnlyUnfinishedLinks`); the return address carries the outcome; a binding hash is stable and distinct per link.
   - Bulk grant answers every row and starts warmup only for newly created mailboxes.
   - Warmup settings are validated like the normal settings path, and settings are separate from starting.

3. Feature list sections: 1 (connect links, whole domain connect), 16 (client connect links).

4. Already in demail-next: `mailbox_connect_links` (migration 002900) and `src/app/connect`. The Go default lifetime is 72 hours (max 168); demail-next uses 1 to 30 days, default 7, and 1 to 50 mailboxes. Keep demail-next's.

5. Decision: SKIP (already covered) except the API bulk SMTP route (SKIP, no SMTP). Check only that a link is single-use, bound to a hash, and that an expired but finished link stays "finished".

6. Target module. None.

7. Go tests worth porting.
   - TestEffectiveStatusExpiresOnlyUnfinishedLinks | finished link past expiry; open link past expiry | stays finished; becomes expired `[name]`
   - TestBindingHashIsStableAndDistinct | same input twice; different inputs | equal; different `[name]`
   - TestCreateLinkValidatesBeforeStoring | 0 mailboxes, 169 hours | refused, nothing stored `[name]`
   - TestReturnToCarriesTheOutcome | return URL with status | outcome appended `[name]`

8. UX notes. Already built.

---

## mailboxavatar

1. Purpose. Keeps each mailbox's profile photo: read from an administrator grant, a vendor or the connect handshake, normalised to a JPEG, stored as a public object.

2. Rules that matter. Read depth: package comment, constants, test names.
   - Max dimension 2048; sweep batch 50; content-addressed storage (same bytes, same key); refuses anything that is not a photo; downloads only over HTTPS; a photo the source dropped is cleared, but a photo is kept when the source cannot be asked (grant failing, vendor has none).

3. Feature list sections: 1 (profile photo and signature per sender).

4. Already in demail-next: none found.

5. Decision: ADAPT, P2. Use a Supabase Storage public bucket with content hash keys. Image normalisation uses `sharp` (bundled with Next on Vercel; not verified in this repo). Refuse SVG and anything that does not decode as a raster image.

6. Target module and migrations. `src/lib/mail/avatar.ts`; migration adds `mailboxes.avatar_key text` and a public bucket `mailbox-avatars`.

7. Go tests worth porting.
   - TestSaveIsContentAddressed | same image twice | one object, same key `[name]`
   - TestSaveRefusesWhatIsNotAPhoto | text file, SVG | refused `[name]`
   - TestDownloadRefusesNonHTTPS | `http://` photo URL | refused `[name]`
   - TestRefreshClearsAPhotoTheSourceDropped / KeepsThePhotoWhenTheGrantCannotBeAsked | source has none; grant failing | cleared; kept `[name]`

8. UX notes. Show the photo beside the address in the mailbox list and as the sender avatar in the unibox.

---

## mailcred

1. Purpose. Seals mailbox credentials (SMTP/IMAP logins, OAuth tokens) at rest, under the organization's data key, while still opening values sealed under the instance key.

2. Rules that matter. Read depth: package comment, test names. Sealing mode is a setting (`MAILBOX_CREDENTIALS_SEALING`); a `dek1:` prefix marks a value sealed under the organization key; one key is used for a whole `SealAll`; a worker message about a new mailbox carries no plaintext; opening a message sealed for another key is refused.

3. Feature list sections: 17 (envelope encryption for every secret).

4. Already in demail-next: `src/lib/crypto/secretbox.ts` (HKDF per domain, AES-256-GCM with the domain as AAD) and `src/lib/mail/credentials.ts`.

5. Decision: SKIP (covered by a different, simpler design: one instance key derived per domain). Keep the open question of key rotation: the Go stack opens both formats, so a rotation never strands data. Check `secretbox.ts` for a version prefix before the first rotation is needed.

6. Target module. None.

7. Go tests worth porting.
   - TestOpenReadsBothFormats | value sealed old way and new way | both open `[name]`
   - TestOpenAddEmailRefusesAnotherKey | message sealed under key A opened with key B | refused `[name]`
   - TestResealsUnderEitherSealing | reseal from old to new and back | content equal `[name]`

8. UX notes. None.

---

## store

1. Purpose. Sells domains and Google Workspace or Microsoft 365 mailboxes in the product, fulfilled through the instance's partner account: search, quote, checkout from a balance and card, order progress, DNS records, forwarding, mailbox photos and signatures, renewals, cancellations, refunds, auto reload.

2. Rules that matter. Read depth: package comment, file list, error codes, `lifecycle.go` comments, `types.go` types, test names (120 tests).
   - Quote then order: the quote fixes the price; if the price changed the order is refused `price_changed`; a second checkout never charges alongside the first.
   - Payment: from the balance first, the card tops up by at least a minimum; a crash between card charge and debit never charges twice; a declined renewal or monthly mailbox charge retries once the card is updated; a late payment after cancellation is refunded.
   - Domains: premium domains refused (`domain_premium`), unsupported TLDs, not renewable outside the renewal window, transfer lock, owner email verification with a deadline, DNS records split into managed (kept for mail and forwarding, not editable) and user records, conflicts that block mail are shown with a remove action when possible.
   - Mailboxes: address pattern validation (`local_part_invalid`), address taken, per-order mailbox limit, forwarding URL validation, a purchased mailbox cannot be removed locally (cancel instead, because removal would not stop billing), an ended mailbox is switched off and never reconnected.
   - Errors for members carry no upstream text. Secrets never leave the service. Store off reasons: not configured, sales paused, managed by a partner.

3. Feature list sections: 2 (buy domains, automatic DNS, buy Workspace and Microsoft 365 mailboxes, done-for-you order flow).

4. Already in demail-next: `sending_domains` (DNS checks only). No purchase, no registrar adapters.

5. Decision: ADAPT, P2, off by default, behind an admin toggle and human approval (feature list rule for anything that spends money). Replace the partner account with open adapters: `DomainRegistrar` (Porkbun, Namecheap, Cloudflare) and `DnsProvider` (Cloudflare, Route 53, Porkbun DNS), plus a manual mode that shows records and polls. Provisioning mailboxes in the user's own Workspace or M365 tenant through Admin SDK or Graph is separate and larger. Skip: the balance, card, auto reload, refunds ledger. The user pays the registrar directly with their own API key, so the order flow is "cost preview, approval, setup, auto connect, warmup on" with no billing in Demail.

6. Target module and migrations. `src/lib/infra/{registrar.ts,dns.ts,providers/*}`, `src/app/app/mailboxes/domains/buy`. Migration: `infra_providers` (organization_id, kind, vendor, key sealed), `infra_orders` (organization_id, kind, items jsonb, quote jsonb, status check quoted, approved, running, done, failed, cancelled, approved_by, approved_at), `infra_order_steps`. Quote lines must be re-checked against the registrar at approval time.

7. Go tests worth porting.
   - TestSecondCheckoutNeverChargesAlongsideTheFirst | two concurrent orders | one proceeds; the other waits or is refused `[name]`
   - TestCrashBetweenCardAndDebitNeverChargesTheCardTwice | crash between steps, retry | one charge `[name]` (keep the idempotency idea; Demail has no card step)
   - TestPriceRiseIsAnnouncedAndCharged | quote then price rises | order refused `price_changed` `[name]`
   - TestCancelledMailboxIsSwitchedOffAndNeverReconnected | cancel then sweep | mailbox inactive and stays so `[name]`
   - TestMailboxLockIsScopedToTheWorkspace | purchased mailbox in workspace A | locked only in A `[name]`
   - TestMemberStoreErrorsCarryNoUpstreamText | upstream error body | not shown `[name]`
   - TestSecretsNeverLeaveTheService | read API after saving a key | key never returned `[name]`
   - TestStatusSaysWhyTheStoreIsOff | no key; sales paused | reason codes `[name]`

8. UX notes. Go has `web/src/app/app/emails/buy` and `domains`. Port the step track (order progress with named steps) and the "why is this off" reason. Show cost preview before anything is bought.

---

## slackapp

1. Purpose. The Slack app: assistant in DMs and threads, notification cards, the unibox mirrored into a channel, approval buttons, App Home. Everything the bot does for a Slack member runs as the linked member with that member's current permissions.

2. Rules that matter. Read depth: package comment, `signature.go`, test names.
   - Request signature: `v0=` + hex of HMAC-SHA256 over `v0:<timestamp>:<body>` with the signing secret, constant-time compare, timestamp within 5 minutes either side; empty secret is an error. Verified before the body is read.
   - Approval buttons carry a value that binds the tool call (`TestApprovalValueBindsTheToolCall`), so a button cannot be replayed on another call; the card shows the exact send and offers "always allow" only when the policy allows; cards are truncated to Slack's limits.
   - OAuth callback origin is bound to state, and a state is single use (`TestVerifyStateIsTakenOnce`); ID token claims are checked; link by email match.
   - Inbound text is sanitised; routing decides channel or DM; a prompt to link in a channel goes to a DM.
   - Manifest is built from code and a static copy must match it.

3. Feature list sections: 14 (Slack app), 17 (notifications).

4. Already in demail-next: none.

5. Decision: ADAPT, P2. Port notifications and approval cards first (outbound webhook plus signed interactivity endpoint). The assistant in DMs waits for an assistant feature in demail-next. Reuse the notification categories.

6. Target module and migrations. `src/lib/slack/{verify.ts,blocks.ts,notify.ts,interact.ts}`, `src/app/api/slack/{events,interact,oauth}/route.ts`. Migration: `slack_installs` (organization_id, team_id, bot_token sealed, signing secret reference), `slack_user_links` (user_id, slack_user_id, team_id), `slack_routes` (category, channel_id).

7. Go tests worth porting.
   - TestVerifySignature | valid; wrong secret; timestamp 6 minutes old; missing `v0=`; empty secret | ok; bad; bad; bad; no-secret error `[name; behaviour read in signature.go]`
   - TestApprovalValueBindsTheToolCall | button value from call A used on call B | rejected `[name]`
   - TestApprovalCardTruncatesWithinSlackLimits | 10k-character body | within block limits `[name]`
   - TestVerifyStateIsTakenOnce | state used twice | second refused `[name]`
   - TestSlackVerifyCallbackOriginIsStateBound | callback from another origin | refused `[name]`
   - TestSlackLinkEmailMatches | Slack email differs from member email | not linked automatically `[name]`
   - TestToMrkdwn | markdown with bold, link, code | Slack mrkdwn `[name]`
   - TestStaticManifestMatchesBuilder | built manifest vs checked-in file | equal `[name]`

8. UX notes. Settings page: install button, channel per category, link status. Not read.

---

## orgtransfer

1. Purpose. Moves a whole workspace between instances as an archive: a zip of newline-delimited JSON, one file per table, plus attachment bytes. Secrets are re-sealed under a key derived from a passphrase.

2. Rules that matter. Read depth: package comment, manifest and blob constants, test names (`spec.go` was not read).
   - Rows move as jsonb both ways, so Postgres does type conversion and a new column needs no code.
   - Export opens secrets locally and re-seals them with a passphrase-derived key; import reverses it. Without the passphrase the archive applies and mailboxes arrive needing a reconnect.
   - Import remaps people, clears instance-local fields, drops unsealed OAuth secrets, makes an imported webhook to a private host arrive disabled, runs imported apps and forms through the normal write rules, strips operator verdicts from the org row, cannot set an internal workspace category, and resets campaign replay intent.
   - Blob keys: scoped to the workspace segment and rewritten on import; public image writes only accept bytes matching the key extension; public image max 16 MB; blob key max 512 characters; manifest max 64 MB; attachment inventory tables up to 64 MB; archive upload limit `MaxOrgArchiveUploadBytes`.
   - Attachment inventory verifies a CRC for every member read, refuses duplicate paths and archives that changed during the read.
   - Every org table must be listed in the spec (or in an exclusion list with a reason); that is a repo rule.

3. Feature list sections: 14 (workspace export and import), 17 (GDPR data export).

4. Already in demail-next: none.

5. Decision: ADAPT, P2. A Supabase function cannot stream a large zip, so: export tables to JSON files in a Storage bucket in a cron job and give a signed download link; import reads the files in slices. Keep the table registry rule: one `export_spec.ts` listing every org-scoped table with scope, order and secret columns, plus a CI check that fails when a migration adds an `organization_id` table not in the spec (the Go stack enforces this by convention only; make it a test).

6. Target module and migrations. `src/lib/transfer/{spec.ts,export.ts,import.ts,seal.ts}`, `src/app/app/settings/data/`. Migration: `org_transfers` (organization_id, direction, status, progress, file_key, created_by, expires_at).

7. Go tests worth porting.
   - TestBlobKeyScopeRewritesTheWorkspaceSegment | key `org/<A>/x.png` imported into B | `org/<B>/x.png` `[name]`
   - TestPublicImageWritesOnlyBytesMatchingTheKeyExtension | `.png` key with HTML bytes | refused `[name]`
   - TestImportedWebhookToAPrivateHostArrivesDisabled | endpoint to `10.0.0.5` | disabled `[name]`
   - TestDropUnsealedOAuthSecret | token in clear text | dropped, mailbox needs reconnect `[name]`
   - TestOrgRowStripsTheOperatorVerdict | org row with an abuse verdict | verdict removed `[name]`
   - TestArchiveCannotSetTestWorkspaceCategory | archive claiming an internal category | refused `[name]`
   - TestAttachmentInventoryRejectsDuplicatePaths / RefusesArchiveChangedDuringRead / VerifiesEveryReadMemberCRC | crafted archives | refused `[name]`
   - TestCampaignReplayIntentResetsOnWorkspaceImport | imported running campaign | does not resend past mail `[name]`
   - TestAnAgencyVendorLinkArrivesAsTheWorkspacesOwnConnection | agency-held vendor connection | arrives as a plain connection `[name]`

8. UX notes. Go: Settings, Data. Show a preflight list of what will not travel (secrets without passphrase, sync checkpoints) before starting.

---

## research

1. Purpose. AI contact research agent: drives web search and page fetch tools in a loop, validates a strict "save research" output, persists a cited findings blob, charges 2 credits per run on save. Sync runs execute in the request; batch runs queue and drain through a small pool.

2. Rules that matter. Read depth: package comment and constants only.
   - Batch at most 500; pool of 4 workers; default budget 5 searches and 6 fetches per run; at most 16 loop iterations.
   - Output must satisfy a strict schema (dated, cited signals, ready openers per the feature list); the skills preamble is injected into the prompt.

3. Feature list sections: 10 (AI contact research), 13 (AI).

4. Already in demail-next: `src/lib/ai/*` provider and prompts; enrichment waterfall (`src/lib/enrichment`). No research agent.

5. Decision: ADAPT, P2. Skip credits (Demail uses the workspace's own AI key and daily call cap already in `ai_usage`). Batch through the cron: process 1 to 3 contacts per tick within the 45 second budget; keep the budgets (5 searches, 6 fetches, 16 iterations) as hard caps. Fetch tool must apply the same SSRF rule as webhooks.

6. Target module and migrations. `src/lib/ai/research/{agent.ts,schema.ts,tools.ts}`, cron `ai` extension. Migration: `contact_research` (contact_id, status, findings jsonb, sources jsonb, created_at), `research_jobs` queue.

7. Go tests worth porting. The package has no tests. Derived:
   - TestResearchBudgetStops | model keeps calling search | stops after 5 searches or 16 iterations `[derived]`
   - TestResearchOutputMustCite | findings without a source URL | rejected `[derived: schema.go not read; confirm]`
   - TestFetchRefusesPrivateHosts | fetch `http://169.254.169.254` | refused `[derived from the SSRF rule]`

8. UX notes. Contact drawer tab "Research" with findings, sources and an "use as opener" action. Not read.

---

## skills

1. Purpose. Workspace AI skills (playbooks): CRUD, plus an enabled-skills preamble added to every AI prompt and a lookup by name backing a `load_skill` tool.

2. Rules that matter. Read depth: package comment, function list. The preamble lists enabled skills only; names are looked up per workspace.

3. Feature list sections: 13 (AI skills).

4. Already in demail-next: none.

5. Decision: ADAPT, P2. One table, a text field with a size cap, and the preamble in `src/lib/ai/prompts.ts`.

6. Migration. `ai_skills` (organization_id, name unique per org, description, body, enabled).

7. Go tests worth porting: none exist. Derived: TestPreambleListsOnlyEnabledSkills | 2 enabled, 1 disabled | 2 listed `[derived]`; TestGetByNameIsOrganizationScoped | same name in another org | not found `[derived]`.

8. UX notes. Settings, AI, Skills list with an enable toggle.

---

## oauth and oauthapp

1. Purpose. `oauth`: an OAuth 2 authorization server so third-party apps can act for a workspace member (app registration, authorization code flow with client secret and optional PKCE, token issue, refresh, revoke, dynamic client registration). `oauthapp`: a workspace's own Google and Microsoft OAuth clients used for its mailbox sign-ins.

2. Rules that matter. Read depth: package comments, test names.
   - Access tokens carry an API permission bitmask, so they pass the same gates as API keys.
   - Consent grants only what the member's role covers; never API-key permissions, even for the owner; consent is refused if nothing is grantable; only featured, registered apps show as verified.
   - An access token follows the member's current role (not the role at grant time).
   - A refresh token presented twice ends the whole grant (replay detection).
   - App names follow naming rules and may not use the platform name; dynamic client names drop it.
   - `oauthapp`: a client id must fit the provider's shape; a redirect must be HTTPS with a path; save is refused before touching the store, and when the provider rejects the client; delete is refused while mailboxes hold grants from it; callbacks are the deployment's own.

3. Feature list sections: 14 (OAuth apps), 1 (own Google and Microsoft clients are the base of white-label sign-in).

4. Already in demail-next: Google and Microsoft client from env (`src/lib/mail/oauth.ts`); no per-workspace client; no OAuth server.

5. Decision: `oauthapp` ADAPT P2 (agency white-label needs a client per agency, sealed). `oauth` server: P2, evaluate whether Supabase Auth's own OAuth server capability can issue the tokens before building (not verified here); if built, keep the refresh replay rule and the role-following token.

6. Target module and migrations. `src/lib/mail/oauth-clients.ts`; migration `mailbox_oauth_clients` (organization_id, provider, client_id, client_secret sealed, redirect_uri). Server: `oauth_apps`, `oauth_grants`, `oauth_tokens` (hash only).

7. Go tests worth porting.
   - TestRefreshTokenPresentedTwiceEndsTheGrant | refresh token used twice | grant revoked, both tokens dead `[name]`
   - TestConsentNeverGrantsAPIKeysEvenToTheOwner | owner consents to a scope that includes API key management | scope dropped `[name]`
   - TestAccessTokenFollowsTheMembersCurrentRole | member demoted after grant | token scope shrinks `[name]`
   - TestConsentGrantsOnlyWhatTheMembersRoleCovers | member role vs requested scopes | intersection `[name]`
   - TestAppNameRefusesThePlatformName | app named like the product | refused `[name]`
   - TestValidRedirectNeedsHTTPSAndAPath | `http://x/cb`, `https://x` | refused, refused; `https://x/cb` accepted `[name]`
   - TestDeleteRefusesWhileMailboxesHoldGrants | delete with live mailboxes | refused `[name]`
   - TestSaveRefusesAClientTheProviderRejects | bad client id | refused, nothing stored `[name]`

8. UX notes. Settings, Mailboxes, "Use your own Google client" with the exact redirect URI to copy. Not read.

---

## orgrisk

1. Purpose. Fuses abuse signals for a workspace into one score and band so a workspace weak on several axes at once is caught while a single odd signal costs nothing.

2. Rules that matter. Read depth: package comment, band constants, test names.
   - Bands: watch at 25, restricted at 50, suspended at 85.
   - Evidence classes: circumstantial (how a workspace looks, for example an agency opening several workspaces) is capped at 40 and can never restrict; substantive (what it did) restricts alone from 25.
   - Signals expire (default TTL long enough for a month of bad behaviour to fuse) and expired ones are swept; a family of detectors that describe one fact from two angles counts its heaviest member once per class; legacy signals are classified by key; agency onboarding is not restricted.

3. Feature list sections: 17 (security), 9 (abuse controls for hosted use).

4. Already in demail-next: none (no hosted abuse model).

5. Decision: PORT the pure scoring function only, P2; useful for a hosted Demail where strangers sign up. Self-hosters have no need.

6. Target module and migrations. `src/lib/risk/score.ts`; table `org_risk_signals` (organization_id, key, class, weight, expires_at).

7. Go tests worth porting.
   - TestBandFor | scores 24, 25, 49, 50, 84, 85 | none, watch, watch, restricted, restricted, suspended `[derived from constants; name]`
   - TestCircumstantialEvidenceIsCappedAndNeverRestricts | circumstantial weights summing to 100 | score 40, band watch `[name]`
   - TestSubstantiveEvidenceRestrictsAlone | substantive evidence only, no circumstantial | reaches the restricted band without help from other evidence `[name; the weight needed is not read, confirm in the Go test]`
   - TestClusterFamilyIsCountedOnce | two signals of one family | heaviest counted once `[name]`
   - TestAgencyOnboardingIsNotRestricted | agency pattern | not restricted `[name]`

8. UX notes. Operator-only.

---

## viewprefs, portalhandoff, team, ratelimit, opsnotify (small, ADAPT P2)

**viewprefs**: 1) Per member, per workspace layout of dashboard lists (columns, order, sort) and the unibox rail. 2) Rules: validation normalises and rejects bad layouts; a layout is personal. 3) Section 8. 4) none. 5) ADAPT P2: one table `view_prefs (user_id, organization_id, key, layout jsonb)` with a zod schema per key. 7) TestValidateNormalizesAndRejects | duplicate column, unknown column, bad sort | normalised or rejected `[name]`; TestValidateUniboxRailLayout | hidden mail rows, reorder, favorites | accepted; unknown row id refused `[name]`. 8) Needed by the unibox rail.

**portalhandoff**: 1) Signs a person in to an agency portal domain from the main address with a one-time code bound to a verified portal host. 2) Single use; expires; refused from another host; refused for unverified portal hosts and for the portal sign-in host itself; issued only from the main address; ends the sign-in made for it. 3) Section 16. 4) Portal domains and branded sign-in exist (`portal_domains`); there is no handoff, so a person must sign in again on the portal host. 5) ADAPT P2. 6) Table `portal_handoffs (code_hash, user_id, host, expires_at, used_at)`; route that exchanges the code for a Supabase session cookie on the portal host. 7) TestHandoffCodeIsSingleUseAndBindsThePortal | code used twice, used on another host | second refused; other host refused `[name]`; TestHandoffCodeExpires | after TTL | refused `[name]`; TestHandoffIssuedOnlyFromTheMainAddress `[name]`. 8) None.

**team**: 1) Teams inside a workspace (create, update, delete, add and remove members), organization scoped. 2) Read depth: function list only; scope is the organization (`orgID` on every call). 3) Section 17 (roles and permissions, access limited to selected campaigns and mailboxes). 4) `organization_members` roles only. 5) ADAPT P2: teams table plus RLS helper `is_team_member`; do after access limits per campaign. 7) none exist; derived: TestTeamMemberMustBeWorkspaceMember | add a user from another workspace | refused `[derived]`. 8) Settings, Members, Teams tab.

**ratelimit**: 1) Per-user rate limits by category with counters in Redis and admin-set overrides. 2) Read depth: function list only. Check-then-record, a combined `CheckAndRecord`, per-user override by an admin. 3) Section 14 (REST API). 4) Form and site rate buckets exist (`form_rate_buckets`, `site_rate_buckets`) with HMAC keys. 5) ADAPT P2 when API keys exist: reuse the bucket-table pattern (hash of key and window) and a SQL function `take(bucket, limit, window)`. 7) none exist; derived: TestBucketResets | limit 5 per minute, 6 calls then wait | sixth refused, allowed after window `[derived]`. 8) Return `Retry-After`.

**opsnotify**: 1) Operator alerts to Discord, Slack, a signed generic webhook or email, fire and forget. 2) Read depth: package comment. Best effort by design, separate from customer webhooks. 3) Section 18 (admin). 4) `cron_heartbeats` and `/app/settings/health` show job state only. 5) ADAPT P2: one env var `OPS_WEBHOOK_URL` and a helper called on cron failures. 7) none exist. 8) None.

---

## organization

1. Purpose. Workspace lifecycle and member access: create (with timezone), limits, scoped roles, tester workspaces for support.

2. Rules that matter. Read depth: test names only.
   - Workspace creation stores the workspace timezone; workspace limits and the daily throttle apply only on the hosted cloud, never on a self-host; creation checks all account memberships and fails closed on policy lookup errors; scoped organization counts need a resolved scope; limit requests need an unrestricted target membership; an action in scope needs the role's permissions; restricted roles are covered by a security test.
   - Tester workspaces (seed sample data, attach a tester with a known role) are a support feature.

3. Feature list sections: 17 (roles, access limited to selected campaigns and mailboxes), 16.

4. Already in demail-next: `organizations`, `organization_members`, `invitations` (migration 000100), `src/lib/org.ts`, members settings page.

5. Decision: SKIP the cloud limits and tester workspaces; ADAPT only the "restricted member" rule (access limited to chosen campaigns and mailboxes) as P2 together with teams.

6. Migrations. `member_access (organization_id, user_id, campaign_ids uuid[], mailbox_ids uuid[])` plus RLS predicates; every select policy for campaigns, messages and threads must honour it.

7. Go tests worth porting.
   - TestActsInScopeNeedsTheRolesPermissions | restricted member acts on an in-scope campaign without the permission | refused `[name]`
   - TestCreateStoresTheWorkspaceTimezone | create with `Europe/Budapest` | stored `[name]`
   - TestWorkspaceCreationFailsClosedOnPolicyLookupErrors | policy read errors | creation refused `[name]`

8. UX notes. Members page: access picker with campaigns and mailboxes.

---

## segment, sequence, unsublink, websitetracking, tz, user (already covered, verify)

**segment** (survey). Saved contact audiences, membership computed at read time; a segment attached to a campaign enrolls members as leads, kept current by targeted syncs on every membership-changing write plus a periodic sweep. Tests: TestSyncOrgLinkedCampaignsCoalescesMidPassRequest | a second request during a pass | run once more after the pass, not in parallel `[name]`; TestSyncOrgLinkedCampaignsRunsAgainAfterIdle | request after idle | new pass `[name]`. demail-next has `segments`, `src/lib/segments/*`, and live campaign link (round 2). Decision: SKIP; confirm coalescing (one running sync per org, a request during a run queues exactly one more).

**sequence** (survey). Update validates copy before saving: refuses copy that would not render, accepts aliases and custom fields, derives HTML for plain-only copy, refuses an escaper placed before a pipe in HTML-only copy. Tests (all `[name]`): TestUpdateRefusesCopyThatWouldNotRender; TestUpdateAcceptsAliasesAndCustomFields; TestUpdateDerivesHTMLForPlainOnlyCopy; TestUpdateRefusesEscaperBeforePipeInHTMLOnly. demail-next: `src/lib/merge.ts` and the pre-launch review cover unrendered steps. Decision: SKIP; add the four cases as `merge.ts` tests.

**unsublink** (survey). Opaque unsubscribe token naming organization, campaign, contact and expiry under an HMAC (16 byte MAC), plus short tickets (16 bytes, 22 characters) that tell themselves apart from signed tokens; old read keys keep issued links valid within a cutoff; no base URL means no links, never a panic. demail-next: `src/lib/unsubscribe.ts`, `unsubscribe-apply.ts`. Decision: SKIP. Tests: TestTamperAndWrongKey | flip one byte; other key | refused `[name]`; TestReadKeysPreserveIssuedLinksWithinCutoff | key rotated, link from old key before cutoff | still valid `[name]`; TestTicketsDoNotRepeat | 10000 tickets | unique `[name]`; TestAnUnusableSignerMintsNothingAndNeverPanics `[name]`.

**websitetracking** (survey). Snippet settings and page view ingest; limits: URL 2048, title 512, referrer 2048, language 32, timezone 64, key 16 to 64 characters, 20 hosts, host 253, screen 20000 px. demail-next ships this (migration 003100, `src/app/api/w/v`) with its own limits (120 views per hour per IP, 4 KB body, path 300). Decision: SKIP; compare the field limits once. Tests: TestHostAllowedCoversSubdomainsAndIgnoresPorts | host `a.acme.com:8080` vs allowed `acme.com` | allowed `[name]`; TestNormalizeHostsReducesPastedURLs | `https://Acme.com/path` | `acme.com` `[name]`; TestValidKeyShape | 15 and 65 characters | refused `[name]`.

**tz** (survey). Validates an IANA zone (any valid zone accepted, curated list only for the picker) and `HH:MM` times. demail-next: Intl-based. Decision: SKIP. Test: TestValidAcceptsAnyIANAZone | `Europe/Budapest`, `Asia/Kolkata`, `Mars/Base` | true, true, false `[name]`.

**user** (survey). Profile name (checked by the shared display-name rules), onboarding answers, product tour flag, undo-send window with bounds 5 to 120 seconds. demail-next: `src/lib/input.ts` name checks; no undo send. Decision: ADAPT P2: add `profiles.undo_send_seconds` (5 to 120) when compose gets the delayed send. Test: TestUndoSendBounds | 4, 5, 120, 121 | refused, ok, ok, refused `[derived from `UndoSendSecondsMin/Max`]`.

---

## mcp

1. Purpose. Client direction: a workspace connects remote MCP servers, discovers tools, and exposes the enabled ones to the dashboard agent as approval-gated, namespaced tools. A server stays disabled until an admin reviews its tools.

2. Rules that matter. Read depth: package comment and test names. Bearer credentials sealed with the org key; URLs checked for SSRF; a tool that takes a query can be designated the "search" tool, and results are normalised across common shapes (duplicate links keep every title, structured results join their text snippets).

3. Feature list sections: none directly (feature list names the MCP server for outside agents, which is the other direction).

4. Already in demail-next: none.

5. Decision: SKIP until the dashboard assistant exists.

7. Tests worth keeping if built: TestOnlyAToolThatTakesAQueryCanBeTheSearch | tool without a query parameter | refused as search tool `[name]`; TestSearchCallKeepsTheCountInRange | limit 0, 1000 | clamped `[name]`.

---

## Auth and realtime packages: oidcauth, socialauth, token, twofa, passkey, socket (SKIP, Supabase Auth and Realtime)

Reason for SKIP: demail-next signs people in with Supabase Auth and uses Supabase Realtime, so these packages have no counterpart to write. They are listed so the invariants are checked, not ported.

- **token** (read: test names, package list). Invariants to confirm against Supabase sessions: a token carries a purpose and is accepted only by its consumer; no purpose means none; unsigned and non-expiring tokens are refused; the portal session carries its own purposes, and the portal binding is decided by sign-in origin; a websocket ticket names its session; sessions have an absolute expiry; an expired session neither authenticates nor refreshes; a session survives a cache outage; an admin device proof can never create freshness or MFA. Tests are named in the Go package (`TestTokenWithoutPurposeIsRefused`, `TestExpiredSessionNeitherAuthenticatesNorRefreshes`, `TestSessionExpiryIsAbsolute`); port as a checklist for the portal domain sign-in only.
- **twofa** (read: constants). TOTP RFC 6238, 6 digits, 30 second period, skew of one step each side, max 5 tries per pending session, 20 attempts per IP per window, 10 per account per window, 10 recovery codes (hashed), single-use step enforced. Check Supabase MFA covers replay refusal and recovery codes; if recovery codes are missing, that is a gap to document.
- **passkey** (read: package comment). WebAuthn, discoverable (usernameless) login, name max 60 characters. Depends on what Supabase Auth offers; not verified here.
- **oidcauth** (read: package comment). Generic OIDC login for self-hosts without outbound mail. Check whether Supabase Auth custom providers cover it.
- **socialauth** (read: test names). Google and Apple browser flow with PKCE and nonce, Apple redirect must be HTTPS, email requested by form post, an identity the provider does not vouch for is refused. Covered by Supabase.
- **socket** (read: function list). Issues websocket tickets. Replace by Supabase Realtime with RLS.

---

## SKIP group (hosted-only, billing, fleet, operator)

| Package | What it is (read depth) | Why SKIP | Rules worth keeping |
|---|---|---|---|
| poollink | Cloud side of the self-hosted warmup pool link (survey: 40 test names) | Hosted-only; the public pool is a later opt-in "Demail Network" | When that network is built, keep: enrollment adopts a mailbox only with its exact credentials; a revoke racing an enrollment stops it; return URL must stay on the registered instance; managed mailbox removal stops both directions before unlinking; instance disconnect stops cloud participation; cleartext remote refused (`TestCloudReachableRefusesRemoteCleartext`) |
| partner | Reseller API: partners, keys, workspaces, people, events (survey) | Hosted reseller product; agencies cover the self-host case | Keys are stored hashed and carry their mode; partner keys cannot mint keys; return URLs stay in app or on an allowed host |
| partners | Attribution of signups to a referral partner program via a third-party service (survey) | Hosted marketing | Off without a key; forged click ids neither stored nor sent |
| planoffer | Operator's private plan offers (survey) | Billing | none |
| referral | Settles old referral rewards through the payment provider (survey; monthly reward cap 50) | Billing | none |
| stripe | Payment provider integration (survey: 16 test names) | Billing is optional in Demail and off by default | Webhook handlers keyed by event id so a retry never double grants; a declined balance charge does not page the operator |
| subscription, trial | Plans and one trial per owner (survey) | Billing | none |
| monitoring | Operator health snapshot with permissions filtering (survey; at most 4 sources at once) | Operator panel; `src/lib/health` and the cron heartbeats page cover it | Unknown measurements stay null, never zero |
| nodelogs, nodescope | Worker node logs and scope binding (survey) | Worker fleet | none |
| nativeactions | Adapter glue between the automation builder and services (survey) | No automation builder yet | none |
| releases, updates | Resolve and apply fleet versions from GitHub releases (survey) | Vercel deploys replace it | none |
| settings | Registers storage backends for the admin UI (survey) | No pluggable backends | none |
| sysstatus | Parallel liveness probes with a timeout (survey) | `src/lib/health` | A probe below HTTP 500 counts as alive |

---

## worker (SKIP as a runtime, rules extracted)

1. Purpose. The execution plane: a fleet node holds mailboxes, syncs them over IMAP, Gmail and Graph, sends mail, runs warmup actions, applies read and folder changes, reports health and rotates mailbox assignments.

2. Rules that matter. Read depth: file list and sizes, `wmail/governor.go`, `wmail/push.go`, `wmail/sync_state.go`, `wmail/bounce.go` and `wmail/send.go` comments, `rotation.go` constants. 12065 lines, 13371 test lines, not read in full.
   - Sync governor (fair use per mailbox, shared across workers): three lanes. Priority lane for replies in a conversation this mailbox started (own daily budget, skips the org budget). Live lane for new mail. Backfill lane for the initial import. A denied message is left on the server with the cursor held and picked up when the window rolls (defer, never drop). Defaults: initial import 90 days (max 730) and 5000 messages (max 100000); live 2000 messages per mailbox per UTC day (max 100000); 25000 per organization per UTC day (max 2000000); backfill pace 240 per minute per mailbox. A flood (more than 5000 new live messages seen in an hour) or chronic overage (budget exhausted on 3 of the last 7 UTC days) deactivates a mailbox; nothing else does. If the counter store errors it fails open. The sync state is relayed at the end of each tick, and an unchanged state only refreshes `last_synced_at` every 10 minutes.
   - Bounce handling: an API-sent message (Gmail, Graph) succeeds synchronously, so the only bounce signal is the failure notice arriving in the mailbox; the notice is parsed for a permanent failure with a resolvable original id; transient 4.x.x notices never suppress; resolution and suppression happen elsewhere. This is what `src/lib/sync/classify.ts` and the bounce path already do; compare the DSN parser (`internal/pkg/dsn`, not in this group).
   - Threading: a reply threads on two independent handles: the provider conversation id (what shows in the sender's mailbox) and the RFC Message-ID for In-Reply-To and References (what the recipient's client threads on). A dashboard reply starts with only the first, a warmup reply only the second; requiring both threads neither.
   - Push: Gmail watch renews 6 days before expiry, Graph 48 hours, retry 30 minutes (6 hours after a refusal), IMAP watch backoff cap 30 minutes.
   - Rotation: a mailbox stays on a node at least 72 hours (6 hours when elevated), a node is "hot" at 85 percent utilisation, and a move needs a score gain of at least 0.5.
   - A send for a mailbox the node has not loaded is redelivered up to 5 times, then fails with a message that says so.

3. Feature list sections: 1, 8, 9, 18.

4. Already in demail-next: Gmail and Graph sync and send (`src/lib/sync`, `src/lib/mail`, `src/lib/send`), bounce parsing from the mailbox, threading in `src/lib/mail/mime.ts`.

5. Decision: SKIP the fleet, IMAP, rotation and assignment (needs long-lived processes). ADAPT the governor ideas for Gmail and Graph polling: a daily cap per mailbox and per workspace with a "defer, never drop" rule, and flood protection, because they protect the free Supabase tier as much as the mailbox. Optional later: an external poller for SMTP/IMAP (a small Node or Go service the user runs) that talks to the same cron routes.

6. Target module and migrations. `src/lib/sync/governor.ts` plus columns on `mailbox_sync_state`: `live_today int`, `live_day date`, `throttled_until timestamptz`, `throttle_days int[]` or a `mailbox_sync_days` table; org-level counter table `org_sync_days`.

7. Go tests worth porting. Test names for the governor were not read (the test files were not opened); cases below are `[derived]` from `governor.go` and `models` constants.
   - TestGovernorDefersNotDrops | live budget 2000 reached | message left on server, cursor held, mailbox throttled until the UTC day rolls `[derived]`
   - TestGovernorPriorityLaneSkipsOrgBudget | org budget exhausted, reply to own thread | admitted `[derived]`
   - TestGovernorFloodDeactivates | 5001 new live messages in an hour | mailbox deactivated `[derived]`
   - TestGovernorChronicOverage | budget exhausted on 3 of last 7 days | deactivated; 2 of 7 not `[derived]`
   - TestGovernorFailsOpen | counter store down | admitted `[derived]`
   - TestReplyThreadsOnEitherHandle | thread id only; message id only | both thread `[derived: send.go comment]`
   - TestTransientBounceNeverSuppresses | 4.2.2 mailbox full | no suppression `[derived: bounce.go comment]`

8. UX notes. Show a "sync is slowed" banner with the date it lifts when a mailbox is throttled.

---

## Priority-ordered build list for this group

**P0** (changes what users see in the first week and has no dependency)
1. replyclassify offline layers in TypeScript, with Hungarian, out-of-office return date and hold, opt-out lexicon, quoted-history stripping (`src/lib/reply/*`). Closes feature list section 8 gaps and feeds stop-on-reply honesty.
2. unibox triage: snooze, thread labels, one-row-per-thread search, overview counts RPC, scope rail, selection bar, keyboard map, read and archive relay to Gmail and Graph.
3. Sync governor limits for Gmail and Graph polling (daily caps, defer not drop, flood stop).
4. Placement freeze and confirmed-reply gate in the ramp (small change to `src/lib/send/ramp.ts` and `warmup/plan.ts`).

**P1**
5. Outbound webhooks (sign, retry, auto-disable, SSRF check) plus notifications (in-app feed, email, preferences) because DNSBL, health bands, forms and placement need somewhere to raise alerts.
6. Reply templates and own-domain redirect rule (both small).
7. Salesforce, then Pipedrive, on a shared CRM provider interface with an outbox.
8. Mailbox import wizard (paste and file, preview, causes, retry) producing connect links, then vendor connections (key, list, import, reconnect).
9. Tool importers: Instantly and Smartlead first, using the neutral type layer.
10. Placement tests with own seeds and the campaign monitor.
11. Custom tracking domain with verification and reach probe.
12. Social: provider interface, consent table, handle normalisation and step validation (pure code first), LinkedIn adapter, inbox panel. Off by default with the terms warning.

**P2**
13. Provider push for Gmail and Graph. 14. Domain and mailbox purchase adapters (Porkbun, Cloudflare first) with approval. 15. Slack app. 16. Workspace export and import with a CI check for table registry. 17. AI research agent and skills. 18. Per-workspace OAuth clients, OAuth server. 19. Teams and restricted member access, view preferences, portal handoff, undo send, avatar, rate limits, operator alerts, org risk scoring. 20. Fleet placement batches. 21. Optional external SMTP/IMAP poller.

## Risks

- LinkedIn and other social automation breaks the networks' terms of service. Keep it off by default with a visible warning and conservative limits; the numbers in the social section come from the Go stack's simulator, not from the real provider, and must be confirmed against the chosen adapter.
- Salesforce and Pipedrive have per-day API budgets. The sync must stop at its own share (Salesforce: one fifth of the org allocation, floor 1000) and never create records on opens.
- Anything that spends money (domain purchase, paid seeds, enrichment) needs an approval record, as the feature list says. The store port must not be reachable without the admin toggle.
- Vercel limits: a 45 second budget per cron call, no long-lived connections, request body size. Every job above must be resumable and process a bounded slice per tick. Import, migration and export are the three that could run long.
- RLS: every new table needs the organization predicate, and writes that come from providers go through the service role only. Two tables (vendor keys, social sessions) hold secrets and must use `secretbox.ts` domains, never plain columns.
- Test inputs marked `[name]` were not read as assertions. Before porting a case, open the Go test and copy the real inputs; for `[derived]` cases there is no Go test and the expected values come from code reading only.
- Not read in depth: `store` (8830 lines), `slackapp` (4804), `orgtransfer` (4878), `worker` (12065), `oauth`, `partner`, `stripe`, `poollink`, `research`, `sendingdomain` implementation (tests only), `mcp`. Their sections are survey level and say so. No section invents behaviour beyond the files named under "Read depth".
- Migration numbers above (`004400` onward) are placeholders. Take the next free number on `main` at build time and run the migration check (see the repo notes on numbering).
- Timezone and holiday rules, display-name checks and untrusted-text cleaning (`src/lib/input.ts`) apply to every new field that other people see: names of social accounts, vendor labels, webhook endpoint names, template names, notification titles.
