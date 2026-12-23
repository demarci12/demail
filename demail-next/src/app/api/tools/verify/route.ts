import { NextResponse, type NextRequest } from "next/server";
import { staticChecks } from "@/lib/verify/syntax";
import { checkToolRateLimit } from "@/lib/tools/rate-limit";
import { clientIp } from "@/lib/forms/token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  if (!(await checkToolRateLimit("verify", ip))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const email = typeof (body as Record<string, unknown>)?.email === "string" ? ((body as Record<string, unknown>).email as string).trim() : null;
  if (!email) return NextResponse.json({ error: "email_required" }, { status: 400 });
  const { result } = staticChecks(email);
  return NextResponse.json(result);
}
