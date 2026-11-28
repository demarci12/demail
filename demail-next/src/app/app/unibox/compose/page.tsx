import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { composeMessage } from "../actions";
import { getT } from "@/lib/i18n/server";
export default async function ComposePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const t = await getT();
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) redirect("/app/unibox");
  const { data } = await supabase.from("mailboxes").select("id, email").eq("organization_id", org.id).eq("status", "active").in("provider", ["google", "microsoft"]).order("email");
  const boxes = data ?? [];
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link href="/app/unibox" className="text-sm text-slate-500 underline">
        {t("ub.back")}
      </Link>
      <PageHeader title={t("ub.compose")} />
      {error && <Alert>{error}</Alert>}
      {boxes.length === 0 ? (
        <Alert tone="info">{t("ub.composeNone")}</Alert>
      ) : (
        <Card>
          <form action={composeMessage} className="flex flex-col gap-3">
            <Field label={t("ub.from")}>
              <Select name="mailbox" required>
                {boxes.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.email}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("ub.to")}>
              <Input name="to" type="email" required maxLength={320} />
            </Field>
            <Field label={t("cm.subject")}>
              <Input name="subject" required maxLength={300} />
            </Field>
            <Field label={t("ub.message")}>
              <textarea name="body" required maxLength={20000} rows={10} className="w-full rounded-md border border-slate-300 p-3 text-sm focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100" />
            </Field>
            <div>
              <Button type="submit">{t("ub.send")}</Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
