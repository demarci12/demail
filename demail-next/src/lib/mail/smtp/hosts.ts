import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isPrivateAddress } from "@/lib/ai/shared";

const BLOCKED_NAMES = /(^|\.)(localhost|local|internal|lan|home|corp|intranet)$/i;

// Syntax-level check, no DNS: true when the name is acceptable to try.
export function isAcceptableHostName(raw: string): boolean {
  const host = raw.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host.length > 253) return false;
  if (isIP(host)) return !isPrivateAddress(host);
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host)) return false;
  if (!/[a-z]/.test(host.split(".").pop() ?? "")) return false;
  return !BLOCKED_NAMES.test(host);
}

type Resolve = (host: string) => Promise<string[]>;
const resolveAll: Resolve = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

// Returns one public address to connect to. Every resolved address must be public, and the caller connects to
// the returned IP (with the host name as TLS servername) so the check and the connection cannot disagree.
export async function resolvePublicHost(host: string, resolve: Resolve = resolveAll): Promise<string> {
  if (!isAcceptableHostName(host)) throw new Error("That server address is not allowed");
  const bare = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const addresses = isIP(bare) ? [bare] : await resolve(bare);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new Error("That server address is not allowed");
  return addresses[0];
}
