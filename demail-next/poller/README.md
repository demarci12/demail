# Demail poller (optional)

A small Node service that keeps IMAP IDLE connections open so replies reach Demail within seconds. Demail works without it: SMTP mailboxes send either way, and the sync cron reads replies on its own schedule.

## How it works

1. Every few minutes it asks the app for the active IMAP mailboxes (`GET /api/poller/mailboxes`). The app opens the sealed credentials and checks that the server address is public, then returns them over HTTPS. The poller keeps them in memory only and writes nothing to disk.
2. It holds one IDLE connection per mailbox on INBOX.
3. When the server reports new mail it calls `POST /api/poller/wake`. The app then runs its normal sync for that mailbox, so matching, reply stopping and bounce handling are the same as in the cron path.

## Run it

Set the same `POLLER_TOKEN` (at least 32 characters) on the app and on the poller. Build from the `demail-next/` folder:

```
docker build -f poller/Dockerfile -t demail-poller .
docker run -d --restart unless-stopped -e APP_URL=https://your-demail.example -e POLLER_TOKEN=... demail-poller
```

Without Docker, run `npx tsx poller/index.ts` with Node 22 and the same two variables.

| Variable | Meaning |
|---|---|
| `APP_URL` | Public address of the Demail app. |
| `POLLER_TOKEN` | Shared secret, at least 32 characters. |
| `POLLER_REFRESH_SECONDS` | How often the mailbox list is refreshed. Default 300. |

To let only the poller read IMAP mailboxes, set `IMAP_TICK_FETCH=false` on the app. Leave it at the default to keep both paths; the shared UID cursor means a message is stored once.

Limits: the poller does not send mail, does not report a heartbeat to the app yet, and watches INBOX only (the cron fetch also reads the spam folder).
