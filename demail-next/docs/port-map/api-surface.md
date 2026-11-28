# API surface: every REST route under `/v1` of the Go stack

Source: `internal/api/routes.go` (read in this worktree), cross-checked with `docs/public/openapi.json`. The routes were extracted by a script that follows `Group(...)`, `Use(...)` and the verb calls in order, so group middleware is attributed to each route. Counts: 932 routes under `/v1`, of which 510 match an operation in the checked-in OpenAPI file; 422 are not documented there (the summary column then shows the handler name instead). Unversioned, internal and admin routes are summarized in the last section.

## How to read the tables

- **Auth**: `session` is a dashboard sign-in only (a long-lived key never reaches it). `session/key/OAuth` accepts the dashboard session, a workspace API key (the Go stack prefixes every key with its brand, six characters including the underscore) or an OAuth access token. `key/OAuth` is the MCP route. `agency key/staff` is the agency surface. `pool token` is the linked-instance surface. `public` has no sign-in; the credential, if any, is in the path or a signature.
- **Permission**: `<member permission> / <API key scope>`. A session is checked against the first, a key or OAuth token against the second, and an OAuth token against both (the grant never exceeds the member who gave it). `member` means any signed-in member of the selected workspace. Flags `fresh-auth`, `no-OAuth`, `no-agency-key`, `no-partner` are appended where the route sets them.
- **Limit**: the rate-limit category (`read`, `write`, `bulk`, `unibox`, `analytics`, per user, per minute) or `ip` for a per-address budget on public routes. Every key also has its own per-minute cap (default 60).
- **Idem**: `yes` when the route sits under the group that runs the Idempotency-Key middleware and the verb is POST, PUT, PATCH or DELETE. The header is opt-in per request. `no` means the middleware is not mounted there; the route may still be naturally safe to retry. Not read per handler: whether each handler is retry-safe on its own (gap).
- **Request and response**: for documented operations: query names, request schema name and the first 2xx response schema name, from the OpenAPI file. For others: handler name only. Field-level shapes were not read for the undocumented routes (gap).
- **Decision**: `PORT` (same behaviour, rewritten), `ADAPT` (same job, different shape because of Supabase or Next), `IMPROVE` (port and change the ergonomics, see `g3-api-models-pkg.md` section 3), `SKIP` (not needed). The suffix is the build priority, defined in the priority list of `g3-api-models-pkg.md`. A decision is made per resource, so every row in a group carries the same one unless noted.
- In demail-next the public REST API does not exist yet. The only route handlers are cron, tracking pixels, forms, unsubscribe, website collect and the Resend webhook. Everything else is a Server Action called by the dashboard. `ADAPT` and `IMPROVE` therefore mean "expose over `/api/v1/...` as a route handler on top of the same `src/lib` function the Server Action uses".

## Totals by decision

| Decision | Routes |
|---|---|
| ADAPT P0 | 17 |
| ADAPT P1 | 179 |
| ADAPT P2 | 354 |
| IMPROVE P0 | 141 |
| PORT P0 | 3 |
| PORT P1 | 34 |
| SKIP | 204 |
| all | 932 |

## Workspace, members and invitations (`/organization`, `/invitations`)

48 routes. Decision: ADAPT P0, ADAPT P2, ADAPT P1. accept_invitation RPC exists; workspace read/update/switch; limits and transfer later; sending posture and limits, ownership transfer; members and invitations exist as RPCs; custom roles and per-member campaign/mailbox scope: demail-next has the fixed enum owner/admin/member only; leave an agency; release/leave exists in SQL; org_branding exists; workspace export and import: needs a table registry like the Go stack orgtransfer spec; workspace deletion and erasure (GDPR).

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/invitations/lookup` | public | - | ip | no | not in OpenAPI; PreviewInvitation | ADAPT P0 |
| POST | `/organization` | session | member | write | no | not in OpenAPI; CreateOrganization | ADAPT P0 |
| GET | `/organization` | session | member | write | no | not in OpenAPI; GetUserOrganizations | ADAPT P0 |
| POST | `/organization/switch/:id` | session | member | write | no | not in OpenAPI; SwitchOrganization | ADAPT P0 |
| GET | `/organization/current` | session | member | write | no | not in OpenAPI; GetCurrentOrganization | ADAPT P0 |
| GET | `/organization/current/risk` | session | member | write | no | not in OpenAPI; GetOrganizationRisk | ADAPT P2 |
| PATCH | `/organization/current` | session | manage_settings | write | no | not in OpenAPI; UpdateOrganization | ADAPT P0 |
| GET | `/organization/current/limits` | session | member | write | no | not in OpenAPI; GetOrganizationLimits | ADAPT P2 |
| GET | `/organization/members` | session | member | write | no | not in OpenAPI; GetMembers | ADAPT P0 |
| POST | `/organization/members/invite` | session | manage_team; fresh-auth | write | no | not in OpenAPI; InviteMember | ADAPT P0 |
| PATCH | `/organization/members/:id` | session | manage_team; fresh-auth | write | no | not in OpenAPI; UpdateMemberRole | ADAPT P0 |
| DELETE | `/organization/members/:id` | session | manage_team; fresh-auth | write | no | not in OpenAPI; RemoveMember | ADAPT P0 |
| GET | `/organization/members/:id/access` | session | manage_team | write | no | not in OpenAPI; GetMemberAccess | ADAPT P2 |
| PUT | `/organization/members/:id/access` | session | manage_team; fresh-auth | write | no | not in OpenAPI; SetMemberAccess | ADAPT P2 |
| GET | `/organization/access/suggested-senders` | session | manage_team | write | no | not in OpenAPI; SuggestAccessSenders | ADAPT P2 |
| GET | `/organization/roles` | session | member | write | no | not in OpenAPI; ListOrganizationRoles | ADAPT P2 |
| POST | `/organization/roles` | session | manage_team; fresh-auth | write | no | not in OpenAPI; CreateOrganizationRole | ADAPT P2 |
| PATCH | `/organization/roles/:id` | session | manage_team; fresh-auth | write | no | not in OpenAPI; UpdateOrganizationRole | ADAPT P2 |
| DELETE | `/organization/roles/:id` | session | manage_team; fresh-auth | write | no | not in OpenAPI; DeleteOrganizationRole | ADAPT P2 |
| GET | `/organization/invitations` | session | manage_team | write | no | not in OpenAPI; GetPendingInvitations | ADAPT P0 |
| DELETE | `/organization/invitations/:id` | session | manage_team | write | no | not in OpenAPI; CancelInvitation | ADAPT P0 |
| GET | `/organization/invitations/:id/link` | session | manage_team | write | no | not in OpenAPI; GetInvitationLink | ADAPT P0 |
| POST | `/organization/transfer-ownership` | session | transfer_ownership; fresh-auth | write | no | not in OpenAPI; TransferOwnership | ADAPT P2 |
| POST | `/organization/agency/leave` | session | member; fresh-auth | write | no | not in OpenAPI; LeaveAgency | ADAPT P1 |
| POST | `/organization/avatar` | session | member | write | no | not in OpenAPI; UploadOrganizationAvatar | ADAPT P1 |
| DELETE | `/organization/avatar` | session | member | write | no | not in OpenAPI; DeleteOrganizationAvatar | ADAPT P1 |
| GET | `/organization/brand` | session | member | write | no | not in OpenAPI; GetWorkspaceBrand | ADAPT P1 |
| PUT | `/organization/brand` | session | manage_settings | write | no | not in OpenAPI; UpdateWorkspaceBrand | ADAPT P1 |
| DELETE | `/organization/brand` | session | manage_settings | write | no | not in OpenAPI; ResetWorkspaceBrand | ADAPT P1 |
| POST | `/organization/brand/logo` | session | manage_settings | write | no | not in OpenAPI; UploadWorkspaceBrandLogo | ADAPT P1 |
| DELETE | `/organization/brand/logo` | session | manage_settings | write | no | not in OpenAPI; DeleteWorkspaceBrandLogo | ADAPT P1 |
| GET | `/organization/current/transfer/groups` | session | member | write | no | not in OpenAPI; GetOrgTransferGroups | ADAPT P2 |
| POST | `/organization/current/export` | session | member; fresh-auth | write | no | not in OpenAPI; CreateOrgExport | ADAPT P2 |
| GET | `/organization/current/export` | session | member | write | no | not in OpenAPI; ListOrgExports | ADAPT P2 |
| GET | `/organization/current/export/:id` | session | member | write | no | not in OpenAPI; GetOrgExport | ADAPT P2 |
| GET | `/organization/current/export/:id/download` | session | member | write | no | not in OpenAPI; DownloadOrgExport | ADAPT P2 |
| DELETE | `/organization/current/export/:id` | session | member | write | no | not in OpenAPI; DeleteOrgExport | ADAPT P2 |
| POST | `/organization/current/import/preflight` | session | member | write | no | not in OpenAPI; PreflightOrgImport | ADAPT P2 |
| POST | `/organization/current/import` | session | member; fresh-auth | write | no | not in OpenAPI; CreateOrgImport | ADAPT P2 |
| GET | `/organization/current/import` | session | member | write | no | not in OpenAPI; ListOrgImports | ADAPT P2 |
| GET | `/organization/current/import/:id` | session | member | write | no | not in OpenAPI; GetOrgImport | ADAPT P2 |
| GET | `/organization/current/danger-zone` | session | member | write | no | not in OpenAPI; GetOrganizationDangerZone | ADAPT P2 |
| POST | `/organization/current/danger-zone/delete` | session | member; fresh-auth | write | no | not in OpenAPI; ScheduleOrganizationDeletion | ADAPT P2 |
| DELETE | `/organization/current/danger-zone/delete` | session | member | write | no | not in OpenAPI; CancelOrganizationDeletion | ADAPT P2 |
| POST | `/organization/:orgId/limit-requests` | session | member | write | no | not in OpenAPI; SubmitLimitIncreaseRequest | ADAPT P0 |
| GET | `/organization/:orgId/limit-requests` | session | member | write | no | not in OpenAPI; ListOrgLimitRequests | ADAPT P0 |
| GET | `/invitations` | session | member | - | no | not in OpenAPI; GetMyPendingInvitations | ADAPT P0 |
| POST | `/invitations/accept` | session | member | - | no | not in OpenAPI; AcceptInvitation | ADAPT P0 |

## Teams (`/teams`)

7 routes. Decision: SKIP. teams are not in the feature list.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/teams` | session/key/OAuth | view_contacts / READ_CRM | write | no | List teams (200 TeamCollection) | SKIP |
| POST | `/teams` | session/key/OAuth | manage_team / WRITE_CRM | write | yes | Create a team (body: TeamCreate; 201 Team) | SKIP |
| GET | `/teams/:id` | session/key/OAuth | view_contacts / READ_CRM | write | no | Get a team (200 Team) | SKIP |
| PATCH | `/teams/:id` | session/key/OAuth | manage_team / WRITE_CRM | write | yes | Update a team (body: TeamUpdate; 200 Team) | SKIP |
| DELETE | `/teams/:id` | session/key/OAuth | manage_team / WRITE_CRM | write | yes | Delete a team (204 empty) | SKIP |
| POST | `/teams/:id/members` | session/key/OAuth | manage_team / WRITE_CRM | write | yes | Add a team member (body: TeamAddMember; 200 Team) | SKIP |
| DELETE | `/teams/:id/members/:userId` | session/key/OAuth | manage_team / WRITE_CRM | write | yes | Remove a team member (204 empty) | SKIP |

## API keys (`/api-keys`)

12 routes. Decision: IMPROVE P0. see the key table design in g3-api-models-pkg.md.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| DELETE | `/api-keys/self` | session/key/OAuth | member; no-agency-key | write | yes | Revoke own a p i key (query: reason; 200 object) | IMPROVE P0 |
| GET | `/api-keys` | session/key/OAuth | manage_apikeys / API_KEYS; no-agency-key | write | no | List API keys (query: cursor,limit; 200 APIKeyList) | IMPROVE P0 |
| POST | `/api-keys` | session/key/OAuth | manage_apikeys / API_KEYS; fresh-auth, no-OAuth, no-agency-key | write | yes | Create an API key (body: CreateAPIKey; 201 APIKeyWithSecret) | IMPROVE P0 |
| GET | `/api-keys/permissions` | session/key/OAuth | manage_apikeys / API_KEYS; no-agency-key | write | no | List available permissions (200 APIPermissionCatalog) | IMPROVE P0 |
| GET | `/api-keys/usage/summary` | session/key/OAuth | manage_apikeys / API_KEYS; no-agency-key | write | no | Usage summary (200 APIKeyUsageSummary) | IMPROVE P0 |
| GET | `/api-keys/usage/analytics` | session/key/OAuth | manage_apikeys / API_KEYS; no-agency-key | write | no | Org-wide usage analytics (query: from,to,interval; 200 APIKeyAnalytics) | IMPROVE P0 |
| GET | `/api-keys/:id` | session/key/OAuth | manage_apikeys / API_KEYS; no-agency-key | write | no | Get an API key (200 APIKey) | IMPROVE P0 |
| PATCH | `/api-keys/:id` | session/key/OAuth | manage_apikeys / API_KEYS; fresh-auth, no-OAuth, no-agency-key | write | yes | Update an API key (body: UpdateAPIKey; 200 APIKey) | IMPROVE P0 |
| DELETE | `/api-keys/:id` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | yes | Revoke an API key (query: reason; 200 APIKeyRevokeResult) | IMPROVE P0 |
| DELETE | `/api-keys/:id/permanent` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | yes | Delete an API key (200 APIKeyDeleteResult) | IMPROVE P0 |
| GET | `/api-keys/:id/analytics` | session/key/OAuth | manage_apikeys / API_KEYS; no-agency-key | write | no | Per-key usage analytics (query: from,to,interval; 200 APIKeyAnalytics) | IMPROVE P0 |
| GET | `/api-keys/:id/logs` | session/key/OAuth | manage_apikeys / API_KEYS; no-agency-key | write | no | List per-key usage logs (query: cursor,limit; 200 APIKeyUsageLogList) | IMPROVE P0 |

## Outbound webhooks (`/webhooks`)

12 routes. Decision: SKIP, IMPROVE P0. partner store webhook of the Go stack; outbox table + signed delivery cron.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| POST | `/webhooks/graphkit` | public | - | - | no | not in OpenAPI; GraphKitWebhook | SKIP |
| GET | `/webhooks` | session/key/OAuth | manage_settings / WEBHOOKS | write | no | List webhook endpoints (200 WebhookEndpointList) | IMPROVE P0 |
| POST | `/webhooks` | session/key/OAuth | manage_settings / WEBHOOKS; fresh-auth | write | yes | Create a webhook endpoint (body: WebhookEndpointRequest; 201 WebhookEndpointWithSecret) | IMPROVE P0 |
| GET | `/webhooks/event-types` | session/key/OAuth | manage_settings / WEBHOOKS | write | no | List webhook event catalog (200 object) | IMPROVE P0 |
| GET | `/webhooks/deliveries` | session/key/OAuth | manage_settings / WEBHOOKS | write | no | List webhook deliveries (query: cursor,endpoint_id,event_type,limit,status; 200 object) | IMPROVE P0 |
| POST | `/webhooks/deliveries/:deliveryId/redeliver` | session/key/OAuth | manage_settings / WEBHOOKS | write | yes | Redeliver webhook delivery (202 object) | IMPROVE P0 |
| GET | `/webhooks/throttle-drops` | session/key/OAuth | manage_settings / WEBHOOKS | write | no | List webhook drops (200 object) | IMPROVE P0 |
| PATCH | `/webhooks/:id` | session/key/OAuth | manage_settings / WEBHOOKS; fresh-auth | write | yes | Update a webhook endpoint (body: WebhookEndpointRequest; 200 WebhookEndpoint) | IMPROVE P0 |
| DELETE | `/webhooks/:id` | session/key/OAuth | manage_settings / WEBHOOKS | write | yes | Delete a webhook endpoint (204 empty) | IMPROVE P0 |
| POST | `/webhooks/:id/rotate-secret` | session/key/OAuth | manage_settings / WEBHOOKS; fresh-auth | write | yes | Rotate the signing secret (200 WebhookSecretResponse) | IMPROVE P0 |
| POST | `/webhooks/:id/verify` | session/key/OAuth | manage_settings / WEBHOOKS | write | yes | Verify webhook endpoint (202 object) | IMPROVE P0 |
| GET | `/webhooks/:id/deliveries` | session/key/OAuth | manage_settings / WEBHOOKS | write | no | List delivery attempts (query: limit; 200 WebhookDeliveryList) | IMPROVE P0 |

## Mailboxes (`/emails`, called `/mailboxes` in demail-next)

