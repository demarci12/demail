import type { ReactNode } from "react";
import { Alert, Card, SectionLabel } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { en, type MessageKey } from "@/lib/i18n/en";
import { getT } from "@/lib/i18n/server";
import { getOrgContext } from "@/lib/org";
import { customFields, MAX_LINE, readStoredFacts } from "@/lib/research/check";
import { OPENING_LINE_FIELD } from "@/lib/research/field";
import { AutoRefresh } from "../../settings/move/refresh";
import { researchContact, saveOpeningLine } from "./research-actions";

const COLUMNS = "status, reason, summary, summary_url, facts, opening_line, opening_url";
const HELP = "text-[12px] text-slate-500";

function Source({ url, label }: { url: string | null; label: string }) {
  if (!url || !/^https?:\/\//.test(url)) return null;
  return <a href={url} target="_blank" rel="noreferrer nofollow" className="text-[12px] break-all text-sky-700 hover:underline">{label}: {url.replace(/^https?:\/\//, "")}</a>;
}

export async function ResearchCard({ id, custom, error, message }: { id: string; custom: unknown; error?: string; message?: string }) {
  const [{ supabase, org, canWrite }, t] = await Promise.all([getOrgContext(), getT()]);
  const { data: row, error: readError } = await supabase.from("contact_research").select(COLUMNS).eq("contact_id", id).eq("organization_id", org.id).maybeSingle();
  // Without the migration the card stays away and the rest of the page works as before.
  if (readError) return null;
  const working = row?.status === "queued" || row?.status === "running";
  const waiting = row?.status === "queued" && row.reason === "limit";
  const facts = readStoredFacts(row?.facts);
  const suggestion = row?.status === "done" ? row.opening_line ?? "" : "";
  const saved = customFields(custom)[OPENING_LINE_FIELD];
  const inUse = saved == null ? "" : String(saved);
  const reasonKey = `rs.r.${row?.reason}`;
  const reason = t(reasonKey in en ? (reasonKey as MessageKey) : "rs.r.other");
  const box = (value: string, help: ReactNode, button: ReactNode) => (
    <form action={saveOpeningLine.bind(null, id, inUse)} className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-[13px] font-medium">
        {t(inUse ? "rs.lineInUse" : "rs.lineSuggested")}
        <textarea key={value} name="line" rows={3} maxLength={MAX_LINE} defaultValue={value} className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-[13px] font-normal" />
      </label>
      {help}
      {button}
    </form>
  );

  return (
    <Card className="flex flex-col gap-3">
      <div id="research" className="flex items-center justify-between gap-2">
        <SectionLabel>{t("rs.title")}</SectionLabel>
        {canWrite && !working && (
          <form action={researchContact.bind(null, id)}>
            <Button type="submit" variant="secondary">{t(row ? "rs.again" : "rs.run")}</Button>
          </form>
        )}
      </div>
      {error && <Alert>{error}</Alert>}
      {message && <Alert tone="info">{message}</Alert>}
      {!row && <p className={HELP}>{t(canWrite ? "rs.intro" : "rs.noResearch")}</p>}
      {working && <p role="status" className="text-[13px] text-slate-700">{t(waiting ? "rs.waiting" : "rs.working")}</p>}
      {working && !waiting && <AutoRefresh />}
      {row?.status === "nothing_found" && <p className="text-[13px] text-slate-700"><span className="font-medium">{t("rs.nothing")}</span> {reason}</p>}
      {row?.status === "failed" && <Alert>{t("rs.failed")} {reason}</Alert>}
      {row?.status === "done" && (
        <>
          {row.summary && (
            <div className="flex flex-col gap-0.5">
              <p className="text-[13px] text-slate-900">{row.summary}</p>
              <Source url={row.summary_url} label={t("rs.source")} />
            </div>
          )}
          {facts.length > 0 && (
            <ul className="flex flex-col gap-2 border-t border-slate-100 pt-3">
              {facts.map((f) => (
                <li key={`${f.url} ${f.fact}`} className="flex flex-col gap-0.5">
                  <span className="text-[13px] text-slate-900">{f.fact}</span>
                  <span className={HELP}>{t("rs.quote")} <q>{f.quote}</q></span>
                  <Source url={f.url} label={t("rs.source")} />
                </li>
              ))}
            </ul>
          )}
          {!suggestion && !inUse && <p className={HELP}>{t("rs.noLine")}</p>}
        </>
      )}
      {canWrite && (inUse || row?.status === "done") && (
        <div className="flex flex-col gap-3 border-t border-slate-100 pt-3">
          {box(
            inUse || suggestion,
            <p className={HELP}>{!inUse && `${t("rs.lineHelp")} `}{t("rs.lineUseHelp")}</p>,
            <Button type="submit" className="self-start">{t(inUse ? "rs.saveLine" : "rs.approve")}</Button>,
          )}
          {inUse && suggestion && suggestion !== inUse && (
            <form action={saveOpeningLine.bind(null, id, inUse)} className="flex flex-col gap-2">
              <input type="hidden" name="line" value={suggestion} />
              <p className={HELP}>{t("rs.newSuggestion")}</p>
              <p className="text-[13px] text-slate-900">{suggestion}</p>
              <Button type="submit" variant="secondary" className="self-start">{t("rs.replace")}</Button>
            </form>
          )}
        </div>
      )}
    </Card>
  );
}
