import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const WEBHOOK_EVENTS = ["contact.created", "reply.received", "email.bounced", "campaign.completed", "unsubscribe", "automation.fired"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export const newWebhookSecret = () => `whsec_${randomBytes(32).toString("base64url")}`;

const mac = (secret: string, timestamp: number, body: string) => createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");

// Demail-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">
export const signPayload = (secret: string, timestamp: number, body: string) => `t=${timestamp},v1=${mac(secret, timestamp, body)}`;

// What a receiver runs: constant-time compare, and a 5 minute window against replays.
export function verifySignature(secret: string, header: string, body: string, now = Math.floor(Date.now() / 1000), toleranceSeconds = 300): boolean {
  const m = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header);
  if (!m) return false;
  const t = Number(m[1]);
  if (Math.abs(now - t) > toleranceSeconds) return false;
  return timingSafeEqual(Buffer.from(m[2], "hex"), Buffer.from(mac(secret, t, body), "hex"));
}

// Attempt n (1 based) that failed waits this long before attempt n + 1; null once the delivery is dead.
const BACKOFF_SECONDS = [60, 300, 1800, 7200, 21600, 43200, 86400];
export const MAX_ATTEMPTS = BACKOFF_SECONDS.length + 1;
export const backoffSeconds = (attempt: number): number | null => (attempt >= 1 && attempt <= BACKOFF_SECONDS.length ? BACKOFF_SECONDS[attempt - 1] : null);