104 routes. Decision: IMPROVE P0, SKIP, ADAPT P1, ADAPT P2. rename the resource to /mailboxes; core CRUD + warmup toggles; Partnership plan (reseller) surface of the Go stack; mailbox_connect_links table exists; settings per mailbox; several already exist as server actions; OAuth popup flow already in src/lib/mail/oauth.ts and connect.ts; mailbox vendor import, CSV bulk import, whole-domain connect (E1).

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/emails` | session/key/OAuth | view_campaigns / READ_EMAILS | write | no | List mailboxes (query: q,tag,cursor,limit; 200 MailboxList) | IMPROVE P0 |
| GET | `/emails/partner` | session/key/OAuth | view_campaigns / READ_EMAILS | write | no | not in OpenAPI; WorkspacePartnerMailboxes | SKIP |
| GET | `/emails/:id` | session/key/OAuth | view_campaigns / READ_EMAILS | write | no | Get a mailbox (200 Mailbox) | IMPROVE P0 |
| PATCH | `/emails/:id` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Update a mailbox (body: MailboxUpdate; 200 Mailbox) | IMPROVE P0 |
| PATCH | `/emails/tags` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Bulk tag emails (body: object; 200 object) | IMPROVE P0 |
| POST | `/emails/bulk/delete` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Bulk delete emails (body: object; 200 object) | IMPROVE P0 |
| POST | `/emails/bulk/warmup` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Bulk warmup emails (body: object; 200 object) | IMPROVE P0 |
| POST | `/emails/bulk/status` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Bulk status emails (body: object; 200 object) | IMPROVE P0 |
| POST | `/emails/connect/smtp-imap` | session/key/OAuth | manage_emails / CONNECT_EMAILS | write | yes | not in OpenAPI; ConnectMailboxSMTP | SKIP |
| POST | `/emails/connect/smtp-imap/bulk` | session/key/OAuth | manage_emails / CONNECT_EMAILS | write | yes | not in OpenAPI; ConnectMailboxSMTPBulk | SKIP |
| POST | `/emails/connect/oauth` | session/key/OAuth | manage_emails / CONNECT_EMAILS | write | yes | not in OpenAPI; ConnectMailboxGrant | SKIP |
| POST | `/emails/connect/oauth/bulk` | session/key/OAuth | manage_emails / CONNECT_EMAILS | write | yes | not in OpenAPI; ConnectMailboxGrantBulk | SKIP |
| POST | `/emails/connect/links` | session/key/OAuth | manage_emails / CONNECT_EMAILS | write | yes | not in OpenAPI; CreateMailboxConnectLink | ADAPT P1 |
| GET | `/emails/connect/links` | session/key/OAuth | manage_emails / CONNECT_EMAILS | write | no | not in OpenAPI; ListMailboxConnectLinks | ADAPT P1 |
| GET | `/emails/connect/links/:id` | session/key/OAuth | manage_emails / CONNECT_EMAILS | write | no | not in OpenAPI; GetMailboxConnectLink | ADAPT P1 |
| DELETE | `/emails/connect/links/:id` | session/key/OAuth | manage_emails / CONNECT_EMAILS | write | yes | not in OpenAPI; RevokeMailboxConnectLink | ADAPT P1 |
| GET | `/emails/oauth-apps` | session/key/OAuth | manage_emails / CONNECT_EMAILS | write | no | not in OpenAPI; ListMailboxOAuthApps | SKIP |
| PUT | `/emails/oauth-apps/:provider` | session/key/OAuth | manage_emails / CONNECT_EMAILS | write | yes | not in OpenAPI; PutMailboxOAuthApp | SKIP |
| DELETE | `/emails/oauth-apps/:provider` | session/key/OAuth | manage_emails / CONNECT_EMAILS | write | yes | not in OpenAPI; DeleteMailboxOAuthApp | SKIP |
| GET | `/emails/allowance` | session/key/OAuth | manage_emails / READ_EMAILS | write | no | Get mailbox allowance (200 object) | SKIP |
| POST | `/emails/client-links` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | not in OpenAPI; CreateConnectLink | ADAPT P1 |
| GET | `/emails/client-links` | session/key/OAuth | manage_emails / READ_EMAILS | write | no | not in OpenAPI; ListConnectLinks | ADAPT P1 |
| GET | `/emails/client-links/:id/uses` | session/key/OAuth | manage_emails / READ_EMAILS | write | no | not in OpenAPI; ListConnectLinkUses | ADAPT P1 |
| POST | `/emails/client-links/:id/revoke` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | not in OpenAPI; RevokeConnectLink | ADAPT P1 |
| GET | `/emails/:id/track` | session/key/OAuth | view_campaigns / READ_EMAILS | write | no | Get email tracking domain (200 object) | ADAPT P1 |
| PATCH | `/emails/:id/track` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Update the tracking domain (query: domain; 200 MailboxTrackingDomain) | ADAPT P1 |
| PATCH | `/emails/:id/direct-tracking` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Update email direct tracking (body: object; 200 object) | ADAPT P1 |
| POST | `/emails/:id/track/verify` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Verify email tracking domain (200 object) | ADAPT P1 |
| POST | `/emails/:id/warmup/start` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Start warmup (200 Mailbox) | ADAPT P1 |
| POST | `/emails/:id/warmup/pause` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Pause warmup (200 Mailbox) | ADAPT P1 |
| POST | `/emails/:id/warmup/resume` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Resume warmup (200 Mailbox) | ADAPT P1 |
| POST | `/emails/:id/warmup/stop` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Stop warmup (200 Mailbox) | ADAPT P1 |
| POST | `/emails/:id/hold` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Hold email (200 object) | ADAPT P1 |
| POST | `/emails/:id/release` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Release email (200 object) | ADAPT P1 |
| POST | `/emails/:id/resume-sending` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Resume email sending (200 object) | ADAPT P1 |
| GET | `/emails/:id/auth-check` | session/key/OAuth | view_campaigns / READ_EMAILS | write | no | Check domain authentication (200 MailboxAuthCheck) | ADAPT P1 |
| POST | `/emails/:id/auth-check` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Refresh email auth check (200 object) | ADAPT P1 |
| GET | `/emails/:id/sync` | session/key/OAuth | view_campaigns / READ_EMAILS | write | no | Get sync state (200 MailboxSync) | ADAPT P1 |
| PUT | `/emails/:id/sync` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Set skipped folders (body: MailboxSyncSettings; 200 MailboxSyncSettings) | ADAPT P1 |
| GET | `/emails/:id/certificates` | session/key/OAuth | view_campaigns / READ_EMAILS | write | no | Get certificate policy (200 MailboxCertificates) | ADAPT P1 |
| GET | `/emails/:id/identity` | session/key/OAuth | view_campaigns / READ_EMAILS | write | no | Get the sending identity (200 MailboxSendIdentity) | ADAPT P1 |
| POST | `/emails/:id/identity/refresh` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Refresh the sending identity (body: MailboxSendIdentityRefreshRequest; 200 MailboxSendIdentity) | ADAPT P1 |
| GET | `/emails/:id/behavior` | session/key/OAuth | view_campaigns / READ_EMAILS | write | no | Get email behavior (200 object) | ADAPT P1 |
| PUT | `/emails/:id/behavior` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Update email behavior (body: object; 200 object) | ADAPT P1 |
| GET | `/emails/:id/behavior/plan` | session/key/OAuth | view_campaigns / READ_EMAILS | write | no | Get email behavior plan (200 object) | ADAPT P1 |
| POST | `/emails/verify` | session/key/OAuth | view_campaigns / READ_EMAILS | write | yes | Verify an email address (query: email; body: MailboxVerifyRequest; 200 MailboxVerifyResult) | IMPROVE P0 |
| GET | `/emails/:id/warmup-filter-tag` | session/key/OAuth | manage_emails / READ_EMAILS | write | no | not in OpenAPI; GetWarmupFilterTag | ADAPT P1 |
| PUT | `/emails/:id/warmup-filter-tag` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | not in OpenAPI; SetWarmupFilterTag | ADAPT P1 |
| DELETE | `/emails/:id/warmup-filter-tag` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | not in OpenAPI; ClearWarmupFilterTag | ADAPT P1 |
| GET | `/emails/:id/warmup/ban-status` | session/key/OAuth | view_campaigns / READ_EMAILS | write | no | Get warmup ban status (200 MailboxWarmupBanStatus) | ADAPT P1 |
| POST | `/emails/:id/warmup/appeal` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Submit a warmup appeal (body: MailboxWarmupAppealRequest; 200 MailboxWarmupAppealResult) | ADAPT P1 |
| DELETE | `/emails/:id` | session/key/OAuth | manage_emails / WRITE_EMAILS | write | yes | Delete a mailbox (204 empty) | IMPROVE P0 |
| POST | `/emails/:id/send` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | write | yes | Send from a mailbox (body: MailboxSendRequest; 200 MailboxSendResult) | IMPROVE P0 |
| POST | `/emails/onboarding/oauth/start` | session | member | write | no | not in OpenAPI; StartEmailOAuth | ADAPT P1 |
| POST | `/emails/onboarding/oauth/finish` | session | member | write | no | not in OpenAPI; FinishEmailOAuth | ADAPT P1 |
| POST | `/emails/onboarding/smtp-imap` | session | member | write | no | not in OpenAPI; ConnectEmailSMTPIMAP | ADAPT P1 |
| POST | `/emails/onboarding/smtp-imap/bulk` | session | member | write | no | not in OpenAPI; ConnectEmailSMTPIMAPBulk | ADAPT P1 |
| POST | `/emails/onboarding/oauth/reauth/:id` | session | manage_emails | write | no | not in OpenAPI; ReauthEmailOAuth | ADAPT P1 |
| PUT | `/emails/onboarding/smtp-imap/:id` | session | manage_emails | write | no | not in OpenAPI; UpdateEmailSMTPIMAP | ADAPT P1 |
| POST | `/emails/onboarding/smtp-imap/:id/certificates/check` | session | manage_emails | write | no | not in OpenAPI; CheckEmailCertificates | ADAPT P1 |
| POST | `/emails/onboarding/smtp-imap/:id/certificates/confirm` | session | manage_emails | write | no | not in OpenAPI; ConfirmEmailCertificates | ADAPT P1 |
| POST | `/emails/onboarding/app-password/:id` | session | manage_emails | write | no | Switch a mailbox to an app password (body: object; 200 Mailbox) | ADAPT P1 |
| POST | `/emails/imports/preview` | session | manage_emails | write | no | Preview a mailbox import (body: MailboxImportForm; 200 MailboxImportPreview) | ADAPT P2 |
| POST | `/emails/imports` | session | manage_emails | write | no | Create a mailbox import (body: MailboxImportForm; 201 MailboxImport) | ADAPT P2 |
| GET | `/emails/imports` | session | manage_emails | write | no | List mailbox imports (query: limit,cursor; 200 object) | ADAPT P2 |
| GET | `/emails/imports/:id` | session | manage_emails | write | no | Get a mailbox import (200 MailboxImport) | ADAPT P2 |
| GET | `/emails/imports/:id/rows` | session | manage_emails | write | no | List an import's rows (query: status,cause,limit,cursor; 200 object) | ADAPT P2 |
| PATCH | `/emails/imports/:id/rows/:line` | session | manage_emails | write | no | Fix a failed import row (body: MailboxImportRowFix; 200 MailboxImportRow) | ADAPT P2 |
| POST | `/emails/imports/:id/retry` | session | manage_emails | write | no | Retry failed import rows (body: MailboxImportRetry; 200 MailboxImport) | ADAPT P2 |
| POST | `/emails/imports/:id/cancel` | session | manage_emails | write | no | Cancel a mailbox import (200 MailboxImport) | ADAPT P2 |
| POST | `/emails/imports/:id/dismiss` | session | manage_emails | write | no | not in OpenAPI; DismissMailboxImport | ADAPT P2 |
| GET | `/emails/imports/:id/failed.csv` | session | manage_emails | write | no | Download failed import rows (200 string) | ADAPT P2 |
| GET | `/emails/grants/config` | session | manage_emails | write | no | Get admin grant settings (200 DomainGrantConfig) | ADAPT P2 |
| GET | `/emails/grants` | session | manage_emails | write | no | List admin grants (200 object) | ADAPT P2 |
| GET | `/emails/grants/migration` | session | manage_emails | write | no | List mailboxes on per-mailbox Google sign-in (200 object) | ADAPT P2 |
| POST | `/emails/grants/google/start` | session | manage_emails | write | no | Start a Google Workspace grant (body: object; 200 GoogleGrantStart) | ADAPT P2 |
| POST | `/emails/grants/google/finish` | session | manage_emails; fresh-auth | write | no | Finish a Google Workspace grant (body: GoogleGrantFinish; 201 DomainGrant) | ADAPT P2 |
| POST | `/emails/grants/microsoft/start` | session | manage_emails | write | no | Start a Microsoft 365 grant (200 object) | ADAPT P2 |
| POST | `/emails/grants/microsoft/finish` | session | manage_emails; fresh-auth | write | no | Finish a Microsoft 365 grant (body: object; 201 DomainGrant) | ADAPT P2 |
| GET | `/emails/grants/:id` | session | manage_emails | write | no | Get an admin grant (200 DomainGrant) | ADAPT P2 |
| POST | `/emails/grants/:id/check` | session | manage_emails | write | no | Check an admin grant (200 DomainGrant) | ADAPT P2 |
| DELETE | `/emails/grants/:id` | session | manage_emails; fresh-auth | write | no | Delete an admin grant (204 empty) | ADAPT P2 |
| GET | `/emails/grants/:id/users` | session | manage_emails | write | no | List a grant's directory (200 object) | ADAPT P2 |
| POST | `/emails/grants/:id/connect` | session | manage_emails; fresh-auth | write | no | Connect users through an admin grant (body: MailboxSourceImportRequest; 201 MailboxImport) | ADAPT P2 |
| GET | `/emails/domains` | session | manage_emails | write | no | List sending domains (200 object) | ADAPT P2 |
| POST | `/emails/domains/bulk` | session | manage_emails | write | no | Set up many sending domains at once (body: object; 200 object) | ADAPT P2 |
| GET | `/emails/domains/:domain/tracking-suggestion` | session | manage_emails | write | no | Suggest a tracking host (200 TrackingSuggestion) | ADAPT P2 |
| PUT | `/emails/domains/:domain/tracking` | session | manage_emails | write | no | Set a domain's tracking host (body: object; 200 DomainTrackingResult) | ADAPT P2 |
| PUT | `/emails/domains/:domain/redirect` | session | manage_emails | write | no | Set a root redirect (body: object; 200 DomainRedirect) | ADAPT P2 |
| POST | `/emails/domains/:domain/redirect/verify` | session | manage_emails | write | no | Check a root redirect (200 DomainRedirect) | ADAPT P2 |
| POST | `/emails/domains/:domain/redirect/website` | session | manage_emails | write | no | not in OpenAPI; VerifyRedirectWebsite | ADAPT P2 |
| DELETE | `/emails/domains/:domain/redirect` | session | manage_emails | write | no | Delete a root redirect (204 empty) | ADAPT P2 |
| PUT | `/emails/domains/:domain/vendor-forwarding` | session | manage_emails | write | no | Forward a domain through its inbox vendor (body: object; 200 VendorDomainLink) | ADAPT P2 |
| POST | `/emails/domains/:domain/vendor-tracking` | session | manage_emails | write | no | Write a tracking record through the inbox vendor (body: object; 200 DomainTrackingResult) | ADAPT P2 |
| GET | `/emails/vendors/catalog` | session | manage_emails | write | no | List supported inbox vendors (200 object) | ADAPT P2 |
| GET | `/emails/vendors` | session | manage_emails | write | no | List inbox vendor connections (200 object) | ADAPT P2 |
| POST | `/emails/vendors` | session | manage_emails | write | no | Connect an inbox vendor (body: VendorConnectionInput; 201 VendorConnection) | ADAPT P2 |
| PATCH | `/emails/vendors/:id` | session | manage_emails | write | no | Update an inbox vendor connection (body: VendorConnectionInput; 200 VendorConnection) | ADAPT P2 |
| DELETE | `/emails/vendors/:id` | session | manage_emails | write | no | Delete an inbox vendor connection (204 empty) | ADAPT P2 |
| GET | `/emails/vendors/:id/mailboxes` | session | manage_emails | write | no | List a vendor account's mailboxes (200 object) | ADAPT P2 |
| POST | `/emails/vendors/:id/import` | session | manage_emails | write | no | Import a vendor account's mailboxes (body: MailboxSourceImportRequest; 201 MailboxImport) | ADAPT P2 |
| POST | `/emails/vendors/:id/reconnect` | session | manage_emails | write | no | not in OpenAPI; ReconnectMailboxVendorMailboxes | ADAPT P2 |
| GET | `/emails/vendors/:id/reconnect` | session | manage_emails | write | no | not in OpenAPI; MailboxVendorReconnectStatus | ADAPT P2 |
| GET | `/emails/:id/signin` | session | manage_emails | write | no | not in OpenAPI; GetEmailSignin | IMPROVE P0 |

## Campaigns (`/campaigns`)

57 routes. Decision: ADAPT P2, ADAPT P1, IMPROVE P0. attachments not built yet (Supabase Storage); preview and estimate exist as lib functions; lifecycle start/pause/resume, leads, logs, A/B.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/campaign-attachments/download/:token` | public | - | ip | no | not in OpenAPI; DownloadCampaignAttachment | ADAPT P2 |
| POST | `/campaign-template-preview` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | - | yes | Preview a template (body: TemplatePreviewRequest; 200 TemplatePreview) | ADAPT P1 |
| GET | `/campaigns-overview` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | - | no | Get campaigns overview (200 object) | ADAPT P1 |
| POST | `/campaigns-estimate` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | read | yes | Estimate campaign (body: object; 200 object) | ADAPT P1 |
| GET | `/campaigns` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | List campaigns (query: q,folder,cursor,limit; 200 CampaignList) | IMPROVE P0 |
| POST | `/campaigns` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Create a campaign (body: CampaignCreate; 201 Campaign) | IMPROVE P0 |
| GET | `/campaigns/:id` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | Get a campaign (200 Campaign) | IMPROVE P0 |
| PATCH | `/campaigns/:id` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Update a campaign (body: CampaignUpdate; 200 Campaign) | IMPROVE P0 |
| DELETE | `/campaigns/:id` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Delete a campaign (204 empty) | IMPROVE P0 |
| POST | `/campaigns/:id/duplicate` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Duplicate campaign (body: object; 201 object) | IMPROVE P0 |
| POST | `/campaigns/:id/copy-to` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | yes | not in OpenAPI; CopyCampaignToWorkspaces | IMPROVE P0 |
| GET | `/campaigns/:id/advanced` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | Get advanced settings (200 CampaignAdvancedSettings) | IMPROVE P0 |
| PATCH | `/campaigns/:id/advanced` | session/key/OAuth | manage_settings / WRITE_CAMPAIGNS | write | yes | Update advanced settings (body: CampaignAdvancedUpdate; 204 empty) | IMPROVE P0 |
| GET | `/campaigns/:id/ab-variants` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | List A/B variants (200 CampaignABVariantList) | IMPROVE P0 |
| POST | `/campaigns/:id/ab-variants` | session/key/OAuth | manage_settings / WRITE_CAMPAIGNS | write | yes | Create an A/B variant (body: CampaignABVariantCreate; 201 CampaignABVariant) | IMPROVE P0 |
| PATCH | `/campaigns/:id/ab-variants/:variantId` | session/key/OAuth | manage_settings / WRITE_CAMPAIGNS | write | yes | Update an A/B variant (body: CampaignABVariantUpdate; 200 CampaignABVariant) | IMPROVE P0 |
| DELETE | `/campaigns/:id/ab-variants/:variantId` | session/key/OAuth | manage_settings / WRITE_CAMPAIGNS | write | yes | Delete an A/B variant (204 empty) | IMPROVE P0 |
| GET | `/campaigns/:id/attachments` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | List attachments (200 CampaignAttachmentList) | IMPROVE P0 |
| POST | `/campaigns/:id/attachments` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Upload an attachment (body: object; 201 CampaignAttachment) | IMPROVE P0 |
| DELETE | `/campaigns/:id/attachments/:attachmentId` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Delete an attachment (204 empty) | IMPROVE P0 |
| POST | `/campaigns/:id/preflight` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | write | yes | Run preflight (200 PreflightReport) | IMPROVE P0 |
| GET | `/campaigns/:id/ab-analysis` | session/key/OAuth | view_analytics / READ_ANALYTICS | write | no | Get A/B analysis (200 ABWinnerAnalysis) | IMPROVE P0 |
| GET | `/campaigns/:id/warmup-placement` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | Get warmup placement (200 CampaignWarmupPlacement) | IMPROVE P0 |
| POST | `/campaigns/:id/test-email` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | write | yes | Send a test email (body: CampaignTestEmailRequest; 200 CampaignTestEmailResult) | IMPROVE P0 |
| GET | `/campaigns/:id/placement-monitor` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | Get a campaign's placement monitor (200 object) | IMPROVE P0 |
| PUT | `/campaigns/:id/placement-monitor` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | write | yes | Set a campaign's placement monitor (body: PlacementMonitorRequest; 200 object) | IMPROVE P0 |
| DELETE | `/campaigns/:id/placement-monitor` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | write | yes | Remove a campaign's placement monitor (204 empty) | IMPROVE P0 |
| POST | `/campaigns/:id/start` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | write | yes | Start a campaign (200 CampaignStartResult) | IMPROVE P0 |
| POST | `/campaigns/:id/stop` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | write | yes | Stop a campaign (200 CampaignStopResult) | IMPROVE P0 |
| GET | `/campaigns/:id/logs` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | Get campaign logs (query: cursor,limit; 200 CampaignLogList) | IMPROVE P0 |
| GET | `/campaigns/:id/send-plan` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | Today's sending plan (200 CampaignSendPlan) | IMPROVE P0 |
| GET | `/campaigns/:id/lead-timezones` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | Leads by timezone (200 CampaignLeadTimezones) | IMPROVE P0 |
| GET | `/campaigns/:id/forms` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | Get campaign forms (200 object) | IMPROVE P0 |
| GET | `/campaigns/:id/senders` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | List campaign senders (200 CampaignSenderList) | IMPROVE P0 |
| PUT | `/campaigns/:id/senders` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Replace senders (body: CampaignSendersReplace; 200 CampaignSenderList) | IMPROVE P0 |
| GET | `/campaigns/:id/segments` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | List campaign segments (200 object) | IMPROVE P0 |
| PUT | `/campaigns/:id/segments` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Set campaign segments (body: object; 200 object) | IMPROVE P0 |
| GET | `/campaigns/:id/social-accounts` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | not in OpenAPI; GetCampaignSocialAccounts | IMPROVE P0 |
| PUT | `/campaigns/:id/social-accounts` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS; manage_campaigns / MANAGE_SOCIAL | write | yes | not in OpenAPI; PutCampaignSocialAccounts | IMPROVE P0 |
| POST | `/campaigns/:id/tracking-domain/verify` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Verify campaign tracking domain (200 TrackingDomainStatus) | IMPROVE P0 |
| GET | `/campaigns/:id/leads/:contactId/hold` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | Get a lead's hold (200 CampaignLeadHoldResult) | IMPROVE P0 |
| POST | `/campaigns/:id/leads/:contactId/pause` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Pause a lead (body: CampaignLeadPauseRequest; 200 CampaignLeadHoldResult) | IMPROVE P0 |
| POST | `/campaigns/:id/leads/:contactId/resume` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Resume a lead (200 CampaignLeadHoldResult) | IMPROVE P0 |
| GET | `/campaigns/:id/leads/:contactId/cc` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS; view_contacts / READ_CONTACTS | write | no | Get a lead's CC (200 CampaignLeadCCResult) | IMPROVE P0 |
| PUT | `/campaigns/:id/leads/:contactId/cc` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS; view_contacts / READ_CONTACTS | write | yes | Set a lead's CC (body: CampaignLeadCCRequest; 200 CampaignLeadCCResult) | IMPROVE P0 |
| GET | `/campaigns/:id/review` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | Get a campaign's readiness report (200 CampaignReviewSummary) | IMPROVE P0 |
| PUT | `/campaigns/:id/review` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Turn review mode on or off (body: object; 200 CampaignReviewChange) | IMPROVE P0 |
| GET | `/campaigns/:id/review/leads` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | List a campaign's leads by review state (query: status,missing,q,cursor,limit; 200 CampaignReviewLeadsResult) | IMPROVE P0 |
| POST | `/campaigns/:id/review/approve` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | write | yes | Approve waiting leads (body: CampaignReviewLeadsRequest; 200 CampaignReviewChange) | IMPROVE P0 |
| POST | `/campaigns/:id/review/reopen` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Send leads back to review (body: object; 200 CampaignReviewChange) | IMPROVE P0 |
| POST | `/campaigns/:id/review/write` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS; use_ai / WRITE_CAMPAIGNS | write | yes | Write AI copy ahead for a pass of leads (body: object; 200 LeadAIBatchResult) | IMPROVE P0 |
| GET | `/campaigns/:id/leads/:contactId/emails` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | Get one lead's emails as they will be sent (200 LeadEmails) | IMPROVE P0 |
| PUT | `/campaigns/:id/leads/:contactId/emails/:stepId` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Personalize one email for one lead (body: object; 200 LeadStepOverride) | IMPROVE P0 |
| DELETE | `/campaigns/:id/leads/:contactId/emails/:stepId` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Reset one lead's email to the step's copy (204 empty) | IMPROVE P0 |
| POST | `/campaigns/:id/leads/:contactId/emails/:stepId/write` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS; use_ai / WRITE_CAMPAIGNS | write | yes | Write one lead's AI copy for one email now (body: object; 200 LeadEmails) | IMPROVE P0 |
| GET | `/campaigns/:id/leads/:contactId/cc/suggestions` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS; view_contacts / READ_CONTACTS | write | no | Suggest colleagues to CC (200 CampaignLeadCCSuggestions) | IMPROVE P0 |
| PATCH | `/campaigns/:id/step-layout` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Patch sequence layout (body: object; 200 object) | IMPROVE P0 |

