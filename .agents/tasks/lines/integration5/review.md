# Integration 5 review

Fixed in the second commit: a write-scope API key is refused when its creator is now a viewer or no longer a member; API key and webhook changes write audit events.

Checked and fine: RLS on api_keys, api_rate_buckets, api_idempotency, webhook_endpoints, webhook_deliveries, audit_events, workspace_security; secret_hash and secret_sealed excluded from every authenticated grant; constant-time hash compare; HMAC with timestamp; SSRF guard; viewer enum value in its own migration (004500); trigger and cron functions revoked from public, anon and authenticated; webhooks job already has a heartbeat.

Open points:
- Key rate limit and last_used_at use one fixed-minute bucket per key (burst up to 2x at a minute edge).
- Webhook send resolves DNS before sending but does not pin the address (DNS rebinding window). Listed in ROADMAP.
- Viewer check on keys is app-side only; the database does not revoke keys when a role changes.
- The audit page does not yet record member removal or workspace export.
- Webhook endpoints are not auto-disabled after repeated failures.
