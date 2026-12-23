import { createHmac, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env";

// Derived key for report tokens, so they cannot be replayed as unsubscribe tokens.
function reportKey() {
  return createHmac("sha256", serverEnv().UNSUBSCRIBE_SECRET).update("demail:report-link:v1").digest();
}

function mac(payload: string) {
  return createHmac("sha256", reportKey()).update(payload).digest("base64url");
}

// Token layout: <report link id>.<hmac>
export function signReportToken(reportId: string): string {
  return `${reportId}.${mac(reportId)}`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function verifyReportToken(token: string): string | null {
  if (!token || token.length > 100) return null;
  const dot = token.lastIndexOf(".");
  if (dot < 1) return null;
  const id = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!UUID_RE.test(id)) return null;
  const expected = Buffer.from(mac(id));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return id;
}
