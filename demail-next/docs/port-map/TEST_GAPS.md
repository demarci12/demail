# Test gaps from the Go test port

Go cases that the unit tests name but demail-next cannot pass yet. Each is an `it.todo` or `it.fails` in `tests/unit/`. Do not delete the test when you implement the feature: remove `.fails` or fill in the `.todo` body.

Two tiny bugs were fixed while porting, both in pure functions: `open` in `src/lib/crypto/secretbox.ts` refused an empty sealed value (empty plaintext), and `classify` in `src/lib/sync/classify.ts` matched bounce subjects anywhere, so "Re: Undeliverable? thanks" from a person counted as a bounce (Go matches the subject prefix only).

| Case (Go name) | Expected | Where to implement | Test file |
|---|---|---|---|
| TestDays, TestFrozenUntilCoversTheWholeFreeze | A placement freezes the warmup ramp for 72 h; day 5 placement read at day 6 gives 5, at day 15 gives 12; overlapping freezes count once, separate ones each cost a window | `src/lib/warmup/plan.ts` `dailyTarget` | warmup-plan |
| TestTargetClampsToBaseCeilingAndCampaignCap | A mailbox backing a live campaign is capped at 5 per day; a mailbox not warming gets 5 | `src/lib/warmup/plan.ts` | warmup-plan |
| TestSoftAdjustCutsOnAnyPlacement, TestApplyKeepsAHeartbeat | A healthy mailbox with a placement in the last 48 h is cut by 25% (round half up, never below 1) | `src/lib/warmup/plan.ts` | warmup-plan |
| TestColdCeilingClimbsAndClamps | Cold ceiling is 5 + min(confirmed human replies, clean days x 5), clamped to the mailbox cap. `src/lib/send/ramp.ts` is a weekly time ramp instead | `src/lib/send/ramp.ts` | warmup-plan |
| TestBatchRejectsRepeatedSubjectsAndOpenings | Generated warmup threads that repeat a subject or opening are rejected | `src/lib/warmup/` generation (not built) | warmup-wording-library |
| TestThreadJudgmentReject | Judge thresholds 0.60, 0.80, naturalness < 1, confidence < 0.70 | `src/lib/warmup/` judge (not built) | warmup-wording-library |
| invalid_filter_tag | A user-chosen filter tag that fails the wording check is refused | warmup settings action | warmup-wording-library |
| unsublink TestRoundTrip (expiry) | Token carries an expiry (365 days); expired gives an "expired" result | `src/lib/unsubscribe.ts` | tokens |
| TestReadKeysPreserveIssuedLinksWithinCutoff | A previous secret verifies links until a cutoff | `src/lib/unsubscribe.ts` | tokens |
| TestTicketsAreShortAndTellThemselvesApartFromSignedTokens | 22 character tickets, `IsTicket` false for a signed token | `src/lib/unsubscribe.ts` | tokens |
| TestAnUnusableSignerMintsNothingAndNeverPanics | An empty base URL yields no link | `src/lib/unsubscribe.ts` | tokens | **FIXED** in line/build-crm2 |
| Unsubscribe key purpose | Key derived with a purpose string, as the tracking token does | `src/lib/unsubscribe.ts` | tokens |
| dsn TestBlame (about 70 rows) | `blame(text)` gives recipient_invalid, mailbox_full, reputation_block, transient or unknown in the Go evaluation order | new `src/lib/deliverability/dsn.ts` | inbound-classify |
| dsn TestParsePermanent, TestParseTransientNotPermanent, TestWithFailedRecipientsReadsAStatuslessNotice, TestReasonIsBounded | Permanent only from machine fields; X-Failed-Recipients; diagnostic capped at 500 | new `src/lib/deliverability/dsn.ts` | inbound-classify |
| bounceclass TestAddressIsFine, TestNamesAddress | Only a confident recipient_invalid may suppress an address | `src/lib/deliverability/bounce-class.ts` | inbound-classify |
| Click burst rule (event_tracking.go) | Clicks from one source on several links inside the burst window are machine clicks | `src/lib/tracking/record.ts` | inbound-classify |
| displayname Kind bounds | Person 50, Workspace 64, Heading 60, Message 200 characters; `invalid_name` | `src/lib/input.ts` | display-name |
| displayname Link (IPv4, scheme list) | `192.168.1.1`, `mailto:x`, `tel:x`, `javascript:x` refused | `isSafeName` in `src/lib/input.ts` | display-name | **FIXED** in line/build-crm2 |
| displayname NoLetter | A person name needs a letter | `isSafeName` in `src/lib/input.ts` | display-name | **FIXED** in line/build-crm2 |
| displayname Characters | Format, private-use and separator characters refused on write | `src/lib/input.ts` | display-name |
| displayname FromEmail | Name from an email local part | `src/lib/input.ts` | display-name |
| Custom headers overwriting From or To | Not a feature here yet; when added they must never overwrite From, To or Message-ID | `src/lib/mail/mime.ts` | mime |
| MaxEmailBodySize vs MAX_BODY_SIZE | One body limit (300 KB), enforced before sending | send path | mime |
| TestParseCSV | Quoted fields, BOM, semicolons; `parseCsv` needs a `File` | `src/lib/csv.ts` | csv-mapping |
| Duplicate emails in one file | Merged case-insensitively before import | `src/lib/csv.ts` | csv-mapping |

Not ported because no code exists in demail-next: rate-limit helpers, pagination cursors, idempotency keys, the verifier's SMTP probe and consensus scoring (the syntax part is already tested in `verify-syntax.test.ts`).
