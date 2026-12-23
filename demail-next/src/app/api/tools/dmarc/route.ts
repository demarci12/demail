import { NextResponse, type NextRequest } from "next/server";
import { generateDmarc, dmarcHost, type DmarcRecord } from "@/lib/tools/spf";
import { checkToolRateLimit } from "@/lib/tools/rate-limit";
import { clientIp } from "@/lib/forms/token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  if (!(await checkToolRateLimit("dmarc", ip))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  let body: DmarcRecord;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  if (typeof body?.domain !== "string") return NextResponse.json({ error: "domain_required" }, { status: 400 });
  const policy = ["none", "quarantine", "reject"].includes(body.policy) ? body.policy : "none" as const;
  const record = generateDmarc({
    domain: body.domain,
    policy: policy as DmarcRecord["policy"],
    pct: typeof body.pct === "number" ? Math.max(1, Math.min(100, body.pct)) : 100,
    rua: typeof body.rua === "string" ? body.rua : "",
    ruf: typeof body.ruf === "string" ? body.ruf : "",
    sp: typeof body.sp === "string" && ["none", "quarantine", "reject", ""].includes(body.sp) ? body.sp as DmarcRecord["sp"] : "",
    adkim: body.adkim === "s" ? "s" : "r",
    aspf: body.aspf === "s" ? "s" : "r",
  });
  return NextResponse.json({ record, host: dmarcHost(body.domain) });
}
