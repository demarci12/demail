import "server-only";
import { request } from "node:https";
import { checkWebhookUrl, webhookLookup } from "./url";

export async function postWebhook(raw: string, headers: Record<string, string>, body: string, timeoutMs: number): Promise<number> {
  const checked = checkWebhookUrl(raw);
  if (!checked.ok) throw new Error(checked.message);
  const target = new URL(raw.trim());
  const signal = AbortSignal.timeout(timeoutMs);

  return new Promise((resolve, reject) => {
    // The URL is still the HTTP authority and TLS identity; only socket lookup is overridden.
    const req = request(target, {
      method: "POST",
      agent: false,
      lookup: webhookLookup(target.hostname),
      rejectUnauthorized: true,
      signal,
      headers: { ...headers, "content-length": Buffer.byteLength(body) },
    }, (res) => {
      res.destroy();
      if (res.statusCode !== undefined) resolve(res.statusCode);
      else reject(new Error("Webhook response did not include a status."));
    });
    req.once("error", () => reject(new Error(signal.aborted ? "Webhook delivery timed out." : "Webhook connection failed.")));
    req.end(body);
  });
}
