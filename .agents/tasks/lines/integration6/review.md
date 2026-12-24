# integration6 review

The three lines cherry-picked with no conflicts. No code fixes were needed.

## Cross-wiring (checked in code)
- Replies from SMTP/IMAP mailboxes go through the shared sync insert into thread_messages (kind reply), so the reply trigger fires for them.
- Leads added to contacts insert into contacts, so the contact_created trigger fires.
- Viewer: lead actions, automation actions and SMTP connect check canWrite. RLS uses can_write_org on lead_searches and automations. lead_settings needs owner or admin.
- Audit: mailbox.added (smtp), automation created, enabled, disabled, deleted, hook rotated.

## Security
- RLS is on every new table. mailbox_servers, lead_credentials, lead_cache, automation_events and lead_usage give signed-in users no write. automations.hook_secret_hash is not in any grant.
- SMTP and IMAP passwords stay in sealed mailbox_credentials. Google key is sealed in lead_credentials with no grant.
- Private-host refusal: resolvePublicHost for SMTP and IMAP, isPrivateAddress for lead site reads, assertPublicDestination for outgoing webhooks. The inbound hook makes no outside call.
- Poller token: sha256 then timingSafeEqual, minimum 32 characters. Hook secret: same.
- Trigger and cron functions: revoked from public, anon and authenticated.

## Open (bigger, not fixed)
1. The inbound webhook trigger can create contacts without a per-workspace cap. Only runs are capped (2000 a day). A leaked hook URL can fill contacts. Add a daily cap.
2. Lead add-to-contacts and lead settings changes write no audit event.
3. Poller IMAP connections rely on DNS pinning by IP at connect time. A rebind between resolve and connect is not covered for the lead site reader.
4. Not tested against a real mail server. SMTP mailboxes cannot warm up.
5. schedule.sql must be re-run for demail-automations. Do not create SMTP mailboxes until every instance runs this release.
