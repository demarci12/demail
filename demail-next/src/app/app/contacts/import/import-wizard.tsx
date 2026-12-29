"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Alert, Card, PageFrame } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { contactOrigin, type ContactOrigin } from "@/lib/contact-origin";
import { Field, Input, Select } from "@/components/ui/input";
import { COLUMN_TARGETS, DUPLICATE_POLICIES, type DuplicatePolicy, subscriptionColumn, mappingIssue, applyMapping, decodeCsvBytes, guessMapping, leaveOutUnsubscribed, mergeDuplicateContacts, parseCsvText, readTimezones, type ColumnTarget } from "@/lib/csv";
import { useLocale, useT } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n";
import { MAX_SHEET_ROWS, looksOldOffice, looksZipped, readSheet, SheetFailure, contactSheet, type SheetError } from "@/lib/xlsx";
import { verifyPendingContacts, type ImportResult } from "../actions";

import { partitionImport, rejectionReport } from "@/lib/import-rows";
import { importCheckpoint } from "./checkpoint";
import { planImport, continueImport, fingerprint, type ImportProgress } from "@/lib/contact-import-plan";

const LABELS: Record<ColumnTarget, MessageKey> = {
  email: "contacts.col.email",
  first_name: "cf.first",
  last_name: "cf.last",
  full_name: "ci.fullName",
  full_name_last: "ci.fullNameLast",
  company: "contacts.col.company",
  phone: "cf.phone",
  timezone: "cf.timezone",
  subscribed: "ci.subscribed",
  unsubscribed: "ci.unsubscribed",
  custom: "ci.custom",
  ignore: "ci.ignore",
};

const SHEET_ERRORS: Record<SheetError, MessageKey> = {
  old_excel: "ci.oldExcel",
  locked: "ci.locked",
  damaged: "ci.damaged",
  too_large: "ci.tooLarge",
};

