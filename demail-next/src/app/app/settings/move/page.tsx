import Link from "next/link";
import { redirect } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { Alert, Card, SectionLabel } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { tLabel, type MessageKey, type Translate } from "@/lib/i18n";
import { getT } from "@/lib/i18n/server";
import { isTool, TOOL_NAMES, TOOLS, type MigrationOptions, type MigrationPreview, type Note, type Progress } from "@/lib/migrate/types";
import { getOrgContext } from "@/lib/org";
import { cancelMigration, connectTool, linkSenders, startMigration } from "./actions";
import { AutoRefresh } from "./refresh";

// Connecting and starting continue in the background of their own request.
export const maxDuration = 60;

const COUNTS = ["campaigns", "campaigns_kept", "contacts", "contacts_kept", "enrolled", "held", "partway", "suppressed", "blocked_emails", "blocked_domains", "campaigns_skipped", "lead_lists_skipped"] as const;

export default async function MovePage({ searchParams }: { searchParams: Promise<{ error?: string; msg?: string }> }) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) redirect("/app/settings");
  const t = await getT();
  const { error, msg } = await searchParams;
  const { data: job } = await supabase.from("tool_migrations").select("id, provider, status, options, preview, progress, counts, error")
    .eq("organization_id", org.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const tool = job && isTool(job.provider) ? TOOL_NAMES[job.provider] : "";
  const open = job && ["scanning", "ready", "running"].includes(job.status);
  const preview = (job?.preview ?? {}) as unknown as MigrationPreview;
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <p className="text-sm text-slate-600">{t("mg.intro")}</p>
      {error && <Alert>{error}</Alert>}
      {msg && <Alert tone="info">{msg}</Alert>}
      {job?.status === "scanning" && (
        <Working t={t} id={job.id} title={t("mg.scanning", { tool })} text={t("mg.scanningText")} />
      )}
      {job?.status === "ready" && <Preview t={t} id={job.id} tool={tool} preview={preview} />}
      {job?.status === "running" && (
        <Working t={t} id={job.id} title={t("mg.running", { tool })} text={t("mg.runningText")}>
          <p className="text-[13px] text-slate-700">{progressText(t, job.progress as Progress, job.options as unknown as MigrationOptions)}</p>
          <Counts t={t} counts={job.counts as Record<string, number>} />
        </Working>
      )}
      {job && !open && (
        <Result t={t} tool={tool} job={{ id: job.id, status: job.status, error: job.error, counts: job.counts as Record<string, number> }} preview={preview} />
      )}
      {!open && <ConnectForm t={t} again={!!job} />}
    </div>
  );
}

function ConnectForm({ t, again }: { t: Translate; again: boolean }) {
  return (
    <Card>
      <form action={connectTool} className="flex flex-col gap-4">
        <SectionLabel>{t(again ? "mg.again" : "mg.pick")}</SectionLabel>
        <div className="flex flex-wrap gap-3">
          {TOOLS.map((tool, i) => (
            <label key={tool} className="flex min-w-40 flex-1 cursor-pointer items-start gap-2 rounded-md border border-slate-200 p-3 text-[13px] has-checked:border-sky-400 has-checked:bg-sky-50">
              <input type="radio" name="tool" value={tool} defaultChecked={i === 0} className="mt-0.5 accent-sky-600" />
              <span className="flex flex-col gap-1">
                <span className="font-medium text-slate-900">{TOOL_NAMES[tool]}</span>
                <span className="text-[12px] text-slate-500">{t(tool === "instantly" ? "mg.keyInstantly" : "mg.keySmartlead")}</span>
              </span>
            </label>
          ))}
        </div>
        <Field label={t("mg.key")}>
          <Input name="key" type="password" autoComplete="off" required minLength={10} maxLength={500} />
        </Field>
        <p className="text-[12px] text-slate-500">{t("mg.keySafe")}</p>
        <div>
          <Button type="submit">{t("mg.look")}</Button>
        </div>
      </form>
    </Card>
  );
}

