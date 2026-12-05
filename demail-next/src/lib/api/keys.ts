import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const SCOPES = [
  "contacts:read",
  "contacts:write",
  "labels:read",
  "labels:write",
  "campaigns:read",
  "campaigns:write",
  "suppression:read",
  "suppression:write",
  "mailboxes:read",
  "leads:read",
] as const;
export type Scope = (typeof SCOPES)[number];

export const isScope = (s: unknown): s is Scope => typeof s === "string" && (SCOPES as readonly string[]).includes(s);

// A write scope also allows the reads of the same resource.
export function hasScope(granted: readonly string[], needed: Scope): boolean {
  if (granted.includes(needed)) return true;
  const [resource, action] = needed.split(":");
  return action === "read" && granted.includes(`${resource}:write`);
}

export const hashSecret = (secret: string) => createHash("sha256").update(secret).digest("hex");

// dml_<8 char prefix>_<43 char secret>. The prefix finds the row; the secret is only ever compared by hash.
const KEY_RE = /^(dml_[A-Za-z0-9]{8})_([A-Za-z0-9_-]{43})$/;

export function generateKey() {
  const prefix = `dml_${randomBytes(9).toString("base64url").replace(/[-_]/g, "x").slice(0, 8)}`;
  const secret = randomBytes(32).toString("base64url");
  return { token: `${prefix}_${secret}`, prefix, hash: hashSecret(secret) };
}

export function parseKey(token: string): { prefix: string; hash: string } | null {
  const m = KEY_RE.exec(token);
  return m ? { prefix: m[1], hash: hashSecret(m[2]) } : null;
}

// Both sides are fixed-length hex digests, so the comparison takes the same time whatever differs.
export function hashesEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

export function bearerToken(header: string | null): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(header ?? "");
  return m ? m[1] : null;
}
