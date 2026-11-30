import { lookup } from "node:dns/promises";
import { isIP, type LookupFunction } from "node:net";
import { checkBaseUrl, isPrivateAddress } from "@/lib/ai/shared";

// Save-time check: https, no credentials, no query, public host. Returns the URL as stored.
export function checkWebhookUrl(raw: string): { ok: true; url: string } | { ok: false; message: string } {
  const r = checkBaseUrl(raw);
  return r.ok ? r : { ok: false, message: r.message.replace("base URL", "webhook URL") };
}

type Resolve = (host: string) => Promise<string[]>;
const resolveAll: Resolve = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

// Give Node only the addresses checked for this connection, including family fallback.
export function webhookLookup(expectedHost: string, resolve: Resolve = resolveAll): LookupFunction {
  return (host, options, callback) => {
    const fail = () => callback(new Error("The webhook URL must resolve to a public address."), "");
    if (host !== expectedHost) return fail();
    void resolve(host).then((addresses) => {
      const records = addresses.map((address) => ({ address, family: isIP(address) }));
      if (records.length === 0 || records.some(({ address, family }) => !family || isPrivateAddress(address))) return fail();
      const family = options.family === "IPv4" ? 4 : options.family === "IPv6" ? 6 : options.family;
      const candidates = family ? records.filter((record) => record.family === family) : records;
      if (!candidates.length) return fail();
      if (options.all) return callback(null, candidates);
      return callback(null, candidates[0].address, candidates[0].family);
    }, fail);
  };
}
