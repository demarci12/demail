import { NextResponse, type NextRequest } from "next/server";
import { checkSpamWords } from "@/lib/tools/spam-words";
import { checkToolRateLimit } from "@/lib/tools/rate-limit";
import { clientIp } from "@/lib/forms/token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  if (!(await checkToolRateLimit("spam-check", ip))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const text = typeof (body as Record<string, unknown>)?.text === "string" ? ((body as Record<string, unknown>).text as string) : null;
  if (!text) return NextResponse.json({ error: "text_required" }, { status: 400 });
  const found = checkSpamWords(text.slice(0, 10_000));
  return NextResponse.json({ found, count: found.length });
}
