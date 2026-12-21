"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { Alert, Card, SectionLabel } from "@/components/ui/card";
import { useLocale, useT } from "@/lib/i18n/client";
import { ArchiveFailure, readArchive, type Archive } from "@/lib/import/archive";
import { contactsAllowed, GROUP_KINDS, GROUPS, kindsFor, prepare, runImport, type Group, type Prepared, type SendBatch, type Totals } from "@/lib/import/plan";
import { addCounts, KINDS, NO_COUNTS, type Kind } from "@/lib/import/rows";
import { importBatch, startImport } from "./actions";

type Opened = { archive: Archive; prepared: Prepared; expected: Totals };
type State =
  | { step: "choose"; error?: string }
  | { step: "reading"; done: number; all: number }
  | ({ step: "preview"; error?: string } & Opened)
  | { step: "running"; done: number; all: number }
  | { step: "result"; totals: Totals; error: string | null };

const RULES = ["im.ruleAdds", "im.ruleDrafts", "im.ruleNames", "im.ruleNever", "im.ruleHistory", "im.ruleAutomations"] as const;
// Shown against a group: the blocks a contact import brings along are counted on their own line.
const COUNTED: Record<Group, readonly Kind[]> = { ...GROUP_KINDS, blocks: ["blocked", "domains"], contacts: ["contacts"], segments: ["segments"] };

const countsOf = (totals: Totals, group: Group) => {
  const counts = COUNTED[group].reduce((sum, kind) => addCounts(sum, totals[kind] ?? NO_COUNTS), NO_COUNTS);
  return group === "blocks" ? { ...counts, added: counts.added + (totals.unsubscribed?.added ?? 0) } : counts;
};

