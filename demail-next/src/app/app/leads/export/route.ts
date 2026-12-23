import { NextResponse } from "next/server";
import { getOrgContext } from "@/lib/org";
import { excelDelimiter, forExcel } from "@/lib/csv";
import { getLocale } from "@/lib/i18n/server";
import { leadsToCsv } from "@/lib/leads/csv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// CSV of one search's leads, scoped to the current workspace by the row policy and an explicit filter.
export async function GET(request: Request) {
  const { supabase, org, confirmed } = await getOrgContext();
  // The two-step page guards pages only, so a download checks for itself.
  if (!confirmed) return NextResponse.json({ error: "second_step_required" }, { status: 403 });
  const search = new URL(request.url).searchParams.get("s") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(search)) return NextResponse.json({ error: "search_not_found" }, { status: 404 });
  const { data, error } = await supabase.from("leads" as never).select("*").eq("organization_id", org.id).eq("search_id", search).order("score", { ascending: false }).limit(1000);
  if (error) return NextResponse.json({ error: "export_failed" }, { status: 500 });
  return new NextResponse(forExcel(leadsToCsv((data ?? []) as unknown as Record<string, unknown>[], excelDelimiter(await getLocale()))), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="leads.csv"', "Cache-Control": "no-store" },
  });
}
