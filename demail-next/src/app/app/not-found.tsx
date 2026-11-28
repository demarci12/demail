import Link from "next/link";
import { getT } from "@/lib/i18n/server";

export default async function AppNotFound() {
  const t = await getT();
  return (
    <div className="flex max-w-lg flex-col items-start gap-3">
      <h1 className="text-xl font-semibold">{t("nf.title")}</h1>
      <p className="text-sm text-slate-600">{t("nf.text")}</p>
      <Link href="/app" className="text-sm text-sky-700">
        {t("nf.home")}
      </Link>
    </div>
  );
}
