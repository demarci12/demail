import Link from "next/link";
import { getT } from "@/lib/i18n/server";

export default async function NotFound() {
  const t = await getT();
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-start justify-center gap-3 p-6">
      <h1 className="text-xl font-semibold">{t("nf.root.title")}</h1>
      <p className="text-sm text-slate-600">{t("nf.root.text")}</p>
      <Link href="/app" className="text-sm text-sky-700">
        {t("nf.root.home")}
      </Link>
    </main>
  );
}
