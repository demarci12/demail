import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ContactFields } from "../fields";
import { createContact } from "../actions";
import { getT } from "@/lib/i18n/server";

export default async function NewContact({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if (!(await getOrgContext()).canWrite) redirect("/app/contacts");
  const t = await getT();
  return (
    <div className="max-w-xl">
      <PageHeader title={t("contacts.add")} />
      <Card>
        <form action={createContact} className="flex flex-col gap-3">
          {error && <Alert>{error}</Alert>}
          <ContactFields />
          <Button type="submit">{t("cn.create")}</Button>
        </form>
      </Card>
    </div>
  );
}
