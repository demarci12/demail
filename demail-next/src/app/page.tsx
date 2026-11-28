import Link from "next/link";
import { redirect } from "next/navigation";
import { currentPortal } from "@/lib/portal";
import { getT } from "@/lib/i18n/server";

export default async function Home() {
  if (await currentPortal()) redirect("/login");
  const t = await getT();
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-10">
      <h1 className="text-2xl font-semibold">Demail</h1>
      <p className="text-slate-600">{t("hm.tagline")}</p>
      <Link href="/login" className="text-sky-700 underline">
        {t("auth.signin")}
      </Link>
    </main>
  );
}
