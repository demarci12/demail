import Link from "next/link";
import { getT } from "@/lib/i18n/server";

export async function DealTabs({ view }: { view: "open" | "won" | "lost" | "tasks" | "meetings" }) {
  const t = await getT();
  const tabs = [
    { key: "open", href: "/app/deals", label: t("dc.tabOpen") },
    { key: "won", href: "/app/deals?view=won", label: t("dc.tabWon") },
    { key: "lost", href: "/app/deals?view=lost", label: t("dc.tabLost") },
    { key: "tasks", href: "/app/deals/tasks", label: t("dc.tabTasks") },
    { key: "meetings", href: "/app/deals/meetings", label: t("mt.title") },
  ] as const;
  return (
    <nav aria-label={t("dc.title")} className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200">
      {tabs.map((x) => (
        <Link key={x.key} href={x.href} aria-current={view === x.key ? "page" : undefined}
          className={`relative inline-flex h-9 shrink-0 items-center px-2.5 text-[12.5px] ${view === x.key ? "font-medium text-slate-900" : "text-slate-500 hover:text-slate-800"}`}>
          {x.label}
          {view === x.key && <span aria-hidden="true" className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-sky-600" />}
        </Link>
      ))}
    </nav>
  );
}
