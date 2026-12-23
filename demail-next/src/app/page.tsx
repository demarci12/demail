import Link from "next/link";
import { Send } from "lucide-react";
import { redirect } from "next/navigation";
import { currentPortal } from "@/lib/portal";
import { Landing } from "./landing";
import { getLocale, getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  if ((await getLocale()) !== "en") return {};
  return {
    title: "Demail | AI-powered cold email outreach",
    description: "Warm up your mailboxes, test inbox placement and run personalized email campaigns with your AI agent. Manage replies in one inbox.",
  };
}

export default async function Home() {
  if (await currentPortal()) redirect("/login");
  if ((await getLocale()) === "en") return <Landing />;
  const t = await getT();
  const steps = [
    { title: t("hm.connectTitle"), detail: t("hm.connectDetail") },
    { title: t("hm.prepareTitle"), detail: t("hm.prepareDetail") },
    { title: t("hm.reviewTitle"), detail: t("hm.reviewDetail") },
  ];
  return (
    <main className="min-h-screen bg-slate-50 px-5 pb-12 text-slate-950 sm:px-8">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 py-6">
        <Link href="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <Send aria-hidden="true" strokeWidth={2.25} className="size-5 -rotate-12 fill-slate-900" />
          Demail
        </Link>
        <Link href="/login" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:border-sky-700">
          {t("auth.signin")}
        </Link>
      </header>
      <section className="mx-auto grid max-w-6xl gap-10 rounded-3xl bg-slate-900 px-6 py-10 text-white sm:px-10 sm:py-14 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start lg:px-14 lg:py-20">
        <div className="space-y-5">
          <h1 className="max-w-[13ch] text-4xl leading-[1.05] font-semibold tracking-tight sm:text-5xl lg:text-6xl">{t("hm.headline")}</h1>
          <p className="max-w-md text-base leading-relaxed text-sky-50/85 sm:text-lg">{t("hm.tagline")}</p>
          <Link href="/signup" className="inline-flex rounded-lg bg-sky-300 px-5 py-3 font-semibold text-slate-950 hover:bg-sky-200">{t("auth.signup")}</Link>
        </div>
        <div className="rounded-2xl border border-white/15 bg-white/8 p-5 sm:p-7">
          <h2 className="mb-2 text-lg font-semibold tracking-tight">{t("hm.workflowTitle")}</h2>
          <ol className="divide-y divide-white/15">
            {steps.map(({ title, detail }) => (
              <li key={title} className="py-4 last:pb-0">
                <h3 className="font-medium">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-sky-50/85">{detail}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </main>
  );
}