export function ImportCard({ workspace }: { workspace: { id: string; name: string } }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [state, setState] = useState<State>({ step: "choose" });
  const [picked, setPicked] = useState<ReadonlySet<Group>>(new Set());

  const send = (check: boolean): SendBatch => async (batch) => {
    try {
      return await importBatch({ workspace: workspace.id, kind: batch.kind, rows: batch.rows, check });
    } catch {
      return { error: t("im.errConnection") };
    }
  };

  async function open(file: File) {
    setState({ step: "reading", done: 0, all: 0 });
    try {
      const archive = await readArchive(file);
      const prepared = prepare(archive, Date.now());
      const { totals, error } = await runImport(prepared, kindsFor(GROUPS, archive), send(true), (done, all) => setState({ step: "reading", done, all }));
      if (error) return setState({ step: "choose", error });
      setPicked(new Set(GROUPS.filter((g) => (g !== "contacts" || contactsAllowed(archive)) && countsOf(totals, g).added > 0)));
      setState({ step: "preview", archive, prepared, expected: totals });
    } catch (error) {
      setState({ step: "choose", error: t(`im.err.${error instanceof ArchiveFailure ? error.code : "damaged"}`) });
    }
  }

  async function start(opened: Opened, groups: Group[]) {
    setState({ step: "running", done: 0, all: 0 });
    try {
      const started = await startImport(workspace.id, groups);
      if (started.error) return setState({ step: "preview", ...opened, error: started.error });
    } catch {
      return setState({ step: "preview", ...opened, error: t("im.errConnection") });
    }
    const { totals, error } = await runImport(opened.prepared, kindsFor(groups, opened.archive), send(false), (done, all) => setState({ step: "running", done, all }));
    setState({ step: "result", totals, error });
    router.refresh();
  }

  const reset = <Button type="button" variant="secondary" onClick={() => setState({ step: "choose" })}>{t("im.another")}</Button>;

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <SectionLabel>{t("im.title")}</SectionLabel>
        {state.step === "choose" && <p className="text-[13px] text-slate-600">{t("im.intro")}</p>}
      </div>

      {state.step === "choose" && (
        <>
          {state.error && <div role="alert"><Alert>{state.error}</Alert></div>}
          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] font-medium text-slate-600">{t("im.choose")}</span>
            <input type="file" accept=".zip,application/zip" className="text-[13px] text-slate-700 file:mr-3 file:h-8 file:cursor-pointer file:rounded-md file:border file:border-slate-200 file:bg-white file:px-3 file:text-[13px] file:font-medium file:text-slate-700 hover:file:bg-slate-50"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void open(file);
              }} />
          </label>
        </>
      )}

      {(state.step === "reading" || state.step === "running") && (
        <Progress label={t(state.step === "reading" ? "im.reading" : "im.running")} done={state.done} all={state.all} />
      )}

      {state.step === "preview" && (() => {
        const { archive, expected } = state;
        const allowed = contactsAllowed(archive);
        const incomplete = Object.entries(archive.tables).filter(([, data]) => !data.complete).map(([table]) => table);
        const groups = GROUPS.filter((g) => picked.has(g) || (g === "blocks" && picked.has("contacts")));
        const made = new Date(archive.exportedAt);
        return (
          <>
            {state.error && <div role="alert"><Alert>{state.error}</Alert></div>}
            <p className="text-[13px] text-slate-700">{t("im.from", { name: archive.workspace, date: Number.isNaN(made.getTime()) ? "?" : made.toLocaleDateString(locale === "hu" ? "hu-HU" : "en-US") })}</p>
            {!allowed && <Alert>{t("im.contactsRefused")}</Alert>}
            {incomplete.length > 0 && <Alert tone="info">{t("im.incomplete", { tables: incomplete.join(", ") })}</Alert>}
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-[12px] font-medium text-slate-600">{t("im.pick")}</legend>
              {GROUPS.map((group) => {
                const counts = countsOf(expected, group);
                const empty = counts.added + counts.existing + counts.skipped === 0;
                const forced = group === "blocks" && picked.has("contacts");
                const off = forced || (group === "contacts" && !allowed) || counts.added + counts.existing === 0;
                return (
                  <label key={group} className={`flex items-start gap-2.5 rounded-md border border-slate-200 px-3 py-2 ${off && !forced ? "opacity-60" : "cursor-pointer hover:bg-slate-50"}`}>
                    <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-sky-600" checked={groups.includes(group)} disabled={off}
                      onChange={(e) => {
                        const next = new Set(picked);
                        if (e.target.checked) next.add(group);
                        else next.delete(group);
                        setPicked(next);
                      }} />
                    <span className="flex flex-col gap-0.5">
                      <span className="text-[13px] font-medium text-slate-800">{t(`im.group.${group}`)}</span>
                      <span className="text-[12px] text-slate-500">{empty ? t("im.nothing") : t("im.counts", counts)}</span>
                      {forced && <span className="text-[12px] text-slate-500">{t("im.blocksAlways")}</span>}
                    </span>
                  </label>
                );
              })}
            </fieldset>
            <div className="flex flex-col gap-2">
              <SectionLabel>{t("im.rules")}</SectionLabel>
              <ul className="list-disc space-y-1 pl-5 text-[13px] text-slate-700">
                {RULES.map((key) => <li key={key}>{t(key)}</li>)}
              </ul>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={groups.length === 0} onClick={() => void start({ archive, prepared: state.prepared, expected }, groups)}>
                <Upload className="h-4 w-4" aria-hidden />
                {t("im.start", { name: workspace.name })}
              </Button>
              {reset}
            </div>
          </>
        );
      })()}

      {state.step === "result" && (
        <>
          <div role="status" className="flex flex-col gap-2">
            {state.error ? <><Alert>{state.error}</Alert><Alert>{t("im.stopped")}</Alert></> : <Alert tone="info">{t("im.done")}</Alert>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px] sm:text-[13px] text-slate-700">
              <thead>
                <tr className="border-b border-slate-200 text-[12px] text-slate-500">
                  <th className="py-1.5 pr-1.5 font-medium"><span className="sr-only">{t("im.title")}</span></th>
                  {(["im.colAdded", "im.colExisting", "im.colSkipped"] as const).map((key) => <th key={key} className="px-1.5 py-1.5 text-right sm:px-3 font-medium">{t(key)}</th>)}
                </tr>
              </thead>
              <tbody>
                {KINDS.flatMap((kind) => {
                  const c = state.totals[kind];
                  if (!c || (kind === "unsubscribed" ? !c.added : c.added + c.existing + c.skipped === 0)) return [];
                  return [
                    <tr key={kind} className="border-b border-slate-100">
                      <th scope="row" className="py-1.5 pr-1.5 font-normal">{t(`im.kind.${kind}`)}</th>
                      <td className="px-1.5 py-1.5 text-right sm:px-3 tabular-nums">{c.added}</td>
                      <td className="px-1.5 py-1.5 text-right sm:px-3 tabular-nums">{kind === "unsubscribed" ? "" : c.existing}</td>
                      <td className="px-1.5 py-1.5 text-right sm:px-3 tabular-nums">{kind === "unsubscribed" ? "" : c.skipped}</td>
                    </tr>,
                  ];
                })}
              </tbody>
            </table>
          </div>
          {KINDS.some((kind) => kind !== "unsubscribed" && state.totals[kind]?.skipped) && <p className="text-[12px] text-slate-500">{t("im.skippedHelp")}</p>}
          {!state.error && <p className="text-[13px] text-slate-700">{t("im.reconnect")}</p>}
          <div className="flex flex-wrap gap-2">
            {!state.error && <Link href="/app/mailboxes" className={buttonClass("primary")}>{t("im.mailboxes")}</Link>}
            {reset}
          </div>
        </>
      )}
    </Card>
  );
}

function Progress({ label, done, all }: { label: string; done: number; all: number }) {
  const percent = all ? Math.round((done / all) * 100) : 0;
  return (
    <div className="flex flex-col gap-2">
      <p role="status" className="flex items-center gap-2 text-[13px] text-slate-700">
        <Loader2 className="size-4 animate-spin" aria-hidden />
        {label}
      </p>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
