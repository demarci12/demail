import { NextResponse } from "next/server";
import { getOrgContext } from "@/lib/org";
import { excelDelimiter } from "@/lib/csv";
import { getLocale } from "@/lib/i18n/server";
import { buildContactDownload } from "@/lib/segments/download";
import { z } from "zod";
import { filtersToRules, rulesOrNull } from "@/lib/segments/filters";
import { rulesSchema } from "@/lib/segments/rules";
import type { Rules } from "@/lib/segments/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const filters = z.object({
  format: z.enum(["csv","json","xlsx"]).default("csv"),
  segment: z.uuid().optional(),
  label: z.uuid().optional(),
  subscribed: z.enum(["yes","no"]).optional(),
  verify: z.enum(["valid","risky","invalid","unknown","unverified"]).optional(),
  company: z.string().trim().min(1).max(200).optional(),
  q: z.string().trim().min(1).max(200).optional(),
}).strict();

// Keep the same filters as the contact list. Reject invalid filters before querying a wider audience.
export async function GET(request: Request) {
  const { supabase, org, confirmed } = await getOrgContext();
  // The two-step page guards pages only, so a download checks for itself.
  if (!confirmed) return NextResponse.json({ error: "second_step_required" }, { status: 403 });
  const workspace = request.headers.get("x-export-workspace");
  if (workspace !== null && workspace !== org.id) return NextResponse.json({ error: "workspace_changed" }, { status: 409 });
  const selected = request.headers.get("x-export-selection");
  const ids = selected === null ? null : z.array(z.uuid()).min(1).max(50).safeParse(selected.split(","));
  if (ids && !ids.success) return NextResponse.json({ error: "invalid_selection" }, { status: 400 });
  const selection = ids ? [...new Set(ids.data.map(id => id.toLowerCase()))] : null;
  const sp = new URL(request.url).searchParams;
  const parsed = filters.safeParse(Object.fromEntries(sp));
  if (!parsed.success || [...sp.keys()].length !== new Set(sp.keys()).size) {
    return NextResponse.json({ error: "invalid_filters" }, { status: 400 });
  }
  const { segment, format, q, ...values } = parsed.data;
  let segmentRules: Rules | null = null;
  if (segment) {
    const { data, error } = await supabase.from("segments").select("rules").eq("id", segment).eq("organization_id", org.id).abortSignal(request.signal).maybeSingle();
    if (error) return NextResponse.json({ error: "export_failed" }, { status: 500 });
    if (!data) return NextResponse.json({ error: "segment_not_found" }, { status: 404 });
    const checked = rulesSchema.safeParse(data.rules);
    if (!checked.success || !checked.data.conditions.length) return NextResponse.json({ error: "invalid_segment" }, { status: 400 });
    segmentRules = checked.data;
  }
  const rules = rulesOrNull(filtersToRules(values));
  const referenced = [...new Set([...(segmentRules?.conditions ?? []), ...(rules?.conditions ?? [])]
    .filter(rule => rule.field === "label").map(rule => rule.value.toLowerCase()))];
  async function labelsExist() {
    if (!referenced.length) return true;
    const { data, error } = await supabase.from("labels").select("id").eq("organization_id", org.id)
      .in("id", referenced).abortSignal(request.signal);
    return !error && data && referenced.every(id => data.some(row => row.id === id));
  }
  const args = { p_org: org.id, p_rules: segmentRules ?? rules, p_extra: segmentRules ? rules : null, p_q: q ?? null };
  try {
    if (!await labelsExist()) return NextResponse.json({ error: "invalid_labels" }, { status: 409 });
    const response = await buildContactDownload(async (offset, size) => {
      const query = supabase.rpc("contacts_search", args)
        .select("email, first_name, last_name, company, phone, subscribed, verify_status, created_at, timezone, custom_fields");
      if (selection) query.in("id", selection);
      const { data, error } = await query.range(offset, offset + size - 1).abortSignal(request.signal);
      if (error || !data) throw new Error("Could not read contacts");
      return data;
    }, format, excelDelimiter(await getLocale()), request.signal);
    if (!await labelsExist() || (selection && Number(response.headers.get("x-export-rows")) !== selection.length)) {
      await response.body?.cancel();
      return NextResponse.json({ error: "selection_changed" }, { status: 409 });
    }
    return response;
  } catch {
    return NextResponse.json({ error: "export_failed" }, { status: 500 });
  }
}
