import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { getLocale } from "@/lib/i18n/server";
import { templatePresets } from "@/lib/template-presets";
import { TemplateEditor } from "../editor";

export default async function NewTemplate({ searchParams }: { searchParams: Promise<{ preset?: string; error?: string }> }) {
  const sp = await searchParams;
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) redirect("/app/templates");
  const presets = templatePresets(await getLocale());
  const preset = presets.find((p) => p.id === sp.preset);
  const { data } = await supabase.from("email_templates").select("category").eq("organization_id", org.id).limit(500);
  const categories = [...new Set([...(data ?? []).map((r) => r.category), ...presets.map((p) => p.category)].filter((c): c is string => !!c))].sort();
  return (
    <TemplateEditor
      draft={{ id: null, name: preset?.name ?? "", category: preset?.category ?? null, subject: preset?.subject ?? "", body: preset?.body ?? "" }}
      categories={categories}
      canWrite
      error={sp.error}
    />
  );
}
