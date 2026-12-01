# Test gaps from the Go test port

The cases tracked in this test-port checklist now have executable coverage. Warmup generation uses batch deduplication and judgment thresholds before storing content. The worker selects reviewed content alongside the hand-written library and checks the latest use of each candidate against both mailboxes.

Two tiny bugs were fixed while porting, both in pure functions: `open` in `src/lib/crypto/secretbox.ts` refused an empty sealed value (empty plaintext), and `classify` in `src/lib/sync/classify.ts` matched bounce subjects anywhere, so "Re: Undeliverable? thanks" from a person counted as a bounce (Go matches the subject prefix only).

The verifier's SMTP probe remains outside the current implementation. API rate limits, cursor pagination and idempotency have coverage in `tests/unit/api.test.ts`. Existing verification syntax and enrichment consensus are covered in `tests/unit/verify-syntax.test.ts` and `tests/unit/enrichment.test.ts`.
