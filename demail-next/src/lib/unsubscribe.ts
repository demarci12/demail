import { createHmac, timingSafeEqual } from "node:crypto";
import { unsubscribeReadKey, unsubscribeSigningKey, unsubscribeTokenFormat } from "@/lib/env";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGNATURE = /^[A-Za-z0-9_-]{43}$/;
const VERSION = "v2";
const PURPOSE = "demail:unsubscribe-link:v1";
const VALIDITY_MS = 365 * 24 * 60 * 60 * 1000;

function mac(payload: string, secret: string, versioned: boolean) {
  const key = versioned ? createHmac("sha256", secret).update(PURPOSE).digest() : secret;
  return createHmac("sha256", key).update(payload).digest("base64url");
}

function matchesMac(payload: string, given: Buffer, secret: string, versioned: boolean) {
  const expected = Buffer.from(mac(payload, secret, versioned));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// Layouts are <org>.<contact>.<mac> and v2.<org>.<contact>.<expiryMs>.<mac>.
export function signUnsubscribe(orgId: string, contactId: string) {
  const format = unsubscribeTokenFormat();
  if (format === "ticket") throw new Error("Unsubscribe tickets must be stored before use");
  const versioned = format === "v2";
  const contact = `${orgId}.${contactId}`;
  const payload = versioned ? `${VERSION}.${contact}.${Date.now() + VALIDITY_MS}` : contact;
  return `${payload}.${mac(payload, unsubscribeSigningKey(), versioned)}`;
}
export function verifyUnsubscribe(token: string): { orgId: string; contactId: string } | null {
  const parts = token.split(".");
  const versioned = parts.length === 5 && parts[0] === VERSION;
  if (!versioned && parts.length !== 3) return null;
  const [orgId, contactId] = versioned ? parts.slice(1) : parts;
  const sig = parts[parts.length - 1];
  if (!UUID.test(orgId) || !UUID.test(contactId) || !SIGNATURE.test(sig)) return null;
  const now = Date.now();
  if (versioned) {
    const expires = Number(parts[3]);
    if (!Number.isSafeInteger(expires) || String(expires) !== parts[3] || now >= expires) return null;
  }

  const payload = token.slice(0, token.lastIndexOf("."));
  const given = Buffer.from(sig);
  if (matchesMac(payload, given, unsubscribeSigningKey(), versioned)) return { orgId, contactId };

  const previous = unsubscribeReadKey();
  if (previous && now < previous.until && matchesMac(payload, given, previous.secret, versioned)) return { orgId, contactId };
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

export function unsubscribeUrls(baseUrl: string, orgId: string, contactId: string) {
  if (!isUnsubscribeBaseUrl(baseUrl)) return { browser: "", oneClick: "" };
  return unsubscribeTokenUrls(baseUrl, signUnsubscribe(orgId, contactId));
}

export function unsubscribeTokenUrls(baseUrl: string, token: string) {
  const base = baseUrl.replace(/\/$/, "");
  return { browser: `${base}/unsubscribe/${token}`, oneClick: `${base}/api/unsubscribe/${token}` };
}

export function unsubscribeUrl(baseUrl: string, orgId: string, contactId: string) {
  return unsubscribeUrls(baseUrl, orgId, contactId).browser;
}

export function oneClickUnsubscribeUrl(baseUrl: string, orgId: string, contactId: string) {
  return unsubscribeUrls(baseUrl, orgId, contactId).oneClick;
}
