import { tLabel } from "@/lib/i18n";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { Card } from "@/components/ui/card";
import { HEARTBEAT_JOBS, jobState, type JobState } from "@/lib/health/jobs";
import { setupChecks, type SetupCheck } from "@/lib/health/setup";
import { getT } from "@/lib/i18n/server";
import type { Translate } from "@/lib/i18n";

const STATE_TEXT: Record<JobState, { key: "hl.ok" | "hl.late" | "hl.failing" | "hl.never"; tone: string }> = {
  ok: { key: "hl.ok", tone: "text-emerald-700" },
  late: { key: "hl.late", tone: "text-amber-700" },
  failing: { key: "hl.failing", tone: "text-red-700" },
  never: { key: "hl.never", tone: "text-slate-500" },
};

function ago(iso: string, t: Translate) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 90) return t("hl.agoS", { n: s });
  if (s < 5400) return t("hl.agoM", { n: Math.round(s / 60) });
  if (s < 129600) return t("hl.agoH", { n: Math.round(s / 3600) });
  return t("hl.agoD", { n: Math.round(s / 86400) });
}

export default async function SetupHealthPage() {
  const { canManage } = await getOrgContext();
  const t = await getT();
  if (!canManage) redirect("/app");
  const { data: beats, error } = await createAdminClient().from("cron_heartbeats").select("job, last_run_at, last_ok, last_ms, runs");
  const byJob = new Map((beats ?? []).map((b) => [b.job, b]));
  const checks = setupChecks();
  const missing = checks.filter((c) => c.required && !c.ok);
  // Translated per check key; a check without keys (such as key rotation) keeps its English text.
  const label = (c: SetupCheck) => { const v = tLabel(t, "sh.label", c.key); return v === c.key ? c.label : v; };
  const hint = (c: SetupCheck) => { const v = tLabel(t, "sh.hint", c.key); return v === c.key ? c.hint : v; };
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <p className="text-sm text-slate-600">{t("hl.intro")}</p>
      {missing.length > 0 && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{t(missing.length === 1 ? "hl.missing1" : "hl.missingN", { n: missing.length, list: missing.map(label).join(", ") })}</p>}
      <Card className="p-0">
        <ul>
          {checks.map((c) => (
            <li key={c.key} className="flex items-start justify-between gap-4 border-b border-slate-100 p-3 text-sm last:border-0">
              <span>
                <span className="font-medium">{label(c)}</span>
                <span className="block text-xs text-slate-500">{hint(c)}</span>
              </span>
              <span className={`shrink-0 text-xs font-medium ${c.ok ? "text-emerald-700" : c.required ? "text-red-700" : c.warnIfInactive ? "text-amber-700" : "text-slate-500"}`}>
                {c.ok ? t("hl.configured") : c.required ? t("hl.missing") : c.warnIfInactive ? t("hl.inactive") : t("hl.notSet")}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="p-0">
        <div className="border-b border-slate-100 p-3 text-sm font-medium">{t("hl.scheduler")}</div>
        {error ? (
          <p className="p-3 text-sm text-slate-600">{t("hl.noTable")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2">{t("hl.job")}</th>
                  <th className="px-3 py-2">{t("ub.status")}</th>
                  <th className="px-3 py-2">{t("hl.lastRun")}</th>
                  <th className="px-3 py-2">{t("hl.duration")}</th>
                </tr>
              </thead>
              <tbody>
                {HEARTBEAT_JOBS.map((j) => {
                  const row = byJob.get(j.job);
                  const state = STATE_TEXT[jobState(row, j.everySeconds)];
                  return (
                    <tr key={j.job} className="border-t border-slate-100">
                      <td className="px-3 py-2">{j.label}</td>
                      <td className={`px-3 py-2 ${state.tone}`}>{t(state.key)}</td>
                      <td className="px-3 py-2 text-slate-600">{row ? ago(row.last_run_at, t) : "-"}</td>
                      <td className="px-3 py-2 text-slate-600">{row?.last_ms != null ? `${(row.last_ms / 1000).toFixed(1)} s` : "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t border-slate-100 p-3 text-xs text-slate-500">
          {t("hl.never.hint")}
        </p>
      </Card>
    </div>
  );
}
