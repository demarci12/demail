# Unsubscribe token rollout

The visible unsubscribe page and RFC 8058 endpoint accept the same signed token. The current token names the organization and contact and carries no issuance date. It must keep verifying under the current or configured verify-only key during a format rollout. Existing campaigns, senders and routes need no schema change for the invalid-base fix.

## Purpose and expiry

1. Deploy readers for both the existing three-field format and a distinct versioned format while all senders still emit the existing format. Authenticate the version, organization, contact and expiry. Derive a dedicated key with a fixed unsubscribe purpose label from each signing or verify-only key. Use the existing base key directly only when verifying the existing format.
2. Verify both the browser confirmation and one-click POST against both formats, including old and new signing keys, cross-format and cross-purpose rejection, a 365-day window for new links, and the exact expiry and read-key cutoff boundaries. For a versioned token on a verify-only key, apply both its authenticated expiry and that key's cutoff. Verify that browser GET continues only to render the confirmation.
3. Switch issuance after all serving and rollback deployments have dual-format readers. Use an opt-in issuer switch for the first rollout. A rollback switches issuance back and keeps the dual reader. Keep existing three-field links valid under their existing key rules because their send dates cannot be derived from the token. Any eventual retirement of that format needs an explicit product decision and a communicated transition.

## Short tickets

1. Add an organization-scoped store for a digest of a random 16-byte ticket, the contact reference, and its expiry. Keep contact references tenant-bound and direct store access limited to the server. At the route boundary, recognize the canonical 22-character base64url ticket shape separately from either signed format.
2. Deploy ticket readers while issuance remains on the signed format. Resolve tickets on both routes, validate expiry, and apply the existing unsubscribe action idempotently. Test that browser GET does not change subscription state and repeated one-click POSTs converge. Keep the table and readers available through rollback.
3. Switch issuance only after all serving and rollback deployments can resolve tickets. Persist each ticket before the email is handed to the provider. Retries reuse their persisted link. Rollback switches issuance back to signed links and leaves outstanding tickets usable until expiry.
