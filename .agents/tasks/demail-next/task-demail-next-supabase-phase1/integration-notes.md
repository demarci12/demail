# Integration notes, iteration 1

- `pnpm install`: up to date. `pnpm typecheck`: pass. `pnpm lint`: pass.
- pglite (with pgcrypto, stubbed auth schema and roles): all 7 migrations apply in order without error.
- RLS coverage: 12 public tables have `organization_id` (campaign_contacts, campaign_mailboxes, campaign_steps, campaigns, contact_labels, contacts, invitations, labels, mailboxes, messages, organization_members, suppressed_recipients). All 12 have RLS enabled. No public table lacks RLS.
- README: covers free-tier limits, 8-step setup, env table, local dev, and records the directory name, scheduling split and long-lived connection decisions.
- Greps: no prior product name and no em dashes under demail-next (excluding node_modules).
- Fixes needed: none. No commit made.

## Iteration 2
- Fixed: List-Unsubscribe now carries the one-click URL (/api/unsubscribe/<token>, POST handler); the footer link stays the confirmation page URL. Added oneClickUnsubscribeUrl in src/lib/unsubscribe.ts, oneClickUrl in sendMail.
- Fixed: run.ts checks the messages insert error after a successful send and logs it with the enrollment and Resend ids.
- Ran: pnpm typecheck and pnpm lint in demail-next, both clean.
- Not run: a live POST to the unsubscribe route (needs Supabase and UNSUBSCRIBE_SECRET); the route and header now share the same token and handler (applyUnsubscribe).
