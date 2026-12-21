import { Field, Input } from "@/components/ui/input";
import { getT } from "@/lib/i18n/server";
import { timezoneNames, timezoneState } from "@/lib/timezone";

type Values = { email?: string; first_name?: string | null; last_name?: string | null; company?: string | null; phone?: string | null; timezone?: string | null; timezone_guess?: string | null };

export async function ContactFields({ values = {} }: { values?: Values }) {
  const t = await getT();
  const zone = timezoneState(values);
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
      <Field label={t("cf.timezone")}>
        <Input name="timezone" list="contact-timezones" maxLength={64} placeholder="Europe/Budapest" defaultValue={values.timezone ?? ""} aria-describedby="contact-timezone-state" />
      </Field>
      <datalist id="contact-timezones">
        {timezoneNames().map((name) => <option key={name} value={name} />)}
      </datalist>
      <p id="contact-timezone-state" className="-mt-2 text-xs text-slate-500">
        {zone === "known" ? t("cf.zoneKnown") : zone === "guessed" ? t("cf.zoneGuessed", { tz: values.timezone_guess ?? "" }) : t("cf.zoneMissing")}
      </p>
    </>
  );
}
