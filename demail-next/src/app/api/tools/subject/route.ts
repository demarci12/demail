import { NextResponse, type NextRequest } from "next/server";
import { generateSubjectLines } from "@/lib/tools/ai";
import { checkToolRateLimit } from "@/lib/tools/rate-limit";
import { clientIp } from "@/lib/forms/token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  if (!(await checkToolRateLimit("subject", ip))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const brief = typeof (body as Record<string, unknown>)?.brief === "string" ? ((body as Record<string, unknown>).brief as string).trim() : null;
  if (!brief) return NextResponse.json({ error: "brief_required" }, { status: 400 });
  const result = await generateSubjectLines(brief);
  if (!result.ok) return NextResponse.json({ error: result.message, ai_unavailable: true });
  return NextResponse.json({ subjects: result.subjects });
}
