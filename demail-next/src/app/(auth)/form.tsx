import Link from "next/link";
import { Alert, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { BrandFooter, BrandLogo } from "@/components/public-brand";
import type { Branding } from "@/lib/branding";
import { getT } from "@/lib/i18n/server";
import { LocaleSwitch } from "@/components/locale-switch";
const HEX_RE = /^#[0-9a-f]{6}$/;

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
  return (
    <main className="grid min-h-dvh place-items-center bg-slate-50 px-4 py-8 sm:py-12">
      <div className="w-full max-w-md">
        <Card className="flex flex-col gap-5 rounded-2xl p-5 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <BrandLogo brand={brand} />
            <LocaleSwitch />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">{login ? t("auth.signin.title", { name }) : t("auth.signup.title", { name })}</h1>
          {error && <Alert>{error}</Alert>}
          {message && <Alert tone="info">{message}</Alert>}
          <form action={action} className="flex flex-col gap-3">
            <input type="hidden" name="next" value={next} />
            <Field label={t("auth.email")}>
              <Input name="email" type="email" required autoComplete="email" className="h-11" />
            </Field>
            <Field label={t("auth.password")}>
              <Input name="password" type="password" required minLength={8} autoComplete={login ? "current-password" : "new-password"} className="h-11" />
            </Field>
            <Button type="submit" className="mt-1 h-11" style={buttonStyle}>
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
}