## Campaign steps (`/campaigns/:id/steps`)

4 routes. Decision: IMPROVE P0. steps and variants.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/campaigns/:id/steps` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | List steps (200 array) | IMPROVE P0 |
| POST | `/campaigns/:id/steps` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Create a step (body: CampaignStepUpdate; 200 CampaignStep) | IMPROVE P0 |
| PATCH | `/campaigns/:id/steps/:sid` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Update a step (body: CampaignStepUpdate; 200 CampaignStep) | IMPROVE P0 |
| DELETE | `/campaigns/:id/steps/:sid` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Delete a step (200 empty) | IMPROVE P0 |

## Contacts (`/contacts`)

24 routes. Decision: IMPROVE P0. core CRUD, search, bulk.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| POST | `/contacts/search` | session/key/OAuth | view_contacts / READ_CONTACTS | write | yes | Search contacts (query: cursor,limit,category; body: ContactSearchRequest; 200 ContactList) | IMPROVE P0 |
| POST | `/contacts` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Create contacts (body: object; 200 array) | IMPROVE P0 |
| DELETE | `/contacts` | session/key/OAuth | manage_contacts / BULK_CONTACTS | write | yes | Bulk delete contacts (body: object; 204 empty) | IMPROVE P0 |
| PATCH | `/contacts` | session/key/OAuth | manage_contacts / BULK_CONTACTS | write | yes | Bulk update contacts (body: ContactBulkUpdateRequest; 200 array) | IMPROVE P0 |
| PATCH | `/contacts/:id` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Update a contact (body: ContactUpdate; 200 Contact) | IMPROVE P0 |
| DELETE | `/contacts/:id` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Delete a contact (204 empty) | IMPROVE P0 |
| GET | `/contacts/lookup` | session/key/OAuth | view_contacts / READ_CONTACTS; access_unibox / READ_UNIBOX (only with that query) | write | no | Look up a contact by email (query: email,thread_id,account_id; 200 ContactLookupResult) | IMPROVE P0 |
| GET | `/contacts/custom-fields` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | List contact custom fields (200 object) | IMPROVE P0 |
| GET | `/contacts/:id` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | Get a contact (200 ContactDetail) | IMPROVE P0 |
| GET | `/contacts/:id/emails` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | List emails sent to a contact (query: limit,before_at,before_id; 200 ContactSentEmailList) | IMPROVE P0 |
| GET | `/contacts/:id/timeline` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | List a contact's timeline (query: limit,cursor,before; 200 ContactTimelineResult) | IMPROVE P0 |
| GET | `/contacts/:id/campaigns` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | List contact campaign states (200 object) | IMPROVE P0 |
| GET | `/contacts/:id/segments` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | List contact segments (200 object) | IMPROVE P0 |
| POST | `/contacts/:id/research` | session/key/OAuth | manage_contacts / AI_RESEARCH | write | yes | Research contact (body: object; 200 object) | IMPROVE P0 |
| GET | `/contacts/:id/research` | session/key/OAuth | view_contacts / AI_RESEARCH | write | no | List contact research (query: limit; 200 object) | IMPROVE P0 |
| GET | `/contacts/:id/notes` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | List a contact's notes (query: limit,cursor; 200 ContactNoteList) | IMPROVE P0 |
| POST | `/contacts/:id/notes` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Create a contact note (body: ContactNoteCreate; 201 ContactNote) | IMPROVE P0 |
| PATCH | `/contacts/:id/notes/:noteId` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Update a contact note (body: ContactNoteUpdate; 200 ContactNote) | IMPROVE P0 |
| DELETE | `/contacts/:id/notes/:noteId` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Delete a contact note (204 empty) | IMPROVE P0 |
| GET | `/contacts/:id/activities` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | List a contact's activities (query: limit,cursor; 200 ContactActivityList) | IMPROVE P0 |
| GET | `/contacts/:id/deals` | session/key/OAuth | view_contacts / READ_CRM | write | no | List a contact's deals (200 array) | IMPROVE P0 |
| GET | `/contacts/:id/salesforce` | session/key/OAuth | view_contacts / READ_CRM | write | no | Get a contact's Salesforce records (200 SalesforceFreeform) | IMPROVE P0 |
| POST | `/contacts/:id/salesforce/sync` | session/key/OAuth | use_integrations / INTEGRATIONS | write | yes | Sync a contact with Salesforce (body: SalesforceContactSyncRequest; 200 SalesforceFreeform) | IMPROVE P0 |
| DELETE | `/contacts/:id/salesforce/links/:linkId` | session/key/OAuth | use_integrations / INTEGRATIONS | write | yes | Unlink a Salesforce record (204 empty) | IMPROVE P0 |

## Contact import and export

11 routes. Decision: ADAPT P1. CSV import exists as a server action; add async job + export.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| POST | `/contacts/export` | session/key/OAuth | view_contacts / READ_CONTACTS | write | yes | Export contacts (body: ContactExportRequest; 200 string) | ADAPT P1 |
| POST | `/contacts/import/preview` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Preview an import (body: object; 200 ContactImportPreview) | ADAPT P1 |
| POST | `/contacts/import/commit` | session/key/OAuth | manage_contacts / BULK_CONTACTS | write | yes | Commit an import (body: object; 200 ContactImportResult) | ADAPT P1 |
| POST | `/contacts/imports` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Create a background import (body: object; 201 ContactImport) | ADAPT P1 |
| GET | `/contacts/imports` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | List imports (query: limit,cursor; 200 ContactImportList) | ADAPT P1 |
| GET | `/contacts/imports/:id` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | Get an import (200 ContactImport) | ADAPT P1 |
| PATCH | `/contacts/imports/:id` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Save a draft (body: ContactImportOptions; 200 ContactImport) | ADAPT P1 |
| POST | `/contacts/imports/:id/analyze` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Analyze an import (body: ContactImportAnalyzeRequest; 200 ContactImportAnalysis) | ADAPT P1 |
| POST | `/contacts/imports/:id/start` | session/key/OAuth | manage_contacts / BULK_CONTACTS | write | yes | Start an import (body: ContactImportOptions; 200 ContactImport) | ADAPT P1 |
| POST | `/contacts/imports/:id/cancel` | session/key/OAuth | manage_contacts / BULK_CONTACTS | write | yes | Cancel an import (200 ContactImport) | ADAPT P1 |
| GET | `/contacts/imports/:id/failed.csv` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | Download failed rows (200 string) | ADAPT P1 |

## Contact verification and research

3 routes. Decision: ADAPT P1. verification and enrichment libs exist.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/contacts/verification` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | Get contact verification (200 object) | ADAPT P1 |
| POST | `/contacts/verification` | session/key/OAuth | manage_contacts / BULK_CONTACTS | write | yes | Request contact verification (body: object; 200 object) | ADAPT P1 |
| POST | `/contacts/research/batch` | session/key/OAuth | manage_contacts / AI_RESEARCH | write | yes | Batch research (body: object; 200 object) | ADAPT P1 |

## Segments (`/segments`)

11 routes. Decision: PORT P1. segments table + rules exist.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/segments` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | List segments (200 object) | PORT P1 |
| GET | `/segments/fields` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | List segment fields (200 object) | PORT P1 |
| POST | `/segments/preview` | session/key/OAuth | view_contacts / READ_CONTACTS | write | yes | Preview segment (body: object; 200 object) | PORT P1 |
| POST | `/segments` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Create segment (body: object; 201 object) | PORT P1 |
| GET | `/segments/:id` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | Get segment (200 object) | PORT P1 |
| PATCH | `/segments/:id` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Update segment (body: object; 200 object) | PORT P1 |
| DELETE | `/segments/:id` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Delete segment (204 empty) | PORT P1 |
| POST | `/segments/:id/members` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Set segment members (body: object; 200 object) | PORT P1 |
| POST | `/segments/:id/members/lookup` | session/key/OAuth | view_contacts / READ_CONTACTS | write | yes | Get segment member modes (body: object; 200 object) | PORT P1 |
| GET | `/segments/:id/overrides` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | List segment overrides (200 object) | PORT P1 |
| POST | `/segments/:id/add-to-campaign` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Add segment to campaign (body: object; 200 object) | PORT P1 |

## Suppressions (`/suppressions`)

3 routes. Decision: PORT P0. suppressed_recipients exists.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/suppressions` | session/key/OAuth | view_contacts / READ_CONTACTS | read | no | List the suppression list (query: q,limit,cursor; 200 SuppressionListResult) | PORT P0 |
| POST | `/suppressions` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Add to the suppression list (body: AddSuppressionsRequest; 200 AddSuppressionsResult) | PORT P0 |
| DELETE | `/suppressions/:id` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Remove from the suppression list (204 empty) | PORT P0 |

## Reply templates (`/templates`)

11 routes. Decision: PORT P1. reply templates table is missing.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/templates` | session/key/OAuth | view_campaigns / READ_TEMPLATES | write | no | List reply templates (query: q; 200 ReplyTemplateList) | PORT P1 |
| POST | `/templates` | session/key/OAuth | manage_campaigns / WRITE_TEMPLATES | write | yes | Create a reply template (body: CreateReplyTemplate; 200 ReplyTemplate) | PORT P1 |
| PATCH | `/templates/reorder` | session/key/OAuth | manage_campaigns / WRITE_TEMPLATES | write | yes | Reorder reply templates (body: ReorderReplyTemplates; 200 ReplyTemplateList) | PORT P1 |
| GET | `/templates/:id` | session/key/OAuth | view_campaigns / READ_TEMPLATES | write | no | Get a reply template (200 ReplyTemplate) | PORT P1 |
| PATCH | `/templates/:id` | session/key/OAuth | manage_campaigns / WRITE_TEMPLATES | write | yes | Update a reply template (body: UpdateReplyTemplate; 200 ReplyTemplate) | PORT P1 |
| DELETE | `/templates/:id` | session/key/OAuth | manage_campaigns / WRITE_TEMPLATES | write | yes | Delete a reply template (204 empty) | PORT P1 |
| POST | `/templates/:id/duplicate` | session/key/OAuth | manage_campaigns / WRITE_TEMPLATES | write | yes | Duplicate a reply template (200 ReplyTemplate) | PORT P1 |
| POST | `/templates/copy-to` | session/key/OAuth | view_campaigns / READ_TEMPLATES | write | yes | not in OpenAPI; CopyTemplatesToWorkspaces | PORT P1 |
| POST | `/templates/:id/render` | session/key/OAuth | view_campaigns / READ_TEMPLATES | write | yes | Render a reply template (body: RenderReplyTemplateRequest; 200 RenderedReplyTemplate) | PORT P1 |
| POST | `/templates/score` | session/key/OAuth | view_campaigns / READ_TEMPLATES | write | yes | Score template content (body: ScoreTemplateRequest; 200 TemplateScoreResult) | PORT P1 |
| POST | `/templates/analyze` | session/key/OAuth | view_campaigns / WRITE_TEMPLATES; use_ai / WRITE_TEMPLATES | write | yes | Analyze template content with AI (body: ScoreTemplateRequest; 200 TemplateAnalysis) | PORT P1 |

## Forms (`/forms`)

15 routes. Decision: PORT P1, SKIP. forms tables exist; custom forms domain served by the Go forms service.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/forms` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | List forms (200 object) | PORT P1 |
| GET | `/forms/config` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | Get forms config (200 object) | SKIP |
| GET | `/forms/domain` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | Get forms domain (200 object) | SKIP |
| PUT | `/forms/domain` | session/key/OAuth | manage_settings / WRITE_CONTACTS | write | yes | Set forms domain (body: object; 200 object) | SKIP |
| POST | `/forms/domain/verify` | session/key/OAuth | manage_settings / WRITE_CONTACTS | write | yes | Verify forms domain (200 object) | SKIP |
| POST | `/forms` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Create form (body: object; 201 object) | PORT P1 |
| GET | `/forms/:id` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | Get form (200 object) | PORT P1 |
| PATCH | `/forms/:id` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Update form (body: object; 200 object) | PORT P1 |
| DELETE | `/forms/:id` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Delete form (204 empty) | PORT P1 |
| GET | `/forms/:id/submissions` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | List form submissions (query: before,limit; 200 object) | PORT P1 |
| DELETE | `/forms/:id/submissions/:sid` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Delete form submission (204 empty) | PORT P1 |
| GET | `/forms/:id/stats` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | Get form stats (query: range; 200 object) | PORT P1 |
| GET | `/forms/:id/links/:contactID` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | no | Mint form link (200 object) | PORT P1 |
| POST | `/forms/:id/assets/:kind` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Upload form asset (200 object) | PORT P1 |
| DELETE | `/forms/:id/assets/:kind` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Delete form asset (200 object) | PORT P1 |

## Unibox (`/unibox`)

26 routes. Decision: IMPROVE P0. threads, messages, reply, compose, labels, snooze.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/unibox` | session/key/OAuth | access_unibox / READ_UNIBOX | read | no | List incoming mail (query: cursor,limit,from,address,direction,subject; 200 UniboxThreadList) | IMPROVE P0 |
| GET | `/unibox/count` | session/key/OAuth | access_unibox / READ_UNIBOX | read | no | Get unread count (query: email_id; 200 UniboxCount) | IMPROVE P0 |
| GET | `/unibox/overview` | session/key/OAuth | access_unibox / READ_UNIBOX | read | no | Get inbox overview (200 UniboxOverview) | IMPROVE P0 |
| GET | `/unibox/thread` | session/key/OAuth | access_unibox / READ_UNIBOX | read | no | Get a thread (query: thread_id,email_id,cursor,limit; 200 UniboxMessageList) | IMPROVE P0 |
| GET | `/unibox/thread/labels` | session/key/OAuth | access_unibox / READ_UNIBOX | read | no | Get thread labels (query: thread_id; 200 UniboxLabelList) | IMPROVE P0 |
| PUT | `/unibox/thread/labels` | session/key/OAuth | access_unibox / WRITE_UNIBOX | read | yes | Set thread labels (body: UniboxSetThreadLabelsRequest; 200 UniboxLabelList) | IMPROVE P0 |
| PATCH | `/unibox/seen` | session/key/OAuth | access_unibox / WRITE_UNIBOX | read | yes | Mark messages seen (body: UniboxMarkSeenRequest; 200 UniboxMarkSeenRequest) | IMPROVE P0 |
| PATCH | `/unibox/folder` | session/key/OAuth | access_unibox / WRITE_UNIBOX | read | yes | Move conversations between folders (body: UniboxMoveFolderRequest; 200 UniboxMoveFolderRequest) | IMPROVE P0 |
| POST | `/unibox/reply` | session/key/OAuth | access_unibox / WRITE_UNIBOX | read | yes | Reply from the inbox (body: UniboxReplyRequest; 200 UniboxReplyResult) | IMPROVE P0 |
| GET | `/unibox/compose/candidates` | session/key/OAuth | access_unibox / READ_UNIBOX | read | no | Get compose candidates (query: to; 200 object) | IMPROVE P0 |
| POST | `/unibox/compose` | session/key/OAuth | access_unibox / WRITE_UNIBOX | read | yes | Unibox compose (body: object; 200 object) | IMPROVE P0 |
| POST | `/unibox/compose/draft` | session/key/OAuth | access_unibox / READ_UNIBOX; use_ai / READ_UNIBOX | read | yes | Draft compose (body: object; 200 object) | IMPROVE P0 |
| GET | `/unibox/drafts` | session/key/OAuth | access_unibox / READ_UNIBOX | read | no | List compose drafts (200 object) | IMPROVE P0 |
| PUT | `/unibox/drafts/:id` | session/key/OAuth | access_unibox / WRITE_UNIBOX | read | yes | Upsert compose draft (body: object; 200 object) | IMPROVE P0 |
| DELETE | `/unibox/drafts/:id` | session/key/OAuth | access_unibox / WRITE_UNIBOX | read | yes | Delete compose draft (200 object) | IMPROVE P0 |
| POST | `/unibox/reply/draft` | session/key/OAuth | access_unibox / READ_UNIBOX; use_ai / READ_UNIBOX | read | yes | Draft reply (body: object; 200 object) | IMPROVE P0 |
| GET | `/unibox/agent-drafts` | session/key/OAuth | access_unibox / READ_UNIBOX | read | no | List agent drafts (200 object) | IMPROVE P0 |
| POST | `/unibox/agent-drafts/:id/approve` | session/key/OAuth | access_unibox / WRITE_UNIBOX | read | yes | Approve agent draft (body: object; 200 object) | IMPROVE P0 |
| POST | `/unibox/agent-drafts/:id/discard` | session/key/OAuth | access_unibox / WRITE_UNIBOX | read | yes | Discard agent draft (200 object) | IMPROVE P0 |
| PUT | `/unibox/ai-drafts/by-thread` | session/key/OAuth | access_unibox / WRITE_UNIBOX | read | yes | Upsert thread draft (body: object; 200 object) | IMPROVE P0 |
| GET | `/unibox/snoozes` | session/key/OAuth | access_unibox / READ_UNIBOX | read | no | List active snoozes (200 UniboxSnoozeList) | IMPROVE P0 |
| POST | `/unibox/snooze` | session/key/OAuth | access_unibox / WRITE_UNIBOX | read | yes | Snooze one or more threads (body: UniboxSnoozeRequest; 200 UniboxSnooze) | IMPROVE P0 |
| DELETE | `/unibox/snooze` | session/key/OAuth | access_unibox / WRITE_UNIBOX | read | yes | Unsnooze one or more threads (query: thread_id; 204 empty) | IMPROVE P0 |
| GET | `/unibox/scheduled` | session/key/OAuth | access_unibox / READ_UNIBOX | read | no | List scheduled sends (query: thread_id; 200 UniboxScheduledList) | IMPROVE P0 |
| DELETE | `/unibox/scheduled/:task_id` | session/key/OAuth | access_unibox / WRITE_UNIBOX | read | yes | not in OpenAPI; CancelUniboxScheduled | IMPROVE P0 |
| GET | `/unibox/:id` | session/key/OAuth | access_unibox / READ_UNIBOX | read | no | Get a message by id (200 UniboxEmail) | IMPROVE P0 |

## Analytics (`/analytics`)

13 routes. Decision: ADAPT P1. SQL functions exist (campaign_message_stats, campaign_engagement).

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/analytics/dashboard` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get dashboard analytics (query: period,campaign_ids,folder_ids; 200 DashboardAnalytics) | ADAPT P1 |
| GET | `/analytics/direct` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get direct mail analytics (query: period; 200 object) | ADAPT P1 |
| GET | `/analytics/inbox-tagging` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get inbox tagging review (query: limit,needs_review,cursor; 200 object) | ADAPT P1 |
| GET | `/analytics/deliverability` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get deliverability dashboard (query: from,to; 200 DeliverabilityDashboard) | ADAPT P1 |
| GET | `/analytics/warmup` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get warmup analytics (query: from,to,email_id; 200 WarmupAnalytics) | ADAPT P1 |
| GET | `/analytics/warmup/placement` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get warmup placement (query: from,to,email_id; 200 WarmupPlacementReport) | ADAPT P1 |
| GET | `/analytics/campaigns/compare` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Compare campaigns (query: ids,from,to; 200 CampaignComparison) | ADAPT P1 |
| GET | `/analytics/campaigns/:id` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get campaign analytics (query: from,to; 200 CampaignAnalytics) | ADAPT P1 |
| GET | `/analytics/campaigns/:id/daily` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get campaign daily stats (query: from,to; 200 CampaignDailyStats) | ADAPT P1 |
| GET | `/analytics/campaigns/:id/hourly` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get campaign hourly stats (query: date; 200 CampaignHourlyStats) | ADAPT P1 |
| GET | `/analytics/accounts` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | List account statuses (query: email_ids,limit,cursor; 200 AccountStatusList) | ADAPT P1 |
| GET | `/analytics/accounts/:id` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get account status (200 AccountStatusDetail) | ADAPT P1 |
| GET | `/analytics/usage` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get usage overview (query: period; 200 UsageOverview) | ADAPT P1 |

