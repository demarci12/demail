import { planPrice } from "@/lib/outreach-plan";
import { currentPortal } from "@/lib/portal";
import Link from "next/link";
import { Send } from "lucide-react";
import { Alert, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { BrandFooter, BrandLogo } from "@/components/public-brand";
import type { Branding } from "@/lib/branding";
import { getT, getLocale } from "@/lib/i18n/server";
import { LocaleSwitch } from "@/components/locale-switch";
import { ThemeScope } from "@/components/theme";
const HEX_RE = /^#[0-9a-f]{6}$/;

export async function AuthFrame({ title, error, message, brand = null, children }: { title: string; error?: string; message?: string; brand?: Branding | null; children: React.ReactNode }) {
  const name = brand?.brand_name ?? "Demail";
  const page = (
    <main className="grid min-h-dvh place-items-center bg-slate-50 px-4 py-8 sm:py-12">
      <div className="w-full max-w-md">
        <Card className="flex flex-col gap-5 rounded-xl p-6 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {brand?.logo_url ? <BrandLogo brand={brand} /> : (
              <span className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-slate-900">
                <Send aria-hidden="true" strokeWidth={2.25} className="size-[18px] -rotate-12 fill-slate-900" />
                {name}
              </span>
            )}
            <LocaleSwitch />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-950">{title}</h1>
          {error && <Alert>{error}</Alert>}
          {message && <Alert tone="info">{message}</Alert>}
          {children}
        </Card>
        {brand && <BrandFooter brand={brand} />}
      </div>
    </main>
  );
  // A client portal keeps the light page its agency branded.
  return brand ? page : <ThemeScope>{page}</ThemeScope>;
}

export async function AuthForm({
  mode,
  action,
  error,
  message,
  next,
  brand = null,
}: {
  mode: "login" | "signup";
  action: (formData: FormData) => Promise<void>;
  error?: string;
  message?: string;
  next: string;
  brand?: Branding | null;
}) {
  const t = await getT();
  const login = mode === "login";
  const name = brand?.brand_name ?? "Demail";
  const buttonStyle = brand && HEX_RE.test(brand.accent_color) ? { backgroundColor: brand.accent_color } : undefined;
  const suffix = next !== "/app" ? `?next=${encodeURIComponent(next)}` : "";
  const page = (
    <main className="grid min-h-dvh place-items-center bg-slate-50 px-4 py-8 sm:py-12">
      <div className="w-full max-w-md">
        <Card className="flex flex-col gap-5 rounded-xl p-6 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {brand?.logo_url ? <BrandLogo brand={brand} /> : (
              <span className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-slate-900">
                <Send aria-hidden="true" strokeWidth={2.25} className="size-[18px] -rotate-12 fill-slate-900" />
                {name}
              </span>
            )}
            <LocaleSwitch />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-950">{login ? t("auth.signin.title", { name }) : t("auth.signup.title", { name })}</h1>
          {error && <Alert>{error}</Alert>}
          {message && <Alert tone="info">{message}</Alert>}
          {!login && !brand && next === "/app" && !(await currentPortal()) && (
            <div className="rounded-lg bg-sky-50 p-4 text-sm text-sky-900">
              <Link href="/#pricing" className="font-semibold hover:underline">Demail Outreach · {planPrice(await getLocale())}</Link>
              <p className="mt-1">{t("sale.signup")}</p>
            </div>
          )}
          <form action={action} className="flex flex-col gap-3">
            <input type="hidden" name="next" value={next} />
            <Field label={t("auth.email")}>
              <Input name="email" type="email" required autoComplete="email" className="h-9" />
            </Field>
            <Field label={t("auth.password")}>
              <Input name="password" type="password" required minLength={8} autoComplete={login ? "current-password" : "new-password"} className="h-9" />
            </Field>
            {login && (
              <Link href="/forgot-password" className="-mt-1 self-end text-[12px] text-sky-700 hover:underline">{t("fp.link")}</Link>
            )}
            <Button type="submit" className="mt-1 h-9" style={buttonStyle}>
              {login ? t("auth.signin") : t("auth.signup")}
            </Button>
          </form>
          <p className="text-sm text-slate-600">
            {login ? t("auth.noaccount") : t("auth.haveaccount")}{" "}
            <Link className="text-sky-700 underline" href={`${login ? "/signup" : "/login"}${suffix}`}>
              {login ? t("auth.signup") : t("auth.signin")}
            </Link>
          </p>
        </Card>
        {brand && <BrandFooter brand={brand} />}
      </div>
    </main>
  );
  // A client portal keeps the light page its agency branded.
  return brand ? page : <ThemeScope>{page}</ThemeScope>;
}
