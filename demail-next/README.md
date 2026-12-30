# Demail (Next.js + Supabase)

Demail is an open-source cold outreach tool that runs on free tiers: Next.js on Vercel, Postgres and Auth on Supabase, and customer mailboxes for campaign delivery. This directory is a standalone rewrite of Demail for that stack. It shares nothing with the Go services in the repository root.

Run `npm run test:coverage` for the [coverage checks](docs/port-map/RELEASE_QUALITY.md#coverage). Open `.verification/coverage/index.html` to inspect missed lines and branches.

## What it includes

- Supabase Auth (email and password), workspaces, roles (owner, admin, member) and invitations.
- Contacts with labels and CSV import with column mapping.
- Sender identities (mailboxes) with a daily cap and a minimum gap between sends.
- Campaigns with email and wait steps, merge fields with fallbacks, a preview against a sample contact, a send window by timezone and weekday, enrollment by label or all contacts, launch and pause.
- Scheduled campaigns use customer mailboxes. Resend is excluded from campaign sends and saved-step tests, including through Resend SMTP.
- A suppression list, an unsubscribe page, RFC 8058 one-click unsubscribe and `List-Unsubscribe` headers on every mail.

- Google and Microsoft mailboxes through OAuth, with tokens sealed by the app before they reach the database.
- Reply sync by polling, stop on reply, and bounce suppression.
- A unibox: a threaded inbox of replies to your campaign mail across connected mailboxes, with live updates through Supabase Realtime, reply, compose, archive and read state.
- Open and click tracking per campaign, with bot and privacy-proxy filtering, a stats card on the campaign page and an activity timeline on each contact.
- Deliverability: health bands, bounce and complaint events, SPF, DKIM and DMARC checks.
- Warmup between your own Google and Microsoft mailboxes: a daily ramp, workday scheduling, human-delay replies, placement checks and an optional filter tag.

- A/B/Z variants for email steps, split evenly per enrollment, with results per variant.
- Condition steps in campaigns: branch on opened, clicked, replied or visited site, end a path, with each decision kept per contact.
- Campaign analytics by step, by variant and by mailbox: sent, opened, clicked, replied and bounced.
- A pre-launch review of senders, blank merge fields and unsubscribed or suppressed enrollments.
- Test sends of a saved step or variant to your own address.
- Bring-your-own-key AI settings per workspace (off by default): an OpenAI-compatible provider, a sealed workspace key or an optional instance key, and a daily call limit.
- AI step drafts from a short brief and AI reply drafts in the unibox, sent only when a member clicks send.
- Opt-in AI reply classification: an intent and a one-line summary on each new reply, shown and filterable in the unibox.
- HubSpot sync with a private app token: contacts are pulled in (blanks filled, opt-outs honored) and each new reply is added as a note on the HubSpot contact.
- Hosted forms: a form builder, a public page and an iframe embed that add contacts to your workspace, with spam protection and rate limits.
- Hosted form extras: multi-page forms, focus mode with one question per screen, light, dark and soft themes, and an optional redirect after submit.
- Hosted form file uploads (private storage, signed 60 second links for members), optional submission notification emails to chosen members, and optional double opt-in with a single-use confirm link. Mail features are off by default.
- Website tracking: a snippet with ask-first and record-on-load consent modes that records page visits without storing IP addresses, links visitors to contacts through tracked email clicks and shows visits on the contact.
- Agencies with client workspaces: agency staff open every client workspace with their agency role, from the workspace switcher or an agency overview.
- White-label for agencies: a brand name, logo, accent color, support and legal links and a Powered by toggle in the dashboard of the agency and its clients and on their hosted forms.
- Attaching an existing workspace to an agency through an invitation link that the workspace owner accepts.
- Shared limits for agencies: a monthly send pool and AI pool with per-client caps, and an opt-in shared agency AI key.
- A branded unsubscribe page for contacts of agency and client workspaces.
- Client connect links: a client connects their own Google or Microsoft mailbox into a workspace without an account.
- A custom portal domain for agencies: one hostname proven by a DNS TXT record, with branded sign-in and sign-up pages, where the dashboard works too.
Not included yet: attachments, enrichment, CRMs other than HubSpot, auto-send of AI replies. This release builds roadmap Phase 5 part 5 (condition steps in campaigns including visited site, hosted form extras) on top of parts 1 to 4 (AI with your own key, AI drafts with approval, reply classification, HubSpot sync, hosted forms, agencies with client workspaces, white-label, attach with consent, shared send and AI limits, branded unsubscribe page, client connect links, website tracking with consent modes and visitor matching, a custom portal domain with a branded sign-in page); Phase 5 part 6 is next. See [docs/ROADMAP.md](docs/ROADMAP.md).

## Free-tier stack and limits

| Service | Role | Free tier limit to know |
|---|---|---|
| Supabase | Postgres, Auth, scheduler (`pg_cron`, `pg_net`, Vault) | 500 MB database, projects pause after a week without activity |
| Vercel (Hobby) | Hosts the Next.js app and API routes | Cron runs once a day at most, function time limit applies |
| Resend | Permitted transactional mail only | 100 mails a day, 3000 a month, one verified domain |

`INSTANCE_DAILY_SEND_CAP` defaults to 100 so a new instance stays inside the Resend free tier.

## Setup

1. **Get the code.** Fork or clone the repository. The app lives in `demail-next/`.
2. **Create a Supabase project** at supabase.com. Note the project URL, the anon key and the service role key (Project settings, API).
3. **Apply the schema.** Either install the Supabase CLI, run `supabase link --project-ref <ref>` and `supabase db push` from `demail-next/`, or paste each file in `supabase/migrations/` into the SQL editor in filename order.
4. **Configure Auth.** In Authentication, URL configuration, set the site URL to your Vercel URL and add `<your URL>/auth/callback` to the redirect allow list. Keep email confirmation on for a public instance. Switch it off only for a private trial.
5. **Set up Resend.** Create an account, add and verify your sending domain (DNS records SPF and DKIM), then create an API key. Resend identities must belong to that verified domain. Connect a separate sender for campaigns.
6. **Deploy to Vercel.** Import the repository, set the root directory to `demail-next`, and add the environment variables from the table below. Generate the two secrets with `openssl rand -hex 32`. Optionally add `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` from a free Cloudflare Turnstile widget to add a captcha to hosted forms. Deploy.
7. **Start the scheduler.** Open `supabase/setup/schedule.sql`, replace the app URL and the cron secret placeholders (the secret must equal `CRON_SECRET` on Vercel), and run it once in the Supabase SQL editor. It stores both in Vault and schedules two jobs every minute: `POST /api/cron/send` and `POST /api/cron/sync`. It also schedules `demail-warmup` (`POST /api/cron/warmup`, every minute), `demail-ai` (`POST /api/cron/ai`, every minute: reply classification, idle unless a workspace turns it on), `demail-crm` (`POST /api/cron/crm`, every 5 minutes: HubSpot sync, idle unless a workspace connects HubSpot), `demail-health` (SQL, every 5 minutes: health bands and warmup planning), `demail-domains` (`POST /api/cron/domains`, hourly) `demail-dnsbl` (`POST /api/cron/dnsbl`, every 30 minutes) and `demail-purge` (SQL, daily).
8. **Create your account.** Open the app, sign up, confirm your email, and create your first workspace. Add a mailbox, import contacts, build a campaign, select the sender, enroll contacts and launch.

If you skip step 7, `vercel.json` still calls the same route once a day. That is enough to try the app, not to send on a schedule.

## Upgrading

Apply `20261228101014_campaign_review_guards.sql` after 009900 before deploying the sender editor. It adds a checked save for reviewed assignments and blocks activation during a global dispatch hold. See [the pilot release checks](docs/port-map/FIRST_SALE_RELEASE_RUN.md#verify-sender-editing-before-release).
1. **Apply new migrations first.** Run `supabase db push` from `demail-next/`, or paste each new file in `supabase/migrations/` into the SQL editor in filename order. Never edit a migration that is already applied; changes always come as a new file.
2. **Then deploy the new app code** to Vercel.
3. **Re-run `supabase/setup/schedule.sql`** when the release notes add a scheduled job.
The previous app release keeps working on the new schema, so applying migrations first is safe. Deploying the app first is not: until the migrations run, the new code calls database functions and tables that do not exist yet. For the agency release that means every workspace's campaign enrollments are held for an hour at a time with an error in the logs, and client workspaces without their own AI key get an AI provider error. Both clear on their own once the migrations are applied.

For Phase 5 part 4, apply `20260101003100_website_tracking.sql` and then `20260101003200_portal_domains.sql`, then deploy. `schedule.sql` needs no re-run: the existing `demail-purge` job calls the redefined `purge_old_events()`, and the existing hourly `demail-domains` job rechecks portal domains. If the app is deployed before the migrations, nothing is lost but the new features stay off: the website collect endpoint answers 204 and stores nothing, email clicks are not linked to visitors, portal hostnames show the default sign-in page, and the Website page and the Custom domain card on the Branding page show a load error until the migrations run. After a rollback to the previous release, the snippet's requests get a 404 and store nothing, clicks stop linking visitors, portal hostnames show the default sign-in page, and collected visits and domains stay.
For Phase 5 part 5, apply `20260101003300_campaign_branches.sql` and then `20260101003400_form_display.sql`, then deploy. `schedule.sql` needs no re-run. If the app is deployed before the migrations, nothing is lost but the new features stay off: sending continues through the old claim function, condition steps cannot be added, saving form settings fails with "Could not save the form.", and forms render as one light page. After a rollback to the previous release, campaigns with conditions wait without sending until the upgrade returns, linear campaigns send as before, forms show one light page with the success message, and the old form editor drops page breaks when it saves fields; condition results and form settings stay.

For Phase 5 part 6 round 1, apply `20260101003500_cron_heartbeats.sql`, `20260101003600_email_verification.sql` and `20260101003700_segments.sql` in that order, then deploy, then re-run `supabase/setup/schedule.sql` to add `demail-verify` and `demail-segments`. Before the re-run, verification still works on import and on demand, live segment links stay idle and the setup health page lists the scheduler jobs as never ran.

For Phase 5 part 6 forms (file fields, submission notifications, double opt-in), apply `20260101003800_form_mail.sql`, `20260101003810_form_files.sql` and `20260101003820_form_submit_extras.sql` in that order, then deploy, then re-run `supabase/setup/schedule.sql` to add `demail-forms`. No new environment variable is needed, and the migration creates the private `form-files` Storage bucket. Until the migrations run, forms without file fields keep working through the old submit function, saving mail settings and forms with file fields fail, and the setup health page lists `forms` as never ran. Without the re-run, mail and file clean-up wait (no mail is lost: jobs stay queued for 3 days). After a rollback to the previous release, `submit_form` keeps honoring double opt-in and queuing notifications, but nothing sends them until you upgrade again (jobs older than 3 days are dropped), and a form with a file field shows as closed. Stored files, submissions and settings stay.

For the campaigns line, apply `20260101003900_campaign_rules.sql` and then `20260101003910_variant_winner_promotion.sql`, then deploy, then re-run `supabase/setup/schedule.sql` to add `demail-campaigns` (every 5 minutes, SQL). Before the re-run, rules and promotions are saved but never act. If the app is deployed before the migrations, the campaign page shows no rules and no promotion panel and sending is unchanged. After a rollback to the previous release, the rules and promotion settings stay in the database, the scheduler keeps moving contacts by rules and promoting winners, but the previous release sends every variant evenly again until the upgrade returns. The claim functions are unchanged.

For the blocklist line, apply `20260101004100_dnsbl.sql`, then deploy, then re-run `supabase/setup/schedule.sql` to add `demail-dnsbl`. No environment variable is required. Optional `DNSBL_ZONES` replaces the default lists. If the app is deployed before the migration, the sender and the page read tables that do not exist yet: the sender keeps sending as before and the Blocklists section is empty. Without the re-run no checks happen and nothing pauses. After a rollback to the previous release, nothing pauses because the sender no longer reads the pauses, and stored results and pauses stay.

For the API line (keys, REST, webhooks), apply `20260101004400_api_keys_webhooks.sql`, then deploy, then re-run `supabase/setup/schedule.sql` to add `demail-webhooks`. No required environment variable; optional `API_RATE_LIMIT_PER_MINUTE` (default 120 per key). Creating a webhook secret needs `MAILBOX_ENCRYPTION_KEY`, as for AI keys. If the app is deployed before the migration, the two settings pages and `/api/v1` answer with errors and nothing else changes. Without the schedule re-run, queued webhooks are not delivered. After a rollback to the previous release, keys stop working and events keep queueing until the cron route returns; stored keys and endpoints stay.

For the sending line (cold ramp, holiday skipping, sender matching), apply `20260101004200_sending_ramp_holidays_esp.sql`, then deploy. No new environment variable and no `schedule.sql` change. The migration is additive and the claim functions are unchanged. If the app is deployed before the migration, the Mailboxes page and campaign settings fail to load the new columns until it runs. After a rollback to the previous release, the previous release ignores the new settings: mailboxes send at their daily limit, and holidays and host matching are not applied. The settings stay stored.

For the enrichment line, apply `20260101004300_enrichment.sql`, then deploy. `schedule.sql` needs no re-run. Until the migration runs, Settings, Enrichment and the enrichment bulk actions fail with an error and everything else is unchanged.

For the security line (viewer role, audit log, two-factor), apply `20260101004500_viewer_role.sql`, then `20260101004510_security_audit.sql` (separate files, because a new enum value cannot be used in the transaction that adds it), then deploy, then re-run `supabase/setup/schedule.sql` so the daily purge also removes old audit events. No environment variable is required. If the app is deployed before the migrations, the layout fails to read `workspace_security` and the audit and security pages are empty or error; nothing else changes. After a rollback to the previous release, viewers stay read-only (the database enforces it) but the previous release cannot display the `viewer` role, and the audit rows and settings stay stored.

For meetings, apply `20260101007800_meetings.sql`, then deploy. No environment variable. If the app is deployed first, the Meetings tab explains that a database update is needed. A rollback leaves the table in place and unused.

Profile, workspace and password reset need no migration and no environment variable. The reset link returns through `/auth/callback`, which must already be in the Supabase redirect allow list for sign-up confirmation.

For in-app notifications, apply `20260101007700_notifications.sql`, then deploy. No environment variable and no `schedule.sql` change. It adds `notifications` and `notification_settings` with per-user RLS, plus triggers on `thread_messages`, `mailboxes`, `campaigns`, `deals` and `form_submissions` that never fail the write that raised them. If the app is deployed first, the bell shows no count and the Notifications page explains that a database update is needed. A rollback to the previous release leaves the tables and triggers in place; notifications keep collecting and are shown again on the next upgrade.

For the deals pipeline, apply `20260101007600_crm_pipeline.sql`, then deploy. No environment variable and no `schedule.sql` change. It adds `pipelines`, `pipeline_stages`, `deals` and `deal_tasks` with workspace RLS, the `ensure_default_pipeline` function, and moves the templates write policies onto `can_write_org` so they honour the workspace two-factor rule. If the app is deployed first, the Deals page explains that a database update is needed and the deal links on contacts and Unibox replies lead there; nothing else changes. A rollback to the previous release leaves the tables in place and unused.

For the templates library, apply `20260101007500_email_templates.sql`, then deploy. No environment variable and no `schedule.sql` change. If the app is deployed before the migration, the Templates page explains that a database update is needed and the template pickers in the campaign editor and guided wizard stay hidden; nothing else changes. After a rollback to the previous release, saved templates stay in the table and campaigns keep the text they copied.

For placement-based warmup pacing, apply `20260101004900_warmup_placement_ramp.sql`, then deploy. The migration adds a partial index and reads existing placement checks from the last 60 days for the current warmup run. `schedule.sql` needs no re-run. During rollout or a rollback to the previous app release, the updated database planner still limits new start jobs. The previous app uses its earlier displayed target and total-send limit. Existing placement rows and queued jobs keep their format.

## Environment variables

Also listed with comments in `.env.example`.

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Supabase anon key, safe in the browser because RLS guards every table |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | Service role key, server only, used by the sender and the unsubscribe route |
| `RESEND_API_KEY` | yes | Resend API key |
| `CRON_SECRET` | yes | Bearer secret for `/api/cron/send`, at least 16 characters |
| `UNSUBSCRIBE_SECRET` | yes | Shared HMAC secret, at least 32 characters. Also the default unsubscribe signing key |
| `UNSUBSCRIBE_SIGNING_SECRET` | no | Dedicated current key for unsubscribe links, at least 32 characters. Defaults to `UNSUBSCRIBE_SECRET` |
| `UNSUBSCRIBE_SIGNING_SECRET_PREVIOUS` | no | Verify-only unsubscribe key, at least 32 characters. Requires a valid `UNSUBSCRIBE_SIGNING_READ_UNTIL` |
| `UNSUBSCRIBE_SIGNING_READ_UNTIL` | no | Exclusive cutoff for the verify-only key, in ISO 8601 format with an explicit timezone |
| `UNSUBSCRIBE_TOKEN_FORMAT` | no | Issuance mode, `legacy` by default. Enable `v2` or `ticket` only after all serving and rollback deployments can read the selected format. An invalid value stops the sender before it claims work |
| `NEXT_PUBLIC_APP_URL` | yes | Public HTTP(S) base URL used in links inside mail. Use HTTPS for a hosted instance. Campaign sending requires an explicit production URL and refuses bases with credentials, query strings, or fragments |
| `SEND_BATCH_SIZE` | no | Enrollments processed per tick, default 20 |
| `INSTANCE_DAILY_SEND_CAP` | no | Mails per UTC day for the whole instance, default 100 (Resend senders only) |
| `MAILBOX_ENCRYPTION_KEY` | no | 32 bytes, base64 (`openssl rand -base64 32`). Seals Google and Microsoft tokens before they reach the database. Required to connect those mailboxes. Losing it means reconnecting them |
| `MAILBOX_ENCRYPTION_KEY_PREVIOUS` | no | The old key while rotating. Tokens sealed with it still open, and are re-sealed with the current key at the next refresh |
| `GOOGLE_CLIENT_ID` | no | Google OAuth client id. With the secret and the encryption key it enables Connect Google |
| `GEOAPIFY_API_KEY` | no | Server-side Geoapify key. Enables and defaults Lead Finder to Geoapify for location and radius searches using the category dropdown. Choose Other category to enter an OpenStreetMap tag or a Google Places query. |
| `GOOGLE_CLIENT_SECRET` | no | Google OAuth client secret |
| `MICROSOFT_CLIENT_ID` | no | Microsoft Entra application (client) id. With the secret and the encryption key it enables Connect Microsoft |
| `MICROSOFT_CLIENT_SECRET` | no | Microsoft Entra client secret value |
| `MICROSOFT_TENANT` | no | Entra tenant id, or `common` (default), `organizations` or `consumers` |
| `RESEND_WEBHOOK_SECRET` | no | Resend webhook signing secret (`whsec_...`). Without it `/api/webhooks/resend` answers 503 |
| `WARMUP_BATCH_SIZE` | no | Warmup jobs run per tick, default 10, max 50 |
| `WARMUP_GENERATED_CONTENT` | no | Set to `true` after applying the content bank migration and deploying a worker that reads it |
| `SYNC_BATCH_SIZE` | no | Mailboxes read per sync tick, default 5, max 50 |
| `SYNC_MESSAGES_PER_MAILBOX` | no | Messages read per mailbox per tick, default 50, max 200 |
| `IMAP_TICK_FETCH` | no | `true` (default) lets the sync cron read replies from SMTP/IMAP mailboxes. `false` leaves that to the poller |
| `POLLER_TOKEN` | no | Shared secret (32+ characters) that enables the optional poller routes. Unset: the poller routes answer 401 |
| `AI_API_KEY` | no | Instance AI key, used by every workspace that has AI on and no key of its own. Leave it unset on a shared or public instance |
| `AI_BASE_URL` | no | OpenAI-compatible base URL for the instance key, default `https://api.openai.com/v1`. Trusted and not checked, so a local Ollama (`http://localhost:11434/v1`) works |
| `AI_MODEL` | no | Default model, `gpt-4o-mini` when unset. A workspace with its own key can pick another |
| `AI_INSTANCE_DAILY_CALL_CAP` | no | AI calls per UTC day made with the instance key, across all workspaces, default 100 |
| `TURNSTILE_SITE_KEY` | no | Cloudflare Turnstile site key for hosted forms. Public, shown in the form page. Turnstile is on only when both keys are set |
| `TURNSTILE_SECRET_KEY` | no | Cloudflare Turnstile secret key, server only |
| `TRUSTED_PROXY_HOPS` | no | Source address for hosted forms, website tracking and staged clicks. Unset uses `X-Real-IP`, which Vercel sets. `0` trusts no header. `1` to `10` takes the Nth `X-Forwarded-For` entry from the right, for that many proxies that append to it |
| `TRACKING_CLICK_BURST` | no | Set to `true` after applying the click queue migration and scheduling its finalizer. Unset records clicks immediately |
| `DNSBL_ZONES` | no | Comma separated DNS blocklist zones that replace the defaults (Spamhaus DBL, SURBL, URIBL). At most 8, domain-name lists only. See Deliverability |

No secret is committed. Real values live only in Vercel and in your local `.env.local`.

## Local development

```
cd demail-next
pnpm install
cp .env.example .env.local   # fill in the values
pnpm dev
```

Use a hosted Supabase project for development, or run `supabase start` if you have Docker. Run `pnpm typecheck` and `pnpm lint` before pushing. To trigger a send tick locally:

```
curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/send
```

## Connecting Google and Microsoft mailboxes
For campaigns choose a permitted SMTP or OAuth provider. Set `MAILBOX_ENCRYPTION_KEY` first, then one or both providers. The redirect URI is `<NEXT_PUBLIC_APP_URL>/app/mailboxes/connect/<google|microsoft>/callback`. SMTP and IMAP mailboxes need only `MAILBOX_ENCRYPTION_KEY` and are described in the next section.
Reconnecting an address that is already in the workspace replaces its credentials and clears its error. A disconnected mailbox becomes active again, while a paused one stays paused until a member presses Resume.
New OAuth mailboxes use the provider's display name when it passes the name check. Otherwise Demail tries a display name derived from the part of the email address before `@`.

**Google**
1. In Google Cloud, create a project and enable the Gmail API.
2. Configure the OAuth consent screen. Add the scopes `gmail.send` and `gmail.readonly` and your own address as a test user.
3. Create an OAuth client of type Web application and add the redirect URI `<NEXT_PUBLIC_APP_URL>/app/mailboxes/connect/google/callback`.
4. Copy the client id and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. Publish the app to Production. In Testing mode refresh tokens expire after 7 days, so mailboxes would disconnect weekly.
6. Both Gmail scopes are restricted. An unverified app is capped at 100 users and shows a warning screen. A Google Workspace admin can mark the app as trusted to avoid that for their domain.

**Microsoft**
1. In Microsoft Entra, register an application. For supported account types choose the option that matches your mailboxes, and set `MICROSOFT_TENANT` to match (`common` for work and personal accounts).
2. Add a Web redirect URI `<NEXT_PUBLIC_APP_URL>/app/mailboxes/connect/microsoft/callback`.
3. Under Certificates and secrets, create a client secret and copy its value (not the id) into `MICROSOFT_CLIENT_SECRET`. Copy the application id into `MICROSOFT_CLIENT_ID`.
4. API permissions: delegated `offline_access`, `User.Read`, `Mail.ReadWrite` and `Mail.Send`.


### SMTP and IMAP mailboxes

Sender names for Resend identities and SMTP connections are optional, as are mailbox connect-link labels. Use plain text without links, addresses, markup or invisible control characters.

Connect any provider at Mailboxes, Connect SMTP and IMAP. The form starts with custom server settings. The Resend preset is for transactional email only and uses a Resend API key with sending permission. Replies to Resend senders remain in Resend. Other presets include Gmail, Zoho, Yahoo, Fastmail and iCloud. For the Gmail preset, use your full email address and a Google app password. Choose SSL/TLS or STARTTLS (plain text is not offered, certificates are always verified). Usernames and passwords are sealed with `MAILBOX_ENCRYPTION_KEY` like OAuth tokens; hosts and ports are stored readable in `mailbox_servers`. Saving signs in to both servers first and stores nothing if either refuses. Server addresses that are private, loopback, link-local or local names are refused, and the address is resolved again and pinned at every connection.

- **Sending.** The send tick uses nodemailer with the same MIME, threading and unsubscribe headers as Gmail and Microsoft, and the same caps, ramp and health bands. A refused sign-in disconnects the mailbox.
- **Replies, without a poller.** Each sync tick opens one short IMAP session per due mailbox, reads INBOX and the spam folder by UID (up to `SYNC_MESSAGES_PER_MAILBOX`, about 25 seconds at most) and stores the UID position per folder. The first run records the starting point only. A changed `UIDVALIDITY` looks back two days once. Without an IMAP server set, the mailbox only sends.
- **Replies, with the poller.** `poller/` holds IDLE connections and calls the app when mail arrives. See `poller/README.md`. Set `IMAP_TICK_FETCH=false` to read only through it.

## Client connect links

The optional label shown to the recipient uses plain text and has a 64-character limit.
- **Who creates them.** Owners and admins of a workspace, agency staff included, create a link in the Connect links card on the Mailboxes page. The card shows when at least one of Google or Microsoft is set up.
- **Lifetime and uses.** A link is valid for 1 to 30 days (7 by default) and connects 1 to 50 mailboxes (1 by default). A workspace can have at most 20 unexpired links at a time.
- **Shown once.** The link is shown once when it is created and only a hash of it is stored, so a lost link cannot be shown again; create a new one. The card lists open links with their label, uses and expiry, and Revoke deletes a link at once.
- **What the client sees.** Opening the link needs no account. The page shows the workspace name, the label, the agency branding when there is one, what connecting allows and a Connect Google or Connect Microsoft button for each configured provider. The page sends no referrer and is not indexed.
- **No provider change.** The link uses the same redirect URIs as above, so nothing changes in Google Cloud or Microsoft Entra.
- **Uses.** A use is taken when the provider grants access, just before the mailbox is stored. Reconnecting an address that is already in the workspace counts as a use. It replaces the credentials but never resumes a mailbox the workspace paused; only a member can do that.
- **Afterwards.** The mailbox appears on the Mailboxes page, recorded as connected by the member who created the link. It uses the same sender-name rules as other OAuth mailboxes.

## How sending works

The campaign scheduler checks the unsubscribe link base before claiming enrollments. A missing production URL or invalid configured base fails the send tick, and enrollments stay due until configuration is corrected. Local development defaults to `http://localhost:3000` when the setting is empty or unset.

Each tick claims due enrollments with `FOR UPDATE SKIP LOCKED` and a ten minute lease, then handles each one: it stops the enrollment if the contact is unsubscribed or suppressed, waits for the campaign send window, respects the mailbox daily limit, the minimum gap, the campaign daily limit and the instance cap, renders merge fields, and sends through the mailbox's provider. Resend mailboxes send with `Idempotency-Key` set to `<enrollment id>:<step position>`; Gmail mailboxes send through the Gmail API and Microsoft mailboxes through Microsoft Graph, and each sent message stores its provider message id, thread id and RFC Message-ID. Every message carries a visible unsubscribe link; Resend and Gmail also send `List-Unsubscribe` and one-click headers, while Microsoft Graph accepts only `x-` custom headers, so there the footer link and suppression are the mechanism. Demail reserves each campaign send before dispatch. If the provider outcome is uncertain, it holds the enrollment for review before any retry.

Follow-ups from a Gmail or Microsoft mailbox stay on the mailbox and thread of the first message, with the subject `Re: <first subject>`. If that mailbox is at its daily limit or inside its minimum gap, the follow-up waits for the next opening and never switches mailboxes; if the mailbox is disconnected it waits until you reconnect it. The instance cap applies to Resend mailboxes only. Gmail and Microsoft sending limits are the account's own, so set the mailbox daily limit at or below 500 for personal Gmail and 2000 for Google Workspace. Just before sending, the enrollment is read again and skipped if it is no longer active. A merge field that is empty and has no fallback fails that enrollment instead of sending a blank. Resend 429 and 5xx errors are retried after five minutes up to five attempts, other 4xx errors fail the enrollment. Steps can only be edited while a campaign is not active.

Outgoing messages have a 300 KiB combined UTF-8 limit for the rendered plain text and HTML bodies, including signatures, unsubscribe footers and any tracking markup. The app rejects larger bodies before calling the mail provider. Campaign sends over the limit fail the enrollment without a retry.

### Cold ramp, holidays and sender matching
Three opt-in controls on the send tick. They only lower or reorder what the tick would already do, and none of them blocks sending for good.
- **Cold ramp (per mailbox).** On the Mailboxes page, under each sender, set a start (default 10 a day in week 1) and a step (default 5 more a day each week). The limit for the day is the start plus the step times the full weeks since the ramp began, never above the mailbox daily limit. The lowest limit wins: ramp, then daily limit, then the health band (Throttled halves it, Paused sends nothing). New mailboxes start with the ramp on from the day they are added. Existing mailboxes keep sending at their daily limit until an owner or admin switches the ramp on, and then it starts at week 1. Switching it off and on again restarts it. The ramp covers cold campaign mail only; warmup has its own ramp.
- **Reply-based ceiling.** A mailbox with warmup enabled and started begins at up to five cold sends a day. Replies from distinct contacts in the last seven days can raise that ceiling by one each, up to five additional sends per clean day since its first campaign send. Automated replies and contacts with recent delivery failures do not count. A recent complaint removes reply credit. Spam placements and recent campaign bounces or complaints pause the clean-day count for 72 hours. The weekly ramp, mailbox limit, and health band still apply. Deploy with `20260101005400_cold_ramp_feedback.sql`; if feedback is unavailable, the starting ceiling applies.
- **Skip public holidays (per campaign, off by default).** Settings card on the campaign page. The recipient country comes from the contact's custom fields `country_code`, `country`, `location` or `region`: an ISO code (`HU`) or a name (`Hungary`), and for `location` and `region` the last part of `City, Country`. Bundled holidays: HU, US (federal, weekend holidays observed on the nearest weekday), GB (England and Wales bank holidays), DE (nationwide), FR, AT. They are computed by rule, so no year table runs out. Regional holidays and bridge days are not included. A contact with an unknown country, or a country not in the list, is never skipped. A send due on a holiday waits for the next day that is not a holiday, is enabled in the campaign's send days and is inside its send window; the holiday date is the date in the campaign timezone. To add a country, add an entry to `HOLIDAYS` and its names to `COUNTRY_NAMES` in `src/lib/send/holidays.ts`.
- **Match sender to recipient host (per campaign, off by default).** For the first email to a contact, a Google mailbox is preferred for a Google-hosted recipient and a Microsoft mailbox for a Microsoft-hosted one. The host is read from the MX records of the recipient's domain (a few well-known domains such as gmail.com and outlook.com are known without a lookup) and cached for 30 days in `recipient_hosts`; the lookup times out after 3 seconds. When no eligible sender matches, the lookup fails or the host is something else, any eligible sender is used as before. Follow-ups stay on the mailbox of the first email.

## Reply sync and stop on reply

For a Resend SMTP sender, set `RESEND_INBOUND_ADDRESS` to the verified receiving address and store a key from the receiving Resend account in `RESEND_INBOUND_API_KEY`. Subscribe the existing `/api/webhooks/resend` endpoint to `email.received` and use its signing secret for `RESEND_WEBHOOK_SECRET`. Keep any existing bounce and complaint subscriptions. The receiving address must match the SMTP sender address. Leave Reply-To blank or set it to the same address. Demail imports only replies with a matching outbound Message-ID and contact address. The pilot must verify that the outbound Message-ID survives delivery and that replies to the selected Resend Inbox produce this event.
A second job, `demail-sync`, calls `/api/cron/sync` every minute through `pg_cron` and `pg_net`, which is the shortest interval Supabase free allows. Each tick leases up to `SYNC_BATCH_SIZE` Gmail and Microsoft mailboxes with `FOR UPDATE SKIP LOCKED` and a five minute lease, reads at most `SYNC_MESSAGES_PER_MAILBOX` messages from each and stops after about 45 seconds, under the 60 second Vercel Hobby limit. Mailboxes in an active campaign with active enrollments are read every minute, idle ones every 10 minutes, and a failing mailbox backs off exponentially up to 60 minutes. Gmail is read with `history.list` from a stored `historyId` and Microsoft with the inbox delta from a stored `deltaLink`. The first run only records the starting point, so old mail is never imported. The Vercel cron in `vercel.json` is a daily fallback for hosts that cannot use `pg_cron`.
Gmail push (Pub/Sub watch) and Microsoft Graph change notifications are intentionally not used. They need extra cloud setup, renewals every 7 days and every 3 days, and a public validated webhook, which works against a free, easy install. They could be added later as an accelerator.
Only replies to Demail mail are stored: a message must match a sent campaign message by provider thread, or by `In-Reply-To` or `References`, or belong to a thread already stored. The rest of the inbox is never written to the database. Bodies are plain text, truncated at 100 KB.

Gmail and IMAP can also supply a structured delivery-status part. Demail uses the matched contact's recipient block for diagnostics. Microsoft Graph delta sync uses the message body and headers.
A real reply stops the contact's active enrollments in campaigns with stop on reply and records the reason `replied`. Auto-replies are stored without stopping a sequence. A bounce is recorded as a delivery event. Permanent failure evidence for the matched recipient is required to suppress an address and stop enrollments with the reason `bounced`. Mailbox-full, policy, temporary and ambiguous failures stay in delivery history. If the provider rejects the stored cursor, Gmail looks back two days once and Microsoft restarts from the last seven days.
To run a tick locally:
```
curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/sync
```

## Open and click tracking

- **Toggles.** Each campaign has Track opens and Track clicks, on by default for new campaigns. Existing campaigns keep their previous behavior (off).
- **Tokens.** A pixel URL is `/api/t/o/<message id>.<mac>` and a link is `/api/t/c/<message id>.<base64url url>.<mac>`. The MAC is HMAC-SHA256 under a key derived from `UNSUBSCRIBE_SECRET` and the label `demail:tracking:v1`, so no new variable is needed. The click route only redirects to the http(s) URL inside a verified token. The unsubscribe link is never rewritten.
- **Filtering.** A hit is stored either way but counted only when it passes these rules, in order: own read, prefetch (HEAD or a `Purpose` header), known crawler or scanner user agent (or none), an Apple 17.0.0.0/8 address, a click within 10 seconds of sending or an open within 3 seconds. Gmail's image proxy fetches when the mail is read, so it counts as an open.
- **Own reads.** Signed-in members get an httpOnly `demail_reader` cookie, so opening sent mail in webmail in the same browser is not counted. Browsers that block third-party cookies send nothing, so those reads can still count.
- **Caveats.** Apple Mail Privacy Protection and image blocking hide real opens, so open rates are an estimate. Click tracking rewrites links, which can affect deliverability, and nothing here guarantees inbox placement.
- **Data.** Events keep the message, contact, campaign, a user agent cut to 200 characters and the URL. No IP address is stored. Each message stores at most 200 events, and `purge_old_events()` deletes events older than 180 days.
- **Click bursts.** With `TRACKING_CLICK_BURST=true`, clicks with a trusted source wait for classification. Clicks from one source on different links in the same message within five seconds can be classified as machine activity. Website visits can still be recorded during the wait. Enable this after applying the click queue migration and scheduling the finalizer. See [click burst rollout](docs/port-map/CLICK_BURST_ROLLOUT.md).

## A/B variants and campaign reports
- **Variants.** An email step's own subject and body are variant A. Add variants B to Z on the campaign page. Each enrollment gets one variant per step, split evenly and decided from the enrollment and the step, so a retry sends the same variant. Variants are plain text.
- **Follow-up subjects.** A follow-up from a Gmail or Microsoft mailbox replies in the first email's thread with the subject `Re: <first subject>`, so on any email step after the first, a variant's subject is used only by Resend senders. For Gmail and Microsoft senders, vary the body to test a follow-up; the campaign page says this next to those variants.
- **Editing.** Variants, like steps, can only be changed while the campaign is paused or not yet launched. Deleting a variant that already sent archives it, so its results keep their label.
- **Reports.** The Results card shows totals, then tables by step (with a row per variant) and by mailbox.
- **Reply attribution.** A thread's first reply is credited to the last campaign message sent to that contact at or before the reply. Only Google and Microsoft mailboxes report replies, so Resend senders show none.
- **Bounce attribution.** Bounces come from `delivery_events` matched to a sent message.
- **Opens.** Open counts remain an estimate, for the reasons in Open and click tracking.

## Conditions
- **What a condition checks.** Opened: a counted open or click on mail of this campaign to the contact. Clicked: a counted click on mail of this campaign. Replied: a human reply in a thread of this campaign and contact (auto replies and bounces do not count). Visited site: a stored page view of a visitor linked to the contact, optionally on one tracker and under a path prefix such as `/pricing`. Every condition only looks at what happened since the contact was enrolled.
- **Checked once.** A condition is checked when the contact reaches it and the answer is recorded for that contact and step, so a retry or a second tick always takes the same path. Nothing is sent at a condition step. Put a wait step before a condition so there is time to open, click, reply or visit.
- **Targets.** Yes and No each continue with the next step, end the sequence or go to a later step. Targets only move forward, so every contact sees each step at most once and every sequence ends. Saves, moves, deletes and launches that would send a condition backwards are refused. An End of path step ends the sequence (or jumps to a later step) for everyone who reaches it, which is how two paths are kept apart.
- **Timing.** The contact moves to its target on the next scheduler tick, up to a minute after the condition. A target that is missing or was deleted ends the sequence instead of sending.
- **Stop on reply.** Campaign settings have Stop on reply, on by default and on for every existing campaign. While it is on, a reply stops the sequence before a Replied condition is reached, so turn it off to branch on replies. Only Google and Microsoft senders see replies.
- **Website data.** Visited site only sees views the tracker's consent mode allowed and its retention still keeps, so it never sees more than the Website page does.
- **Results.** The campaign page shows Yes and No counts on each condition.
- **Existing campaigns.** A campaign without conditions runs exactly as before.
- **Rollback.** After a rollback to the previous release, campaigns with conditions wait and send nothing until the upgrade returns; campaigns without conditions keep sending. Do not edit condition steps on the previous release.

## Subsequences and winner promotion
- **Rules.** The campaign page has a Subsequences card. A rule fires on a reply the AI classified as one of the chosen types (needs AI reply classification), on a reply classified as a meeting request, or on a counted click on a link (optionally one containing a given text). There is no calendar integration, so a booked meeting is read from the reply or from a click on your booking link. The target is another campaign of the workspace, or a later step of the same campaign.
- **Off by default.** A rule is created off. When it is switched on it only acts on events after that moment, up to 7 days old, and the scheduler checks every 5 minutes.
- **Moving.** Into another campaign: the contact is enrolled there from step 1 and stopped here with the reason `moved`. Within the same campaign: an active contact, or one stopped by a reply, continues at the chosen later step; contacts stopped for any other reason are left alone.
- **Safety.** Unsubscribed, suppressed and invalid addresses are never moved. Each rule looks at a contact once. A contact is enrolled in a campaign at most once, so two rules cannot send it back and forth, and no contact is moved by rules more than 3 times in 30 days. Everything is scoped to the workspace. The campaign page counts each outcome per rule.
- **Winner promotion.** On an email step with variants, switch on Promote the winner and set the minimum sends per variant (30 to 100000, default 100). Once every variant has that many sends, the variant with the best reply rate is promoted when it beats each other variant in a two-sided 95% two-proportion z-test (z of at least 1.96) and the two have at least 10 replies together. From then on only that variant is sent. The step shows the numbers and the decision, and a member can undo it, which sends every variant again and switches promotion off. Replies only count for Google and Microsoft senders, and checking repeatedly raises the chance of a false winner, so keep the minimum high.

## Pre-launch review and test sends
- **Review.** Open Review on a campaign (`/app/campaigns/<id>/review`). It lists the email step count, active enrollments, and each sender with its status and health band, flagging no sender, a disconnected or paused mailbox, and a throttled or paused band. For each email step and variant it lists enrolled contacts with no value for a merge field that has no fallback (up to 20, with the total), and it lists enrolled contacts who are unsubscribed or suppressed.
- **It does not block launch.** Launch checks only for an email step, a sender and conditions that move forward. When its turn comes, an enrollment with a blank merge field fails and an unsubscribed or suppressed one is skipped, as before.
- **Test sends.** Each email step has Send test. It renders the step or chosen variant against the same sample contact as the preview and sends it from the mailbox you pick, only to your own sign-in address, with the subject starting `[Test]`.
- **What a test is not.** A test has no open or click tracking, is not stored as a campaign message and does not count in the results. Its unsubscribe links point at a placeholder that changes nothing. Tests are not counted in `INSTANCE_DAILY_SEND_CAP`, but tests from a Resend sender do count toward Resend's own daily quota. Two identical clicks within the same minute send once through Resend; changing the mailbox, subject or body sends again.

## AI (bring your own key)
- **Off by default.** A workspace has AI off until an owner or admin turns it on in Settings, AI (`/app/settings/ai`). Members see the status, the key source and today's call count, but cannot change them.
- **One adapter.** Demail calls `POST <base URL>/chat/completions` in the OpenAI format, so OpenAI, OpenRouter, Groq, Ollama or any other OpenAI-compatible provider works. There is no extra npm dependency.
- **Which key is used.** A workspace key, when one is stored, with the workspace base URL (default `https://api.openai.com/v1`) and model (default `AI_MODEL`, then `gpt-4o-mini`). Otherwise, in a client workspace whose agency shares its key, the agency key with the agency base URL and model (see Shared limits for agencies). Otherwise the instance key `AI_API_KEY` with `AI_BASE_URL` and `AI_MODEL`; the workspace base URL and model are then ignored, so the operator decides where the instance key goes. With neither, AI is unavailable.
- **Workspace keys.** A pasted key is sealed with AES-256-GCM under a key derived from `MAILBOX_ENCRYPTION_KEY` (HKDF, separate from mailbox tokens) and stored in a table only the service role can read. Storing one needs `MAILBOX_ENCRYPTION_KEY`. Rotation follows Rotating the mailbox encryption key below; if that key is lost, paste the AI key again. Only the last four characters are ever shown, and keys never appear in logs, errors or pages.
- **The instance key.** `AI_API_KEY` is shared by every workspace on the instance that turns AI on, bounded by `AI_INSTANCE_DAILY_CALL_CAP` calls per UTC day. Leave it unset on a public instance and let each workspace bring its own key.
- **Daily limits.** Each workspace has a daily call limit (default 100, 1 to 5000) per UTC day across every key. In an agency or a client workspace the agency's monthly limits apply as well. A call is reserved before the request is sent, so failed calls count too. Your provider may charge for every call.
- **Base URL rules.** A workspace base URL must be public `https://`, with no user name or password, not `localhost` or a `.local`, `.internal`, `.localhost` or `.lan` host, and must not be or resolve to a loopback, private, link-local, CGNAT, unique-local or multicast address, including an IPv6 form that embeds one (IPv4-mapped, NAT64 or 6to4). Redirects are refused and each call times out after 25 seconds. A local model is only reachable through the operator's `AI_BASE_URL`.
- **Limit of the address check.** The host is looked up just before each call, and the request then resolves the name again. A host whose DNS answer changes between the two lookups is not caught, so only owners and admins can set a workspace base URL; on an instance with sensitive internal services, block outbound traffic to them at the network level.
- **What the provider sees.** Whatever a feature sends: your brief when drafting a step, and reply text when drafting a reply or classifying one. Check your provider's data terms before turning AI on.
- **Nothing is sent by AI.** Anything AI writes is a draft a member reviews. It only goes out when a member clicks send. There is no auto-send.
- **AI drafts.** On a campaign page, Write with AI turns a short brief, a tone and a position (first email or follow-up) into a step draft. Each draft is one AI call. You edit it and click Add as email step; like any step change this needs the campaign paused, and launching stays manual. On a unibox thread, Draft reply with AI fills the reply box with a draft built from the last eight messages and an optional note. A thread has one open draft at a time, and a new one replaces it. The draft is sent only when you click Send reply, which sends exactly what is in the box and records who approved it and when. Drafts are kept with their status (draft, used, sent or discarded). AI output can be wrong or invent details, so read every draft before you use it.
### Reply classification
- **Opt-in per workspace.** An owner or admin turns on Classify incoming replies with AI in Settings, AI, on top of AI itself. It is off by default because it calls the provider without a click.
- **What is classified.** Only replies (direction in, kind reply) that arrive after it is turned on and within the last 3 days. Turning it on never sends older mail to the provider. Auto replies and bounces keep the existing rule-based handling and are never sent to the provider.
- **Cost.** One AI call per reply, counted in the workspace daily limit. When the limit is reached, the remaining replies wait until the next UTC day without losing a retry; a failed call is retried up to 3 times.
- **Intents.** Interested (wants to hear more), Wants a meeting (asks for or accepts a call or meeting), Question (asks something before deciding), Not interested (declines), Asked to stop (asks not to be contacted), Out of office (an absence notice the rules missed), Referral (points to another person) and Other. Each verdict comes with a one-line summary.
- **Where it shows.** The unibox list shows the latest intent of each thread as a chip and can be filtered by intent; a thread shows the intent and the summary under each classified reply.
- **No action is taken.** A verdict never stops an enrollment, suppresses a contact or answers anyone. Stop on reply and unsubscribes work exactly as before. A verdict can be wrong, so read the reply before you act on it.
- **Scheduling.** The `demail-ai` job (`POST /api/cron/ai`, every minute) classifies up to 10 replies per run within a 45 second budget.

## HubSpot sync
- **Connect.** In HubSpot, open Settings, Integrations, Private apps and create a private app with the scopes `crm.objects.contacts.read` and `crm.objects.contacts.write`; this works on free HubSpot. An owner or admin pastes its access token in Settings, CRM (`/app/settings/crm`). The token is checked against HubSpot, sealed under a key derived from `MAILBOX_ENCRYPTION_KEY` (so storing one needs that variable) and kept in a table only the service role can read. Only its last four characters are shown, and it never appears in logs, errors or pages.
- **Pull.** Contacts changed in HubSpot since the last sync are read, oldest change first, up to 500 per run. A new email address creates a Demail contact, optionally with a label you choose. An existing contact only gets its empty fields filled (first name, last name, company, phone); a value already in Demail is never overwritten. Contacts without a valid email address are skipped.
- **Opt-outs.** A HubSpot contact unsubscribed from email unsubscribes the Demail contact. Nothing ever subscribes a contact again; resubscribing stays a manual choice here.
- **Push.** Every reply that arrives after you connect becomes a note on the HubSpot contact with the subject, sender, campaign and up to 2000 characters of the reply. If the contact is not in HubSpot yet it is created there first. If a linked HubSpot contact was deleted, the link is dropped and the contact is found or created again by email. A reply HubSpot still refuses (for example an address it rejects) is skipped, the sync moves on, and Settings, CRM lists it until a retry adds it to HubSpot or an owner or admin dismisses it. Retry runs with the push, so it is offered only while the connection is enabled and Push replies is on; with push off nothing is written to HubSpot and the skipped replies wait. Rate limits, network errors and token problems retry the whole sync instead. Earlier replies are not pushed. Reply text therefore leaves Demail and is stored in HubSpot.
- **Scheduling.** The `demail-crm` job (`POST /api/cron/crm`, every 5 minutes) syncs up to 5 workspaces per run within a 45 second budget. A workspace with more to read is due again after 1 minute, otherwise after 15 minutes; errors back off from 2 minutes up to an hour. Sync now on the settings page runs a sync at once, at most once a minute counted from the last attempt, whether it succeeded or failed. A pull position is saved as soon as the contacts are read, so a failed push does not lose it.
- **Duplicates.** The push position is saved after each note, so a crash between creating a note and saving can add that one note twice.
- **Progress.** Apply `20261229203312_crm_reply_cursor.sql` before updating the worker. Pulls can resume a page when more than 500 records share a modification time. A rejected continuation restarts the inclusive search at the same timestamp. Each page commits contact updates, new-contact labels and links together. Replies are ordered by creation time and message ID. Existing timestamp-only checkpoints retain their previous cutoff.
- **Disconnect.** Disconnect removes the token and every link between Demail and HubSpot contacts. Your Demail contacts and the notes in HubSpot stay. Wait for an active sync to finish before replacing the token. Switching accounts clears the old links and skipped-reply queue, restarts contact pulls and limits outgoing notes to new replies. A verified same-account token rotation keeps progress. If HubSpot cannot identify the replacement account, the existing connection stays unchanged.

## Workspace home and setup health
- **Home.** `/app` shows a stats strip (contacts, active campaigns, mail sent and replies in the last 7 days) and a Getting started checklist: connect a mailbox, add contacts, write a campaign, launch it and, for owners and admins, start the scheduler. Each step links to the page that does it, and the checklist gives way to a short note once every step is done.
- **Setup health.** `/app/settings/health` (owners and admins) lists which required and optional settings this instance has and a heartbeat table for the HTTP scheduler jobs (send, sync, warmup, ai, crm, domains): running, late after three missed runs (at least five minutes), last run failed, or never ran. It reports only whether a setting exists, never its value. Each `/api/cron/*` route writes its heartbeat through the service role into `cron_heartbeats`, which no member role can read or write. The SQL jobs `demail-health` and `demail-purge` do not report.
- **Errors and empty lists.** A failing dashboard page shows a retry card inside the navigation with a digest to quote, unknown addresses show a not found page, and the campaigns, forms, mailboxes and suppression lists explain what they hold and the next step.
- **Upgrade.** Apply `20260101003500_cron_heartbeats.sql`, then deploy. If the app is deployed first, the routes still run (the heartbeat write fails quietly) and the health page says the table is missing. After a rollback the table stays and nothing reads it.

## Email verification
- **What it checks.** Syntax as mail servers read it, a bundled list of disposable inbox domains, a mail server for the domain (MX, with the address record as fallback), role addresses (`info@`, `sales@`), free providers and common typos with a "Did you mean" suggestion. There is no SMTP probe, so a mailbox that does not exist on a working domain still passes.
- **Results.** `valid`, `risky` (role address or likely typo), `invalid` (bad syntax, disposable, no mail server) and `unknown` (the lookup timed out, tried again after a day). A lookup that fails never marks an address invalid.
- **When it runs.** After a CSV import the import page checks the new addresses in slices of 50. The `demail-verify` job (`POST /api/cron/verify`, every 2 minutes, up to 200 contacts) checks anything without a result and rechecks results older than 90 days. Verify now on a contact page runs it on demand. Editing an address clears its result.
- **Effect on sending.** Invalid addresses are never enrolled (a database trigger on `campaign_contacts` drops the row for `enroll_contacts` and for hosted-form enrollment), an enrollment whose address turns invalid later is stopped by the sender, and the pre-launch review lists it as "invalid address". The contact page shows the badge. Members cannot write results; only the service role does.
- **Upgrade.** Apply `20260101003600_email_verification.sql`, deploy, then re-run `supabase/setup/schedule.sql` to add `demail-verify`. Without the job, imports and Verify now still work. After a rollback to the previous release the columns stay and invalid addresses are still dropped at enrollment by the trigger.

## Enrichment and consensus verification
Optional and off by default. Demail runs with no provider configured, and nothing here runs by itself: every run starts from a member's click.
- **Where.** Settings, Enrichment (owners and admins). A member runs it from the contacts list (bulk action on the ticked rows) or from a segment page (first 20 matches). One click handles at most 20 contacts.
- **Waterfall.** An ordered provider list per workspace for email and phone. Adapters: Hunter (email), Apollo (email and phone) and a generic HTTP shape (POST `first_name`, `last_name`, `company`, `domain` as JSON with a Bearer key, answer `{ "email", "phone" }`; use it for Prospeo, Findymail or your own service). A provider is called only while a wanted field is still missing, so the next one is tried only when the previous found nothing. Contacts without a first and last name, or without a company or a non-free email domain, are skipped.
- **Results.** Each found value is stored with its source and time (`contact_enrichment`). A phone fills a blank `contacts.phone` and never overwrites one. A found email is stored beside the contact and never replaces its address, because the address identifies the contact.
- **Consensus verification.** After the built-in check, the first three enabled verification providers (MillionVerifier, or the generic shape: POST `{ "email" }`, answer `{ "status": "valid" | "invalid" | "risky" | "catch_all" | "unknown" }`) vote. The address becomes `valid` only when at least two clear votes all say valid; otherwise `risky`, with a `catch_all` flag when a provider says so. It is never weaker than the built-in result: invalid stays invalid and risky never becomes valid. A later built-in recheck (every 90 days) replaces the result, so run consensus again after it.
- **Cost control.** A per-workspace daily call cap (default 100, at most 5000) is counted atomically before every provider call; the page shows today's count. Calls that fail still count.
- **Keys.** Sealed with the `enrichment-key` domain of `MAILBOX_ENCRYPTION_KEY` (no new environment variable), readable only by the service role, shown as the last four characters, never logged. Provider calls use https only, no redirects, a 15 second timeout, a size cap and zod-validated answers; generic base URLs follow the AI base URL rule (public https host, checked again at call time).
- **Privacy.** Names, companies and email addresses of the picked contacts go to the providers you add.
- **Upgrade.** Apply `20260101004300_enrichment.sql`, then deploy. No scheduler change. Before the migration the settings page and the bulk actions show an error and nothing else changes. After a rollback the tables and stored values stay and the previous release ignores them.

## Contacts list and segments

Optional first and last names use plain text and are limited to 50 characters each. The contact editor, REST API and inbound automation webhooks reject invalid names. CSV and HubSpot imports keep the contact and skip invalid name fields.

- **CSV import.** The first nonblank row contains the column names. CSV files can use commas or semicolons, and quoted cells can contain separators and line breaks. Repeated email addresses in a file count as skipped rows. The import combines their fields into one contact, using the last nonblank value for each field.
- **Contacts list.** `/app/contacts` searches email, name and company, filters by label, subscription, verification, company and saved segment, pages 50 at a time, and acts on the ticked rows (up to 100): add or remove a label, enroll in a campaign that has not completed, or delete (owners and admins). Export CSV downloads every contact the current filters show, up to 50,000 rows, and quotes any cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return so a spreadsheet does not run it as a formula.
- **Segments.** `/app/segments` saves a rule document: match all or any of up to 10 conditions on email, name, company or phone (contains, does not contain, is, starts with, is empty, is not empty), subscription, label (has or does not have), the date added (before or after) and the verification result. Search text is matched literally, so `%` and `_` are not wildcards. Owners and admins create, change and delete segments; every member can read them and use them in the contacts list.
- **Enroll now.** A segment page enrolls every subscribed match into a chosen campaign through `enroll_contacts`, so unsubscribed, suppressed and already enrolled contacts are skipped.
- **Live link.** A segment can link a campaign and turn the live link on (off by default). The `demail-segments` SQL job (every 5 minutes) then enrolls new matches, up to 5,000 per segment per run. While it is on, matching contacts receive that campaign's email once it is active, with no further click. Deleting the campaign unlinks the segment.
- **Upgrade.** Apply `20260101003700_segments.sql`, deploy, then re-run `supabase/setup/schedule.sql` to add `demail-segments`. Without the job, segments, the contacts list and Enroll now still work; only the live link stays idle. After a rollback to the previous release the segments table stays unused.

## Automations

`/app/automations` runs steps when something happens to a contact. Every automation starts off, and a viewer can read but not change them.

- **Triggers.** Contact created, label added, form submitted, reply received (optionally for one intent, which needs AI reply classification), email opened, link clicked, campaign completed, inbound webhook. A trigger can be narrowed to one label, form or campaign.
- **Conditions.** Field compare, has label, random split, and an AI yes or no question. The AI question uses the workspace AI settings and daily limits. When AI is off or the limit is reached, the run fails with that reason instead of guessing a branch.
- **Actions.** Add or remove a label, update a field, enroll in a campaign (through `enroll_contacts`, so suppressed and unsubscribed contacts stay out), stop enrollment, add to suppression, send an outgoing webhook, notify members, and wait (minutes to 30 days).
- **Graph.** One jsonb document per automation, checked with zod on every write and by a database check on `version` (1) and the trigger. At most 40 steps, no loops. The editor is a vertical flow: add, edit or remove a step, and a condition has a yes and a no path.
- **Engine.** Small database triggers write `automation_events` only when the workspace has an enabled automation for that event. `/api/cron/automations` (job `demail-automations`, every minute, heartbeat `automations`) turns events into runs and runs up to 25 runs per tick, each for at most 25 steps, under a five minute lease. A run that loses its lease five times is failed.
- **Limits.** Each automation starts at most N runs per contact per 24 hours (default 1, up to 50); further events are logged as skipped runs with the reason `loop guard`. A workspace starts at most 2,000 runs per UTC day (`automation_daily_cap()`); the rest are skipped with `daily cap`. Run states: pending, running, done, failed, skipped. The last 80 step notes of each run are kept 60 days.
- **Inbound webhook.** The editor makes a secret URL `/api/automations/hook/<id>/<secret>`. Only the SHA-256 of the secret is stored, and the URL is shown once. POST `{"email": "..."}` (4 KB max); the contact is found or created and only that automation runs.
- **Outgoing webhook.** The action queues the `automation.fired` event to the endpoints that listen for it (add it on `/app/settings/webhooks`).
- **Notify members.** Writes an in-app notice shown on `/app/automations`; no email is sent.
- **Upgrade order.** Apply `20260101004800_automations.sql`, deploy, then re-run `supabase/setup/schedule.sql` to add `demail-automations`. No environment variable. Without the schedule re-run, events queue and nothing runs. After a rollback the tables stay and nothing consumes them.
- **Not covered.** The step editor text is English only. Events are not written for contacts created by a database import that disables triggers.

## Hosted forms

Public form titles use plain text and have a 60-character limit.
- **Building.** Members create forms under Forms (`/app/forms`). Each field maps to a contact field (email, first name, last name, company, phone), to a custom field, or only keeps the answer. A form can add a label to every contact it brings in, carries a title, intro, consent text, accent color, a card or plain layout, a theme, focus mode and an optional redirect after submit, and goes live when you publish it. Unpublishing closes it at once.
- **Sharing and embedding.** A published form has a link, `<NEXT_PUBLIC_APP_URL>/f/<slug>`, with a random slug, and an iframe snippet that loads the same page with `?embed=1` (no page padding). Search engines are asked not to index form pages.
- **What a submission does.** It finds the contact by email in the form's own workspace, or creates it there. Blank fields are filled and existing values are never overwritten, custom fields are merged the same way, an unsubscribed contact is never subscribed again, the form's label is added and the answers are stored as a submission.
- **Enrollment.** Off by default. When a member picks a campaign, each new submission is enrolled in it if the campaign is not completed and the contact is subscribed and not suppressed. Addresses are not verified, so anyone can enroll an address they do not own and that address receives campaign mail. It counts toward mailbox limits and your Resend quota.
- **Pages and focus mode.** Tick "Starts a new page" on a field to begin a new page there (ignored on the first field); visitors move with Next and Back and see "Step x of n". Focus mode shows one question per screen. Both need JavaScript in the visitor's browser, as Turnstile does, and every answer is still sent in one submission and checked on the server. A form with one page and focus mode off renders exactly as before.
- **Themes.** Light (the default and the earlier look), dark and soft. The accent color stays per form and inputs keep the white field style in every theme.
- **Redirect after submit.** Optional, set by members: a full `https://` address on a public domain, without a user name or password, up to 500 characters. It is checked when saved, by the database, and again before use, and it is read only from the form, never from the request. After a successful submission the visitor goes there instead of seeing the success message. A tripped honeypot looks the same. Embedded forms show the success message with a Continue link that opens the address in the top window, because many sites refuse to be framed.
- **Spam protection.** Every form has a hidden honeypot field (a filled one shows success and writes nothing) and a signed fill-time token that is valid from 3 seconds to 24 hours after the page was shown. Cloudflare Turnstile (free plan) is added when `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are both set; when Cloudflare cannot be reached the submission is refused.
- **Limits.** Each form accepts 5 submissions per hour per IP address (an IPv6 /64 counts as one address), and refused attempts count too. Each form also has a daily limit, 200 by default. The per-IP limit is only as good as the address it reads, and a visitor can send any header they like, so the address must come from a header your proxy writes. `TRUSTED_PROXY_HOPS` picks it:
  - Unset (the default): `X-Real-IP`. Vercel sets it for every request. On a self-host, use a proxy that overwrites it (nginx `proxy_set_header X-Real-IP $remote_addr;`). Running `next start` with no proxy, or behind a proxy that passes the header through, lets a sender pick their own address and rotate past the limit; only the daily limit then holds.
  - `1` (or more): the last (or Nth from last) `X-Forwarded-For` entry, which is what the one (or N) proxies in front of the app wrote: nginx with `$proxy_add_x_forwarded_for` appends to it and Caddy replaces it, and `1` fits both. Entries a visitor sent come before it and are ignored.
  - `0`: no header is trusted and all visitors of a form share one bucket.
  - When the chosen header is missing, all visitors share one bucket as well.
- **File fields.** A "File upload" field keeps the file with the submission (it never maps to a contact field; up to 3 per form). Accepted: PDF, PNG, JPEG, WebP and plain text, up to 3 MB per file and 4 MB per request, which stays under the Vercel body limit. The type is read from the file's own bytes, not from its name or the browser's claim. Files go to the private `form-files` Storage bucket under `<workspace>/<form>/<random id>.<ext>`, so the visitor's file name never becomes a path; the stored name is the name without its extension, cleaned and shown as text. Members open a file from the Submissions page through a link signed for 60 seconds, created on click after the member's access to that workspace is checked; nothing is public. Every upload goes through the same rate limits as a submission (5 per hour per IP address, the form's daily limit), plus 50 MB per form per day and 300 MB per workspace. Deleting a submission, contact, form or workspace queues its files for removal, and the `demail-forms` job deletes them within a minute. Files are not scanned for malware; members download them as attachments.
- **Submission notifications.** Off by default. An owner or admin turns them on per form, picks the mailbox that sends them and up to 5 members to notify; at most 20 submissions per form per day send a notice. The email is plain text (contact, answers, names of uploaded files, double opt-in state and a link to the Submissions page); submitted text is never put into HTML. A member who leaves the workspace stops receiving them.
- **Double opt-in.** Off by default, set by an owner or admin, and needs a sender mailbox. A new contact is stored unsubscribed with no label and no campaign enrollment until the visitor opens the emailed link and presses Confirm (opening the link alone changes nothing, so mail scanners do no harm). The link is signed, works once and expires after 72 hours; a second submission within an hour sends no second email, and later ones send a fresh link. A contact who unsubscribed before is never emailed or resubscribed, and a suppressed address is never confirmed into a campaign. An existing subscribed contact gets the label and the campaign enrollment only after confirming. If the sender mailbox is missing, the contact stays unsubscribed and nothing is sent. Contacts who never confirm stay in Contacts as unsubscribed; delete them there if you do not want them.
- **Form mail limits.** Notifications and confirmation links go through an outbox that `demail-forms` sends in batches of 10 a minute, within the sender mailbox's daily limit (shortcut: counted for the whole workspace, not per mailbox) and at most 200 form mails per workspace per day. Failed sends retry 5 times.
- **Untrusted input.** A first or last name must contain a letter, can be up to 50 characters, and uses plain text without links, addresses or invisible characters. Company names refuse markup and links. Text answers mapped to a custom field become merge fields in campaign mail, so they refuse links, web and email addresses, hostnames, tags and merge braces; dropdown answers are the form's own options and are kept as they are; an email answer mapped to a custom field is kept in the submission only, not in the contact's custom fields. Everything a visitor types is shown as plain text, in the dashboard and in the submissions list.
- **Data.** No IP address is stored. A rate bucket holds a keyed hash of the form, the address prefix and the day, and buckets older than a day are deleted by the form's next submission. Deleting a contact deletes its submissions.

## Website tracking
- **Adding the snippet.** Owners and admins create up to 5 trackers per workspace under Website (`/app/website`); members see them read-only. A tracker lists 1 to 10 domains, and a page on a listed domain or any subdomain of it counts. Paste the two-line snippet the page shows into every page of your site. It loads `<NEXT_PUBLIC_APP_URL>/w.js` with the tracker's public key and consent mode. Single-page apps call `demail('page')` after each navigation; otherwise each page load sends one view.
- **Consent.** Ask first (the default) records nothing and stores nothing in the browser until your site calls `demail('consent', true)`, typically from its cookie banner after the visitor agrees, and the endpoint refuses views of an ask-first tracker that do not carry that consent. Record on load counts visits straight away, for sites that already have a legal basis. In both modes `demail('consent', false)` opts the visitor out and removes the stored visitor id. A browser that sends Global Privacy Control (`navigator.globalPrivacyControl`, `Sec-GPC: 1`) is never recorded in either mode. Nothing here is a legal opinion; decide with your own adviser which mode your site needs.
- **What is stored.** A random visitor id kept in the site's own `localStorage` (no cookie), the page host (taken from the request `Origin`, never from the body), the path without query string or fragment (at most 300 characters) and the referrer host. No IP address, no user agent, no page title. Bots, empty user agents and signed-in members of this Demail instance (the `demail_reader` cookie) are not recorded.
- **Limits.** 120 requests per hour per IP address per tracker (an IPv6 /64 counts as one), through a keyed hash of tracker, address prefix and day, so no IP address is stored; refused requests for a known tracker (no consent, another host, invalid fields, disabled) count too. Then the tracker's daily limit applies (1000 page views by default, up to 50000). The address comes from the same header as hosted forms (`TRUSTED_PROXY_HOPS`). The collect endpoint `POST /api/w/v` answers 204 to everything it accepts or drops, so it reveals nothing about keys or domains.
- **Linking visits to contacts.** When a counted email click (not a bot, prefetch, privacy proxy, your own read or a click within seconds of sending) leads to a domain of an enabled tracker of the same workspace with "Link email clicks to visitors" on, the link gets a signed `dm` parameter valid for 1 hour. The snippet removes it from the address bar and sends it with the first view after consent, and the visitor is linked to that email's contact; earlier anonymous visits of the same browser then show on the contact too. The latest link wins. A forwarded email links whoever opens it to the original contact.
- **Where visits show.** The Website page lists views in the last 7 days per tracker and the last 50 visits of the workspace; a contact's activity lists their visits as `Visited <host><path>`. Paths and hosts come from strangers, so they are checked when written and shown as plain text.
- **Your site's Content Security Policy** must allow the script from your Demail address (`script-src`) and the endpoint (`connect-src`).
- **Retention and erasure.** Each tracker keeps visits for 1 to 365 days (90 by default). The daily purge deletes older views, visitors not seen within that window and rate buckets older than a day. Deleting a contact deletes its linked visitors and their views; deleting a tracker deletes all of its visitors and views.

## Agencies
- **Turning a workspace into an agency.** An owner opens Agency (`/app/agency`) and turns the workspace into an agency. A client workspace cannot become an agency, so there is one level only. Agency mode can be turned off again once no client workspaces are left.
- **Client workspaces.** Owners and admins of an agency create a workspace for each client from the agency page. A client workspace has the same features and data isolation as any other workspace. A workspace joins an agency when the agency creates it or when an owner of an existing workspace accepts an invitation from the agency.
- **Workspace names.** Onboarding and agency workspace creation accept names up to 64 characters with at least one letter or number. Names use plain text without links, addresses or invisible characters.
- **Inviting an existing workspace.** Owners and admins of an agency create an invitation link on the agency page and can revoke it there. Each link works once and expires after 7 days, an agency can have at most 20 open at a time, and only a hash of the link is stored. A signed-in direct owner of a workspace that is neither an agency nor a client opens the link, picks that workspace and accepts. Every member of the agency then opens it with their agency role, including owners and admins, the agency's branding applies there and its own members keep their access. Leaving works as for any client workspace.
- **Staff access.** Every member of the agency can open every client workspace with the role they have in the agency: owners stay owners, admins stay admins, members stay members. The database decides this, so it applies to every page, Server Action and live update the same way.
- **Viewing a client's workspace.** The workspace switcher lists your own workspaces first, then the clients of each agency you belong to. Picking a client, or pressing Open on the agency page, shows that workspace as its team sees it. The agency page also lists contacts, active campaigns, mail sent in the last 7 days and unread threads per client.
- **Client owners and leaving.** A client can have its own members, invited from its Members page, which notes that agency staff can open it too. An owner of the client workspace can leave the agency from its Agency page, and an agency owner can release a client. Both need the client to have at least one owner of its own, so no workspace is left without an owner. Afterwards agency staff no longer reach it and its own members keep everything.
- **Names across workspaces.** Agency names are shown to client members, client names to agency staff and brand names to every client member. The database refuses workspace and brand names with control, invisible or bidi characters, tags, `@`, `://` or `www.` whenever a name is set or changed, whichever path writes it, and the dashboard also refuses hostnames. Names from another workspace are cleaned again when shown, and one that fails the name check shows a neutral label instead ("Client workspace", "your agency", or Demail for a brand).
- **Rollback.** Going back to the previous release keeps agency staff's database access to client rows, but its switcher lists only direct memberships until you upgrade again. No data is lost.

## White-label
- **Who sets it.** Owners and admins of an agency workspace open Branding (`/app/settings/branding`, linked from the agency page). Other members see the settings read-only. Client workspaces use their agency's branding and cannot set their own.
- **Brand name.** Use up to 60 characters, including at least one letter or number. Use plain text without links, addresses or invisible characters.
- **What it changes.** In the dashboard of the agency and of every client workspace: the sidebar name and logo instead of Demail, a 3 pixel accent border on the sidebar header, the browser tab title and icon, the support, privacy and terms links at the bottom of the sidebar, and the Powered by Demail line, which you can hide. Hosted forms of these workspaces show the logo above the form, the privacy and terms links below it and the Powered by line unless hidden; each form keeps its own accent color. The unsubscribe page of contacts in these workspaces shows the logo, the privacy and terms links and the accent color on its button, and the tab title and icon follow the brand.
- **Logo.** The logo is an https address, not an upload. Every viewer's browser loads it from that host (with no referrer), so pick a host you trust that stays online. Links must be full https addresses, and the brand name passes the same check as other names.
- **Not changed yet.** Sender names stay as they are; branded sender names are still open. The sign-in page shows the brand on a custom portal domain (see below).

## Custom portal domain
- **What it changes.** An agency can serve sign-in on a hostname of its own, such as `portal.youragency.com`, one hostname per agency. On that hostname the sign-in and sign-up pages show the agency logo, "Sign in to <brand>" and "Create your <brand> account", the accent color on the button, the privacy and terms links and the Powered by line unless hidden, and the tab title and icon follow the brand. `/` goes straight to the sign-in page, and the dashboard works there too with each workspace's usual branding. Anyone may sign in there; which workspaces a user can open does not change. Without a branding row the pages look as on the main address.
- **Agency steps.** An owner or admin of the agency opens Branding (`/app/settings/branding`), adds the hostname under Custom domain and publishes the TXT record it shows: name `_demail.<hostname>`, value `demail-verify=<token>`. Check now looks the record up (at most once a minute per domain) and marks the domain verified. Other members see the card read-only. To change the hostname, remove it and add the new one, which issues a new token. A hostname is unique only among verified domains, so an unverified claim never blocks the real owner, and a second agency cannot verify a hostname another one already verified.
- **Keep the TXT record.** The hourly `demail-domains` job rechecks every verified portal domain once a day (up to 20 per run) and turns the domain off when the record is gone (the name has no TXT answer or does not exist), and so does Check now. A lookup that times out or fails keeps the domain as it is and is tried again on the next recheck.
- **Operator steps on Vercel and Supabase.** No Vercel or DNS API is called and no token is needed, so this stays on the free tiers. For each hostname, whoever runs the instance: 1. adds the hostname to the Vercel project under Project Settings, Domains; Vercel shows the DNS record the agency publishes (usually a CNAME) and issues the certificate; 2. adds `https://<hostname>/auth/callback` to Supabase Auth, URL Configuration, Redirect URLs, so sign-up confirmation links return to that hostname. The Branding page lists both steps so the agency can pass them on.
- **What the redirect URL trusts.** Supabase Auth sends sign-in, sign-up and password recovery links to any listed redirect URL on request, for any user of the instance, so whoever controls the hostname's DNS can receive those links. Add a portal hostname only for an agency you trust with that, and remove it from Supabase Auth Redirect URLs and from the hosting project when the agency removes the domain, when it stops verifying, or when the agency leaves. Demail never edits these lists itself. Check your Vercel plan for how many domains a project may have.
- **Self-host.** The reverse proxy in front of the app must pass the original `Host` header and serve a certificate for the hostname, and the Supabase Auth redirect URL is added the same way.
- **What keeps the main address.** Links in mail (tracking, unsubscribe), invitation and agency invitation links, client connect links, hosted form links and the website snippet use `NEXT_PUBLIC_APP_URL`. Connecting a Google or Microsoft mailbox from a portal hostname leads back to the Mailboxes page with a note to connect from the main address, because the providers return only to their registered redirect URIs. Supabase Auth emails keep their own template and sender.
- **Sessions are per host.** Signing in on the portal hostname does not sign you in on the main address, or the other way around. A sign-up confirmation and the auth callback return to the hostname the user signed up on. The `demail_reader` cookie that keeps your own opens and clicks from counting is per host as well, and tracking links use the main address, so staff who work only on the portal hostname should sign in on the main address once a month in the browser they read mail in. Until they do, their own opens and clicks of client mail count, and a counted click on a tracked site can link their browser to that contact.
- **Host trust.** The hostname is read from the `Host` header and used only when it matches a verified domain of an agency workspace. Any other host, or a failed lookup, gets the main address and no brand, so a forged header can neither brand an unverified host nor send a confirmation link to one.

## Shared limits for agencies
- **Who sets them.** Owners and admins of an agency set them in the Shared limits card on the agency page, and a cap per client in its row of the client list. Client members see their caps, this month's usage and whether a pool is used up on their own Agency page. Every limit is unset by default, which means no limit.
- **Monthly window.** Usage is counted per UTC calendar month and starts again on the first of the month.
- **Send pool and caps.** The monthly send pool counts campaign mail sent by the agency and its current client workspaces; a client's monthly send cap counts that client's campaign mail. Warmup, unibox replies and test sends are not counted and never held. When the pool or a cap is used up, enrollments of that workspace wait and are retried every hour.
- **Sharing the agency AI key.** Off by default, because the agency's AI provider bills every call made with it. When an owner or admin turns it on, a client workspace with no key of its own uses the agency key, with the agency base URL and model. The client still needs AI turned on, the agency needs AI turned on and a stored key, and the client's daily limit still applies.
- **AI pool and caps.** The monthly AI pool counts the agency's own calls with its workspace key and its clients' calls with the agency key. A client's monthly AI cap counts that client's calls with the agency key. A client's own key and the instance key are not counted against the agency.
- **Overshoot.** The send tick reads the remaining pool once per workspace per tick and counts down in memory, so two overlapping ticks can send at most one batch more than the limit.

## Deliverability
Bands and checks are guidance based on your own sending. Nothing here guarantees inbox placement or improves a sender reputation.
- **Window and rates.** Each mailbox is scored over the last 7 days. Bounce and complaint rates divide by the larger of messages sent and 20, so a new mailbox with a few bounces still trips. `refresh_mailbox_health()` runs every 5 minutes from `schedule.sql`.
| Band | All bounces | Confirmed campaign hard bounces | Reported complaints | Effect |
|---|---|---|---|---|
| Watch | ≥2% | ≥1% | ≥0.1% | Review the sender |
| Throttled | ≥5% | — | — | Half the daily limit, double the minimum interval |
| Paused | ≥8% | ≥2% | ≥0.2% | Hold cold sending |

The highest applicable band wins. Domain and warmup issues can also trigger watch. Confirmed hard bounces and complaints use unrounded counts for decisions. Previously unclassified bounces still contribute to the total. The dashboard shows a dash when there is no complaint report. Demail has no complaint feed for Google, Microsoft or generic SMTP.

- **Stepping.** A worse band applies at once. A better one is reached one band at a time, and only after 24 hours in the current band. Follow-ups stay pinned to their mailbox and wait while it is paused.
- **Events.** Bounce notices read from connected mailboxes and Resend webhooks write `delivery_events`. A confirmed permanent failure for the matched recipient also suppresses the address. Gmail and Microsoft do not report spam complaints, so complaints are only observable for Resend senders.
- **Bounce details.** Mailbox sync stores a cause label when it recognizes a delivery status or diagnostic field in a single report block in the plain-text body. Folded diagnostic lines are bounded before classification. The labels are `recipient_invalid`, `mailbox_full`, `reputation_block`, and `transient`. For Gmail, Microsoft Graph and IMAP, a notice without machine status fields can also use its quoted server reply when a single failed recipient matches the contact. Ambiguous or unclassified reports record `Delivery failure`.
- **Resend webhook.** In the Resend dashboard add a webhook at `<NEXT_PUBLIC_APP_URL>/api/webhooks/resend` for `email.bounced` and `email.complained`, then set `RESEND_WEBHOOK_SECRET` to its signing secret. The Svix signature is verified and timestamps older than 5 minutes are rejected.
- **Domain checks.** `/app/deliverability` lists the domains of your mailboxes and any you add. `/api/cron/domains` rechecks each one every 24 hours, and Check now runs it at most once a minute per domain. SPF passes with a single record that ends in `~all` or `-all` and includes the provider (Google, Microsoft). DMARC needs a `v=DMARC1` record with a policy. The page shows the records to publish, merging the provider include into an existing SPF record.
- **DKIM caveat.** The DKIM selector is chosen by the provider and cannot be discovered from DNS. The check tries `google`, `selector1`, `selector2`, `resend` and the selector you set, and reports unknown when none answers.
- **Blocklist monitoring.** `/api/cron/dnsbl` runs every 30 minutes from `schedule.sql` (job `demail-dnsbl`). It looks up the stalest sending domains and verified portal domains (at most 15 per run, each at most every 12 hours, with a 3 second timeout per lookup) on Spamhaus DBL, SURBL and URIBL, and stores one result per domain and list on `/app/deliverability`. Only a plain "no such name" counts as clean. A timeout, a resolver error, a refusal answer (`127.255.255.x`, `127.0.0.1` on SURBL and URIBL, `127.0.1.255` on Spamhaus) or an answer outside `127.0.0.0/8` shows as unknown and is never read as a listing. Public resolvers shared by many tenants are often refused by these lists, so unknown is common on shared hosting. A domain with a listing gets a finding card on the page. Barracuda lists IP addresses only, and Demail does not know the sending IP of a Google, Microsoft or Resend mailbox, so no IP lists are queried. A custom tracking domain does not exist yet, so the portal domain is the only non-sending hostname checked.
- **Auto-pause.** Off by default, per workspace. An owner or admin turns it on under Blocklists. While a sending domain is listed, the sender skips the mailboxes on that domain for cold sending (warmup and reply sync are untouched), and the page shows the reason and a Resume sending button. Resuming keeps the domain sending until a listing that starts later. A pause is not lifted when the listing clears, so a person decides.

## Warmup

In Mailboxes, admins and owners can enable the generated filter tag or save a custom one. Custom tags use 6 to 40 letters, digits, spaces, hyphens or underscores and must avoid words that describe the mail as warmup or a test. Update any mailbox filter that uses the old tag after saving a replacement. Apply migration `20260101005200_custom_warmup_filter_tags.sql` before using custom tags.
Warmup sends ordinary conversations between the mailboxes of one workspace: Google, Microsoft, and SMTP with IMAP. Turn it on per mailbox on the Mailboxes page. It needs at least two active mailboxes with warmup on. Placement results describe what happened to the mail. Nothing here guarantees inbox placement or improves a sender reputation.
- **How it works.** `plan_warmup_jobs()` runs every 5 minutes from `schedule.sql` and plans the day's start jobs for each mailbox at random times inside its workday. `/api/cron/warmup` runs every minute, claims due jobs with `FOR UPDATE SKIP LOCKED` and executes them. A start job picks a partner among the other enabled mailboxes, avoiding the last 5 partners, and a hand-written conversation neither mailbox saw in the last 60 days, falling back to the least recently seen one. Mail goes out through the mailbox's own Gmail API, Graph API or SMTP server as plain text with no tracking and no unsubscribe footer.
- **Ramp.** 10 messages a day on the first day, plus 1 a day, up to 40. A mailbox assigned to an active campaign gets a warmup target of at most 5 per day. About 60% of the day's volume starts threads and replies make up the rest. A throttled mailbox halves the target and holds the ramp, and a paused one sends nothing. If warmup was off for more than 7 days the ramp restarts. Apply `20260101005300_warmup_campaign_cap.sql` before deploying the capped planner and worker together.
- **Placement holds.** A warmup message recorded in spam holds its sender's ramp for 72 hours from the placement check. Overlapping holds run together and the ramp resumes from the held level. One spam placement in the last 48 hours also cuts the target by 25% while the mailbox is Healthy, rounded to the nearest whole message with a minimum target of one. Mailboxes and Deliverability show the adjusted target; Deliverability shows when an active placement hold ends.
- **Workday.** Monday to Friday, 09:00 to 17:30 in the mailbox timezone by default, skipping 12:00 to 13:00. At least 4 minutes pass between two warmup sends from one mailbox. Change the hours and timezone on the Mailboxes page.
- **Replies.** Minutes after each send a check job looks for the message in the recipient mailbox (up to 5 tries, 5 minutes apart) and records inbox, spam, other or missing. When it arrived the recipient replies with probability 0.7 (first reply) or 0.5 (later ones), 45 minutes to 5 hours later and inside its own workday. Threads have four turns.
- **SMTP mailboxes.** They need an IMAP server, because warmup reads the mailbox to see where mail landed. IMAP checks cover the inbox and the spam folder. Apply `20260101009100_warmup_smtp.sql` to enable them; until then turning warmup on for one says it is not available yet.
- **Language.** Each mailbox warms in English or Hungarian. Two Hungarian mailboxes write to each other in Hungarian, every other pair uses English.
- **Spam handling.** A message found in the spam folder of a Microsoft or IMAP mailbox is moved to the inbox. Gmail needs the `gmail.modify` scope, which Demail does not request, so Gmail only records placement. If 30% or more of at least 10 checked messages from a mailbox landed in spam over 7 days, its health band is at least Watch.
- **What is not sent.** Warmup mail never describes itself, carries no shared footer and no fixed subject prefix. Every message passes a wording check before sending. It is never sent to contacts and never to a mailbox of another workspace or a Resend sender.
- **Filter tag.** Off by default. When you turn it on for a mailbox, the warmup mail it receives ends with a random tag such as `dm-k3f9x2ab`, unique to that mailbox, so you can filter it. Turning it off keeps the tag for later. The Mailboxes page shows the Gmail filter (Has the words: the tag, Skip the Inbox, Never send to spam) and an Outlook rule hint. Nothing else carries the tag.
- **Provider limits.** Warmup volume counts toward Gmail and Microsoft sending limits in addition to the cold daily limit of the mailbox.
- **Library edits.** A conversation's key comes from its theme, subject and first message. An edited conversation keeps its old key in `previousKeys`, so threads in flight on it continue and the 60 day repeat window still holds.
- **Generated threads.** With `WARMUP_GENERATED_CONTENT=true`, an owner or admin of an AI-enabled workspace can generate a thread from Settings, AI. Generation and review use the workspace's normal AI limits. Duplicate subjects or openings, invalid wording and threads that fail review are discarded. The worker draws from the workspace bank and hand-written library together using the same repeat window. Apply `20260101005500_warmup_content_bank.sql` and deploy bank-aware workers before enabling the setting. To roll back, first clear the setting and let generated threads finish with a bank-aware worker.
- **Self-hosted limit.** An instance only warms between its own mailboxes in one workspace. A shared public pool is left for later.

## Languages

The interface comes in English and Hungarian. The language is the `demail_locale` cookie, set by the EN and HU switch in the app sidebar and on the sign-in, sign-up, onboarding and unsubscribe pages. Without the cookie, the browser language decides, and English is the default.

- Catalogs: `src/lib/i18n/en.ts` (every key) and `src/lib/i18n/hu.ts` (formal Ön register). A key missing from Hungarian falls back to English.
- Server components: `const t = await getT()` from `@/lib/i18n/server`. Client components: `useT()` from `@/lib/i18n/client`. Placeholders look like `{name}`.
- `npm test` fails when `hu` lacks an `en` key, has an unknown key, changes a placeholder or uses a dash (`tests/unit/i18n.test.ts`).
- AI: reply classification knows Hungarian cues. `stepDraftMessages` and `replyDraftMessages` take an optional `language` (`"en"` or `"hu"`). Campaigns do not store a language yet, so the campaign pages do not pass it.

Translated: sign-in, sign-up, onboarding, the sidebar, workspace home, contacts (list, detail, import, new), segments, campaigns (list, new, detail, review, rules, winner promotion), unibox (list, thread, compose), forms (list, builder, submissions, hosted form chrome and confirm page), mailboxes, suppression, deliverability, settings (members, AI, CRM, branding, enrichment, setup health), website, agency, invite, agency invite, connect, unsubscribe, error, not-found and loading pages.

Not translated yet: error messages that server actions return in the page address (for example validation and provider errors), the setup health check labels and hints, the scheduler job names, the DNS record notes on the deliverability page, the form consent text and field labels (written by the form owner), the browser tab titles set through page metadata, and emails sent by the app.

## Roles, audit log and two-factor

- **Roles.** Owner, admin, member and viewer. A viewer reads everything in the workspace and changes nothing. The database enforces it: every insert, update and delete policy that used `is_org_member` now uses `can_write_org`, which is true for owner, admin and member only. Owners and admins invite someone as a viewer or change a member to viewer on Settings, Members. The UI hides write actions for viewers and shows a read-only note. A table added after migration `20260101004510` must use `can_write_org` in its write policies.
- **Audit log.** `audit_events` holds who did what in a workspace: member invited or role changed, sender added or removed, campaign launched or paused, AI key set or removed, sending domain added, checked or removed, portal domain and CRM changes, and security settings changes. Rows carry the action, target, a small metadata object (secret-looking keys are dropped before writing), and the network prefix of the caller (/24 for IPv4, /48 for IPv6, never the full address). Only the service role inserts; members cannot update or delete rows. Owners and admins read them at `/app/settings/audit` with an action filter and "Older events" paging. Not yet written: member removal (there is no screen for it), and workspace export. API keys and webhooks are described below.
- **Retention.** 365 days by default, 30 to 3650 per workspace (owners, on the audit page). `purge_audit_events()` runs in the daily `demail-purge` job.
- **Two-factor.** `/app/settings/security` enrolls an authenticator app through Supabase Auth MFA (QR code, verify, remove). Demail stores no two-factor secret. Enable MFA (TOTP) in the Supabase project settings first. An owner can require two-factor for the workspace (off by default): a member without a verified factor is shown the enrollment step instead of the app, a member with one is asked for a code, and the database refuses writes from a session below `aal2` while the requirement is on.
- **Limit.** Agency staff are held to the client workspace's two-factor requirement too. The setting hides pages but does not block reads at the database; writes are blocked.

## Testing

```bash
npm test            # run everything once (about 3 seconds)
npm run test:watch  # re-run on save
```

No test needs a running service: no Postgres server, Redis, Docker or network. CI can run them as they are.

- `tests/unit/` holds tests of pure modules (verification syntax, segment rules, merge fields, input validators, send windows, branching, ramp-up, holidays, sender matching, enrichment logic, language catalogs).
- `tests/db/` holds database tests. `tests/db/harness.ts` boots an in-process Postgres (`@electric-sql/pglite`) and applies every file in `supabase/migrations` in order, once per test file.
- The harness stubs what Supabase provides: the `anon`, `authenticated` and `service_role` roles, `auth.users` with `auth.uid()`, `auth.role()` and `auth.jwt()` (driven by the session settings `request.jwt.claim.*`), the `storage` schema with a `buckets` table, no-op `vault`, `cron` and `net` schemas, the `supabase_realtime` publication and Supabase's default grants on `public`. `create extension` lines are stripped (pgcrypto is loaded for you).
- `tests/db/rls.test.ts` checks every public table has row level security on, no trigger function can be executed by `anon` or `authenticated`, and every table with an `organization_id` hides another workspace's rows from a second user and from `anon`. A new table is covered the moment its migration exists.
- `vitest.config.mts` maps `@/` to `src/` and replaces `server-only` with an empty stub.

To add a database test, create `tests/db/<name>.test.ts`:

```ts
import { afterAll, beforeAll, expect, test } from "vitest";
import { asRole, createDb, createOrg, createUser, expectDenied, type Db } from "./harness";

let db: Db;
beforeAll(async () => { db = await createDb(); });
afterAll(async () => { await db.close(); });

test("a stranger cannot rename a workspace", async () => {
  const { orgId } = await createOrg(db);
  const stranger = await createUser(db);
  await asRole(db, "authenticated", stranger, () =>
    expectDenied(db.query("update public.organizations set name = 'x' where id = $1", [orgId])));
});
```

`asRole(db, role, userId, fn)` runs `fn` as that role and user, then resets. `createOrg` goes through the real `create_organization` RPC. `expectDenied` passes on an error or on a statement that touches no rows. Statements run as the database owner outside `asRole`, so use that for seeding.

## Design decisions

- **Directory name.** The rewrite lives in `demail-next/` next to the Go code, as its own pnpm project with its own lockfile.
- **Scheduling split.** Vercel Hobby cron runs at most once a day, so it cannot drive sending. Supabase `pg_cron` runs every minute and calls the app through `pg_net`. The URL and secret sit in Supabase Vault and are set by `schedule.sql`, never by a migration. `vercel.json` keeps a daily call as a fallback. Edge Functions and a queue extension are not used, because sending shares code with the app and a claimed queue table is enough.
- **Long-lived connections.** IMAP IDLE cannot run on Vercel or Supabase Edge Functions. SMTP and IMAP mailboxes therefore send and read in short sessions inside the cron ticks, and the optional `poller/` service adds IDLE for instant replies.
- **Mailbox encryption.** OAuth tokens are sealed in the app with AES-256-GCM using `MAILBOX_ENCRYPTION_KEY` and stored in `mailbox_credentials`, a table with row level security, no policies and no grants for signed-in users, so only the service role reads it. Supabase Vault was not used: it needs one RPC per read and is awkward to dump and restore for self-hosts, while here a database dump alone is useless without the key. Resend-only installs need no key.
- **Polling over push.** Gmail watch needs a Pub/Sub topic and a renewal every 7 days, and Graph subscriptions need a public validated webhook renewed every 3 days. Both work against a free, easy install, so replies are polled. Push could be added later as an accelerator.
- **Cron split.** Work that needs the app (mail APIs, tokens) is an HTTP job: `demail-send`, `demail-sync`, `demail-warmup` and `demail-ai` every minute, `demail-crm` every 5 minutes and `demail-domains` hourly, each bounded to stay under the 60 second Vercel Hobby limit. Work that is only SQL (`demail-health` every 5 minutes, `demail-purge` daily) runs inside Postgres with no HTTP call. Vercel keeps its two daily fallback crons and no more. An existing install re-runs `supabase/setup/schedule.sql` to add `demail-ai` and `demail-crm`; without them, reply classification and scheduled HubSpot sync stay idle, while AI drafts and Sync now still work.
- **Realtime.** `threads` and `thread_messages` are in the `supabase_realtime` publication. The unibox subscribes and refreshes the page at most once a second. Row level security decides what each user receives.
- **Sender model.** One Resend key per instance. A mailbox row is a sender identity, not a credential store.
- **Forms spam protection.** Every hosted form has a honeypot and a signed fill-time token, optional Cloudflare Turnstile that fails closed, and per-address and daily limits enforced in `submit_form`, which takes the workspace from the form row and stores no IP address. Turnstile needs no new dependency and stays off until both keys are set.
- **Agency access.** Agency staff reach a client through the same `is_org_member` and `has_org_role` checks every policy already uses, with their agency role. A workspace joins an agency only when the agency creates it or its owner accepts an invitation through `accept_agency_attach`, and branding is read through `workspace_branding`, which answers only to those who can open the workspace.
- **Attach consent.** An existing workspace joins an agency only through `accept_agency_attach`, called by a direct owner of that workspace with a single-use invitation token. The organizations trigger allows the change only while that function marks the workspace, so no other path can attach one.
- **Shared limits.** Pools and caps are counted per UTC calendar month from `messages` and `ai_usage`, with caps keyed by the client and its current agency. Sharing the agency AI key is off by default because the agency's provider bills those calls; calls with it are recorded with source `agency`.
- **Connect links.** A link holder has no session, so the two OAuth callback paths are not forced through sign-in; the callback checks the session and role for member flows and the link from the sealed cookie for link flows. `consume_connect_link` takes one use atomically before the mailbox is stored, and the lookup and consume functions run only with the service role.
- **Portal domains.** A portal hostname is trusted only after its owner publishes a TXT record and the service role stores the result; members can insert only the workspace and hostname and cannot update a row. The app never calls a hosting or DNS API, so adding the hostname to the hosting project and to Supabase Auth Redirect URLs stays a manual operator step that costs nothing. An allowlisted redirect URL lets whoever controls that hostname receive Supabase Auth links for any user, so the operator adds it only for trusted agencies and removes it when the domain goes away.
- **Tenant isolation.** Every organization-owned table has `organization_id`, row level security and composite foreign keys, so a row cannot reference another workspace. Server Actions never take the workspace from form data. Agency staff reach client rows through `is_org_member` and `has_org_role`, which also accept a member of the client's agency, so no policy names agencies itself. Members can only rename a workspace; agency fields change only through security definer functions. Trigger functions run only as triggers and no signed-in or anonymous user can call them. The service role key is used only in `src/lib/supabase/admin.ts`.

## Rotating the unsubscribe signing key

The browser confirmation and one-click endpoint accept legacy links and purpose-signed `v2` links. Legacy links keep their existing key rules. New `v2` links expire after 365 days. Under a verify-only key, they work until the earlier of the token expiry and the configured key cutoff. Switch issuance to `v2` only after staging both readers across the fleet and rollback deployments. Leave both readers in place when switching issuance back.

Keep `UNSUBSCRIBE_SECRET` at its existing value. It also backs tracking, hosted forms, and website tracking. Rotate only the dedicated unsubscribe key:

1. Deploy code that supports both keys across all senders and unsubscribe endpoints. Keep the current signer and set `UNSUBSCRIBE_SIGNING_SECRET_PREVIOUS` to the prospective signing key, with a cutoff that extends beyond the planned rollout and rollback window.
2. Once all instances accept both keys, set `UNSUBSCRIBE_SIGNING_SECRET` to the prospective key and `UNSUBSCRIBE_SIGNING_SECRET_PREVIOUS` to the old signer. The old signer is `UNSUBSCRIBE_SECRET` if no dedicated key was set before. Set the cutoff for accepting links signed by the old key, then redeploy.
3. For rollback during rotation, use the staged deployment from step 1 while its cutoff still allows links signed by the prospective key. At the old key cutoff, old browser and one-click links stop verifying with the active configuration. Remove the read-key settings when the overlap ends.

Each deployment supports one verify-only key. An incomplete or invalid read-key configuration disables it.
Setup Health shows whether a configured verify-only key is active and flags incomplete settings or a passed cutoff. It never displays a key value.

### Short unsubscribe tickets

Apply migration `20260101005000_unsubscribe_tickets.sql`, re-run `supabase/setup/schedule.sql` to add ticket cleanup to the daily purge, and deploy the readers before enabling `UNSUBSCRIBE_TOKEN_FORMAT=ticket`. Keep the prior issuance setting while provisioning rollback-capable readers. Ticket URLs use a 22-character opaque value and expire 365 days after the server first stores the digest. The table stores the workspace, contact reference, and expiry alongside the digest.

Ticket-mode retries reuse the persisted link when the mode and `UNSUBSCRIBE_SECRET` stay stable. Pause and drain outstanding sends before switching issuance mode. Creation is available for steps whose enrollment creation or last successful send was within 365 days. An existing unexpired ticket remains usable on retries and from both unsubscribe endpoints. See the [token rollout](docs/port-map/UNSUBSCRIBE_ROLLOUT.md) for rollback details.

## Rotating the mailbox encryption key
1. Set `MAILBOX_ENCRYPTION_KEY_PREVIOUS` to the current key.
2. Set `MAILBOX_ENCRYPTION_KEY` to a new value from `openssl rand -base64 32` and redeploy. Mailboxes do not need reconnecting, because opening a value tries both keys.
3. Each mailbox is rewritten under the new key the next time its token refreshes (about hourly while it is used).
4. Remove `MAILBOX_ENCRYPTION_KEY_PREVIOUS` once every connected mailbox has synced or sent since step 2.
If the key is lost and there is no previous key, stored tokens cannot be opened and each mailbox must be reconnected.

## Known limitations
- SMTP and IMAP mailboxes use passwords or app passwords only (no XOAUTH2), do not copy sent mail to a Sent folder, and require IMAP for warmup.
- Only replies to Demail campaign mail (and mail sent from the unibox) are stored. The rest of a connected inbox is never read into the database.
- Supabase Realtime on the free tier allows 200 concurrent connections, and each open unibox tab uses one.
- Microsoft Graph accepts no `List-Unsubscribe` header, so Microsoft mail carries only the footer unsubscribe link.
- Google treats Gmail scopes as restricted: an unverified app is limited to 100 users and refresh tokens expire after 7 days while the app is in Testing.
- Losing `MAILBOX_ENCRYPTION_KEY` means every OAuth mailbox must be reconnected.

- Reply detection polls, so a reply can take up to a minute (active campaigns) or ten minutes (idle mailboxes) to be seen.
- Resend free allows 100 mails a day and 3000 a month, and the instance cap follows that.
- Vercel limits function time, so each tick sends a small batch. Raise `SEND_BATCH_SIZE` only on a plan with longer limits.
- Warmup only runs between mailboxes of one workspace on this instance, and Gmail mail found in spam is not moved because that needs the `gmail.modify` scope.
- Supabase free projects pause after inactivity, which also pauses the scheduler.
- HubSpot is the only CRM, and sync is one way per data type: contacts come from HubSpot, replies go to HubSpot. Unsubscribes and sent mail are not pushed.
- Without `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`, hosted forms rely on the honeypot, the fill-time token and the rate limits, which slow automated spam but do not stop a determined sender.
- After a rollback to the release before agencies, agency staff keep database access to client rows, but the switcher lists only direct memberships and branding is not shown until you upgrade again.
- An agency send pool or client send cap can be overshot by at most one send batch when two scheduler ticks overlap.
- A custom portal domain needs the operator to add each hostname to the hosting project and to Supabase Auth Redirect URLs by hand. Sessions do not carry over between the portal hostname and the main address, Google and Microsoft mailboxes are connected from the main address only, and Supabase Auth emails are not branded.
- Form file uploads are checked for type and size but not scanned for malware, and a failed upload after a successful submission keeps the submission with the file marked failed. Form mail needs a connected mailbox and is limited by that mailbox's daily limit.
- A condition is checked once, when the contact reaches it, and its targets only move forward, so a sequence cannot loop back or re-check a condition later.
- Migrations were checked against an in-memory Postgres, not a live Supabase project. The `schedule.sql` extensions run for the first time in your project.

## License

Apache-2.0, see the root `LICENSE`. Attribution is in the root [NOTICE](../NOTICE).

## Connect an MCP client

Use a remote MCP client that supports Streamable HTTP and custom authorization headers.

1. In Demail, open **Settings → API** and create a workspace API key with the scopes your client needs. For a first check, use `mailboxes:read` and `campaigns:read`.
2. Point the client at `https://<your-demail-host>/api/mcp` and configure `Authorization: Bearer <workspace-api-key>` in the client's credential settings.
3. Refresh the client's tool list. Start with `mailbox_readiness`, `list_campaigns`, or `inspect_campaign_launch`.

### Plan and resume the first sequence

Call `plan_campaign_sequence` with `campaigns:read` or POST the same JSON to `/api/v1/campaigns/plan`. Begin with `{"locale":"hu","goal":"meeting"}`. Both English and Hungarian support `meeting`, `intro` and `followup`. Use follow-up copy only for someone who expressed interest. Ask for the missing facts and repeat the request with `answers` containing each exact `field` and its verified `value`. Review the sample previews and check claims. The preview ignores idempotency headers and does not save a draft.

After approval to prepare the campaign, create a draft with a stable key. Repeat the brief with `campaign_id` and the same answers. For `next_step`, review the single proposed `append_campaign_step` call. It requires `campaigns:write`. Keep the same workspace API key and returned arguments across retries. Recheck after each append. Stop if the position fails to advance, the draft differs or the campaign is no longer a draft. Do not retry under a different key. The comparison is a read and does not lock the campaign. Use one editor at a time.

`sequence_complete` confirms only the email and wait sequence. Check mailbox readiness, assign an approved sender, enroll permitted contacts, preview personalization, then call `inspect_campaign_launch` for the dashboard handoff. A human approves launch.

Tool discovery reflects the key's scopes. Draft and contact writes need the corresponding write scopes and the key creator must still be able to write. Use a fresh idempotency key for each new action and repeat the same key and arguments when retrying it. Draft creation and settings updates preserve the campaign's sending state.

Use `enroll_campaign_contacts` with `campaigns:write` to enroll up to 1,000 contact IDs in a draft or paused campaign. The result gives the number of unique IDs requested and the number newly enrolled. Unsubscribed, suppressed, invalid, foreign and previously enrolled contacts are skipped. Use `list_campaign_enrollments` to verify the result.

## Public API and webhooks

Owners and admins create keys at `/app/settings/api`. A key looks like `dml_<8 chars>_<secret>`. The secret is shown once and only its SHA-256 is stored; no signed-in user can select it. Each key has scopes (`contacts:read|write`, `labels:*`, `campaigns:*`, `suppression:*`, `mailboxes:read`; a write scope includes the read) and belongs to one workspace. Send it as `Authorization: Bearer <key>`.

- **One workspace helper.** Every query in `/api/v1` goes through `scopedDb` (`src/lib/api/scope.ts`), which adds `organization_id = <the key's workspace>` to every select, update and delete and overwrites it on insert. Keys are compared by hash in constant time, and a wrong, unknown and revoked key all answer the same 401.
- **Routes.** `GET/POST /api/v1/contacts`, `GET/PATCH/DELETE /api/v1/contacts/{id}`, `GET/POST /api/v1/labels`, `GET/POST /api/v1/campaigns`, `GET/PATCH /api/v1/campaigns/{id}`, `POST /api/v1/campaigns/{id}/pause|resume`, `GET/POST /api/v1/suppression`, `GET /api/v1/mailboxes` and `GET /api/v1/mailboxes/readiness` (read only, no credentials). The OpenAPI 3.1 document at `/api/v1/openapi.json` takes its request bodies from the same zod schemas the routes validate with.
- **Shape.** Lists return `{data, pagination: {limit, has_more, next_cursor}}`, ordered by creation time, limit 1 to 200 (default 50). A bad `limit` or `cursor` is 400 (`invalid_limit`, `invalid_cursor`). Errors are `{error: {code, message, request_id}}` with the id also in `x-request-id`.
- **Contact labels.** With `contacts:write`, send `POST /api/v1/contacts/{id}/labels/{labelId}` to assign an existing label or `DELETE` on the same path to remove it. Both take UUIDs in the path and require an existing contact and label in the key's workspace. Success is 204, including repeat assignment and removal. A contact or label unavailable to the key returns 404 `not_found`.
- **Campaign inspection.** Use `GET /api/v1/campaigns/{id}/readiness` with `campaigns:read` or MCP `inspect_campaign_launch` for aggregate audience, sender, policy and copy checks. The [operator guide](docs/port-map/FIRST_SALE_RELEASE_RUN.md#inspect-without-launching) covers the read-only CLI and human approval.
- **Campaign settings.** With `campaigns:write`, `POST /api/v1/campaigns` creates a draft and returns 201. Supply `name` and any optional settings. `PATCH /api/v1/campaigns/{id}` returns 200 and accepts any nonempty subset of `name`, `timezone`, `send_days`, `send_start`, `send_end`, `track_opens`, `track_clicks`, `stop_on_reply`, `skip_holidays` and `esp_matching`. Send times use local `HH:mm` and the end must be later than the start. `send_days` is a 0–127 bitmask with Sunday at bit 0. Omitted settings use the database defaults on create, including UTC, Monday to Friday and 08:00–18:00. A campaign unavailable to the key returns 404. Manage campaign state, steps and senders through their existing controls.
- **Idempotency.** POST and PATCH accept `Idempotency-Key` (1 to 128 printable characters). A retry with the same key and body replays the first answer (`idempotent-replay: true`); the same key with another body is 422 `idempotency_key_reused`. Records are retained for at least 24 hours. A matching request returns 409 while its claim is running or its outcome is uncertain. Check the resource before issuing a new key after an uncertain outcome.
- **Rate limit.** 120 requests a minute per key (SQL counter, `api_rate_buckets`); over it is 429 with `Retry-After`.
- **Webhooks.** `/app/settings/webhooks` adds https endpoints. Private, loopback, link-local and credentialed URLs are refused when saved, and the host is resolved again before every send. Events: `contact.created`, `reply.received`, `email.bounced` (a recorded bounce), `campaign.completed`, `unsubscribe`. Database triggers queue them (ids and addresses only, no message bodies). `/api/cron/webhooks` (job `demail-webhooks`, every minute, heartbeat `webhooks`) sends 25 per run with a 10 second timeout and no redirects. Each request has `Demail-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`; reject it when `t` is more than 5 minutes old. A failure retries after 1 min, 5 min, 30 min, 2 h, 6 h, 12 h and 24 h, then the delivery is marked dead. Deliveries are kept 14 days.
- **Transport.** Each delivery resolves the endpoint and connects only to validated public addresses. HTTPS certificate verification uses the configured endpoint hostname, and the 10 second deadline covers DNS through response headers. The two settings pages are in English only.

### Review an uncertain campaign send

Use the MCP tool `list_campaign_sends_needing_review` and check the matching provider record. Pause the campaign. A current workspace owner or administrator can use an API key with `campaigns:write` to call `POST /api/v1/campaigns/{id}/send-review/{messageId}` after the attempt and any enrollment lease have aged out. Submit `outcome` and a provider evidence `reference`. For `sent`, also submit the provider-confirmed `rfc_message_id` and `sent_at`. For `not_sent`, obtain positive evidence of rejection or non-delivery from the provider. The resolution and evidence reference are audited. Resume the campaign separately after checking its readiness.

## Manual invoice orders

Apply migration `20260101009500_outreach_orders.sql` before deploying this version. The table is additive. On rollback leave it in place and keep processing existing requests. Workspace exports include the commercial history without account emails. Imports do not recreate paid orders. An optional `DEMAIL_SUPPORT_CONTACT` accepts a public email or HTTPS support page for the landing page and billing settings.

A direct owner can open Settings → Plan and invoices after email confirmation. Check the workspace name, price and sending requirements. Request the invoice once. The request ID and status remain visible on that page. Continue setup to connect SMTP and IMAP, send a controlled test, and verify a reply stops the sequence. Signup and invoice requests do not collect payment.

**Operator procedure.** Review the queue daily from a private terminal in `demail-next` using an authenticated Supabase CLI with `db query --remote` support. Replace PROJECT_REF with the intended project reference and ID with one request UUID.

```sh
node scripts/outreach-orders.mjs PROJECT_REF list
node scripts/outreach-orders.mjs PROJECT_REF show ID
```

The list omits names and email addresses. The detail view and update prompts show the workspace and requester's current email. Treat both as untrusted customer data. To record a change, replace `show` with `invoiced` after issuing the invoice, `paid` after settlement, `cancelled` for an unpaid request or `closed` after expiry. Review the project and order and type the requested confirmation. These commands only update the record. Check `show` after an interrupted operation.

The following SQL is an alternative for operators using the private SQL editor. No automatic notices are sent. Check the owner and company independently, confirm the applicable price, billing details, support channel and sending limits, and issue the invoice through the business's invoicing system. Keep payment details out of Demail. Treat customer-provided text as untrusted. Never share the queue with other customers.

```sql
select o.id, o.created_at, o.status, o.amount_usd, o.days, w.name, u.email,
       u.email_confirmed_at, m.role, o.paid_at
from public.outreach_orders o
join public.organizations w on w.id = o.organization_id
left join auth.users u on u.id = o.requested_by
left join public.organization_members m on m.user_id = o.requested_by and m.organization_id = o.organization_id
where o.status in ('requested','invoiced','paid')
order by o.created_at;
```

Run only the relevant statement for the reviewed request, substituting its UUID. Expect exactly one returned ID. Only record payment once funds have settled. The service period begins at that confirmation. For a cancelled unpaid request set status to 'cancelled' with the exact ID and current unpaid status. There is no auto-renewal. Close expired periods to accept a new request. These are service records, with access and sending limits managed separately. They do not enforce a paywall.

```sql
update public.outreach_orders set status='invoiced'
where id='<request-id>' and status='requested' returning id;

update public.outreach_orders set status='paid', paid_at=now()
where id='<request-id>' and status='invoiced' returning id;

update public.outreach_orders set status='closed'
where id='<request-id>' and status='paid'
  and paid_at + days * interval '24 hours' <= now() returning id;
```

## Plan mailboxes

Open Mailboxes → Plan mailboxes or follow the [CLI and Claude instructions](docs/port-map/HOSTED_MAILBOXES.md). This read-only check previews addresses, returns a workspace TXT challenge and checks public DNS. Create the inboxes with your provider before connecting them.