## Placement tests (`/placement`)

14 routes. Decision: ADAPT P1. seed-inbox tests; warmup/placement.ts is the base.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/placement/overview` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get the placement overview (200 object) | ADAPT P1 |
| GET | `/placement/tests` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | List placement tests (query: limit,cursor,campaign_id; 200 object) | ADAPT P1 |
| GET | `/placement/tests/:id` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get a placement test (200 object) | ADAPT P1 |
| POST | `/placement/tests` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | - | yes | Start a placement test (body: CreatePlacementTestRequest; 201 object) | ADAPT P1 |
| POST | `/placement/tests/:id/cancel` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | - | yes | Cancel a placement test (200 object) | ADAPT P1 |
| GET | `/placement/batches` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | List placement batches (query: limit,cursor; 200 object) | ADAPT P1 |
| GET | `/placement/batches/:id` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get a placement batch (200 object) | ADAPT P1 |
| GET | `/placement/batches/:id/senders` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | List a placement batch's senders (query: limit,cursor,sort,status,q; 200 object) | ADAPT P1 |
| POST | `/placement/batches/preview` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | analytics | yes | Preview a placement batch (body: PlacementBatchRequest; 200 object) | ADAPT P1 |
| POST | `/placement/batches` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | - | yes | Start a placement batch (body: PlacementBatchRequest; 201 object) | ADAPT P1 |
| POST | `/placement/batches/:id/cancel` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | - | yes | Cancel a placement batch (200 object) | ADAPT P1 |
| GET | `/placement/coverage` | session/key/OAuth | view_analytics / READ_ANALYTICS | analytics | no | Get placement fleet coverage (200 object) | ADAPT P1 |
| GET | `/placement/seeds` | session/key/OAuth | view_campaigns / READ_EMAILS | - | no | List seed inboxes (200 object) | ADAPT P1 |
| PUT | `/placement/seeds/:id` | session/key/OAuth | manage_emails / WRITE_EMAILS | - | yes | Mark a seed inbox (body: SetPlacementSeedRequest; 200 object) | ADAPT P1 |

## Deliverability events (`/deliverability`)

1 routes. Decision: ADAPT P1. deliverability_events and health bands exist.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| POST | `/deliverability/events` | session/key/OAuth | send_campaigns / WRITE_CAMPAIGNS | - | yes | Ingest a deliverability event (body: IngestDeliverabilityEventRequest; 202 empty) | ADAPT P1 |

## Warmup routing (`/warmup`)

4 routes. Decision: ADAPT P1. routing rules missing; warmup tables exist.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/warmup/routing` | session/key/OAuth | manage_settings / WARMUP_ROUTING | write | no | List warmup routing rules (200 WarmupRoutingRuleList) | ADAPT P1 |
| POST | `/warmup/routing` | session/key/OAuth | manage_settings / WARMUP_ROUTING | write | yes | Create a warmup routing rule (body: WarmupRoutingRuleInput; 201 WarmupRoutingRule) | ADAPT P1 |
| PATCH | `/warmup/routing/:id` | session/key/OAuth | manage_settings / WARMUP_ROUTING | write | yes | Update a warmup routing rule (body: WarmupRoutingRuleInput; 200 WarmupRoutingRule) | ADAPT P1 |
| DELETE | `/warmup/routing/:id` | session/key/OAuth | manage_settings / WARMUP_ROUTING | write | yes | Delete a warmup routing rule (204 empty) | ADAPT P1 |

## Website tracking (`/website-tracking`)

3 routes. Decision: ADAPT P1. site_trackers exist.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/website-tracking/settings` | session | manage_settings | - | no | not in OpenAPI; GetWebsiteTrackingSettings | ADAPT P1 |
| PATCH | `/website-tracking/settings` | session | manage_settings | - | no | not in OpenAPI; UpdateWebsiteTrackingSettings | ADAPT P1 |
| POST | `/website-tracking/settings/rotate-key` | session | manage_settings | - | no | not in OpenAPI; RotateWebsiteTrackingKey | ADAPT P1 |

## Audit logs (`/audit-logs`)

1 routes. Decision: PORT P1. audit_logs table is missing.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/audit-logs` | session/key/OAuth | view_analytics / READ_AUDIT_LOGS | read | no | List audit logs (query: limit,cursor,actor_id,entity_id,entity_type,action; 200 AuditLogList) | PORT P1 |

## AI (`/ai`, `/generation`)

23 routes. Decision: ADAPT P1, ADAPT P2. AI writing; src/lib/ai exists; ai_settings/ai_credentials exist; skills table missing; assistant sessions and tools.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| POST | `/generation/write` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS; use_ai / WRITE_CAMPAIGNS | write | yes | Generate copy with the writing assistant (body: GenerationWriteRequest; 200 GenerationWriteResult) | ADAPT P1 |
| POST | `/generation/edit` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS; use_ai / WRITE_CAMPAIGNS | write | yes | Generate edit (body: object; 200 object) | ADAPT P1 |
| POST | `/generation/ai-variable` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS; use_ai / WRITE_CAMPAIGNS | write | yes | Generate a i variable (body: object; 200 object) | ADAPT P1 |
| GET | `/ai/skills` | session/key/OAuth | manage_settings / AI_AGENT | - | no | List skills (200 object) | ADAPT P1 |
| POST | `/ai/skills` | session/key/OAuth | manage_settings / AI_AGENT | - | yes | Create skill (body: object; 200 object) | ADAPT P1 |
| PATCH | `/ai/skills/:id` | session/key/OAuth | manage_settings / AI_AGENT | - | yes | Update skill (body: object; 200 object) | ADAPT P1 |
| DELETE | `/ai/skills/:id` | session/key/OAuth | manage_settings / AI_AGENT | - | yes | Delete skill (200 object) | ADAPT P1 |
| GET | `/ai/tools` | session/key/OAuth | member | read | no | List agent tools (query: format; 200 object) | ADAPT P2 |
| POST | `/ai/tools/:name/call` | session/key/OAuth | member | write | yes | Execute an agent tool (body: object; 200 object) | ADAPT P2 |
| POST | `/ai/sessions` | session | member | - | no | not in OpenAPI; CreateAgentSession | ADAPT P2 |
| GET | `/ai/sessions` | session | member | - | no | not in OpenAPI; ListAgentSessions | ADAPT P2 |
| DELETE | `/ai/sessions` | session | member | - | no | not in OpenAPI; ClearAgentSessions | ADAPT P2 |
| DELETE | `/ai/sessions/:id` | session | member | - | no | not in OpenAPI; DeleteAgentSession | ADAPT P2 |
| GET | `/ai/sessions/:id/messages` | session | member | - | no | not in OpenAPI; AgentSessionMessages | ADAPT P2 |
| POST | `/ai/sessions/:id/messages` | session | member | - | no | not in OpenAPI; AgentMessage | ADAPT P2 |
| POST | `/ai/sessions/:id/approve` | session | member | - | no | not in OpenAPI; AgentApprove | ADAPT P2 |
| GET | `/ai/tool-policies` | session | manage_settings | - | no | not in OpenAPI; ListAIToolPolicies | ADAPT P1 |
| DELETE | `/ai/tool-policies/:tool` | session | manage_settings | - | no | not in OpenAPI; RevokeAIToolPolicy | ADAPT P1 |
| GET | `/ai/connections` | session | manage_settings | - | no | not in OpenAPI; ListMCPServers | ADAPT P1 |
| POST | `/ai/connections` | session | manage_settings | - | no | not in OpenAPI; CreateMCPServer | ADAPT P1 |
| PATCH | `/ai/connections/:id` | session | manage_settings | - | no | not in OpenAPI; UpdateMCPServer | ADAPT P1 |
| DELETE | `/ai/connections/:id` | session | manage_settings | - | no | not in OpenAPI; DeleteMCPServer | ADAPT P1 |
| POST | `/ai/connections/:id/refresh` | session | manage_settings | - | no | not in OpenAPI; RefreshMCPServer | ADAPT P1 |

## Advisor (`/advisor`)

11 routes. Decision: ADAPT P2. advisor findings.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/advisor/recommendations` | session/key/OAuth | view_analytics / READ_ANALYTICS | - | no | List advisor findings (query: category,entity_id,entity_type,limit,surface; 200 object) | ADAPT P2 |
| GET | `/advisor/summary` | session/key/OAuth | view_analytics / READ_ANALYTICS | - | no | Get advisor summary (200 object) | ADAPT P2 |
| GET | `/advisor/settings` | session/key/OAuth | view_analytics / READ_ANALYTICS | - | no | Get advisor settings (200 object) | ADAPT P2 |
| POST | `/advisor/refresh` | session/key/OAuth | view_analytics / READ_ANALYTICS | write | yes | Refresh advisor (200 object) | ADAPT P2 |
| POST | `/advisor/recommendations/:id/apply` | session/key/OAuth | view_analytics / READ_ANALYTICS | write | yes | Apply advisor finding (200 object) | ADAPT P2 |
| POST | `/advisor/recommendations/:id/undo` | session/key/OAuth | view_analytics / READ_ANALYTICS | write | yes | Undo advisor finding (200 object) | ADAPT P2 |
| POST | `/advisor/recommendations/:id/snooze` | session/key/OAuth | view_analytics / READ_ANALYTICS | write | yes | Snooze advisor finding (body: object; 200 object) | ADAPT P2 |
| POST | `/advisor/recommendations/:id/dismiss` | session/key/OAuth | view_analytics / READ_ANALYTICS | write | yes | Dismiss advisor finding (body: object; 200 object) | ADAPT P2 |
| POST | `/advisor/recommendations/:id/feedback` | session/key/OAuth | view_analytics / READ_ANALYTICS | write | yes | Submit advisor feedback (body: object; 200 object) | ADAPT P2 |
| PATCH | `/advisor/settings` | session | manage_settings | - | no | not in OpenAPI; UpdateAdvisorSettings | ADAPT P2 |
| POST | `/advisor/recommendations/:id/agent-fix` | session | use_ai | write | no | not in OpenAPI; AgentFixAdvisorFinding | ADAPT P2 |

## Lead finder and lead sync (`/leads`, `/lead-sync`)

31 routes. Decision: ADAPT P2. lead finder and lead sync (E4).

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/leads/config` | session/key/OAuth | member | write | no | Lead finder config (200 object) | ADAPT P2 |
| GET | `/leads/geocode` | session/key/OAuth | member | write | no | Lead finder geocode (query: lang,lat,lng,q; 200 object) | ADAPT P2 |
| POST | `/leads/search` | session/key/OAuth | member | write | yes | Search leads (body: object; 200 object) | ADAPT P2 |
| POST | `/leads/query` | session/key/OAuth | member | write | yes | Query leads (body: object; 200 object) | ADAPT P2 |
| POST | `/leads/points` | session/key/OAuth | member | write | yes | Lead points (body: object; 200 object) | ADAPT P2 |
| POST | `/leads/facets` | session/key/OAuth | member | write | yes | Lead facets (body: object; 200 object) | ADAPT P2 |
| POST | `/leads/export` | session/key/OAuth | member | write | yes | Export leads (body: object; 200 object) | ADAPT P2 |
| PATCH | `/leads` | session/key/OAuth | member | write | yes | Update leads (body: object; 200 object) | ADAPT P2 |
| DELETE | `/leads` | session/key/OAuth | member | write | yes | Delete leads (200 object) | ADAPT P2 |
| POST | `/leads/enrich` | session/key/OAuth | member | write | yes | Enrich leads (body: object; 202 object) | ADAPT P2 |
| GET | `/leads/enrichments` | session/key/OAuth | member | write | no | Lead enrichment runs (200 object) | ADAPT P2 |
| GET | `/leads/enrichments/:id` | session/key/OAuth | member | write | no | Lead enrichment run (200 object) | ADAPT P2 |
| POST | `/leads/contacts` | session/key/OAuth | member | write | yes | Add leads to contacts (body: object; 200 object) | ADAPT P2 |
| GET | `/leads/searches` | session/key/OAuth | member | write | no | Lead searches (query: saved; 200 object) | ADAPT P2 |
| PATCH | `/leads/searches/:id` | session/key/OAuth | member | write | yes | Update lead search (body: object; 200 object) | ADAPT P2 |
| DELETE | `/leads/searches/:id` | session/key/OAuth | member | write | yes | Delete lead search (204 empty) | ADAPT P2 |
| GET | `/leads/:id` | session/key/OAuth | member | write | no | Get lead (200 object) | ADAPT P2 |
| PATCH | `/leads/:id` | session/key/OAuth | member | write | yes | Update lead (body: object; 200 object) | ADAPT P2 |
| POST | `/leads/:id/people` | session/key/OAuth | member | write | yes | Add lead person (body: object; 200 object) | ADAPT P2 |
| PATCH | `/leads/:id/people/:personId` | session/key/OAuth | member | write | yes | Update lead person (body: object; 200 object) | ADAPT P2 |
| DELETE | `/leads/:id/people/:personId` | session/key/OAuth | member | write | yes | Delete lead person (204 empty) | ADAPT P2 |
| POST | `/leads/:id/people/:personId/find-email` | session/key/OAuth | member | write | yes | Find lead person email (200 object) | ADAPT P2 |
| GET | `/lead-sync/google/connection` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | no | Get lead sync google connection (200 object) | ADAPT P2 |
| POST | `/lead-sync/google/spreadsheet` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Get lead sync spreadsheet (body: object; 200 object) | ADAPT P2 |
| POST | `/lead-sync/google/preview` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Preview lead sync (body: object; 200 object) | ADAPT P2 |
| GET | `/lead-sync/sources` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | no | List lead sync sources (query: campaign_id,segment_id; 200 object) | ADAPT P2 |
| POST | `/lead-sync/sources` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Create lead sync source (body: object; 201 object) | ADAPT P2 |
| GET | `/lead-sync/sources/:id` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | no | Get lead sync source (200 object) | ADAPT P2 |
| PATCH | `/lead-sync/sources/:id` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Update lead sync source (body: object; 200 object) | ADAPT P2 |
| DELETE | `/lead-sync/sources/:id` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Delete lead sync source (204 empty) | ADAPT P2 |
| POST | `/lead-sync/sources/:id/sync` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Sync lead sync source now (200 object) | ADAPT P2 |

## CRM (`/crm`)

