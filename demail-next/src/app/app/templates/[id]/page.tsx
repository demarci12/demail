import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { getLocale } from "@/lib/i18n/server";
import { templatePresets } from "@/lib/template-presets";
import { TemplateEditor } from "../editor";

export default async function EditTemplate({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; error?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!z.string().uuid().safeParse(id).success) notFound();
  const { supabase, org, canWrite } = await getOrgContext();
  const [{ data: tpl }, { data: rows }] = await Promise.all([
    supabase.from("email_templates").select("id, name, category, subject, body_plain").eq("id", id).eq("organization_id", org.id).maybeSingle(),
    supabase.from("email_templates").select("category").eq("organization_id", org.id).limit(500),
  ]);
  if (!tpl) notFound();
  const presets = templatePresets(await getLocale());
  const categories = [...new Set([...(rows ?? []).map((r) => r.category), ...presets.map((p) => p.category)].filter((c): c is string => !!c))].sort();
  return (
    <TemplateEditor
      draft={{ id: tpl.id, name: tpl.name, category: tpl.category, subject: tpl.subject, body: tpl.body_plain }}
      categories={categories}
      canWrite={canWrite}
      msg={sp.msg}
      error={sp.error}
    />
  );
}
