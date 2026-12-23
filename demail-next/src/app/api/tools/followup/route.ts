import { NextResponse, type NextRequest } from "next/server";
import { generateFollowUp } from "@/lib/tools/ai";
import { checkToolRateLimit } from "@/lib/tools/rate-limit";
import { clientIp } from "@/lib/forms/token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  if (!(await checkToolRateLimit("followup", ip))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const context = typeof (body as Record<string, unknown>)?.context === "string" ? ((body as Record<string, unknown>).context as string).trim() : null;
  if (!context) return NextResponse.json({ error: "context_required" }, { status: 400 });
  const result = await generateFollowUp(context);
  if (!result.ok) return NextResponse.json({ error: result.message, ai_unavailable: true });
  return NextResponse.json({ body: result.output });
}