46 routes. Decision: ADAPT P2. pipelines, deals, CRM tasks tables missing; HubSpot sync exists.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/crm/pipelines` | session/key/OAuth | view_contacts / READ_CRM | write | no | List pipelines (200 array) | ADAPT P2 |
| POST | `/crm/pipelines` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Create pipeline (body: CreatePipeline; 201 Pipeline) | ADAPT P2 |
| GET | `/crm/pipelines/:id` | session/key/OAuth | view_contacts / READ_CRM | write | no | Get pipeline (200 Pipeline) | ADAPT P2 |
| PATCH | `/crm/pipelines/:id` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Update pipeline (body: UpdatePipeline; 200 Pipeline) | ADAPT P2 |
| DELETE | `/crm/pipelines/:id` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Delete pipeline (204 empty) | ADAPT P2 |
| POST | `/crm/pipelines/:id/stages` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Create stage (body: CreatePipelineStage; 201 PipelineStage) | ADAPT P2 |
| PATCH | `/crm/pipelines/:id/stages/:stageId` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Update stage (body: UpdatePipelineStage; 200 PipelineStage) | ADAPT P2 |
| DELETE | `/crm/pipelines/:id/stages/:stageId` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Delete stage (204 empty) | ADAPT P2 |
| GET | `/crm/deals` | session/key/OAuth | view_contacts / READ_CRM | write | no | List deals (query: pipeline_id,stage_id,status,cursor,limit; 200 DealList) | ADAPT P2 |
| POST | `/crm/deals` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Create deal (body: CreateDeal; 201 Deal) | ADAPT P2 |
| POST | `/crm/deals/search` | session/key/OAuth | view_contacts / READ_CRM | write | yes | Search deals (query: limit,cursor; body: SearchDeals; 200 DealsSearchResult) | ADAPT P2 |
| POST | `/crm/deals/summary` | session/key/OAuth | view_contacts / READ_CRM | write | yes | Deals summary (body: SearchDeals; 200 DealsSummary) | ADAPT P2 |
| GET | `/crm/deals/:id` | session/key/OAuth | view_contacts / READ_CRM | write | no | Get deal (200 Deal) | ADAPT P2 |
| PATCH | `/crm/deals/:id` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Update deal (body: UpdateDeal; 200 Deal) | ADAPT P2 |
| DELETE | `/crm/deals/:id` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Delete deal (204 empty) | ADAPT P2 |
| GET | `/crm/task-types` | session/key/OAuth | view_contacts / READ_CRM | write | no | List task types (200 CRMTaskTypeList) | ADAPT P2 |
| POST | `/crm/task-types` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Create task type (body: CreateCRMTaskType; 201 CRMTaskType) | ADAPT P2 |
| PATCH | `/crm/task-types/:id` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Update task type (body: UpdateCRMTaskType; 200 CRMTaskType) | ADAPT P2 |
| DELETE | `/crm/task-types/:id` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Delete task type (204 empty) | ADAPT P2 |
| GET | `/crm/settings` | session/key/OAuth | member | write | no | Get c r m settings (200 object) | ADAPT P2 |
| PUT | `/crm/settings` | session/key/OAuth | member | write | yes | Update c r m settings (body: object; 200 object) | ADAPT P2 |
| GET | `/crm/metadata` | session/key/OAuth | member | write | no | Get c r m metadata (200 object) | ADAPT P2 |
| GET | `/crm/owners` | session/key/OAuth | member | write | no | List c r m owners (200 object) | ADAPT P2 |
| PUT | `/crm/owners/:externalId` | session/key/OAuth | member | write | yes | Map c r m owner (body: object; 204 empty) | ADAPT P2 |
| GET | `/crm/sync` | session/key/OAuth | member | write | no | Get c r m sync health (200 object) | ADAPT P2 |
| POST | `/crm/sync` | session/key/OAuth | member | write | yes | Sync c r m now (202 object) | ADAPT P2 |
| POST | `/crm/sync/retry` | session/key/OAuth | member | write | yes | Retry c r m sync failures (body: object; 200 object) | ADAPT P2 |
| POST | `/crm/sync/discard` | session/key/OAuth | member | write | yes | Discard c r m sync failures (body: object; 200 object) | ADAPT P2 |
| GET | `/crm/backfill` | session/key/OAuth | member | write | no | Get c r m backfill (200 object) | ADAPT P2 |
| POST | `/crm/backfill` | session/key/OAuth | member | write | yes | Start c r m backfill (body: object; 202 object) | ADAPT P2 |
| GET | `/crm/contacts/:id` | session/key/OAuth | member | write | no | Get c r m contact (200 object) | ADAPT P2 |
| POST | `/crm/contacts/:id/refresh` | session/key/OAuth | member | write | yes | Refresh c r m contact (200 object) | ADAPT P2 |
| POST | `/crm/contacts/:id/link` | session/key/OAuth | member | write | yes | Link c r m contact (200 object) | ADAPT P2 |
| PATCH | `/crm/contacts/:id` | session/key/OAuth | member | write | yes | Update c r m contact (body: object; 200 object) | ADAPT P2 |
| GET | `/crm/lists` | session/key/OAuth | manage_contacts / READ_CRM | write | no | List c r m lists (query: cursor,limit,q; 200 object) | ADAPT P2 |
| POST | `/crm/lists/preview` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Preview c r m import (body: object; 200 object) | ADAPT P2 |
| POST | `/crm/lists/import` | session/key/OAuth | manage_contacts / WRITE_CONTACTS | write | yes | Import c r m list (body: object; 201 object) | ADAPT P2 |
| GET | `/crm/tasks` | session/key/OAuth | view_contacts / READ_CRM | write | no | List tasks (query: contact_id,deal_id,assigned_to,status,cursor,limit; 200 CRMTaskList) | ADAPT P2 |
| POST | `/crm/tasks` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Create task (body: CreateCRMTask; 201 CRMTask) | ADAPT P2 |
| PATCH | `/crm/tasks` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Bulk update tasks (body: BulkUpdateTasks; 200 BulkTasksResponse) | ADAPT P2 |
| DELETE | `/crm/tasks` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Bulk delete tasks (body: object; 200 BulkTasksResponse) | ADAPT P2 |
| POST | `/crm/tasks/search` | session/key/OAuth | view_contacts / READ_CRM | write | yes | Search tasks (query: limit,cursor; body: SearchTasks; 200 TasksSearchResult) | ADAPT P2 |
| POST | `/crm/tasks/summary` | session/key/OAuth | view_contacts / READ_CRM | write | yes | Tasks summary (body: SearchTasks; 200 TasksSummary) | ADAPT P2 |
| GET | `/crm/tasks/:id` | session/key/OAuth | view_contacts / READ_CRM | write | no | Get task (200 CRMTask) | ADAPT P2 |
| PATCH | `/crm/tasks/:id` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Update task (body: UpdateCRMTask; 200 CRMTask) | ADAPT P2 |
| DELETE | `/crm/tasks/:id` | session/key/OAuth | manage_contacts / WRITE_CRM | write | yes | Delete task (204 empty) | ADAPT P2 |

## Meetings (`/meetings`)

4 routes. Decision: ADAPT P2. meeting_bookings table missing.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/meetings` | session/key/OAuth | member | write | no | Search meetings (query: cursor,limit,q,status,timeframe; 200 object) | ADAPT P2 |
| GET | `/meetings/summary` | session/key/OAuth | member | write | no | Meetings summary (200 object) | ADAPT P2 |
| POST | `/meetings` | session/key/OAuth | member | write | yes | Create meeting (body: object; 201 object) | ADAPT P2 |
| DELETE | `/meetings/:id` | session/key/OAuth | member | write | yes | Delete meeting (200 object) | ADAPT P2 |

## Automations (`/automations`)

8 routes. Decision: ADAPT P2. automation builder (E-later).

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/automations` | session/key/OAuth | member | write | no | List automations (200 AutomationList) | ADAPT P2 |
| POST | `/automations` | session/key/OAuth | member | write | yes | Create an automation (body: AutomationWrite; 201 object) | ADAPT P2 |
| GET | `/automations/:id` | session/key/OAuth | member | write | no | Get an automation (200 object) | ADAPT P2 |
| PATCH | `/automations/:id` | session/key/OAuth | member | write | yes | Update an automation (body: AutomationWrite; 200 object) | ADAPT P2 |
| PATCH | `/automations/:id/layout` | session/key/OAuth | member | write | yes | Patch automation layout (body: object; 200 object) | ADAPT P2 |
| DELETE | `/automations/:id` | session/key/OAuth | member | write | yes | Delete an automation (200 object) | ADAPT P2 |
| POST | `/automations/:id/test` | session/key/OAuth | member | write | yes | Test an automation (body: AutomationDryRunRequest; 200 AutomationDryRunResponse) | ADAPT P2 |
| GET | `/automations/:id/runs` | session/key/OAuth | member | write | no | List automation runs (query: limit; 200 AutomationRunList) | ADAPT P2 |

## Integrations (`/integrations`)

62 routes. Decision: ADAPT P2. per-provider adapters (HubSpot done; Salesforce, Apollo, Clay, Slack open); integration catalog.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| POST | `/integrations/oauth/start` | session | manage_settings | write | no | not in OpenAPI; StartIntegrationOAuth | ADAPT P2 |
| POST | `/integrations/oauth/finish` | session | manage_settings | write | no | not in OpenAPI; FinishIntegrationOAuth | ADAPT P2 |
| POST | `/integrations/oauth/reauth/:id` | session | manage_settings | write | no | not in OpenAPI; ReauthIntegration | ADAPT P2 |
| GET | `/integrations/slack/status` | session | member | write | no | not in OpenAPI; GetSlackStatus | ADAPT P2 |
| GET | `/integrations/slack/channels` | session | member | write | no | not in OpenAPI; ListSlackChannels | ADAPT P2 |
| PUT | `/integrations/slack/settings` | session | member | write | no | not in OpenAPI; UpdateSlackSettings | ADAPT P2 |
| GET | `/integrations/slack/link/:code` | session | member | write | no | not in OpenAPI; PreviewSlackLink | ADAPT P2 |
| POST | `/integrations/slack/link` | session | member | write | no | not in OpenAPI; ConfirmSlackLink | ADAPT P2 |
| POST | `/integrations/slack/link/verify` | session | member | write | no | not in OpenAPI; StartSlackLinkVerify | ADAPT P2 |
| PATCH | `/integrations/slack/link` | session | member | write | no | not in OpenAPI; UpdateMySlackLink | ADAPT P2 |
| DELETE | `/integrations/slack/link` | session | member | write | no | not in OpenAPI; DeleteMySlackLink | ADAPT P2 |
| DELETE | `/integrations/slack/links/:id` | session | member | write | no | not in OpenAPI; RemoveSlackLink | ADAPT P2 |
| GET | `/integrations/catalog` | session/key/OAuth | member | write | no | List the integration catalog (200 IntegrationCatalogList) | ADAPT P2 |
| GET | `/integrations/community` | session/key/OAuth | member | write | no | List community apps (query: limit,cursor; 200 CommunityAppList) | ADAPT P2 |
| GET | `/integrations/community/:slug` | session/key/OAuth | member | write | no | Get a community app (200 CommunityApp) | ADAPT P2 |
| GET | `/integrations/connections` | session/key/OAuth | member | write | no | List connections (200 IntegrationConnectionList) | ADAPT P2 |
| POST | `/integrations/connections` | session/key/OAuth | member | write | yes | Create a connection (body: IntegrationConnectionCreate; 201 IntegrationConnection) | ADAPT P2 |
| GET | `/integrations/connections/:id` | session/key/OAuth | member | write | no | Get a connection (200 IntegrationConnectionDetail) | ADAPT P2 |
| PATCH | `/integrations/connections/:id/config` | session/key/OAuth | member | write | yes | Update connection config (body: IntegrationConnectionConfigUpdate; 200 object) | ADAPT P2 |
| DELETE | `/integrations/connections/:id` | session/key/OAuth | member | write | yes | Disconnect (204 empty) | ADAPT P2 |
| GET | `/integrations/connections/:id/events` | session/key/OAuth | member | write | no | List event subscriptions (200 IntegrationEventSubscriptionList) | ADAPT P2 |
| POST | `/integrations/connections/:id/events` | session/key/OAuth | member | write | yes | Create an event subscription (body: IntegrationEventSubscriptionCreate; 201 IntegrationEventSubscription) | ADAPT P2 |
| DELETE | `/integrations/connections/:id/events/:eventId` | session/key/OAuth | member | write | yes | Delete an event subscription (204 empty) | ADAPT P2 |
| GET | `/integrations/connections/:id/field-mappings` | session/key/OAuth | member | write | no | List field mappings (200 IntegrationFieldMappingList) | ADAPT P2 |
| PUT | `/integrations/connections/:id/field-mappings` | session/key/OAuth | member | write | yes | Replace field mappings (body: IntegrationFieldMappingReplace; 200 IntegrationFieldMappingList) | ADAPT P2 |
| GET | `/integrations/connections/:id/runs` | session/key/OAuth | member | write | no | List sync runs (200 IntegrationSyncRunList) | ADAPT P2 |
| GET | `/integrations/connections/:id/webhook-secret` | session/key/OAuth | member; fresh-auth | write | no | Get the connection webhook secret (200 IntegrationWebhookSecret) | ADAPT P2 |
| PUT | `/integrations/connections/:id/signing-key` | session/key/OAuth | member | write | yes | Set the inbound signing key (body: IntegrationSigningKeyUpdate; 200 object) | ADAPT P2 |
| POST | `/integrations/connections/:id/rotate-inbound-url` | session/key/OAuth | member | write | yes | Rotate the inbound webhook URL (200 object) | ADAPT P2 |
| POST | `/integrations/connections/:id/test` | session/key/OAuth | member | write | yes | Test a connection (200 object) | ADAPT P2 |
| POST | `/integrations/connections/:id/push` | session/key/OAuth | member | write | yes | Push contacts to a CRM (body: IntegrationPushRequest; 200 IntegrationPushResult) | ADAPT P2 |
| GET | `/integrations/bookings` | session/key/OAuth | view_contacts / READ_CONTACTS | write | no | List meeting bookings (integrations view) (200 MeetingBookingList) | ADAPT P2 |
| GET | `/integrations/salesforce/:id/overview` | session/key/OAuth | member | write | no | Get the Salesforce sync overview (query: checks; 200 SalesforceFreeform) | ADAPT P2 |
| GET | `/integrations/salesforce/:id/settings` | session/key/OAuth | member | write | no | Get Salesforce sync settings (200 SalesforceFreeform) | ADAPT P2 |
| PUT | `/integrations/salesforce/:id/settings` | session/key/OAuth | member | write | yes | Replace Salesforce sync settings (body: SalesforceFreeform; 200 SalesforceFreeform) | ADAPT P2 |
| GET | `/integrations/salesforce/:id/metadata` | session/key/OAuth | member | write | no | Get Salesforce field metadata (200 SalesforceFreeform) | ADAPT P2 |
| GET | `/integrations/salesforce/:id/users` | session/key/OAuth | member | write | no | List Salesforce users (query: q; 200 object) | ADAPT P2 |
| GET | `/integrations/salesforce/:id/list-views` | session/key/OAuth | member | write | no | List Salesforce list views (query: object; 200 object) | ADAPT P2 |
| GET | `/integrations/salesforce/:id/campaigns` | session/key/OAuth | member | write | no | List Salesforce campaigns (query: q; 200 object) | ADAPT P2 |
| POST | `/integrations/salesforce/:id/import/preview` | session/key/OAuth | member | write | yes | Preview a Salesforce import (body: SalesforceImportPreviewRequest; 200 SalesforceFreeform) | ADAPT P2 |
| GET | `/integrations/salesforce/:id/import-sources` | session/key/OAuth | member | write | no | List Salesforce import sources (200 object) | ADAPT P2 |
| POST | `/integrations/salesforce/:id/import-sources` | session/key/OAuth | member | write | yes | Create a Salesforce import source (body: SalesforceImportSourceCreateInput; 201 SalesforceImportSource) | ADAPT P2 |
| PATCH | `/integrations/salesforce/:id/import-sources/:sourceId` | session/key/OAuth | member | write | yes | Update a Salesforce import source (body: SalesforceImportSourceUpdateInput; 200 SalesforceImportSource) | ADAPT P2 |
| POST | `/integrations/salesforce/:id/import-sources/:sourceId/run` | session/key/OAuth | member | write | yes | Run a Salesforce import now (200 SalesforceFreeform) | ADAPT P2 |
| DELETE | `/integrations/salesforce/:id/import-sources/:sourceId` | session/key/OAuth | member | write | yes | Delete a Salesforce import source (204 empty) | ADAPT P2 |
| GET | `/integrations/salesforce/:id/activity` | session/key/OAuth | member | write | no | List Salesforce sync activity (query: limit,status,contact_id,cursor; 200 SalesforceActivityList) | ADAPT P2 |
| POST | `/integrations/salesforce/:id/activity/retry` | session/key/OAuth | member | write | yes | Retry Salesforce activities (body: SalesforceRetryRequest; 200 SalesforceRetryResult) | ADAPT P2 |
| POST | `/integrations/salesforce/:id/sync-now` | session/key/OAuth | member | write | yes | Sync Salesforce now (200 SalesforceOk) | ADAPT P2 |
| GET | `/integrations/apollo/:id` | session/key/OAuth | member | write | no | Get the Apollo overview (200 ApolloOverview) | ADAPT P2 |
| PUT | `/integrations/apollo/:id/key` | session/key/OAuth | member | write | yes | Replace the Apollo API key (body: ApolloKeyRequest; 200 ApolloOverview) | ADAPT P2 |
| GET | `/integrations/apollo/:id/lists` | session/key/OAuth | member | write | no | List Apollo lists (200 object) | ADAPT P2 |
| POST | `/integrations/apollo/:id/import/preview` | session/key/OAuth | member | write | yes | Preview an Apollo import (body: object; 200 ApolloPreview) | ADAPT P2 |
| GET | `/integrations/apollo/:id/import-sources` | session/key/OAuth | member | write | no | List Apollo import sources (200 object) | ADAPT P2 |
| POST | `/integrations/apollo/:id/import-sources` | session/key/OAuth | member | write | yes | Create an Apollo import source (body: ApolloImportSourceCreateInput; 201 ApolloImportSource) | ADAPT P2 |
| PATCH | `/integrations/apollo/:id/import-sources/:sourceId` | session/key/OAuth | member | write | yes | Update an Apollo import source (body: ApolloImportSourceUpdateInput; 200 ApolloImportSource) | ADAPT P2 |
| POST | `/integrations/apollo/:id/import-sources/:sourceId/run` | session/key/OAuth | member | write | yes | Run an Apollo import now (200 ApolloImportSource) | ADAPT P2 |
| DELETE | `/integrations/apollo/:id/import-sources/:sourceId` | session/key/OAuth | member | write | yes | Delete an Apollo import source (204 empty) | ADAPT P2 |
| GET | `/integrations/apollo/:id/enrichments` | session/key/OAuth | member | write | no | List Apollo enrichment runs (query: limit; 200 object) | ADAPT P2 |
| POST | `/integrations/apollo/:id/enrichments` | session/key/OAuth | manage_contacts / BULK_CONTACTS | write | yes | Start an Apollo enrichment (body: ApolloEnrichmentRequest; 202 ApolloEnrichmentRun) | ADAPT P2 |
| GET | `/integrations/apollo/:id/enrichments/:runId` | session/key/OAuth | member | write | no | Get an Apollo enrichment run (200 ApolloEnrichmentRun) | ADAPT P2 |
| GET | `/integrations/clay/:id` | session/key/OAuth | member | write | no | Get Clay settings (200 ClaySettings) | ADAPT P2 |
| PATCH | `/integrations/clay/:id` | session/key/OAuth | member | write | yes | Update Clay settings (body: ClaySettingsUpdate; 200 ClaySettings) | ADAPT P2 |

## Social channels (`/social`)

42 routes. Decision: ADAPT P2. SocialProvider adapter (E3).

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/social/sandbox/link/:session` | public | - | ip | no | not in OpenAPI; SocialSandboxLink | ADAPT P2 |
| POST | `/social/sandbox/link/:session` | public | - | ip | no | not in OpenAPI; SocialSandboxLink | ADAPT P2 |
| GET | `/social/status` | session/key/OAuth | member | write | no | not in OpenAPI; GetSocialStatus | ADAPT P2 |
| GET | `/social/channels` | session/key/OAuth | member | write | no | not in OpenAPI; GetSocialChannels | ADAPT P2 |
| POST | `/social/audio` | session/key/OAuth | member | write | yes | not in OpenAPI; UploadSocialAudio | ADAPT P2 |
| DELETE | `/social/audio/:audio_id` | session/key/OAuth | member | write | yes | not in OpenAPI; DeleteSocialAudio | ADAPT P2 |
| POST | `/social/link` | session/key/OAuth | member | write | yes | not in OpenAPI; StartSocialLink | ADAPT P2 |
| POST | `/social/link/:session/complete` | session/key/OAuth | member | write | yes | not in OpenAPI; CompleteSocialLink | ADAPT P2 |
| DELETE | `/social/link` | session/key/OAuth | member | write | yes | not in OpenAPI; UnlinkSocial | ADAPT P2 |
| GET | `/social/connect-quote` | session/key/OAuth | member | write | no | not in OpenAPI; GetSocialConnectQuote | ADAPT P2 |
| POST | `/social/connections` | session/key/OAuth | member; fresh-auth | write | yes | not in OpenAPI; CreateSocialConnection | ADAPT P2 |
| GET | `/social/connections/:session` | session/key/OAuth | member | write | no | not in OpenAPI; GetSocialConnection | ADAPT P2 |
| POST | `/social/connections/:session/method` | session/key/OAuth | member | write | yes | not in OpenAPI; SocialConnectionMethod | ADAPT P2 |
| POST | `/social/connections/:session/resend` | session/key/OAuth | member | write | yes | not in OpenAPI; SocialConnectionResend | ADAPT P2 |
| DELETE | `/social/connections/:session` | session/key/OAuth | member | write | yes | not in OpenAPI; CancelSocialConnection | ADAPT P2 |
| GET | `/social/accounts` | session/key/OAuth | member | write | no | not in OpenAPI; ListSocialAccounts | ADAPT P2 |
| GET | `/social/accounts/:id` | session/key/OAuth | member | write | no | not in OpenAPI; GetSocialAccount | ADAPT P2 |
| PATCH | `/social/accounts/:id` | session/key/OAuth | member | write | yes | not in OpenAPI; PatchSocialAccount | ADAPT P2 |
| POST | `/social/accounts/:id/pause` | session/key/OAuth | member | write | yes | not in OpenAPI; SocialAccountAction | ADAPT P2 |
| POST | `/social/accounts/:id/resume` | session/key/OAuth | member | write | yes | not in OpenAPI; SocialAccountAction | ADAPT P2 |
| POST | `/social/accounts/:id/resync` | session/key/OAuth | member | write | yes | not in OpenAPI; SocialAccountAction | ADAPT P2 |
| DELETE | `/social/accounts/:id` | session/key/OAuth | member; fresh-auth | write | yes | not in OpenAPI; RemoveSocialAccount | ADAPT P2 |
| GET | `/social/search/catalog` | session/key/OAuth | member | write | no | not in OpenAPI; SocialSearchCatalog | ADAPT P2 |
| POST | `/social/search` | session/key/OAuth | member | write | yes | not in OpenAPI; SocialSearch | ADAPT P2 |
| GET | `/social/search/typeahead` | session/key/OAuth | member | write | no | not in OpenAPI; SocialTypeahead | ADAPT P2 |
| POST | `/social/search/parse-url` | session/key/OAuth | member | write | yes | not in OpenAPI; SocialParseURL | ADAPT P2 |
| POST | `/social/search/ai` | session/key/OAuth | member | write | yes | not in OpenAPI; SocialSearchAI | ADAPT P2 |
| POST | `/social/search/import` | session/key/OAuth | member | write | yes | not in OpenAPI; SocialSearchImport | ADAPT P2 |
| GET | `/social/imports/:id` | session/key/OAuth | member | write | no | not in OpenAPI; GetSocialImport | ADAPT P2 |
| GET | `/social/contacts/:contact_id/activity` | session/key/OAuth | member | write | no | not in OpenAPI; GetSocialContactActivity | ADAPT P2 |
| GET | `/social/saved-searches` | session/key/OAuth | member | write | no | not in OpenAPI; ListSocialSavedSearches | ADAPT P2 |
| POST | `/social/saved-searches` | session/key/OAuth | member | write | yes | not in OpenAPI; CreateSocialSavedSearch | ADAPT P2 |
| PATCH | `/social/saved-searches/:id` | session/key/OAuth | member | write | yes | not in OpenAPI; PatchSocialSavedSearch | ADAPT P2 |
| DELETE | `/social/saved-searches/:id` | session/key/OAuth | member | write | yes | not in OpenAPI; DeleteSocialSavedSearch | ADAPT P2 |
| GET | `/social/profiles` | session/key/OAuth | member | write | no | not in OpenAPI; GetSocialProfile | ADAPT P2 |
| GET | `/social/conversations` | session/key/OAuth | member | write | no | not in OpenAPI; ListSocialConversations | ADAPT P2 |
| GET | `/social/conversations/:id` | session/key/OAuth | member | write | no | not in OpenAPI; GetSocialConversation | ADAPT P2 |
| GET | `/social/conversations/:id/messages` | session/key/OAuth | member | write | no | not in OpenAPI; ListSocialMessages | ADAPT P2 |
| POST | `/social/conversations/:id/messages` | session/key/OAuth | member | write | yes | not in OpenAPI; SendSocialMessage | ADAPT P2 |
| POST | `/social/conversations/:id/read` | session/key/OAuth | member | write | yes | not in OpenAPI; MarkSocialConversationRead | ADAPT P2 |
| POST | `/social/connections/:session/sign-in` | session/key/OAuth | member | write | no | not in OpenAPI; SocialConnectionSignIn | ADAPT P2 |
| POST | `/social/connections/:session/answer` | session/key/OAuth | member | write | no | not in OpenAPI; SocialConnectionAnswer | ADAPT P2 |

