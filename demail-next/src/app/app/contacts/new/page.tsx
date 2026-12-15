import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, PageFrame } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ContactFields } from "../fields";
import { createContact } from "../actions";
import { getT } from "@/lib/i18n/server";

export default async function NewContact({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if (!(await getOrgContext()).canWrite) redirect("/app/contacts");
  const t = await getT();
  return (
    <PageFrame label={t("contacts.add")} back={{ href: "/app/contacts", text: t("nav.contacts") }} className="max-w-xl">
      <Card>
        <form action={createContact} className="flex flex-col gap-3">
          {error && <Alert>{error}</Alert>}
          <ContactFields />
          <Button type="submit">{t("cn.create")}</Button>
        </form>
      </Card>
    </PageFrame>
  );
}
