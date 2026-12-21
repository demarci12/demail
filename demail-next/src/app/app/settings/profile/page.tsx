import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { cleanText } from "@/lib/input";
import { Alert, Card, SectionLabel } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { ThemeChoice } from "@/components/theme";
import { changeEmail, changePassword, saveName } from "./actions";

const MSG = {
  nameSaved: "pf.nameSaved", emailSent: "pf.emailSent", emailChanged: "pf.emailChanged", passwordChanged: "pf.passwordChanged",
} as const;
const ERR = {
  badName: "pf.err.badName", badEmail: "pf.err.badEmail", sameEmail: "pf.err.sameEmail", emailTaken: "pf.err.emailTaken",
  tooMany: "pf.err.tooMany", badPassword: "pf.err.badPassword", mismatch: "pf.err.mismatch", wrongPassword: "pf.err.wrongPassword",
  samePassword: "pf.err.samePassword", weakPassword: "pf.err.weakPassword", saveFailed: "pf.err.saveFailed",
} as const;

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const sp = await searchParams;
  const [{ supabase }, t] = await Promise.all([getOrgContext(), getT()]);
  // Read from Auth, not the JWT, so a just-saved name or pending email change shows at once.
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const name = cleanText(user.user_metadata?.full_name, 50);
  const pending = user.new_email && user.new_email !== user.email ? user.new_email : null;
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      {sp.msg && sp.msg in MSG && <Alert tone="info">{t(MSG[sp.msg as keyof typeof MSG])}</Alert>}
      {sp.error && sp.error in ERR && <Alert>{t(ERR[sp.error as keyof typeof ERR])}</Alert>}
      <Card className="flex flex-col gap-3">
        <SectionLabel>{t("pf.name")}</SectionLabel>
        <form action={saveName} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1"><Field label={t("pf.nameLabel")}><Input name="full_name" defaultValue={name} maxLength={50} autoComplete="name" /></Field></div>
          <Button type="submit">{t("pf.save")}</Button>
        </form>
        <p className="text-[12px] text-slate-500">{t("pf.nameHelp")}</p>
      </Card>
      <Card className="flex flex-col gap-3">
        <div id="appearance"><SectionLabel>{t("pf.theme")}</SectionLabel></div>
        <ThemeChoice labelledBy="appearance" />
        <p className="text-[12px] text-slate-500">{t("pf.themeHelp")}</p>
      </Card>
      <Card className="flex flex-col gap-3">
        <SectionLabel>{t("pf.email")}</SectionLabel>
        <p className="text-[12.5px] text-slate-600">{t("pf.emailCurrent", { email: user.email ?? "" })}</p>
        {pending && <Alert tone="info">{t("pf.emailPending", { email: pending })}</Alert>}
        <form action={changeEmail} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1"><Field label={t("pf.emailNew")}><Input name="email" type="email" required maxLength={254} autoComplete="email" /></Field></div>
          <Button type="submit" variant="secondary">{t("pf.emailChange")}</Button>
        </form>
        <p className="text-[12px] text-slate-500">{t("pf.emailHelp")}</p>
      </Card>
      <Card className="flex flex-col gap-3">
        <SectionLabel>{t("pf.password")}</SectionLabel>
        <form action={changePassword} className="grid gap-3 sm:grid-cols-3">
          <Field label={t("pf.pwCurrent")}><Input name="current" type="password" required autoComplete="current-password" /></Field>
          <Field label={t("pf.pwNew")}><Input name="new" type="password" required minLength={8} maxLength={200} autoComplete="new-password" /></Field>
          <Field label={t("pf.pwConfirm")}><Input name="confirm" type="password" required minLength={8} maxLength={200} autoComplete="new-password" /></Field>
          <div className="sm:col-span-3"><Button type="submit" variant="secondary">{t("pf.pwChange")}</Button></div>
        </form>
        <p className="text-[12px] text-slate-500">{t("pf.pwHelp")}</p>
      </Card>
    </div>
  );
}
