// Pure helpers for audit rows: what is kept of an address, and which metadata is allowed through.
const SECRET_KEY = /key|token|secret|password|passwd|cipher|credential|authorization|cookie|code/i;

// Keeps the network part only: /24 for IPv4, the first three groups for IPv6. Anything else is dropped.
export function ipPrefix(raw: string | null | undefined): string | null {
  const ip = (raw ?? "").split(",")[0].trim();
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(ip);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0/24`;
  if (/^[0-9a-f:]+$/i.test(ip) && ip.includes(":")) {
    const groups = ip.split(":").filter((g, i, a) => g !== "" || i === 0 || i === a.length - 1).slice(0, 3);
    return groups.length === 3 ? `${groups.join(":")}::/48` : null;
  }
  return null;
}

// Drops secret-looking keys and anything that is not a short scalar, so a caller cannot log a credential by mistake.
export function cleanMetadata(meta: Record<string, unknown> | undefined): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(meta ?? {})) {
    if (SECRET_KEY.test(k)) continue;
    if (v === null || typeof v === "number" || typeof v === "boolean") out[k] = v;
    else if (typeof v === "string") out[k] = v.slice(0, 200);
  }
  return out;
}
