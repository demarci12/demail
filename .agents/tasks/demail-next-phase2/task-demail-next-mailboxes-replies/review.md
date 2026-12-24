# Phase 2 mailboxes, reply sync and unibox for demail-next (pass 2)

Pass 1 raised nine findings. Commit 4ed177fb0 fixes eight of them in code. The ninth, the missing root `LICENSE`, is still open: `git status` shows ` D LICENSE`, and the file is still tracked. It is not in the committed diff. The first pass is kept in `review-pass1.md`.

Watch for: the working tree has the Apache-2.0 `LICENSE` deleted (confirmed). The repo rules require keeping it.

**Verdict**: NEEDS_CHANGES

## High-level view

Pass 1 found no credential or tenant-isolation problems. `mailbox_credentials` and `mailbox_sync_state` have RLS on, no policies and no client grants. State and PKCE live in one sealed httpOnly cookie. The MIME builder strips CR/LF. Inbound bodies render as plain text. The scope checks (Go code, root `web/`, `admin/`, `site/`, `docs/` untouched; no em dashes; no upstream project name) still hold in the committed diff. None of these were re-run.

The fix commit addresses the correctness gaps:
- Delay and warning notices now classify as `auto_reply`, so they no longer suppress an address.
- `threads` update is limited to `status` and `is_unread`.
- Replies go only to the latest `kind = 'reply'` sender.
- Reconnect keeps the existing sync cursor.
- Each message ingest is isolated, so one bad message cannot stall a mailbox.
- `refresh_sync_hotness` writes only changed rows.
- `X-Auto-Response-Suppress` counts as an auto-reply only with `OOF` or `AutoReply` values.
- The README now documents the possible duplicate on a retry after a Gmail or Graph timeout.

Free-tier fit is unchanged. Vercel crons are daily fallbacks and pg_cron drives the minute sync. Resend-only installs need no new env vars, and `.env.example` and the README list the new ones.

## Issues (1)

1. **LICENSE deleted in working tree** (confirmed) — restore it with `git checkout -- LICENSE` before merge. Do not commit the deletion.

Residual notes, not blocking:
- A poisoned message is skipped and logged, so it is not retried. Only the mailbox id is logged, never the body.
- The DSN subject regex is English-only. Non-English bounces that lack a `delivery-status` content type or a `mailer-daemon` sender are treated as replies and would stop a sequence (possible; check with real non-English bounces).