## Domain and mailbox store (`/store`)

29 routes. Decision: ADAPT P2. domain and mailbox purchase adapters (E1).

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/store/status` | session/key/OAuth | member | write | no | not in OpenAPI; GetStoreStatus | ADAPT P2 |
| GET | `/store/domains/search` | session/key/OAuth | member | write | no | not in OpenAPI; SearchStoreDomains | ADAPT P2 |
| PUT | `/store/registrant` | session/key/OAuth | member | write | yes | not in OpenAPI; PutStoreRegistrant | ADAPT P2 |
| POST | `/store/quotes` | session/key/OAuth | member | write | yes | not in OpenAPI; CreateStoreQuote | ADAPT P2 |
| POST | `/store/orders` | session/key/OAuth | member; fresh-auth | write | yes | not in OpenAPI; CreateStoreOrder | ADAPT P2 |
| GET | `/store/orders` | session/key/OAuth | member | write | no | not in OpenAPI; ListStoreOrders | ADAPT P2 |
| GET | `/store/orders/:id` | session/key/OAuth | member | write | no | not in OpenAPI; GetStoreOrder | ADAPT P2 |
| GET | `/store/domains` | session/key/OAuth | member | write | no | not in OpenAPI; ListStoreDomains | ADAPT P2 |
| GET | `/store/domains/:id` | session/key/OAuth | member | write | no | not in OpenAPI; GetStoreDomain | ADAPT P2 |
| PATCH | `/store/domains/:id` | session/key/OAuth | member | write | yes | not in OpenAPI; PatchStoreDomain | ADAPT P2 |
| POST | `/store/domains/:id/renew` | session/key/OAuth | member; fresh-auth | write | yes | not in OpenAPI; RenewStoreDomain | ADAPT P2 |
| POST | `/store/domains/connect` | session/key/OAuth | member | write | yes | not in OpenAPI; ConnectStoreDomain | ADAPT P2 |
| POST | `/store/domains/:id/connection/check` | session/key/OAuth | member | write | yes | not in OpenAPI; CheckStoreDomainConnection | ADAPT P2 |
| POST | `/store/domains/:id/connection/regenerate` | session/key/OAuth | member | write | yes | not in OpenAPI; RegenerateStoreDomainConnection | ADAPT P2 |
| DELETE | `/store/domains/:id` | session/key/OAuth | member | write | yes | not in OpenAPI; RemoveStoreDomain | ADAPT P2 |
| POST | `/store/domains/:id/dns` | session/key/OAuth | member | write | yes | not in OpenAPI; AddStoreDNSRecord | ADAPT P2 |
| PATCH | `/store/domains/:id/dns/:record_id` | session/key/OAuth | member | write | yes | not in OpenAPI; UpdateStoreDNSRecord | ADAPT P2 |
| DELETE | `/store/domains/:id/dns/:record_id` | session/key/OAuth | member | write | yes | not in OpenAPI; DeleteStoreDNSRecord | ADAPT P2 |
| POST | `/store/domains/:id/dns/check` | session/key/OAuth | member | write | yes | not in OpenAPI; CheckStoreDNS | ADAPT P2 |
| POST | `/store/domains/:id/microsoft-consent` | session/key/OAuth | member | write | yes | not in OpenAPI; StartStoreMicrosoftConsent | ADAPT P2 |
| GET | `/store/mailboxes` | session/key/OAuth | member | write | no | not in OpenAPI; ListStoreMailboxes | ADAPT P2 |
| PATCH | `/store/mailboxes/:id` | session/key/OAuth | member | write | yes | not in OpenAPI; PatchStoreMailbox | ADAPT P2 |
| POST | `/store/photos` | session/key/OAuth | member | write | yes | not in OpenAPI; UploadStorePhoto | ADAPT P2 |
| GET | `/store/photos/:id` | session/key/OAuth | member | write | no | not in OpenAPI; GetStorePhoto | ADAPT P2 |
| PUT | `/store/mailboxes/:id/photo` | session/key/OAuth | member | write | yes | not in OpenAPI; SetStoreMailboxPhoto | ADAPT P2 |
| DELETE | `/store/mailboxes/:id` | session/key/OAuth | member; fresh-auth | write | yes | not in OpenAPI; CancelStoreMailbox | ADAPT P2 |
| POST | `/store/mailboxes/:id/resume` | session/key/OAuth | member; fresh-auth | write | yes | not in OpenAPI; ResumeStoreMailbox | ADAPT P2 |
| POST | `/store/domains/:id/transfer-out` | session/key/OAuth | manage_billing / MANAGE_STORE; fresh-auth | write | no | not in OpenAPI; TransferOutStoreDomain | ADAPT P2 |
| POST | `/store/mailboxes/:id/sign-in` | session/key/OAuth | member; fresh-auth | write | no | not in OpenAPI; StoreMailboxSignIn | ADAPT P2 |

## Agency (`/agency`)

62 routes. Decision: ADAPT P1. agencies, pools, branding tables exist; add agency API keys.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/agency` | agency key/staff | member | write | no | not in OpenAPI; ListAgencies | ADAPT P1 |
| GET | `/agency/plans` | agency key/staff | member | write | no | not in OpenAPI; ListAgencyPlans | ADAPT P1 |
| POST | `/agency` | agency key/staff | member | write | yes | not in OpenAPI; CreateAgency | ADAPT P1 |
| GET | `/agency/:agencyId` | agency key/staff | member | write | no | not in OpenAPI; GetAgency | ADAPT P1 |
| PATCH | `/agency/:agencyId` | agency key/staff | member | write | no | not in OpenAPI; UpdateAgency | ADAPT P1 |
| GET | `/agency/:agencyId/members` | agency key/staff | member | write | no | not in OpenAPI; ListAgencyStaff | ADAPT P1 |
| POST | `/agency/:agencyId/members` | agency key/staff | member; fresh-auth | write | yes | not in OpenAPI; AddAgencyStaff | ADAPT P1 |
| PATCH | `/agency/:agencyId/members/:userId` | agency key/staff | member; fresh-auth | write | no | not in OpenAPI; UpdateAgencyStaff | ADAPT P1 |
| DELETE | `/agency/:agencyId/members/:userId` | agency key/staff | member; fresh-auth | write | no | not in OpenAPI; RemoveAgencyStaff | ADAPT P1 |
| DELETE | `/agency/:agencyId/invitations/:invitationId` | agency key/staff | member | write | no | not in OpenAPI; CancelAgencyInvitation | ADAPT P1 |
| GET | `/agency/:agencyId/clients` | agency key/staff | member | write | no | not in OpenAPI; ListAgencyClients | ADAPT P1 |
| POST | `/agency/:agencyId/clients` | agency key/staff | member | write | yes | not in OpenAPI; CreateAgencyClient | ADAPT P1 |
| POST | `/agency/:agencyId/clients/attach` | agency key/staff | member; fresh-auth | write | yes | not in OpenAPI; AttachAgencyClient | ADAPT P1 |
| PATCH | `/agency/:agencyId/clients/:orgId` | agency key/staff | member | write | no | not in OpenAPI; UpdateAgencyClient | ADAPT P1 |
| DELETE | `/agency/:agencyId/clients/:orgId` | agency key/staff | member; fresh-auth | write | no | not in OpenAPI; DetachAgencyClient | ADAPT P1 |
| GET | `/agency/:agencyId/usage` | agency key/staff | member | write | no | not in OpenAPI; GetAgencyUsage | ADAPT P1 |
| GET | `/agency/:agencyId/ai-balance` | agency key/staff | member | write | no | not in OpenAPI; GetAgencyAIBalance | ADAPT P1 |
| POST | `/agency/:agencyId/clients/:orgId/ai-balance` | agency key/staff | member; fresh-auth | write | yes | not in OpenAPI; TransferAgencyAIBalance | ADAPT P1 |
| GET | `/agency/:agencyId/overview` | agency key/staff | member | write | no | not in OpenAPI; GetAgencyOverview | ADAPT P1 |
| GET | `/agency/:agencyId/mailboxes` | agency key/staff | member | write | no | not in OpenAPI; ListAgencyMailboxes | ADAPT P1 |
| GET | `/agency/:agencyId/store` | agency key/staff | member | write | no | not in OpenAPI; GetAgencyStore | ADAPT P1 |
| GET | `/agency/:agencyId/migrations/providers` | agency key/staff | member | write | no | not in OpenAPI; ListToolMigrationProviders | ADAPT P1 |
| GET | `/agency/:agencyId/migrations` | agency key/staff | member | write | no | not in OpenAPI; ListAgencyToolMigrations | ADAPT P1 |
| POST | `/agency/:agencyId/migrations` | agency key/staff | member | write | yes | not in OpenAPI; CreateAgencyToolMigration | ADAPT P1 |
| GET | `/agency/:agencyId/migrations/:id` | agency key/staff | member | write | no | not in OpenAPI; GetAgencyToolMigration | ADAPT P1 |
| POST | `/agency/:agencyId/migrations/:id/start` | agency key/staff | member | write | yes | not in OpenAPI; StartAgencyToolMigration | ADAPT P1 |
| POST | `/agency/:agencyId/migrations/:id/cancel` | agency key/staff | member | write | no | not in OpenAPI; CancelAgencyToolMigration | ADAPT P1 |
| POST | `/agency/:agencyId/migrations/:id/link-senders` | agency key/staff | member | write | no | not in OpenAPI; LinkAgencyToolMigrationSenders | ADAPT P1 |
| DELETE | `/agency/:agencyId/migrations/:id` | agency key/staff | member | write | no | not in OpenAPI; DismissAgencyToolMigration | ADAPT P1 |
| GET | `/agency/:agencyId/vendors` | agency key/staff | member | write | no | not in OpenAPI; ListAgencyVendors | ADAPT P1 |
| POST | `/agency/:agencyId/vendors` | agency key/staff | member; fresh-auth | write | yes | not in OpenAPI; CreateAgencyVendor | ADAPT P1 |
| PATCH | `/agency/:agencyId/vendors/:id` | agency key/staff | member; fresh-auth | write | no | not in OpenAPI; UpdateAgencyVendor | ADAPT P1 |
| DELETE | `/agency/:agencyId/vendors/:id` | agency key/staff | member; fresh-auth | write | no | not in OpenAPI; DeleteAgencyVendor | ADAPT P1 |
| PUT | `/agency/:agencyId/vendors/:id/clients/:orgId` | agency key/staff | member | write | no | not in OpenAPI; UseAgencyVendor | ADAPT P1 |
| GET | `/agency/:agencyId/inbox` | agency key/staff | member | write | no | not in OpenAPI; ListAgencyInbox | ADAPT P1 |
| GET | `/agency/:agencyId/inbox/thread` | agency key/staff | member | write | no | not in OpenAPI; GetAgencyInboxThread | ADAPT P1 |
| GET | `/agency/:agencyId/inbox/messages/:messageId` | agency key/staff | member | write | no | not in OpenAPI; GetAgencyInboxMessage | ADAPT P1 |
| POST | `/agency/:agencyId/billing/checkout` | agency key/staff | member; fresh-auth | write | yes | not in OpenAPI; AgencyCheckout | ADAPT P1 |
| GET | `/agency/:agencyId/billing/change/preview` | agency key/staff | member | write | no | not in OpenAPI; PreviewAgencyPlanChange | ADAPT P1 |
| POST | `/agency/:agencyId/billing/change` | agency key/staff | member; fresh-auth | write | yes | not in OpenAPI; ChangeAgencyPlan | ADAPT P1 |
| GET | `/agency/:agencyId/billing/auto-topup` | agency key/staff | member | write | no | not in OpenAPI; GetAgencyAutoTopup | ADAPT P1 |
| PUT | `/agency/:agencyId/billing/auto-topup` | agency key/staff | member; fresh-auth | write | no | not in OpenAPI; SetAgencyAutoTopup | ADAPT P1 |
| GET | `/agency/:agencyId/billing/ai-auto-topup` | agency key/staff | member | write | no | not in OpenAPI; GetAgencyAIAutoTopup | ADAPT P1 |
| PUT | `/agency/:agencyId/billing/ai-auto-topup` | agency key/staff | member; fresh-auth | write | no | not in OpenAPI; SetAgencyAIAutoTopup | ADAPT P1 |
| POST | `/agency/:agencyId/billing/topup` | agency key/staff | member; fresh-auth | write | yes | not in OpenAPI; AgencyTopup | ADAPT P1 |
| POST | `/agency/:agencyId/billing/ai-topup` | agency key/staff | member; fresh-auth | write | yes | not in OpenAPI; AgencyAITopup | ADAPT P1 |
| POST | `/agency/:agencyId/billing/portal` | agency key/staff | member; fresh-auth | write | no | not in OpenAPI; AgencyPortal | ADAPT P1 |
| GET | `/agency/:agencyId/brand` | agency key/staff | member | write | no | not in OpenAPI; GetAgencyBrand | ADAPT P1 |
| PUT | `/agency/:agencyId/brand` | agency key/staff | member | write | no | not in OpenAPI; UpdateAgencyBrand | ADAPT P1 |
| POST | `/agency/:agencyId/brand/logo` | agency key/staff | member | write | no | not in OpenAPI; UploadAgencyBrandLogo | ADAPT P1 |
| DELETE | `/agency/:agencyId/brand/logo` | agency key/staff | member | write | no | not in OpenAPI; DeleteAgencyBrandLogo | ADAPT P1 |
| POST | `/agency/:agencyId/brand/icon` | agency key/staff | member | write | no | not in OpenAPI; UploadAgencyBrandIcon | ADAPT P1 |
| DELETE | `/agency/:agencyId/brand/icon` | agency key/staff | member | write | no | not in OpenAPI; DeleteAgencyBrandIcon | ADAPT P1 |
| POST | `/agency/:agencyId/brand/sign-in-image` | agency key/staff | member | write | no | not in OpenAPI; UploadAgencyBrandSignInImage | ADAPT P1 |
| DELETE | `/agency/:agencyId/brand/sign-in-image` | agency key/staff | member | write | no | not in OpenAPI; DeleteAgencyBrandSignInImage | ADAPT P1 |
| PUT | `/agency/:agencyId/brand/domain` | agency key/staff | member | write | no | not in OpenAPI; SetAgencyPortalDomain | ADAPT P1 |
| POST | `/agency/:agencyId/brand/domain/verify` | agency key/staff | member | write | no | not in OpenAPI; VerifyAgencyPortalDomain | ADAPT P1 |
| GET | `/agency/:agencyId/api-keys` | agency key/staff | member | write | no | not in OpenAPI; ListAgencyAPIKeys | ADAPT P1 |
| GET | `/agency/:agencyId/api-keys/permissions` | agency key/staff | member | write | no | not in OpenAPI; ListAgencyAPIKeyPermissions | ADAPT P1 |
| POST | `/agency/:agencyId/api-keys` | agency key/staff | member; fresh-auth | write | yes | not in OpenAPI; CreateAgencyAPIKey | ADAPT P1 |
| PATCH | `/agency/:agencyId/api-keys/:keyId` | agency key/staff | member; fresh-auth | write | no | not in OpenAPI; UpdateAgencyAPIKey | ADAPT P1 |
| DELETE | `/agency/:agencyId/api-keys/:keyId` | agency key/staff | member; fresh-auth | write | no | not in OpenAPI; RevokeAgencyAPIKey | ADAPT P1 |

## Client reports (`/reports`)

