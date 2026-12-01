import "server-only";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import type { NextRequest } from "next/server";
import { serverEnv } from "@/lib/env";
import { clientIp } from "@/lib/forms/token";
import { createAdminClient } from "@/lib/supabase/admin";
import { classifyHit, type HitType, type Verdict } from "./classify";
import { READER_COOKIE } from "./reader";
import { isOwnReader } from "./token";

function clickSourceKey(messageId: string, address: string | null): string | null {
  if (!address || address.includes("%")) return null;
  const version = isIP(address);
  if (!version) return null;
  let canonical = address;
  if (version === 6) {
    canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
    const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(canonical);
    if (mapped) {
      const high = Number.parseInt(mapped[1], 16);
      const low = Number.parseInt(mapped[2], 16);
      canonical = [high >> 8, high & 255, low >> 8, low & 255].join(".");
    }
  }
  const key = createHmac("sha256", serverEnv().UNSUBSCRIBE_SECRET).update("demail:click-source:v1").digest();
  return createHmac("sha256", key).update(`${messageId}:${canonical}`).digest("hex");
}

// Best effort: a failure here must never change what the recipient sees; null when the message is missing or on error.
export async function recordHit(request: NextRequest, messageId: string, type: HitType, url: string | null): Promise<(Verdict & { pendingClick?: string }) | null> {
  try {
    const admin = createAdminClient();
    const { data: message } = await admin.from("messages").select("sent_at").eq("id", messageId).maybeSingle();
    if (!message) return null;
    const headers: Record<string, string | undefined> = {};
    request.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    const userAgent = request.headers.get("user-agent");
    const stage = type === "click" && process.env.TRACKING_CLICK_BURST === "true";
    const trustedIp = stage ? clientIp(request) : null;
    const sentAt = message.sent_at ? new Date(message.sent_at).getTime() : null;
    const verdict = classifyHit({
      type,
      method: request.method,
      userAgent,
      ip: stage ? trustedIp : request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      headers,
      msSinceSent: sentAt === null ? null : Date.now() - sentAt,
      ownReader: await isOwnReader(request.cookies.get(READER_COOKIE)?.value),
    });
    if (stage && url) {
      const source = clickSourceKey(messageId, trustedIp);
      if (source) {
        const { data: pendingClick, error } = await admin.rpc("queue_tracking_click", {
          p_message: messageId, p_url: url, p_source_key: source, p_reason: verdict.reason, p_ua: userAgent?.slice(0, 200) ?? null,
        });
        return !error && pendingClick ? { ...verdict, pendingClick } : null;
      }
    }
    const { data: recorded, error } = await admin.rpc("record_tracking_event", {
      p_message: messageId,
      p_type: type,
      p_url: url,
      p_counted: verdict.counted,
      p_reason: verdict.reason,
      p_ua: userAgent ? userAgent.slice(0, 200) : null,
    });
    return !error && recorded ? verdict : null;
  } catch {
    return null;
  }
}
