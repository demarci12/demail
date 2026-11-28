import { Field, Input } from "@/components/ui/input";
import { getT } from "@/lib/i18n/server";

type Values = { email?: string; first_name?: string | null; last_name?: string | null; company?: string | null; phone?: string | null };

export async function ContactFields({ values = {} }: { values?: Values }) {
  const t = await getT();
  return (
    <>
      <Field label={t("contacts.col.email")}>
        <Input name="email" type="email" required defaultValue={values.email ?? ""} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("cf.first")}>
          <Input name="first_name" defaultValue={values.first_name ?? ""} />
        </Field>
        <Field label={t("cf.last")}>
          <Input name="last_name" defaultValue={values.last_name ?? ""} />
        </Field>
      </div>
      <Field label={t("contacts.col.company")}>
        <Input name="company" defaultValue={values.company ?? ""} />
      </Field>
      <Field label={t("cf.phone")}>
        <Input name="phone" defaultValue={values.phone ?? ""} />
      </Field>
    </>
  );
}
