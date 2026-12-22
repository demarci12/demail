import Link from "next/link";
import { after } from "next/server";
import { ArrowRight, Flag } from "lucide-react";
import { Alert, Card } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { getOrgContext } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAdvisor } from "@/lib/advisor/load";
import type { Finding, Severity } from "@/lib/advisor/rules";
import { changeKey, describeFinding, settingValue } from "@/lib/advisor/text";
import { applyFinding, hideFinding, restoreFinding } from "./advisor-actions";

const SHOWN = 5;
const DONE = ["snoozed", "dismissed", "restored", "applied"];
const FAILED = ["changed", "gone", "role", "error"];
const SEVERITY_STYLE: Record<Severity, string> = {
  critical: "bg-red-100 text-red-800",
  high: "bg-orange-100 text-orange-800",
  medium: "bg-amber-100 text-amber-800",
};
const SUMMARY = "w-fit cursor-pointer text-[12px] text-slate-600 hover:text-slate-900";

export async function AdvisorCard({ searchParams }: { searchParams: Promise<{ advisor?: string }> }) {
  const [{ org, canWrite }, t, advisor, { advisor: code }] = await Promise.all([getOrgContext(), getT(), getAdvisor(), searchParams]);
  const note = code && DONE.includes(code) ? <Alert tone="info">{t(`ad.msg.${code}` as MessageKey)}</Alert>
    : code && FAILED.includes(code) ? <Alert>{t(`ad.msg.${code}` as MessageKey)}</Alert> : null;
  const wrap = "px-4 pt-6 sm:px-6 lg:px-8";
  if (!advisor) return <div id="what-to-fix" className={wrap}>{note}<p className="text-[12px] text-slate-500">{t("ad.unavailable")}</p></div>;

  const { open, hidden, stale, readAt } = advisor;
  if (stale.length > 0) {
    after(async () => {
      await createAdminClient().from("advisor_dismissals").delete().eq("organization_id", org.id).in("id", stale).lte("created_at", readAt);
    });
  }
  if (!note && open.length === 0 && hidden.length === 0) return null;
  const row = (f: Finding) => <FindingRow key={`${f.rule}|${f.subject}`} f={f} />;
  return (
    <section id="what-to-fix" aria-labelledby="what-to-fix-title" className={wrap}>
      <Card className="flex max-w-5xl flex-col gap-3">
        <div>
          <h2 id="what-to-fix-title" className="text-[13px] font-medium text-slate-900">{t("ad.title")}</h2>
          <p className="text-[12px] text-slate-500">{t(open.length > 0 ? "ad.intro" : "ad.allClear")}</p>
        </div>
        {note}
        {open.length > 0 && <ul className="divide-y divide-slate-100">{open.slice(0, SHOWN).map(row)}</ul>}
        {open.length > SHOWN && (
          <details>
            <summary className={SUMMARY}>{t("ad.more", { n: open.length - SHOWN })}</summary>
            <ul className="mt-2 divide-y divide-slate-100 border-t border-slate-100">{open.slice(SHOWN).map(row)}</ul>
          </details>
        )}
        {hidden.length > 0 && (
          <details className="border-t border-slate-100 pt-3">
            <summary className={SUMMARY}>{t("ad.hidden", { n: hidden.length })}</summary>
            <ul className="mt-2 flex flex-col gap-1">
              {hidden.map((f) => <HiddenRow key={`${f.rule}|${f.subject}`} f={f} canWrite={canWrite} />)}
            </ul>
          </details>
        )}
      </Card>
    </section>
  );
}

