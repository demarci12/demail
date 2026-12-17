import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { TOKEN_RE, applyBookingEvent, isBookingProvider, parseCal, parseCalendly, verifyCal, verifyCalendly } from "@/lib/booking";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 256 * 1024;
const json = (body: object, status = 200) => NextResponse.json(body, { status });

export function GET() {
  return new NextResponse(null, { status: 405, headers: { allow: "POST" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ provider: string; token: string }> }) {
  const { provider, token } = await params;
  if (!isBookingProvider(provider) || !TOKEN_RE.test(token)) return json({ error: "not_found" }, 404);
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BODY) return json({ error: "too_large" }, 413);
  const body = await request.text();
  if (body.length > MAX_BODY) return json({ error: "too_large" }, 413);

  const admin = createAdminClient();
  const { data: link } = await admin
    .from("booking_integrations")
    .select("id, organization_id, signing_secret, enabled")
    .eq("provider", provider)
    .eq("token", token)
    .maybeSingle();
  if (!link || !link.enabled) return json({ error: "not_found" }, 404);

  const signed =
    provider === "cal"
      ? verifyCal(link.signing_secret, body, request.headers.get("x-cal-signature-256"))
      : verifyCalendly(link.signing_secret, body, request.headers.get("calendly-webhook-signature"), Math.floor(Date.now() / 1000));
  if (!signed) return json({ error: "invalid_signature" }, 401);

  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return json({ error: "invalid_body" }, 400);
  }
  await admin.from("booking_integrations").update({ last_event_at: new Date().toISOString() }).eq("id", link.id);
  const event = provider === "cal" ? parseCal(raw) : parseCalendly(raw);
  // Test pings and events Demail does not track are acknowledged so the provider keeps the webhook active.
  if (!event) return json({ ok: true, ignored: true });
  const result = await applyBookingEvent(admin, link.organization_id, provider, event);
  if (result === "error") {
    console.error("booking webhook write failed", provider);
    return json({ error: "write_failed" }, 500);
  }
  return json({ ok: true });
}
