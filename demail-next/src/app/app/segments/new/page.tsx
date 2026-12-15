import { getOrgContext } from "@/lib/org";
import { Alert, PageStrip } from "@/components/ui/card";
import { EMPTY_RULES } from "@/lib/segments/rules";
import { SegmentForm } from "../segment-form";
import { getT } from "@/lib/i18n/server";

export default async function NewSegmentPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const t = await getT();
  const { supabase, org, canManage } = await getOrgContext();
  const [{ data: labels }, { data: campaigns }] = await Promise.all([
    supabase.from("labels").select("id, name").eq("organization_id", org.id).order("name"),
    supabase.from("campaigns").select("id, name, status").eq("organization_id", org.id).order("created_at", { ascending: false }),
  ]);
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <PageStrip label={t("sg.new")} back={{ href: "/app/segments", text: t("nav.segments") }} />
      <div className="flex max-w-3xl flex-col gap-4 px-4 py-6 sm:px-6 lg:px-8">
      {sp.error && <Alert>{sp.error}</Alert>}
      <SegmentForm id={null} name="" rules={EMPTY_RULES} campaignId={null} live={false} labels={labels ?? []} campaigns={campaigns ?? []} canManage={canManage} />
      </div>
    </div>
  );
}