10 routes. Decision: ADAPT P2. client reports (live link, schedule).

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/reports` | session/key/OAuth | member | analytics | no | not in OpenAPI; ListClientReports | ADAPT P2 |
| POST | `/reports` | session/key/OAuth | member | analytics | yes | not in OpenAPI; CreateClientReport | ADAPT P2 |
| GET | `/reports/:id` | session/key/OAuth | member | analytics | no | not in OpenAPI; GetClientReport | ADAPT P2 |
| GET | `/reports/:id/preview` | session/key/OAuth | member | analytics | no | not in OpenAPI; PreviewClientReport | ADAPT P2 |
| PATCH | `/reports/:id` | session/key/OAuth | member | analytics | yes | not in OpenAPI; UpdateClientReport | ADAPT P2 |
| DELETE | `/reports/:id` | session/key/OAuth | member | analytics | yes | not in OpenAPI; DeleteClientReport | ADAPT P2 |
| POST | `/reports/:id/link` | session/key/OAuth | member | analytics | yes | not in OpenAPI; CreateClientReportLink | ADAPT P2 |
| DELETE | `/reports/:id/link` | session/key/OAuth | member | analytics | yes | not in OpenAPI; RevokeClientReportLink | ADAPT P2 |
| PUT | `/reports/:id/schedule` | session/key/OAuth | member | analytics | yes | not in OpenAPI; SetClientReportSchedule | ADAPT P2 |
| DELETE | `/reports/:id/schedule` | session/key/OAuth | member | analytics | yes | not in OpenAPI; DeleteClientReportSchedule | ADAPT P2 |

## Email images (`/email-images`)

3 routes. Decision: ADAPT P2. Supabase Storage bucket.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/email-images` | session/key/OAuth | view_campaigns / READ_CAMPAIGNS | write | no | List email images (query: cursor,limit; 200 object) | ADAPT P2 |
| POST | `/email-images` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Upload email image (201 object) | ADAPT P2 |
| DELETE | `/email-images/:id` | session/key/OAuth | manage_campaigns / WRITE_CAMPAIGNS | write | yes | Delete email image (204 empty) | ADAPT P2 |

## Outreach settings (`/outreach`)

2 routes. Decision: ADAPT P2. workspace outreach settings.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/outreach/settings` | session/key/OAuth | manage_settings / WRITE_CAMPAIGNS | - | no | Get outreach settings (200 AdvancedOutreachSettings) | ADAPT P2 |
| PATCH | `/outreach/settings` | session/key/OAuth | manage_settings / WRITE_CAMPAIGNS | - | yes | Update outreach settings (body: UpsertOutreachSettingsRequest; 204 empty) | ADAPT P2 |

## MCP endpoint (`/mcp`)

1 routes. Decision: ADAPT P2. one POST /api/mcp route, API-key bearer, tools mapped to the REST routes.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| POST | `/mcp` | key/OAuth | member | write | no | not in OpenAPI; MCPEndpoint | ADAPT P2 |

## CLI sign-in (`/auth/cli`)

7 routes. Decision: ADAPT P2. device-code sign-in for the demail CLI that mints an API key.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| POST | `/auth/cli/code` | public | - | ip(auth) | no | not in OpenAPI; CLIAuthStart | ADAPT P2 |
| POST | `/auth/cli/admin/code` | public | - | ip(auth) | no | not in OpenAPI; AdminDeviceStart | ADAPT P2 |
| POST | `/auth/cli/admin/poll` | public | - | ip(auth) | no | not in OpenAPI; AdminDevicePoll | ADAPT P2 |
| POST | `/auth/cli/poll` | public | - | ip(auth) | no | not in OpenAPI; CLIAuthPoll | ADAPT P2 |
| GET | `/auth/cli/codes/:code` | session | member | write+code-budget | no | not in OpenAPI; CLIAuthDescribeCode | ADAPT P2 |
| POST | `/auth/cli/codes/:code/approve` | session | member; fresh-auth | write+code-budget | no | not in OpenAPI; CLIAuthApproveCode | ADAPT P2 |
| POST | `/auth/cli/codes/:code/deny` | session | member | write+code-budget | no | not in OpenAPI; CLIAuthDenyCode | ADAPT P2 |

## Current user (`/me`, `/auth/me`)

25 routes. Decision: SKIP, ADAPT P2. Supabase Auth owns password, identities and profile; profile columns in a profiles table or Supabase user metadata; notifications table + Realtime; device tokens skipped (no native app); account deletion maps to Supabase auth.admin.deleteUser; saved table columns: client state.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/auth/me` | session | member | ip(auth) | no | Get the authenticated user (200 User) | SKIP |
| PATCH | `/auth/me` | session | member | ip(auth) | no | Update the authenticated user's profile (body: UpdateProfileRequest; 200 User) | SKIP |
| PATCH | `/auth/me/onboarding` | session | member | ip(auth) | no | not in OpenAPI; CompleteOnboarding | ADAPT P2 |
| PUT | `/auth/me/product-tour` | session | member | ip(auth) | no | not in OpenAPI; CompleteProductTour | ADAPT P2 |
| POST | `/auth/me/avatar` | session | member | ip(auth) | no | not in OpenAPI; UploadUserAvatar | ADAPT P2 |
| DELETE | `/auth/me/avatar` | session | member | ip(auth) | no | not in OpenAPI; DeleteUserAvatar | ADAPT P2 |
| POST | `/auth/me/password` | session | member; no-partner | write+ip(auth) | no | Change password (body: ChangePasswordRequest; 200 TokenPair) | SKIP |
| POST | `/auth/me/password/link` | session | member; no-partner | write+ip(auth) | no | Send a set-password link (200 empty) | SKIP |
| GET | `/auth/me/identities` | session | member | ip(auth) | no | List sign-in methods (200 object) | SKIP |
| DELETE | `/auth/me/identities/:provider` | session | member; fresh-auth | write+ip(auth) | no | Remove a sign-in method (204 empty) | SKIP |
| PUT | `/auth/me/send-preferences` | session | member | ip(auth) | no | not in OpenAPI; UpdateSendPreferences | ADAPT P2 |
| GET | `/auth/me/notification-preferences` | session | member | ip(auth) | no | not in OpenAPI; GetNotificationPreferences | ADAPT P2 |
| PUT | `/auth/me/notification-preferences` | session | member | ip(auth) | no | not in OpenAPI; UpdateNotificationPreferences | ADAPT P2 |
| GET | `/auth/me/notifications` | session | member | ip(auth) | no | not in OpenAPI; ListNotifications | ADAPT P2 |
| PUT | `/auth/me/notifications` | session | member | ip(auth) | no | not in OpenAPI; MarkAllNotificationsRead | ADAPT P2 |
| POST | `/auth/me/notifications/:id/read` | session | member | ip(auth) | no | not in OpenAPI; MarkNotificationRead | ADAPT P2 |
| POST | `/auth/me/device-tokens` | session | member | ip(auth) | no | not in OpenAPI; RegisterDeviceToken | ADAPT P2 |
| DELETE | `/auth/me/device-tokens/:token` | session | member | ip(auth) | no | not in OpenAPI; DeleteDeviceToken | ADAPT P2 |
| GET | `/me` | session/key/OAuth | member | - | no | Get identity (200 object) | ADAPT P2 |
| GET | `/me/danger-zone` | session | member | - | no | not in OpenAPI; GetAccountDangerZone | ADAPT P2 |
| POST | `/me/danger-zone/delete` | session | member; fresh-auth | - | no | not in OpenAPI; ScheduleAccountDeletion | ADAPT P2 |
| DELETE | `/me/danger-zone/delete` | session | member | - | no | not in OpenAPI; CancelAccountDeletion | ADAPT P2 |
| GET | `/me/views/:view` | session | member | - | no | not in OpenAPI; GetViewPreferences | SKIP |
| PUT | `/me/views/:view` | session | member | - | no | not in OpenAPI; UpdateViewPreferences | SKIP |
| DELETE | `/me/views/:view` | session | member | - | no | not in OpenAPI; ResetViewPreferences | SKIP |

## Importers from other tools (`/migrations`)

8 routes. Decision: ADAPT P2. importers from other tools.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/migrations/providers` | session/key/OAuth | manage_contacts / IMPORT_TOOLS | write | no | not in OpenAPI; ListToolMigrationProviders | ADAPT P2 |
| GET | `/migrations` | session/key/OAuth | manage_contacts / IMPORT_TOOLS | write | no | not in OpenAPI; ListToolMigrations | ADAPT P2 |
| POST | `/migrations` | session/key/OAuth | manage_contacts / IMPORT_TOOLS | write | yes | not in OpenAPI; CreateToolMigration | ADAPT P2 |
| GET | `/migrations/:id` | session/key/OAuth | manage_contacts / IMPORT_TOOLS | write | no | not in OpenAPI; GetToolMigration | ADAPT P2 |
| POST | `/migrations/:id/start` | session/key/OAuth | manage_contacts / IMPORT_TOOLS | write | yes | not in OpenAPI; StartToolMigration | ADAPT P2 |
| POST | `/migrations/:id/cancel` | session/key/OAuth | manage_contacts / IMPORT_TOOLS | write | yes | not in OpenAPI; CancelToolMigration | ADAPT P2 |
| POST | `/migrations/:id/link-senders` | session/key/OAuth | manage_contacts / IMPORT_TOOLS | write | yes | not in OpenAPI; LinkToolMigrationSenders | ADAPT P2 |
| DELETE | `/migrations/:id` | session/key/OAuth | manage_contacts / IMPORT_TOOLS | write | yes | not in OpenAPI; DismissToolMigration | ADAPT P2 |

## Sign-in, sessions and sign-in setup (`/auth`)

58 routes. Decision: SKIP. native app attestation, reseller login, portal exchange: Go stack products; Supabase Auth config; the setup claim is the first sign-up; replaced by Supabase Auth (email+password, OAuth, MFA, sessions).

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/auth/portal` | public | - | ip | no | not in OpenAPI; PortalInfo | SKIP |
| GET | `/auth/captcha-frame` | public | - | ip | no | not in OpenAPI; CaptchaFrame | SKIP |
| POST | `/auth/app-attest/challenge` | public | - | ip(auth) | no | Mint an App Attest challenge (200 object) | SKIP |
| POST | `/auth/app-attest/keys` | public | - | ip(auth) | no | Register an App Attest key (body: object; 204 empty) | SKIP |
| POST | `/auth/passkey/login/begin` | public | - | ip(auth) | no | Begin passkey (WebAuthn) login (200 PasskeyLoginChallenge) | SKIP |
| GET | `/auth/config` | public | - | ip(auth) | no | not in OpenAPI; AuthConfig | SKIP |
| POST | `/auth/setup` | public | - | ip(auth) | no | not in OpenAPI; SetupClaim | SKIP |
| POST | `/auth/login` | public | - | ip(auth) | no | Start login (request email code) (body: AuthCredentials; 200 AuthSession) | SKIP |
| POST | `/auth/login/confirm` | public | - | ip(auth) | no | Confirm login (exchange code for tokens) (body: ConfirmRequest; 200 LoginResult) | SKIP |
| POST | `/auth/login/initial-password` | public | - | ip(auth) | no | Replace an issued initial password and continue signing in (body: InitialPasswordRequest; 200 AuthSession) | SKIP |
| POST | `/auth/register` | public | - | ip(auth) | no | Start registration (request email code) (body: AuthCredentials; 200 AuthSession) | SKIP |
| POST | `/auth/register/confirm` | public | - | ip(auth) | no | Confirm registration (body: ConfirmRequest; 204 empty) | SKIP |
| POST | `/auth/refresh` | public | - | ip(auth) | no | Refresh the token pair (body: RefreshRequest; 200 TokenPair) | SKIP |
| POST | `/auth/reset-password` | public | - | ip(auth) | no | Start password reset (body: ResetPasswordStartRequest; 200 empty) | SKIP |
| POST | `/auth/reset-password/session` | public | - | ip(auth) | no | not in OpenAPI; ResetPasswordSession | SKIP |
| POST | `/auth/reset-password/confirm` | public | - | ip(auth) | no | Confirm password reset (body: ResetPasswordConfirmRequest; 200 empty) | SKIP |
| POST | `/auth/passkey/login/finish` | public | - | ip(auth) | no | Finish passkey (WebAuthn) login (body: PasskeyLoginFinishRequest; 200 TokenPair) | SKIP |
| GET | `/auth/providers` | public | - | ip(auth) | no | not in OpenAPI; AuthProviders | SKIP |
| POST | `/auth/apple` | public | - | ip(auth) | no | not in OpenAPI; AppleTokenLogin | SKIP |
| POST | `/auth/google` | public | - | ip(auth) | no | not in OpenAPI; GoogleTokenLogin | SKIP |
| POST | `/auth/oidc/begin` | public | - | ip(auth) | no | not in OpenAPI; OIDCBegin | SKIP |
| GET | `/auth/oidc/callback` | public | - | ip(auth) | no | not in OpenAPI; OIDCCallback | SKIP |
| POST | `/auth/google/begin` | public | - | ip(auth) | no | not in OpenAPI; GoogleBegin | SKIP |
| GET | `/auth/google/callback` | public | - | ip(auth) | no | not in OpenAPI; GoogleCallback | SKIP |
| POST | `/auth/apple/begin` | public | - | ip(auth) | no | not in OpenAPI; AppleBegin | SKIP |
| POST | `/auth/apple/callback` | public | - | ip(auth) | no | not in OpenAPI; AppleCallback | SKIP |
| GET | `/auth/apple/callback` | public | - | ip(auth) | no | not in OpenAPI; AppleCallback | SKIP |
| POST | `/auth/sso/exchange` | public | - | ip(auth) | no | not in OpenAPI; SSOExchange | SKIP |
| POST | `/auth/oidc/exchange` | public | - | ip(auth) | no | not in OpenAPI; SSOExchange | SKIP |
| POST | `/auth/sso/link` | public | - | ip(auth) | no | Link a provider sign-in to an existing password account (body: SSOLinkRequest; 200 LoginResult) | SKIP |
| POST | `/auth/2fa/verify` | public | - | ip(auth) | no | Verify 2FA login challenge (body: TwoFAVerifyRequest; 200 TokenPair) | SKIP |
| POST | `/auth/portal/exchange` | public | - | ip(auth) | no | not in OpenAPI; PortalExchange | SKIP |
| POST | `/auth/partner/exchange` | public | - | ip(auth) | no | not in OpenAPI; PartnerLoginExchange | SKIP |
| POST | `/auth/logout` | session | member | ip(auth) | no | Log out the current session (204 empty) | SKIP |
| POST | `/auth/logout-all` | session | member | ip(auth) | no | Log out all sessions (204 empty) | SKIP |
| GET | `/auth/sessions` | session | member | ip(auth) | no | List active sessions (200 SessionList) | SKIP |
| DELETE | `/auth/sessions` | session | member | ip(auth) | no | Revoke all other sessions (204 empty) | SKIP |
| DELETE | `/auth/sessions/:id` | session | member | ip(auth) | no | Revoke a specific session (204 empty) | SKIP |
| GET | `/auth/instance` | session | member | ip(auth) | no | not in OpenAPI; InstanceVersion | SKIP |
| GET | `/auth/2fa/status` | session | member | ip(auth) | no | Get 2FA status (200 TwoFAStatus) | SKIP |
| POST | `/auth/2fa/enroll/start` | session | member; no-partner | ip(auth) | no | Begin 2FA enrollment (200 TwoFAEnrollStart) | SKIP |
| POST | `/auth/2fa/enroll/confirm` | session | member; no-partner | ip(auth) | no | Confirm 2FA enrollment (body: TwoFACodeRequest; 200 TwoFARecoveryCodes) | SKIP |
| DELETE | `/auth/2fa` | session | member | ip(auth) | no | Disable 2FA (body: TwoFACodeRequest; 200 OkResponse) | SKIP |
| POST | `/auth/2fa/recovery-codes` | session | member | ip(auth) | no | Regenerate recovery codes (body: TwoFACodeRequest; 200 TwoFARecoveryCodes) | SKIP |
| POST | `/auth/reauth` | session | member | ip(auth) | no | not in OpenAPI; Reauth | SKIP |
| GET | `/auth/reauth/methods` | session | member | ip(auth) | no | not in OpenAPI; ReauthMethods | SKIP |
| POST | `/auth/reauth/passkey/begin` | session | member | ip(auth) | no | not in OpenAPI; ReauthPasskeyBegin | SKIP |
| POST | `/auth/reauth/passkey/finish` | session | member | ip(auth) | no | not in OpenAPI; ReauthPasskeyFinish | SKIP |
| POST | `/auth/reauth/sso/begin` | session | member | ip(auth) | no | not in OpenAPI; ReauthSSOBegin | SKIP |
| POST | `/auth/reauth/sso/finish` | session | member | ip(auth) | no | not in OpenAPI; ReauthSSOFinish | SKIP |
| POST | `/auth/reauth/native/begin` | session | member | ip(auth) | no | not in OpenAPI; ReauthNativeBegin | SKIP |
| POST | `/auth/reauth/native` | session | member | ip(auth) | no | not in OpenAPI; ReauthNative | SKIP |
| POST | `/auth/passkey/register/begin` | session | member; fresh-auth, no-partner | ip(auth) | no | not in OpenAPI; PasskeyRegisterBegin | SKIP |
| POST | `/auth/passkey/register/finish` | session | member; fresh-auth, no-partner | ip(auth) | no | not in OpenAPI; PasskeyRegisterFinish | SKIP |
| GET | `/auth/passkey/credentials` | session | member | ip(auth) | no | List passkey credentials (200 PasskeyCredentialList) | SKIP |
| PATCH | `/auth/passkey/credentials/:id` | session | member | ip(auth) | no | Rename a passkey (body: PasskeyRenameRequest; 200 PasskeyCredential) | SKIP |
| DELETE | `/auth/passkey/credentials/:id` | session | member; fresh-auth | ip(auth) | no | Delete a passkey (204 empty) | SKIP |
| POST | `/auth/portal/handoff` | session | member | write+ip(auth) | no | not in OpenAPI; PortalHandoff | SKIP |

## OAuth 2.1 server and registered apps (`/oauth`)

25 routes. Decision: SKIP. OAuth 2.1 server for third-party apps and MCP; first release uses API keys only; third-party app registry; revisit with the OAuth server.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| POST | `/oauth/token` | public | - | - | no | not in OpenAPI; OAuthToken | SKIP |
| POST | `/oauth/revoke` | public | - | - | no | not in OpenAPI; OAuthRevoke | SKIP |
| POST | `/oauth/register` | public | - | - | no | not in OpenAPI; OAuthRegisterClient | SKIP |
| GET | `/oauth/applications` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | no | List o auth applications (200 object) | SKIP |
| POST | `/oauth/applications` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | yes | Create o auth application (body: object; 201 object) | SKIP |
| GET | `/oauth/applications/:id` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | no | Get o auth application (200 object) | SKIP |
| PATCH | `/oauth/applications/:id` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | yes | Update o auth application (body: object; 200 object) | SKIP |
| DELETE | `/oauth/applications/:id` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | yes | Delete o auth application (200 object) | SKIP |
| POST | `/oauth/applications/:id/rotate-secret` | session/key/OAuth | manage_apikeys / API_KEYS; fresh-auth, no-OAuth, no-agency-key | write | yes | Rotate o auth application secret (200 object) | SKIP |
| POST | `/oauth/applications/:id/logo` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | yes | Upload o auth application logo (200 object) | SKIP |
| DELETE | `/oauth/applications/:id/logo` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | yes | Delete o auth application logo (200 object) | SKIP |
| GET | `/oauth/applications/:id/listing` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | no | Get o auth app listing (200 object) | SKIP |
| PUT | `/oauth/applications/:id/listing` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | yes | Put o auth app listing (body: object; 200 object) | SKIP |
| DELETE | `/oauth/applications/:id/listing` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | yes | Delete o auth app listing (200 object) | SKIP |
| GET | `/oauth/applications/:id/webhook-secret` | session/key/OAuth | manage_apikeys / API_KEYS; fresh-auth, no-OAuth, no-agency-key | write | no | Get o auth app webhook secret (200 object) | SKIP |
| POST | `/oauth/applications/:id/webhook-secret/rotate` | session/key/OAuth | manage_apikeys / API_KEYS; fresh-auth, no-OAuth, no-agency-key | write | yes | Rotate o auth app webhook secret (200 object) | SKIP |
| GET | `/oauth/applications/:id/webhook-endpoints` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | no | List o auth app webhook endpoints (200 object) | SKIP |
| GET | `/oauth/applications/:id/webhook-deliveries` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | no | List o auth app webhook deliveries (query: cursor,event_type,limit,status; 200 object) | SKIP |
| POST | `/oauth/application-logo` | session/key/OAuth | manage_apikeys / API_KEYS; no-OAuth, no-agency-key | write | yes | Upload o auth app logo (200 object) | SKIP |
| GET | `/oauth/authorize/details` | session | member | write | no | not in OpenAPI; OAuthAuthorizeDetails | SKIP |
| POST | `/oauth/authorize` | session | member; fresh-auth | write | no | not in OpenAPI; OAuthAuthorize | SKIP |
| GET | `/oauth/authorized-apps` | session | member | write | no | not in OpenAPI; ListAuthorizedApps | SKIP |
| DELETE | `/oauth/authorized-apps/:id` | session | member | write | no | not in OpenAPI; RevokeAuthorizedApp | SKIP |
| GET | `/oauth/workspace-authorizations` | session | member | write | no | not in OpenAPI; ListWorkspaceAuthorizations | SKIP |
| DELETE | `/oauth/workspace-authorizations/:id/members/:userId` | session | member | write | no | not in OpenAPI; RevokeWorkspaceAuthorization | SKIP |

