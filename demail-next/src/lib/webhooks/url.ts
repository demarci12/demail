import { lookup } from "node:dns/promises";
import { checkBaseUrl, isPrivateAddress } from "@/lib/ai/shared";

// Save-time check: https, no credentials, no query, public host. Returns the URL as stored.
export function checkWebhookUrl(raw: string): { ok: true; url: string } | { ok: false; message: string } {
  const r = checkBaseUrl(raw);
  return r.ok ? r : { ok: false, message: r.message.replace("base URL", "webhook URL") };
}

type Resolve = (host: string) => Promise<string[]>;
const resolveAll: Resolve = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

// Send-time check: every address the name resolves to must be public.
// shortcut: the connection resolves again, so a rebinding DNS server can still answer differently; move to a pinned-address agent if hostile endpoints become a concern.
export async function assertPublicDestination(url: string, resolve: Resolve = resolveAll): Promise<void> {
  const checked = checkWebhookUrl(url);
  if (!checked.ok) throw new Error(checked.message);
  const host = new URL(checked.url).hostname.replace(/^\[|\]$/g, "");
  const addresses = await resolve(host);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new Error("The webhook URL resolves to a non-public address.");
}