function Cancel({ t, id }: { t: Translate; id: string }) {
  return (
    <form action={cancelMigration}>
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="secondary">{t("mg.cancel")}</Button>
    </form>
  );
}

function Working({ t, id, title, text, children }: { t: Translate; id: string; title: string; text: string; children?: React.ReactNode }) {
  return (
    <Card className="flex flex-col gap-4">
      <AutoRefresh />
      <div role="status" className="flex items-center gap-2 text-sm font-medium text-slate-900">
        <Loader2 aria-hidden="true" className="size-4 animate-spin text-sky-600" />
        {title}
      </div>
      <p className="text-[13px] text-slate-600">{text}</p>
      {children}
      <Cancel t={t} id={id} />
    </Card>
  );
}

function progressText(t: Translate, progress: Progress, options: MigrationOptions): string {
  const n = options.campaign_ids.length;
  const at = Math.min((progress.i ?? 0) + 1, Math.max(n, 1));
  if (progress.phase === "campaigns") return t("mg.atCampaigns", { i: at, n });
  if (progress.phase === "leads") return t("mg.atLeads", { i: at, n });
  return t("mg.atBlocklist");
}

function Counts({ t, counts }: { t: Translate; counts: Record<string, number> }) {
  const shown = COUNTS.filter((k) => counts[k] > 0);
  if (!shown.length) return null;
  return (
    <dl className="grid gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-2">
      {shown.map((k) => (
        <div key={k} className="flex justify-between gap-3 border-b border-slate-100 pb-1.5">
          <dt className="text-slate-600">{t(`mg.count.${k}` as MessageKey)}</dt>
          <dd className="font-medium text-slate-900 tabular-nums">{counts[k]}</dd>
        </div>
      ))}
    </dl>
  );
}

function Check({ name, value, title, text }: { name: string; value?: string; title: React.ReactNode; text?: React.ReactNode }) {
  return (
    <label className="flex items-start gap-2 text-[13px]">
      <input type="checkbox" name={name} value={value} defaultChecked className="wb-check mt-0.5" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="text-slate-900">{title}</span>
        {text && <span className="block text-[12px] text-slate-500">{text}</span>}
      </span>
    </label>
  );
}

function Preview({ t, id, tool, preview }: { t: Translate; id: string; tool: string; preview: MigrationPreview }) {
  const campaigns = preview.campaigns ?? [];
  const leads = campaigns.reduce((sum, c) => sum + (c.leads ?? 0), 0);
  return (
    <Card className="flex flex-col gap-4">
      <SectionLabel>{t("mg.found", { tool })}</SectionLabel>
      <Alert tone="info">{t("mg.pauseFirst", { tool })}</Alert>
      <form action={startMigration} className="flex flex-col gap-4">
        <input type="hidden" name="id" value={id} />
        <Check name="blocklist" title={t("mg.optBlocklist", { n: `${preview.blocklist ?? 0}${preview.blocklist_more ? "+" : ""}` })} text={t("mg.optBlocklistText")} />
        <Check name="campaigns" title={t("mg.optCampaigns", { n: campaigns.length })} text={t("mg.optCampaignsText")} />
        <Check name="leads" title={t("mg.optLeads", { n: leads })} text={t("mg.optLeadsText")} />
        {campaigns.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-[12px] font-medium text-slate-600">{t("mg.which")}</legend>
            <div className="flex max-h-80 flex-col gap-2.5 overflow-y-auto rounded-md border border-slate-200 p-3">
              {campaigns.map((c) => (
                <Check key={c.id} name="campaign" value={c.id} title={c.name || t("mg.unnamed")} text={`${tLabel(t, "mg.status", c.status)}${c.leads === null ? "" : `, ${t("mg.leadCount", { n: c.leads })}`}`} />
              ))}
            </div>
            {preview.truncated && <p className="text-[12px] text-slate-500">{t("mg.truncated")}</p>}
          </fieldset>
        )}
        <p className="text-[12px] text-slate-500">{t("mg.mailboxesNote", { n: preview.mailboxes?.length ?? 0 })}</p>
        <div>
          <Button type="submit">{t("mg.start")}</Button>
        </div>
      </form>
      <Cancel t={t} id={id} />
    </Card>
  );
}

