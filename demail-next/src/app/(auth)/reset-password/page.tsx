import { redirect } from "next/navigation";
import { AuthFrame } from "../form";
import { setNewPassword } from "../actions";
import { recoverySession } from "@/lib/recovery";
import { portalBranding } from "@/lib/portal";
import { getT } from "@/lib/i18n/server";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const [sp, t, brand, { ok }] = await Promise.all([searchParams, getT(), portalBranding(), recoverySession()]);
  if (!ok) redirect("/forgot-password?error=" + encodeURIComponent(t("fp.err.expired")));
  return (
    <AuthFrame title={t("fp.newTitle")} error={sp.error} brand={brand}>
      <form action={setNewPassword} className="flex flex-col gap-3">
        <Field label={t("pf.pwNew")}><Input name="password" type="password" required minLength={8} maxLength={200} autoComplete="new-password" className="h-9" /></Field>
        <Field label={t("pf.pwConfirm")}><Input name="confirm" type="password" required minLength={8} maxLength={200} autoComplete="new-password" className="h-9" /></Field>
        <Button type="submit" className="mt-1 h-9">{t("fp.save")}</Button>
      </form>
    </AuthFrame>
  );
}
