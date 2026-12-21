import { LocalTime, LocalTimeIn } from "@/components/ui/local-time";
import { TIME_MARK } from "@/lib/time-mark";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { Send, Sparkles, Trash2, Users } from "lucide-react";
import { Alert, PageStrip, SectionLabel } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { describeRules, readRules } from "@/lib/segments/rules";
import type { Json } from "@/lib/database.types";
import { SegmentForm } from "../segment-form";
import { deleteSegment, enrichSegment, enrollSegment } from "../actions";
import { getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";

export default async function SegmentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; msg?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const t = await getT();
  const { supabase, org, canManage } = await getOrgContext();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: seg } = await supabase.from("segments").select("*").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!seg) notFound();
  const rules = readRules(seg.rules);
  const [{ data: labels }, { data: campaigns }, count] = await Promise.all([
    supabase.from("labels").select("id, name").eq("organization_id", org.id).order("name"),
    supabase.from("campaigns").select("id, name, status").eq("organization_id", org.id).order("created_at", { ascending: false }),
    supabase.rpc("contacts_search", { p_org: org.id, p_rules: rules as unknown as Json, p_extra: null, p_q: null }, { count: "exact", head: true }),
  ]);
  const linked = campaigns?.find((c) => c.id === seg.campaign_id);
  const box = "flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4";
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <PageStrip
        label={t("nav.segments")}
        back={{ href: "/app/segments", text: t("nav.segments") }}
        actions={
          <>
            <Link href={`/app/contacts?segment=${seg.id}`} className={buttonClass("secondary")}>
              <Users aria-hidden="true" className="size-3.5" />
              {t("sg.view")}
            </Link>
            {canManage && (
              <form action={deleteSegment.bind(null, seg.id)}>
                <Button type="submit" variant="ghost" className="text-red-600 hover:bg-red-50 hover:text-red-700">
                  <Trash2 aria-hidden="true" className="size-3.5" />
                  {t("sg.delete")}
                </Button>
              </form>
            )}
          </>
        }
      >
        <span className="font-medium text-slate-900">{seg.name}</span>
      </PageStrip>
      {(sp.error || sp.msg) && (
        <div className="flex flex-col gap-2 px-4 pt-3 sm:px-6 lg:px-8">
          {sp.error && <Alert>{sp.error}</Alert>}
          {sp.msg && <Alert tone="info">{sp.msg}</Alert>}
        </div>
      )}
      <div className="grid gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:px-8">
        <div className="flex min-w-0 flex-col gap-3">
          <SegmentForm
            id={seg.id}
            name={seg.name}
            rules={rules}
            campaignId={seg.campaign_id}
            live={seg.live}
            labels={labels ?? []}
            campaigns={campaigns ?? []}
            canManage={canManage}
          />
        </div>
        <aside className="flex flex-col gap-4">
          <div className={box}>
            <SectionLabel>{t("sg.matchingShort")}</SectionLabel>
            <p className="text-2xl font-semibold text-slate-900 tabular-nums">{count.count ?? 0}</p>
            <p className="text-[12px] text-slate-600">{describeRules(rules, new Map((labels ?? []).map((l) => [l.id, l.name])), t)}</p>
            {seg.live && linked && (
              <p className="flex items-start gap-1.5 text-[12px] text-slate-600">
                <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 animate-pulse rounded-full bg-emerald-500" />
                <span>{t("sg.liveOn", { name: linked.name })} {seg.last_synced_at ? <LocalTimeIn text={t("sg.lastRun", { at: TIME_MARK, n: seg.last_enrolled })} iso={new Date(seg.last_synced_at).toISOString()} /> : t("sg.notRun")}</span>
              </p>
            )}
          </div>
          <div className={box}>
            <SectionLabel>{t("sg.enrollAll")}</SectionLabel>
            <form action={enrollSegment.bind(null, seg.id)} className="flex flex-col gap-2">
              <Select name="campaign_id" defaultValue={seg.campaign_id ?? ""} required>
                <option value="" disabled>{t("sg.pick")}</option>
                {(campaigns ?? []).filter((c) => c.status !== "completed").map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({t(`st.${c.status}` as MessageKey)})</option>
                ))}
              </Select>
              <Button type="submit" variant="secondary">
                <Send aria-hidden="true" className="size-3.5" />
                {t("sg.enroll")}
              </Button>
            </form>
            <p className="text-[11px] text-slate-500">{t("sg.enrollHint")}</p>
          </div>
          <div className={box}>
            <SectionLabel>{t("sg.enrich")}</SectionLabel>
            <form action={enrichSegment.bind(null, seg.id)} className="flex flex-col gap-2">
              <Select name="op" defaultValue="phone" aria-label={t("sg.enrichAction")}>
                <option value="phone">{t("contacts.bulk.enrich_phone")}</option>
                <option value="email">{t("contacts.bulk.enrich_email")}</option>
                <option value="consensus">{t("contacts.bulk.consensus")}</option>
              </Select>
              <Button type="submit" variant="secondary">
                <Sparkles aria-hidden="true" className="size-3.5" />
                {t("sg.run")}
              </Button>
            </form>
            <p className="text-[11px] text-slate-500">{t("sg.enrichHint")}</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