## Subscription, plans and limit requests

29 routes. Decision: SKIP. hosted billing of the Go stack; optional Stripe adapter is a later item.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/plans` | session/key/OAuth | member | - | no | List plans (200 PlanList) | SKIP |
| DELETE | `/limit-requests/:id` | session | member | - | no | not in OpenAPI; CancelLimitRequest | SKIP |
| GET | `/subscription` | session | member | write | no | not in OpenAPI; GetSubscription | SKIP |
| GET | `/subscription/limits` | session | member | write | no | not in OpenAPI; GetSubscriptionLimits | SKIP |
| GET | `/subscription/trial` | session | member | write | no | not in OpenAPI; GetTrialStatus | SKIP |
| GET | `/subscription/features` | session | member | write | no | not in OpenAPI; GetFeatureStatus | SKIP |
| POST | `/subscription/checkout` | session | manage_billing; fresh-auth | write | no | not in OpenAPI; CreateCheckoutSession | SKIP |
| GET | `/subscription/offers` | session | member | write | no | not in OpenAPI; ListPlanOffers | SKIP |
| POST | `/subscription/offers/:planId/checkout` | session | manage_billing; fresh-auth | write | no | not in OpenAPI; PlanOfferCheckout | SKIP |
| POST | `/subscription/discount/validate` | session | member | write | no | not in OpenAPI; ValidateDiscountCode | SKIP |
| POST | `/subscription/portal` | session | manage_billing; fresh-auth | write | no | not in OpenAPI; CreateBillingPortalSession | SKIP |
| POST | `/subscription/cancel` | session | manage_billing; fresh-auth | write | no | not in OpenAPI; CancelSubscription | SKIP |
| POST | `/subscription/change-plan` | session | manage_billing; fresh-auth | write | no | not in OpenAPI; ChangePlan | SKIP |
| GET | `/subscription/preview-change` | session | manage_billing | write | no | not in OpenAPI; PreviewPlanChange | SKIP |
| GET | `/subscription/discounts` | session | manage_billing | write | no | not in OpenAPI; ListAppliedDiscounts | SKIP |
| GET | `/subscription/credits` | session | manage_billing | write | no | not in OpenAPI; GetCreditBalance | SKIP |
| GET | `/subscription/credits/transactions` | session | manage_billing | write | no | not in OpenAPI; ListCreditTransactions | SKIP |
| GET | `/subscription/credits/usage` | session | manage_billing | write | no | not in OpenAPI; GetCreditUsage | SKIP |
| GET | `/subscription/credits/settings` | session | manage_billing | write | no | not in OpenAPI; GetCreditSettings | SKIP |
| PATCH | `/subscription/credits/settings` | session | manage_billing; fresh-auth | write | no | not in OpenAPI; UpdateCreditSettings | SKIP |
| GET | `/subscription/balance` | session | manage_billing | write | no | not in OpenAPI; GetBalance | SKIP |
| POST | `/subscription/balance/top-up` | session | manage_billing; fresh-auth | write | yes | not in OpenAPI; TopUpBalance | SKIP |
| POST | `/subscription/balance/checkout` | session | manage_billing; fresh-auth | write | no | not in OpenAPI; CreateBalanceCheckout | SKIP |
| POST | `/subscription/balance/payment-method` | session | manage_billing; fresh-auth | write | no | not in OpenAPI; CreatePaymentMethodSetup | SKIP |
| POST | `/subscription/balance/setup-intent` | session | manage_billing; fresh-auth | write | no | not in OpenAPI; CreateCardSetupIntent | SKIP |
| POST | `/subscription/balance/setup-intent/default` | session | manage_billing; fresh-auth | write | no | not in OpenAPI; AdoptCardSetup | SKIP |
| PATCH | `/subscription/balance/auto-reload` | session | manage_billing; fresh-auth | write | no | not in OpenAPI; UpdateAutoReload | SKIP |
| GET | `/subscription/balance/invoices` | session | manage_billing | write | no | not in OpenAPI; ListBalanceInvoices | SKIP |
| POST | `/subscription/enterprise-inquiry` | session | member | write | no | not in OpenAPI; SubmitEnterpriseInquiry | SKIP |

## Pool link and cloud link

54 routes. Decision: SKIP. link to the Go stack's hosted service.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| POST | `/pool-link/codes` | public | - | ip(auth) | no | not in OpenAPI; PoolLinkStart | SKIP |
| POST | `/pool-link/poll` | public | - | ip(auth) | no | not in OpenAPI; PoolLinkPoll | SKIP |
| GET | `/pool-link/codes/:code` | session | member | write+code-budget | no | not in OpenAPI; PoolLinkDescribeCode | SKIP |
| POST | `/pool-link/codes/:code/approve` | session | member; fresh-auth | write+code-budget | no | not in OpenAPI; PoolLinkApproveCode | SKIP |
| POST | `/pool-link/codes/:code/deny` | session | member | write+code-budget | no | not in OpenAPI; PoolLinkDenyCode | SKIP |
| GET | `/pool-link/offer` | session | member | write | no | not in OpenAPI; PoolLinkOffer | SKIP |
| POST | `/pool-link/checkout` | session | manage_billing; fresh-auth | write | no | not in OpenAPI; PoolLinkCheckout | SKIP |
| GET | `/pool-link/instances` | session | manage_settings | write | no | not in OpenAPI; PoolLinkListInstances | SKIP |
| DELETE | `/pool-link/instances/:id` | session | manage_settings | write | no | not in OpenAPI; PoolLinkRevokeInstance | SKIP |
| GET | `/pool-link/instance` | pool token | member | - | no | not in OpenAPI; PoolLinkInstanceInfo | SKIP |
| DELETE | `/pool-link/instance` | pool token | member | - | no | not in OpenAPI; PoolLinkInstanceDisconnect | SKIP |
| GET | `/pool-link/instance/mailboxes` | pool token | member | - | no | not in OpenAPI; PoolLinkInstanceMailboxes | SKIP |
| GET | `/pool-link/instance/standing` | pool token | member | - | no | not in OpenAPI; PoolLinkInstanceStanding | SKIP |
| POST | `/pool-link/instance/analytics/warmup` | pool token | member | - | no | not in OpenAPI; PoolLinkWarmupStats | SKIP |
| POST | `/pool-link/instance/analytics/warmup/placement` | pool token | member | - | no | not in OpenAPI; PoolLinkWarmupPlacement | SKIP |
| POST | `/pool-link/instance/mailboxes` | pool token | member | - | no | not in OpenAPI; PoolLinkEnroll | SKIP |
| POST | `/pool-link/instance/mailboxes/associate-smtp` | pool token | member | - | no | not in OpenAPI; PoolLinkAssociateSMTPIMAP | SKIP |
| GET | `/pool-link/instance/mailboxes/:remoteId` | pool token | member | - | no | not in OpenAPI; PoolLinkGetMailbox | SKIP |
| PATCH | `/pool-link/instance/mailboxes/:remoteId` | pool token | member | - | no | not in OpenAPI; PoolLinkPatchMailbox | SKIP |
| PATCH | `/pool-link/instance/mailboxes/:remoteId/participation` | pool token | member | - | no | not in OpenAPI; PoolLinkPatchMailbox | SKIP |
| DELETE | `/pool-link/instance/mailboxes/:remoteId` | pool token | member | - | no | not in OpenAPI; PoolLinkUnenroll | SKIP |
| POST | `/pool-link/instance/oauth/start` | pool token | member | - | no | not in OpenAPI; PoolLinkOAuthStart | SKIP |
| POST | `/pool-link/instance/oauth/finish` | pool token | member | - | no | not in OpenAPI; PoolLinkOAuthFinish | SKIP |
| POST | `/pool-link/instance/oauth/start-correlated` | pool token | member | - | no | not in OpenAPI; PoolLinkOAuthStart | SKIP |
| POST | `/pool-link/instance/oauth/finish-correlated` | pool token | member | - | no | not in OpenAPI; PoolLinkOAuthFinish | SKIP |
| POST | `/pool-link/instance/mailboxes/adopt-correlated` | pool token | member | - | no | not in OpenAPI; PoolLinkAdopt | SKIP |
| GET | `/pool-link/instance/mailboxes/:remoteId/token` | pool token | member | - | no | not in OpenAPI; PoolLinkAccessToken | SKIP |
| GET | `/pool-link/instance/mailboxes/:remoteId/warmup-tokens/:token` | pool token | member | - | no | not in OpenAPI; PoolLinkVerifyWarmupToken | SKIP |
| POST | `/pool-link/instance/mailboxes/:remoteId/warmup-deliveries` | pool token | member | - | no | not in OpenAPI; PoolLinkVerifyWarmupDelivery | SKIP |
| GET | `/pool-link/instance/workspace-mailboxes` | pool token | member | - | no | not in OpenAPI; PoolLinkWorkspaceMailboxes | SKIP |
| POST | `/pool-link/instance/mailboxes/adopt` | pool token | member | - | no | not in OpenAPI; PoolLinkAdopt | SKIP |
| GET | `/pool-link/instance/placement/panel` | pool token | member | - | no | not in OpenAPI; PoolLinkPlacementPanel | SKIP |
| POST | `/pool-link/instance/placement/tests` | pool token | member | - | no | not in OpenAPI; PoolLinkStartPlacement | SKIP |
| GET | `/pool-link/instance/placement/tests/:testId` | pool token | member | - | no | not in OpenAPI; PoolLinkPlacementVerdicts | SKIP |
| POST | `/pool-link/instance/placement/tests/:testId/sends` | pool token | member | - | no | not in OpenAPI; PoolLinkPlacementSends | SKIP |
| GET | `/pool-link/instance/redirects` | pool token | member | - | no | not in OpenAPI; PoolLinkListRedirects | SKIP |
| GET | `/pool-link/instance/redirects/:domain` | pool token | member | - | no | not in OpenAPI; PoolLinkGetRedirect | SKIP |
| PUT | `/pool-link/instance/redirects/:domain` | pool token | member | - | no | not in OpenAPI; PoolLinkPutRedirect | SKIP |
| POST | `/pool-link/instance/redirects/:domain/verify` | pool token | member | - | no | not in OpenAPI; PoolLinkVerifyRedirect | SKIP |
| DELETE | `/pool-link/instance/redirects/:domain` | pool token | member | - | no | not in OpenAPI; PoolLinkDeleteRedirect | SKIP |
| GET | `/cloud-link` | session | manage_emails | write | no | not in OpenAPI; CloudLinkStatus | SKIP |
| GET | `/cloud-link/mailboxes` | session | manage_emails | write | no | not in OpenAPI; CloudLinkMailboxes | SKIP |
| POST | `/cloud-link/mailboxes/:id/enroll` | session | manage_emails | write | no | not in OpenAPI; CloudLinkEnroll | SKIP |
| DELETE | `/cloud-link/mailboxes/:id/enroll` | session | manage_emails | write | no | not in OpenAPI; CloudLinkUnenroll | SKIP |
| POST | `/cloud-link/mailboxes/:id/pause` | session | manage_emails | write | no | not in OpenAPI; CloudLinkPause | SKIP |
| POST | `/cloud-link/mailboxes/:id/resume` | session | manage_emails | write | no | not in OpenAPI; CloudLinkResume | SKIP |
| PATCH | `/cloud-link/mailboxes/:id/participation` | session | manage_emails | write | no | not in OpenAPI; CloudLinkParticipation | SKIP |
| POST | `/cloud-link/oauth/start` | session | manage_emails | write | no | not in OpenAPI; CloudLinkOAuthStart | SKIP |
| POST | `/cloud-link/oauth/finish` | session | manage_emails | write | no | not in OpenAPI; CloudLinkOAuthFinish | SKIP |
| POST | `/cloud-link/connect` | session | member | write | no | not in OpenAPI; CloudLinkConnectStart | SKIP |
| POST | `/cloud-link/connect/poll` | session | member | write | no | not in OpenAPI; CloudLinkConnectPoll | SKIP |
| DELETE | `/cloud-link` | session | member | write | no | not in OpenAPI; CloudLinkDisconnect | SKIP |
| GET | `/cloud-link/workspace-mailboxes` | session | member | write | no | not in OpenAPI; CloudLinkWorkspaceMailboxes | SKIP |
| POST | `/cloud-link/workspace-mailboxes/:id/adopt` | session | manage_emails | write | no | not in OpenAPI; CloudLinkAdopt | SKIP |

## Realtime gateway and websocket bootstrap

3 routes. Decision: SKIP. Supabase Realtime replaces the websocket gateway.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/realtime/socket/websocket` | public | - | ip | no | not in OpenAPI; ProxyWebsocket | SKIP |
| GET | `/realtime/info` | session | member | - | no | not in OpenAPI; GetRealtimeInfo | SKIP |
| POST | `/getaway` | session | member | - | no | not in OpenAPI; GenerateWebsocket | SKIP |

## Task dead letters (`/tasks`)

2 routes. Decision: SKIP. dead-letter queue of the Go task system; pg_cron jobs have heartbeats instead.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| GET | `/tasks/dlq` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | - | no | List task dead letters (query: status,limit; 200 TaskDeadLetterList) | SKIP |
| POST | `/tasks/dlq/:id/replay` | session/key/OAuth | send_campaigns / SEND_CAMPAIGNS | - | yes | Replay a task dead letter (200 ReplayDeadLetterResponse) | SKIP |

## Miscellaneous

3 routes. Decision: SKIP. image proxy of the Go dashboard; Intl.supportedValuesOf('timeZone') in the client.

| Method | Path | Auth | Permission | Limit | Idem | Request and response | Decision |
|---|---|---|---|---|---|---|---|
| POST | `/dashboard-image/public` | public | - | ip | no | not in OpenAPI; PublicDashboardImage | SKIP |
| POST | `/dashboard-image` | session | member | read | no | not in OpenAPI; DashboardImage | SKIP |
| GET | `/timezones` | session/key/OAuth | member | - | no | List timezones (200 array) | SKIP |
## Routes outside `/v1`

These are not part of the customer API. The routes were counted from `routes.go` with the same script (1,223 verb registrations in total: 932 under `/v1`, 210 under `/admin`, 36 under `/api/v1/internal`, 45 unversioned public routes). They are listed by group.

### Unversioned public routes (45)

| Method | Path | Credential | What it does | demail-next today | Decision |
|---|---|---|---|---|---|
| GET | `/health` | none | liveness | none | PORT P0: `GET /api/health` that checks the database |
| POST | `/api/v1/integrations/inbound/{calendly,cal-com,clay}/:secret` | secret in path | per-workspace inbound webhooks | none | ADAPT P2: one `POST /api/inbound/[provider]/[secret]` route, secret stored hashed |
| POST | `/api/v1/integrations/inbound/automation/:token` | token in path | start one automation with the JSON body | none | ADAPT P2 with automations |
| POST | `/api/v1/integrations/slack/{events,interactivity}` | Slack signature | Slack app | none | ADAPT P2 |
| POST | `/api/v1/integrations/hubspot/{webhooks,app/*,actions/*}` (7) | HubSpot v3 signature | HubSpot app card, workflow actions | none (token sync only) | SKIP: needs a HubSpot app; token sync covers the need |
| POST/GET | `/api/v1/integrations/pipedrive/*` (8) | Basic password or JWT | Pipedrive webhooks and panel | none | ADAPT P2 with the Pipedrive adapter |
| POST | `/api/v1/mailbox-push/graph/:emailId`, `/mailbox-push/gmail` | client state / Google-signed token | push notifications for instant reply detection | polling only (`/api/cron/sync`) | ADAPT P2: Gmail Pub/Sub push needs a public HTTPS route; Graph subscriptions expire every few days |
| GET | `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource[/v1/mcp]` | none | OAuth discovery for MCP | none | SKIP until an OAuth server exists |
| GET | `/public/*key` | none | public blobs (avatars) | none | SKIP: Supabase Storage public buckets |
| GET/POST | `/join.sh`, `/api/v1/fleet/join` | join token | enrol a worker machine | none | SKIP: no worker fleet in demail-next |
| GET/POST | `/addresses/{google,outlook}/callback`, `/addresses/connect*`, `/addresses/link/:token*` | OAuth state / link token | mailbox OAuth bouncer, connect links | `src/app/auth/*`, `/connect` pages | ADAPT: already present, keep |
| GET | `/integrations/oauth/callback` | OAuth state | integration OAuth bouncer | none | ADAPT P2 |
| GET/POST | `/unsubscribe/:token`, `/unsubscribe/:token/resubscribe` | signed token | public unsubscribe (RFC 8058) | `src/app/api/unsubscribe/[token]/route.ts` | PORT done |
| GET | `/invitations/lookup` | invite token | invitation preview | `accept_invitation` RPC, `/invite` page | ADAPT done |
| GET | `/tls/authorize` | none | on-demand TLS gate for Caddy | none | SKIP: Vercel issues certificates |
| Any | `/ingest/*path` | none | analytics reverse proxy | none | SKIP |
| POST | `/webhook/{campaign,email,user-email}` | OIDC token | Cloud Tasks callbacks | none | SKIP: pg_cron + `/api/cron/*` |
| POST | `/webhook/stripe` | Stripe signature | billing events | none | SKIP; an optional Stripe adapter is a later item |

### `/api/v1/internal` (36)

Four groups, each with its own token: broker (key unsealing, blob presign, cloud-link token, node env), node (DEK get/put, email-message map, sync reconciliation, worker config and warmup dispatch), heartbeat (`/fleet/heartbeat`), edge (tracking: tracked links, domain redirects, page hits; forms: get, events, submissions) and portal (portals, shared reports, connect links). Decision: SKIP the broker, node and heartbeat groups (no fleet, no KMS broker: sealed secrets are opened in the Next process with `MAILBOX_ENCRYPTION_KEY`). The edge and portal groups exist in demail-next as direct Supabase RPC calls from route handlers (`api/t/*`, `api/forms/[slug]`, `api/w/v`), so nothing needs to be ported.

### `/admin` (210)

Operator panel of the hosted product, behind a session that verified a second factor and an admin permission bit. Group sizes: organizations 29, store 22, fleet 14, instance 12, users 11, partners 11, warmup 11, warmup-content 11, agencies 10, workers 8, discounts 6, placement 6, analytics 6, oauth-apps 5, testers 4, and 36 smaller groups. Decision: SKIP for the first release. A self-hosted Demail instance is administered through the Supabase dashboard and `supabase/setup/*.sql`. One admin surface already exists and stays: instance health from `cron_heartbeats` and `src/lib/health`, shown on `src/app/app/settings/health/page.tsx`.