export default function ImportWizard({ workspace, actor }: { workspace: string; actor: string }) {
  const t = useT();
  const locale = useLocale();
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Record<string, ColumnTarget>>({});
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<(ReturnType<typeof partitionImport> & { skipped: number }) | null>(null);
  const [unreadable, setUnreadable] = useState(0);
  const [left, setLeft] = useState<string[]>([]);
  const [policy, setPolicy] = useState<DuplicatePolicy>("merge");
  const [block, setBlock] = useState(true);
  const [blocked, setBlocked] = useState(0);
  const [origin, setOrigin] = useState<ContactOrigin | null>(null);
  const [labelName, setLabelName] = useState("");
  const [labelId, setLabelId] = useState<string | null>(null);
  const [verify, setVerify] = useState<{ checked: number; invalid: number; remaining: number } | null>(null);
  const fileVersion = useRef(0);

  const fileHash = useRef("");
  const paused = useRef(false);
  const [pausing, setPausing] = useState(false);
  const [previous, setPrevious] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  useEffect(() => () => { paused.current = true; }, []);

  async function onFile(file: File | undefined) {
    const version = ++fileVersion.current;
    setResult(null);
    setProgress(null);
    setPrevious(false);
    setError("");
    setPreview(null);
    setLeft([]);
    setBlock(true);
    setPolicy("merge");
    setBlocked(0);
    setVerify(null);
    setLabelId(null);
    setOrigin(null);
    setLabelName(file ? file.name.replace(/\.[^.]+$/, "").slice(0, 60) : "");
    setHeaders([]);
    setRows([]);
    setMapping({});
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const digest = await fingerprint(bytes);
      if (version !== fileVersion.current) return;
      fileHash.current = digest;
      const csv = looksZipped(bytes) || looksOldOffice(bytes) ? null : parseCsvText(decodeCsvBytes(bytes));
      const parsed = csv ?? contactSheet(readSheet(bytes));
      if (!parsed) return setError(t("ci.invalidColumns"));
      if (version !== fileVersion.current) return;
      if (parsed.rows.length >= MAX_SHEET_ROWS) throw new SheetFailure("too_large");
      if (csv) {
        if (csv.duplicateHeaders) return setError(t("ci.invalidColumns"));
        if (csv.errors.some(e => e.type === "Quotes" || e.type === "FieldMismatch")) return setError(t("ci.badCsv"));
      }
      setHeaders(parsed.headers);
      setRows(parsed.rows);
      setMapping(guessMapping(parsed.headers, parsed.rows));
    } catch (e) {
      if (version === fileVersion.current) setError(t(e instanceof SheetFailure ? SHEET_ERRORS[e.code] : "ci.readerr"));
    }
  }

  const issue = mappingIssue(headers, headers.map(h => mapping[h]));

  function review() {
    if (issue) return;
    const mailable = leaveOutUnsubscribed(rows, mapping);
    setLeft(mailable.left);
    const zones = readTimezones(applyMapping(mailable.rows, mapping));
    setUnreadable(zones.unreadable);
    const merged = mergeDuplicateContacts(zones.rows, policy);
    setPreview({ ...partitionImport(merged.rows), skipped: merged.skipped });
  }

  async function run(restart: string | null = null) {
    if (!preview) return;
    const record = contactOrigin.optional().safeParse(valid.length ? origin ?? undefined : undefined);
    if (!record.success) {
      setError(t("origin.invalid"));
      return;
    }
    setBusy(true);
    if (restart) setProgress(null);
    setError("");
    paused.current = false;
    setPausing(false);
    setResult(null);
    setPrevious(false);
    setVerify(null);
    let failure: MessageKey = "ci.interrupted";
    try {
      const { batches, hashes, blocks } = await planImport(block ? left : [], valid);
      const scope = { workspace, actor, origin: record.data ?? null };
      const source = await fingerprint(JSON.stringify([fileHash.current, headers.map(h => mapping[h]), block && left.length > 0, ...(policy === "merge" ? [] : [policy])]));
      if (paused.current) return;
      const opened = await importCheckpoint({ ...scope, type: "open", hashes, blocks, source,
        label: valid.length ? labelName.trim() || null : null, restart });
      if (opened.error) return setError(t(opened.error));
      const start = opened.progress;
      if (start.stale) {
        setProgress(start);
        return;
      }
      setLabelId(start.label_id);
      const done = await continueImport(start, batches, () => paused.current, async (index, body) => {
        const part = await importCheckpoint({ ...scope, type: "apply", job: start.id, index, body });
        if (part.error) {
          failure = part.error;
          throw new Error(part.error);
        }
        return part.progress;
      }, (saved) => {
        setProgress(saved);
        setBlocked(saved.blocked);
      });
      if (done.next_batch < batches.length) return;
      setResult({ created: done.created, updated: done.updated, skipped: preview.skipped + done.skipped, invalid: rejected.length });
      if (start.next_batch === batches.length) return setPrevious(true);
      failure = "ci.verifyPending";
      const seen = { checked: 0, invalid: 0, remaining: 1 };
      while (!paused.current && seen.remaining > 0) {
        const part = await verifyPendingContacts(workspace);
        if (part.error || (part.checked === 0 && part.remaining > 0)) {
          setVerify({ checked: seen.checked + part.checked, invalid: seen.invalid + part.invalid, remaining: part.remaining });
          setError(t("ci.verifyPending"));
          break;
        }
        if (part.checked === 0) break;
        seen.checked += part.checked;
        seen.invalid += part.invalid;
        seen.remaining = part.remaining;
        setVerify({ ...seen });
      }
    } catch (e) {
      setError(t(e instanceof RangeError ? "ci.badBatch" : failure));
    } finally {
      setBusy(false);
    }
  }

  const valid = preview?.valid ?? [];
  const rejected = preview?.rejected ?? [];
  function downloadRejected() {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([rejectionReport(rejected, locale)], { type: "text/csv;charset=utf-8" }));
    link.download = "demail-rejected.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  const processed = progress ? progress.created + progress.updated + progress.skipped + progress.blocked : 0;
  const stage = result ? 3 : preview ? 2 : headers.length ? 1 : 0;
  const stageHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (stage > 0) stageHeading.current?.focus();
  }, [stage]);

  return (
    <PageFrame label={t("ci.title")} back={{ href: "/app/contacts", text: t("nav.contacts") }} className="max-w-2xl">
      <ol aria-label={t("ci.steps")} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(["ci.upload", "ci.mapping", "ci.review", "ci.summary"] as const).map((label, index) => (
          <li key={label} aria-current={index === stage ? "step" : undefined} className={`rounded-lg border px-3 py-2 text-sm ${index === stage ? "border-sky-300 bg-sky-50 font-semibold text-sky-950" : "border-slate-200 text-slate-600"}`}>
            {t(label)}
          </li>
        ))}
      </ol>
      <Card className="flex flex-col gap-3">
        <Field label={t("ci.upload")}>
          <input type="file" accept=".csv,.xlsx,.xls,text/csv" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} className="text-sm" />
        </Field>
        <p className="text-xs text-slate-500">{t("ci.hint")}</p>
      </Card>
      {headers.length > 0 && !preview && (
        <Card className="flex flex-col gap-3">
          <h2 ref={stageHeading} tabIndex={-1} className="font-medium outline-none">{t("ci.map", { rows: rows.length })}</h2>
          {headers.some(subscriptionColumn) && <Alert tone="info">{t("ci.fixedSubscription")}</Alert>}
          {headers.map((h) => (
            <div key={h} className="grid gap-1 text-sm sm:grid-cols-2 sm:items-center sm:gap-3">
              <span className="min-w-0 break-words">{h}</span>
              <Select aria-label={h} disabled={!!subscriptionColumn(h)} value={mapping[h]} onChange={(e) => setMapping({ ...mapping, [h]: e.target.value as ColumnTarget })}>
                {COLUMN_TARGETS.map((o) => (
                  <option key={o} value={o}>
                    {t(LABELS[o])}
                  </option>
                ))}
              </Select>
            </div>
          ))}
          {issue && <Alert>{t(issue === "email" ? "ci.needEmail" : issue === "duplicate" ? "ci.duplicateTarget" : "ci.invalidColumns")}</Alert>}
          <Field label={t("ci.duplicatePolicy")}>
            <Select value={policy} onChange={(e) => setPolicy(e.target.value as DuplicatePolicy)}>
              {DUPLICATE_POLICIES.map(option => <option key={option} value={option}>{t(`ci.policy.${option}`)}</option>)}
            </Select>
          </Field>
          <p className="text-xs text-slate-600">{t("ci.policyHint")}</p>
          <Button onClick={review} disabled={!!issue || rows.length === 0}>
            {t("ci.review")}
          </Button>
        </Card>
      )}
      {preview && !result && (
        <Card className="flex flex-col gap-4">
          <h2 ref={stageHeading} tabIndex={-1} className="font-semibold outline-none">{t("ci.review")}</h2>
          <p className="text-sm text-slate-600">{t("ci.previewCounts", { valid: valid.length, duplicates: preview.skipped, invalid: rejected.length })}</p>
          {left.length > 0 && (
            <div className="flex flex-col gap-2">
              <Alert tone="info">{t("ci.leftOut", { n: left.length })}</Alert>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" className="wb-check mt-0.5" checked={block} disabled={busy || !!progress} onChange={(e) => setBlock(e.target.checked)} />
                {t("ci.block")}
              </label>
            </div>
          )}
          {unreadable > 0 && <Alert tone="info">{t("ci.badZones", { n: unreadable })}</Alert>}
          {rejected.length > 0 && (
            <div className="text-sm">
              <p className="text-slate-700">{t("ci.rejected")}</p>
              <ul className="mt-1 list-disc pl-5 text-slate-600">
                {rejected.slice(0, 5).map(({ row, reason }, i) => (
                  <li key={i} className="break-all">{row.email?.trim() ? row.email : t("ci.noEmail")} — {t(reason === "invalid_email" ? "ci.invalidEmail" : "ci.longField")}</li>
                ))}
              </ul>
              {rejected.length > 5 && <p className="text-xs text-slate-500">{t("ci.moreRejected", { n: rejected.length - 5 })}</p>}
            </div>
          )}
          {valid.length > 0 && (
            <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 px-3 text-sm">
              {valid.slice(0, 5).map((row) => (
                <li key={row.email} className="flex flex-col gap-1 py-2 sm:flex-row sm:justify-between sm:gap-3">
                  <span className="min-w-0">
                    <span className="block break-all">{row.email}</span>
                    {(row.first_name || row.last_name) && (
                      <span className="block break-words text-xs text-slate-500">
                        {[row.first_name && `${t("cf.first")}: ${row.first_name}`, row.last_name && `${t("cf.last")}: ${row.last_name}`].filter(Boolean).join(", ")}
                      </span>
                    )}
                  </span>
                  {row.company && <span className="min-w-0 break-words text-slate-600">{row.company}</span>}
                </li>
              ))}
            </ul>
          )}
          {valid.length > 0 && (
            <fieldset disabled={busy || !!progress} className="space-y-3 rounded-lg border border-slate-200 p-4">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" className="wb-check" checked={!!origin}
                  onChange={(e) => setOrigin(e.target.checked ? { source: "", permission: "review" } : null)} />
                {t("origin.record")}
              </label>
              <p className="text-xs text-slate-600">{t("origin.scope")}</p>
              {origin && <>
                <Field label={t("origin.source")}>
                  <Input maxLength={160} value={origin.source} onChange={(e) => setOrigin({ ...origin, source: e.target.value })} />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={t("origin.day")}>
                    <Input type="date" value={origin.collected_on ?? ""} onChange={(e) => setOrigin({ ...origin, collected_on: e.target.value || undefined })} />
                  </Field>
                  <Field label={t("origin.country")}>
                    <Input maxLength={2} placeholder="HU" value={origin.country ?? ""} onChange={(e) => setOrigin({ ...origin, country: e.target.value || undefined })} />
                  </Field>
                </div>
                <Field label={t("origin.permission")}>
                  <Select value={origin.permission} onChange={(e) => setOrigin({ ...origin, permission: e.target.value as ContactOrigin["permission"], reference: undefined })}>
                    <option value="review">{t("origin.review")}</option>
                    <option value="consent">{t("origin.consent")}</option>
                    <option value="other">{t("origin.other")}</option>
                  </Select>
                </Field>
                {origin.permission !== "review" && <Field label={t("origin.reference")}>
                  <Input value={origin.reference ?? ""} maxLength={160} onChange={(e) => setOrigin({ ...origin, reference: e.target.value })} />
                </Field>}
              </>}
            </fieldset>
          )}
          <Field label={t("ci.label")}>
            <input value={labelName} maxLength={60} disabled={busy || !!progress} onChange={(e) => setLabelName(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-300 px-3 text-sm" />
          </Field>
          <p className="-mt-2 text-xs text-slate-500">{t("ci.labelHint")}</p>
          <div className="flex flex-wrap gap-2">
            <p className="w-full text-sm text-slate-600">{t("ci.recovery")}</p>
            {progress && <p role="status" className="w-full text-sm">{t("ci.progress", {
              n: processed, remaining: valid.length + (block ? left.length : 0) - processed, tagged: progress.tagged,
            })}</p>}
            <Button variant="secondary" onClick={() => { setPreview(null); setProgress(null); setError(""); }} disabled={busy}>{t("ci.mapping")}</Button>
            {progress?.stale ? <>
              <Alert>{t("ci.stale")}</Alert>
              <Button disabled={busy} onClick={() => void run(progress.id)}>{t("ci.again")}</Button>
            </> : <Button onClick={() => void run()} disabled={busy || (!valid.length && !(left.length && block))}>
              {busy ? t("ci.importing") : t(progress ? "ci.resume" : "ci.import")}
            </Button>}
            {busy && <Button variant="secondary" disabled={pausing} onClick={() => { paused.current = true; setPausing(true); }}>
              {t(pausing ? "ci.pausing" : "ci.pause")}
            </Button>}
          </div>
        </Card>
      )}
      {rejected.length > 0 && <Button variant="secondary" onClick={downloadRejected}>{t("ci.downloadRejected", { n: rejected.length })}</Button>}
      {progress && <p className="break-all text-sm text-slate-600">{t("ci.jobId")} <code className="select-all">{progress.id}</code></p>}
      {error && <Alert>{error}</Alert>}
      {result && (
        <Card className="flex flex-col gap-3">
          <h2 ref={stageHeading} tabIndex={-1} className="font-semibold outline-none">{t("ci.summary")}</h2>
          <p className="text-sm text-slate-700">{t("ci.result", { created: result.created, updated: result.updated, skipped: result.skipped, invalid: result.invalid })}</p>
          {previous && progress && <>
            <Alert tone="info">{t("ci.previous")}</Alert>
            <Button variant="secondary" disabled={busy} onClick={() => void run(progress.id)}>{t("ci.again")}</Button>
          </>}
          {origin?.permission === "review" && result.created > 0 && <Alert tone="info">{t("origin.held")}</Alert>}
          {blocked > 0 && <p className="text-sm text-slate-700">{t("ci.blocked", { n: blocked })}</p>}
          <div className="flex flex-wrap items-center gap-3">
            {origin?.permission !== "review" && result.created + result.updated > 0 && <Link href={labelId ? `/app/campaigns/guided?audience=label:${labelId}` : "/app/campaigns/guided"} className={buttonClass()}>{t("ci.next")}</Link>}
            <Link href={labelId ? `/app/contacts?label=${labelId}` : "/app/contacts"} className="text-sm font-medium text-sky-700 underline">{t("nav.contacts")}</Link>
          </div>
        </Card>
      )}
      {verify && (
        <Alert tone="info">
          {t("ci.verified", { checked: verify.checked, invalid: verify.invalid })}
          {verify.remaining > 0 ? ` ${t("ci.remaining", { remaining: verify.remaining })}` : ""}
        </Alert>
      )}
    </PageFrame>
  );
}
