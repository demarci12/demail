import Link from "next/link";
import { AuthFrame } from "../form";
import { requestPasswordReset } from "../actions";
import { portalBranding } from "@/lib/portal";
import { getT } from "@/lib/i18n/server";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const [sp, t, brand] = await Promise.all([searchParams, getT(), portalBranding()]);
  return (
    <AuthFrame title={t("fp.title")} error={sp.error} brand={brand}>
      <p className="text-sm text-slate-600">{t("fp.lead")}</p>
      <form action={requestPasswordReset} className="flex flex-col gap-3">
        <Field label={t("auth.email")}><Input name="email" type="email" required autoComplete="email" className="h-9" /></Field>
        <Button type="submit" className="mt-1 h-9">{t("fp.send")}</Button>
      </form>
      <Link className="text-sm text-sky-700 underline" href="/login">{t("fp.back")}</Link>
    </AuthFrame>
  );
}
