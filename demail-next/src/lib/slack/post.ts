import "server-only";
import { request } from "node:https";
import { webhookLookup } from "@/lib/webhooks/url";
import { checkSlackUrl } from "./events";
import type { SlackMessage } from "./message";

export type PostResult =
  | { kind: "sent" }
  | { kind: "limited"; wait: number }
  // Slack certainly did not take the message, so it can be tried again.
  | { kind: "unavailable" }
  // The request left but no answer came: Slack may have posted it, so it is never repeated.
  | { kind: "unknown" }
  | { kind: "rejected"; error: string }
  | { kind: "revoked"; error: string };

const TIMEOUT_MS = 8_000;
const MAX_WAIT = 86_400;
// The message was refused, not the webhook.
const MESSAGE_ERRORS = new Set(["invalid_payload", "no_text", "too_many_attachments"]);

export function readAnswer(status: number, retryAfter: string | undefined, body: string): PostResult {
  if (status >= 200 && status < 300) return { kind: "sent" };
  if (status === 429) {
    const seconds = Number(retryAfter);
    return { kind: "limited", wait: Number.isFinite(seconds) && seconds > 0 ? Math.min(Math.ceil(seconds), MAX_WAIT) : 60 };
  }
  if (status >= 500) return { kind: "unavailable" };
  const code = /^[a-z_]{1,60}$/.exec(body.trim())?.[0] ?? `http_${status}`;
  // Slack answers 400 for a bad message; every other refusal, a redirect included, means this address no longer takes posts.
  if (MESSAGE_ERRORS.has(code) || code === "http_400") return { kind: "rejected", error: code };
  return { kind: "revoked", error: code };
}

// Node's request never follows a redirect. No result carries the address, which is the secret.
export function postSlack(raw: string, message: SlackMessage): Promise<PostResult> {
  const url = checkSlackUrl(raw);
  if (!url) return Promise.resolve({ kind: "revoked", error: "bad_url" });
  const target = new URL(url);
  const body = JSON.stringify(message);
  return new Promise((resolve) => {
    let connected = false;
    const lost = () => resolve({ kind: connected ? "unknown" : "unavailable" });
    const req = request(target, {
      method: "POST",
      agent: false,
      lookup: webhookLookup(target.hostname),
      rejectUnauthorized: true,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "content-type": "application/json; charset=utf-8", "user-agent": "Demail-Slack/1", "content-length": Buffer.byteLength(body) },
    }, (res) => {
      const status = res.statusCode ?? 0;
      let text = "";
      const done = () => resolve(readAnswer(status, res.headers["retry-after"], text));
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        text += chunk;
        if (text.length > 200) res.destroy();
      });
      res.once("close", done);
      res.once("error", done);
    });
    // The body is written only after TLS is up, so an earlier failure means Slack saw nothing.
    req.once("socket", (socket) => socket.once("secureConnect", () => { connected = true; }));
    req.once("error", lost);
    req.end(body);
  });
}