type ResultJob = { id: string; status: string; error: string | null; counts: Record<string, number> };
async function Result({ t, tool, job, preview }: { t: Translate; tool: string; job: ResultJob; preview: MigrationPreview }) {
  const { supabase, org } = await getOrgContext();
  const { data: rows } = await supabase.from("tool_migration_campaigns").select("id, campaign_id, name, senders, notes")
    .eq("organization_id", org.id).eq("migration_id", job.id).order("name").limit(500);
  const connected = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase.from("mailboxes").select("email").eq("organization_id", org.id).order("id").range(from, from + 999);
    for (const m of data ?? []) connected.add(m.email.toLowerCase());
    if ((data ?? []).length < 1000) break;
  }
  const missing = (preview.mailboxes ?? []).filter((m) => !connected.has(m.email));
  const campaigns = (rows ?? []).filter((r) => r.campaign_id);
  const brought = Object.values(job.counts).some((n) => n > 0);
  return (
    <Card className="flex flex-col gap-4">
      <SectionLabel>{t(job.status === "done" ? "mg.doneTitle" : job.status === "failed" ? "mg.failedTitle" : "mg.canceledTitle", { tool })}</SectionLabel>
      {job.error && <Alert tone={job.error === "expired" ? "info" : "error"}>{tLabel(t, "mg.err", job.error)}</Alert>}
      {job.status !== "done" && brought && <p className="text-[13px] text-slate-600">{t("mg.keptText")}</p>}
      <Counts t={t} counts={job.counts} />
      <p className="text-[12px] text-slate-500">{t("mg.keyGone")}</p>
      {brought && (
        <ol className="flex flex-col gap-4 border-t border-slate-200 pt-4">
          <Todo title={t("mg.todoPause", { tool })}>{t("mg.todoPauseText", { tool })}</Todo>
          {missing.length > 0 && (
            <Todo title={t("mg.todoMailboxes", { n: missing.length })}>
              {t("mg.todoMailboxesText")}
              <ul className="mt-2 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5">
                {missing.map((m) => <li key={m.email}>{m.email} ({tLabel(t, "mg.kind", m.kind)})</li>)}
              </ul>
              <span className="mt-2 flex flex-wrap gap-2">
                <Link href="/app/mailboxes" className={buttonClass("secondary")}>{t("mg.openMailboxes")}</Link>
              </span>
            </Todo>
          )}
          {campaigns.some((c) => c.senders.length > 0) && (
            <Todo title={t("mg.todoLink")}>
              {t("mg.todoLinkText")}
              <form action={linkSenders} className="mt-2">
                <Button type="submit" variant="secondary">{t("mg.link")}</Button>
              </form>
            </Todo>
          )}
          {campaigns.length > 0 && (
            <Todo title={t("mg.todoReview")}>
              {t("mg.todoReviewText")}
              <ul className="mt-2 flex flex-col gap-2">
                {campaigns.map((c) => {
                  const notes = (c.notes ?? []) as Note[];
                  return (
                    <li key={c.id} className="rounded-md border border-slate-200 p-3">
                      <Link href={`/app/campaigns/${c.campaign_id}`} className="font-medium text-sky-700 [overflow-wrap:anywhere] hover:underline">{c.name}</Link>
                      {notes.length === 0 ? (
                        <span className="block text-[12px] text-slate-500">{t("mg.noNotes")}</span>
                      ) : (
                        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12px] text-slate-600">
                          {notes.map((n, i) => <li key={i}>{t(`mg.note.${n.code}` as MessageKey, { n: n.n ?? 0 })}</li>)}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Todo>
          )}
        </ol>
      )}
    </Card>
  );
}

function Todo({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <li className="text-[13px]">
      <p className="font-medium text-slate-900">{title}</p>
      <div className="mt-1 text-slate-600">{children}</div>
    </li>
  );
}
