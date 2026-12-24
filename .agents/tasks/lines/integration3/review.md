# Integration 3 review (dnsbl, sending, enrichment)

Checked: RLS on every new table, grants on every new function, sealed keys, provider URLs, DNSBL verdicts, opt-in defaults, ramp limit order.

Fixed in the second commit (small):
- `stamp_mailbox_ramp()` was callable by anon and authenticated through RPC. Revoked.
- anon kept default table grants on four enrichment tables. RLS already returned no rows. Revoked.

Open, not blocking:
1. Provider URL check (`assertPublicHost`) resolves DNS, then `fetch` resolves again. A DNS rebind between the two could reach a private host. Same shortcut as the AI provider. Pin the resolved address when both are hardened together.
2. Enrichment bulk and segment buttons are open to every workspace member, not only owner and admin. They are capped at 20 contacts per click and by the daily cap, and are off until an admin enables enrichment.
3. `recipient_hosts` does an MX lookup for each new recipient domain on a campaign with sender matching on. It is bounded by a 3 s timeout and a 30 day cache, but the domain comes from imported contacts.
4. DNSBL checks use the app host's resolver. Spamhaus refuses public resolvers (answer 127.255.255.x), which is shown as unknown, so a Vercel resolver may give "unknown" for every domain. Set `DNSBL_ZONES` or a private resolver if that happens.
5. Barracuda is not queried (IP lists only).
6. Logic is untested beyond `enrichment:check`: DNSBL verdicts, ramp, holidays and ESP choice have no unit tests. SQL behaviour was checked on pglite only.
7. No UI was opened in a browser.
