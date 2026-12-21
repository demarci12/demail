"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { CalendarDays, User } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n/client";
import { money, totalsText } from "@/lib/crm";
import { moveDeal } from "./actions";

export type BoardStage = { id: string; name: string; color: string };
export type BoardDeal = { id: string; stage_id: string; name: string; value: number | null; currency: string; expected_close_date: string | null; contact: string | null; openTasks: number };

// Drag a card onto a column to change its stage; the move shows at once and rolls back if the server refuses it.
export function Board({ stages, deals: initial, canWrite }: { stages: BoardStage[]; deals: BoardDeal[]; canWrite: boolean }) {
  const t = useT();
  const locale = useLocale();
  const [deals, setDeals] = useState(initial);
  const [over, setOver] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [, start] = useTransition();
  const today = new Date().toISOString().slice(0, 10);
  const date = new Intl.DateTimeFormat(locale === "hu" ? "hu-HU" : "en-US", { month: "short", day: "numeric" });

  function drop(dealId: string, stageId: string) {
    const deal = deals.find((d) => d.id === dealId);
    if (!deal || deal.stage_id === stageId) return;
    const from = deal.stage_id;
    setFailed(false);
    setDeals((all) => all.map((d) => (d.id === dealId ? { ...d, stage_id: stageId } : d)));
    start(async () => {
      const res = await moveDeal(dealId, stageId);
      if (!res.ok) {
        setDeals((all) => all.map((d) => (d.id === dealId ? { ...d, stage_id: from } : d)));
        setFailed(true);
      }
    });
  }

  return (
    <div className="flex flex-col gap-2">
      {failed && <p role="alert" className="text-[12.5px] text-red-700">{t("dc.moveFailed")}</p>}
      <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="flex min-w-max gap-3">
          {stages.map((s) => {
            const col = deals.filter((d) => d.stage_id === s.id);
            const sum = totalsText(col, locale);
            return (
              <section
                key={s.id}
                aria-label={s.name}
                onDragOver={(e) => { if (canWrite) { e.preventDefault(); setOver(s.id); } }}
                onDragLeave={() => setOver((o) => (o === s.id ? null : o))}
                onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData("text/deal"); if (id) drop(id, s.id); }}
                className={`flex w-64 shrink-0 flex-col rounded-md border bg-slate-50/70 transition-colors ${over === s.id ? "border-sky-400 bg-sky-50/60" : "border-slate-200"}`}
              >
                <header className="flex flex-col gap-0.5 border-b border-slate-200 px-3 py-2">
                  <span className="flex items-center gap-2 text-[12.5px] font-medium text-slate-900">
                    <span aria-hidden="true" className="size-2 rounded-full" style={{ background: s.color }} />
                    <span className="truncate">{s.name}</span>
                    <span className="ml-auto font-mono text-[11px] text-slate-500">{col.length}</span>
                  </span>
                  <span className="min-h-4 truncate font-mono text-[11px] text-slate-500">{sum}</span>
                </header>
                <ul className="flex min-h-24 flex-col gap-2 p-2">
                  {col.map((d) => (
                    <li key={d.id}>
                      <Link
                        href={`/app/deals/${d.id}`}
                        draggable={canWrite}
                        onDragStart={(e) => { e.dataTransfer.setData("text/deal", d.id); e.dataTransfer.effectAllowed = "move"; }}
                        className="flex flex-col gap-1 rounded-md border border-slate-200 bg-white px-3 py-2 text-[12.5px] shadow-xs hover:border-sky-300"
                      >
                        <span className="font-medium [overflow-wrap:anywhere] text-slate-900">{d.name}</span>
                        {d.contact && <span className="flex items-center gap-1 truncate text-slate-500"><User aria-hidden="true" className="size-3 shrink-0" />{d.contact}</span>}
                        <span className="flex items-center gap-2 text-[11.5px] text-slate-500">
                          {d.value != null && <span className="font-mono text-slate-700">{money(d.value, d.currency, locale)}</span>}
                          {d.expected_close_date && (
                            <span className={`ml-auto flex items-center gap-1 ${d.expected_close_date < today ? "text-red-700" : ""}`}>
                              <CalendarDays aria-hidden="true" className="size-3" />
                              {date.format(new Date(`${d.expected_close_date}T12:00:00`))}
                            </span>
                          )}
                        </span>
                        {d.openTasks > 0 && <span className="text-[11px] text-amber-700">{t(d.openTasks === 1 ? "dc.openTask1" : "dc.openTaskN", { n: d.openTasks })}</span>}
                      </Link>
                    </li>
                  ))}
                  {col.length === 0 && <li className="px-1 py-3 text-center text-[11.5px] text-slate-500">{t("dc.emptyStage")}</li>}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
      {canWrite && <p className="text-[11.5px] text-slate-500">{t("dc.dragHint")}</p>}
    </div>
  );
}
