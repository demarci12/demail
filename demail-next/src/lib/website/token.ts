import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env";
import { ipPrefix } from "@/lib/input";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_AGE_MS = 60 * 60 * 1000;
const MAX_SKEW_MS = 60 * 1000;
function websiteKey() {
  return createHmac("sha256", serverEnv().UNSUBSCRIBE_SECRET).update("demail:website:v1").digest();
}
function hmac(payload: string) {
  return createHmac("sha256", websiteKey()).update(payload).digest();
}
// Visit match token appended to counted email clicks: <message id>.<issued ms>.<base64url hmac>.
export function signVisitMatch(messageId: string, now = Date.now()) {
  return `${messageId}.${now}.${hmac(`m:${messageId}:${now}`).toString("base64url")}`;
}
export function signStagedVisitMatch(messageId: string, clickId: string, now = Date.now()) {
  return `v2.${messageId}.${clickId}.${now}.${hmac(`click:v2:${messageId}:${clickId}:${now}`).toString("base64url")}`;
}

export function verifyVisitMatch(token: unknown, now = Date.now()): { messageId: string; clickId?: string } | null {
  if (typeof token !== "string" || token.length > 200) return null;
  const parts = token.split(".");
  const staged = parts.length === 5 && parts[0] === "v2";
  if (!staged && parts.length !== 3) return null;
  const messageId = staged ? parts[1] : parts[0];
  const clickId = staged ? parts[2] : undefined;
  const issued = staged ? parts[3] : parts[1];
  if (!UUID.test(messageId) || (clickId !== undefined && !UUID.test(clickId)) || !/^\d{1,16}$/.test(issued)) return null;
  const payload = staged ? `click:v2:${messageId}:${clickId}:${issued}` : `m:${messageId}:${issued}`;
  const expected = Buffer.from(hmac(payload).toString("base64url"));
  const got = Buffer.from(parts[parts.length - 1]);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  const age = now - Number(issued);
  return age >= -MAX_SKEW_MS && age <= MAX_AGE_MS ? { messageId, clickId } : null;
}
// Keyed hash of tracker key, address prefix and UTC day, so no IP address is stored.
export function siteBucket(trackerKey: string, ip: string | null, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  return hmac(`b:${trackerKey}:${ipPrefix(ip)}:${day}`).toString("hex").slice(0, 32);
}
