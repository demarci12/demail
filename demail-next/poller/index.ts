// Optional Demail poller: holds IMAP IDLE connections and tells the app when mail arrives.
// It stores nothing. Credentials live in memory only and come from the app over HTTPS.
import { ImapClient } from "../src/lib/mail/imap/client";

const APP_URL = (process.env.APP_URL ?? "").replace(/\/+$/, "");
const TOKEN = process.env.POLLER_TOKEN ?? "";
const REFRESH_MS = Number(process.env.POLLER_REFRESH_SECONDS ?? 300) * 1000;
const IDLE_MS = 25 * 60_000;
if (!APP_URL || TOKEN.length < 32) {
  console.error("Set APP_URL and POLLER_TOKEN (at least 32 characters, the same value as the app).");
  process.exit(1);
}

type Box = { id: string; host: string; ip: string; port: number; security: "ssl" | "starttls"; username: string; password: string };
type Slot = { stop: boolean; box: Box };
const headers = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };
const running = new Map<string, Slot>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function wake(id: string) {
  try {
    const res = await fetch(`${APP_URL}/api/poller/wake`, { method: "POST", headers, body: JSON.stringify({ mailbox_id: id }), signal: AbortSignal.timeout(65_000) });
    if (!res.ok) console.error("wake refused", res.status);
  } catch {
    console.error("wake failed");
  }
}

// One mailbox: connect, IDLE on INBOX, wake the app on new mail, reconnect with backoff.
async function watch(slot: Slot) {
  let delay = 5_000;
  while (!slot.stop) {
    const b = slot.box;
    let client: ImapClient | null = null;
    try {
      client = await ImapClient.connect({ ip: b.ip, host: b.host, port: b.port, security: b.security, timeoutMs: 15_000 });
      await client.login(b.username, b.password);
      await client.select("INBOX");
      delay = 5_000;
      while (!slot.stop) await client.idle(() => void wake(b.id), IDLE_MS, () => slot.stop);
    } catch {
      console.error("imap connection failed", b.id);
      await sleep(delay);
      delay = Math.min(delay * 2, 10 * 60_000);
    } finally {
      client?.close();
    }
  }
}

async function refresh() {
  const res = await fetch(`${APP_URL}/api/poller/mailboxes`, { headers, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`mailbox list refused (${res.status})`);
  const { mailboxes } = (await res.json()) as { mailboxes: Box[] };
  const wanted = new Map(mailboxes.map((m) => [m.id, m]));
  for (const [id, slot] of running) {
    const next = wanted.get(id);
    // A mailbox that vanished or changed credentials is restarted.
    if (!next || JSON.stringify(next) !== JSON.stringify(slot.box)) {
      slot.stop = true;
      running.delete(id);
    }
  }
  for (const [id, box] of wanted) {
    if (running.has(id)) continue;
    const slot: Slot = { stop: false, box };
    running.set(id, slot);
    void watch(slot);
  }
  console.log(`watching ${running.size} mailboxes`);
}

for (;;) {
  try {
    await refresh();
  } catch (e) {
    console.error(e instanceof Error ? e.message : "refresh failed");
  }
  await sleep(REFRESH_MS);
}