async function FindingRow({ f }: { f: Finding }) {
  const [{ canManage, canWrite }, t, locale] = await Promise.all([getOrgContext(), getT(), getLocale()]);
  const text = describeFinding(f, t, locale);
  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${SEVERITY_STYLE[f.severity]}`}>{t(`ad.severity.${f.severity}`)}</span>
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-[13px] font-medium text-slate-900 [overflow-wrap:anywhere]">{text.problem}</p>
          <p className="text-[12px] text-slate-500 [overflow-wrap:anywhere]">{text.numbers}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        {f.manageOnly && !canManage ? (
          <p className="text-[12px] text-slate-600">{t("ad.askManager")}</p>
        ) : f.changes.length > 0 ? (
          <details className="open:w-full">
            <summary className={buttonClass("primary", "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>{text.cta}</summary>
            <div className="mt-2 flex max-w-md flex-col items-start gap-3 rounded-md border border-slate-200 bg-slate-50/60 p-3">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12px]">
                  <thead className="text-slate-500">
                    <tr><th className="pb-1 font-medium">{t("ad.setting")}</th><th className="pb-1 font-medium">{t("ad.before")}</th><th className="pb-1 font-medium">{t("ad.after")}</th></tr>
                  </thead>
                  <tbody className="text-slate-900 tabular-nums">
                    {f.changes.map((c) => (
                      <tr key={c.field}><td className="py-0.5 pr-3">{t(`ad.field.${c.field}`)}</td><td className="py-0.5 pr-3">{settingValue(c.before, t)}</td><td className="py-0.5 font-medium">{settingValue(c.after, t)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <form action={applyFinding.bind(null, f.rule, f.subject, changeKey(f.changes))}><Button type="submit">{t("ad.apply")}</Button></form>
            </div>
          </details>
        ) : (
          <Link href={f.href} prefetch={false} className={buttonClass("primary")}>
            {text.cta}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        )}
        {canWrite && (
          <>
            <form action={hideFinding.bind(null, f.rule, f.subject, "snooze")}><Button type="submit" variant="ghost">{t("ad.snooze")}</Button></form>
            <form action={hideFinding.bind(null, f.rule, f.subject, "dismiss")}><Button type="submit" variant="ghost">{t("ad.dismiss")}</Button></form>
          </>
        )}
      </div>
    </li>
  );
}

async function HiddenRow({ f, canWrite }: { f: Finding; canWrite: boolean }) {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  return (
    <li className="flex flex-wrap items-center gap-x-3 text-[12px] text-slate-600">
      <span className="min-w-0 flex-1 basis-64 [overflow-wrap:anywhere]">{describeFinding(f, t, locale).problem}</span>
      {canWrite && <form action={restoreFinding.bind(null, f.rule, f.subject)}><Button type="submit" variant="ghost">{t("ad.restore")}</Button></form>}
    </li>
  );
}

type Row = { kind: "mailbox" | "campaign"; id: string };
async function findingsFor({ kind, id }: Row) {
  const advisor = await getAdvisor();
  return (advisor?.open ?? []).filter((f) => (kind === "mailbox" ? f.mailboxIds.includes(id) : f.subject === id));
}

// A small flag on a list row; the sentence is in its tooltip and for screen readers.
export async function AdvisorFlag(row: Row) {
  const findings = await findingsFor(row);
  if (findings.length === 0) return null;
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const text = findings.map((f) => describeFinding(f, t, locale).problem).join(" ");
  return (
    <span title={text} className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-px text-[11px] font-medium ${SEVERITY_STYLE[findings[0].severity]}`}>
      <Flag aria-hidden="true" className="size-3" />
      {t("ad.flag")}
      <span className="sr-only">: {text}</span>
    </span>
  );
}

export async function AdvisorNotes(row: Row) {
  const findings = await findingsFor(row);
  if (findings.length === 0) return null;
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  return (
    <div className="flex flex-col items-start gap-1 rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900 lg:col-span-2">
      {findings.map((f) => <p key={`${f.rule}|${f.subject}`}>{describeFinding(f, t, locale).problem}</p>)}
      <Link href="/app#what-to-fix" className="font-medium underline">{t("ad.seeFix")}</Link>
    </div>
  );
}
