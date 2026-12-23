import { NextResponse, type NextRequest } from "next/server";
import { generateSpf, type SpfRecord } from "@/lib/tools/spf";
import { checkToolRateLimit } from "@/lib/tools/rate-limit";
import { clientIp } from "@/lib/forms/token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  if (!(await checkToolRateLimit("spf", ip))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  let body: SpfRecord;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  if (typeof body?.domain !== "string") return NextResponse.json({ error: "domain_required" }, { status: 400 });
  const record = generateSpf({
    domain: body.domain,
    includes: Array.isArray(body.includes) ? body.includes.map(String) : [],
    ipv4: Array.isArray(body.ipv4) ? body.ipv4.map(String) : [],
    ipv6: Array.isArray(body.ipv6) ? body.ipv6.map(String) : [],
    softFail: body.softFail === true,
  });
  return NextResponse.json({ record });
}
