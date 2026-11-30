import { createHmac, timingSafeEqual } from "node:crypto";
import { unsubscribeReadKey, unsubscribeSigningKey } from "@/lib/env";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mac(payload: string, secret: string) {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function matchesMac(payload: string, given: Buffer, secret: string) {
  const expected = Buffer.from(mac(payload, secret));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// Token layout: <org id>.<contact id>.<hmac>.
export function signUnsubscribe(orgId: string, contactId: string) {
  const payload = `${orgId}.${contactId}`;
  return `${payload}.${mac(payload, unsubscribeSigningKey())}`;
}
export function verifyUnsubscribe(token: string): { orgId: string; contactId: string } | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [orgId, contactId, sig] = parts;
  if (!UUID.test(orgId) || !UUID.test(contactId)) return null;
  const payload = `${orgId}.${contactId}`;
  const given = Buffer.from(sig);
  if (matchesMac(payload, given, unsubscribeSigningKey())) return { orgId, contactId };

  const previous = unsubscribeReadKey();
  if (previous && Date.now() < previous.until && matchesMac(payload, given, previous.secret)) return { orgId, contactId };
  return null;
}

export function isUnsubscribeBaseUrl(baseUrl: string): boolean {
  if (!/^https?:\/\/[^/]/i.test(baseUrl) || /[\s\p{Cc}\\?#]/u.test(baseUrl)) return false;
  try {
    const url = new URL(baseUrl);
    return !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function unsubscribeUrl(baseUrl: string, orgId: string, contactId: string) {
  if (!isUnsubscribeBaseUrl(baseUrl)) return "";
  return `${baseUrl.replace(/\/$/, "")}/unsubscribe/${signUnsubscribe(orgId, contactId)}`;
}

export function oneClickUnsubscribeUrl(baseUrl: string, orgId: string, contactId: string) {
  if (!isUnsubscribeBaseUrl(baseUrl)) return "";
  return `${baseUrl.replace(/\/$/, "")}/api/unsubscribe/${signUnsubscribe(orgId, contactId)}`;
}
