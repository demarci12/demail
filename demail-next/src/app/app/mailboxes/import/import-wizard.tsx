"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { Alert, Card } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { decodeCsvBytes, excelDelimiter, forExcel, importEmail } from "@/lib/csv";
import { looksOldOffice, looksZipped, readSheet, SheetFailure, type SheetError } from "@/lib/xlsx";
import { useLocale, useT } from "@/lib/i18n/client";
import {
  buildRows, IMPORT_BATCH, MAILBOX_FIELDS, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, readMailboxSheet, readMailboxTable, sampleCsv,
  type ImportTable, type MailboxRow, type MailboxTarget, type PreviewRow,
} from "@/lib/mailbox-import/rows";
import { checkAddresses, importBatch, type RowOutcome } from "./actions";

type Status = RowOutcome | "waiting" | "testing" | "interrupted";
// row holds the password and is dropped as soon as it cannot be needed again.
type Item = { line: number; email: string; status: Status; row: MailboxRow | null };
const RETRYABLE: readonly Status[] = ["waiting", "auth", "unreachable", "save", "interrupted"];
const SECRET: readonly MailboxTarget[] = ["password", "app_password", "smtp_password", "imap_password"];
const SHEET_ERRORS = { old_excel: "ci.oldExcel", locked: "ci.locked", damaged: "ci.damaged", too_large: "mi.tooBig" } as const satisfies Record<SheetError, string>;
const STEPS = ["source", "map", "review", "run"] as const;

export function ImportWizard({ orgId, providers }: { orgId: string; providers: { google: boolean; microsoft: boolean } }) {
  const t = useT();
  const locale = useLocale();
  const [pasted, setPasted] = useState("");
  const [table, setTable] = useState<ImportTable | null>(null);
  const [preview, setPreview] = useState<PreviewRow[] | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [signin, setSignin] = useState({ google: false, microsoft: false });
  const [passwords, setPasswords] = useState<Record<number, string>>({});
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState("");
  const stop = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const stage = items ? 3 : preview ? 2 : table ? 1 : 0;

  useEffect(() => {
    if (stage > 0) heading.current?.focus();
  }, [stage]);
  useEffect(() => () => void (stop.current = true), []);
  useEffect(() => {
    if (!items || !busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [items, busy]);

  function read(parse: () => ImportTable) {
    setError("");
    try {
      const next = parse();
      if (next.rows.length === 0) return setError(t("mi.empty"));
      if (next.rows.length > MAX_IMPORT_ROWS) return setError(t("mi.tooMany", { rows: next.rows.length, max: MAX_IMPORT_ROWS }));
      setTable(next);
      setPasted("");
    } catch (e) {
      setError(t(e instanceof SheetFailure ? SHEET_ERRORS[e.code] : "mi.readErr"));
    }
  }

  async function readFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) return setError(t("mi.tooBig"));
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      read(() => (looksZipped(bytes) || looksOldOffice(bytes) ? readMailboxSheet(readSheet(bytes)) : readMailboxTable(decodeCsvBytes(bytes))));
    } catch {
      setError(t("mi.readErr"));
    }
  }

  function downloadSample() {
    const url = URL.createObjectURL(new Blob([forExcel(sampleCsv(excelDelimiter(locale)))], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "mailboxes-sample.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  // One field comes from one column, so choosing it here frees the column that had it.
  function assign(header: string, target: MailboxTarget) {
    if (!table) return;
    const mapping = Object.fromEntries(Object.entries(table.mapping).map(([h, current]) => [h, h === header ? target : target !== "ignore" && current === target ? "ignore" : current]));
    setTable({ ...table, mapping });
  }

  async function check() {
    if (!table) return;
    const column = Object.keys(table.mapping).find((h) => table.mapping[h] === "email");
    if (column === undefined) return;
    setBusy(true);
    setError("");
    try {
      const emails = [...new Set(table.rows.map((row) => importEmail(row[column])).filter(Boolean))];
      const result = await checkAddresses(orgId, emails);
      if ("error" in result) setError(t(`mi.e.${result.error}`));
      else setPreview(buildRows(table.rows, table.mapping, result.facts));
    } catch {
      setError(t("mi.e.failed"));
    } finally {
      setBusy(false);
    }
  }

  async function run(queue: Item[]) {
    stop.current = false;
    setBusy(true);
    setStopping(false);
    setError("");
    setProgress({ done: 0, total: queue.length });
    const mark = (batch: Item[], status: (index: number) => Status) =>
      setItems((current) =>
        (current ?? []).map((item) => {
          const index = batch.findIndex((b) => b.line === item.line);
          if (index < 0) return item;
          const next = status(index);
          return { ...item, status: next, row: next === "testing" || RETRYABLE.includes(next) ? batch[index].row : null };
        }),
      );
    for (let i = 0; i < queue.length && !stop.current; i += IMPORT_BATCH) {
      const batch = queue.slice(i, i + IMPORT_BATCH);
      mark(batch, () => "testing");
      try {
        const result = await importBatch(orgId, batch.map((item) => item.row));
        if ("error" in result) {
          mark(batch, () => "interrupted");
          setError(t(`mi.e.${result.error}`));
          break;
        }
        mark(batch, (index) => result.outcomes[index] ?? "interrupted");
      } catch {
        mark(batch, () => "interrupted");
        setError(t("mi.e.failed"));
        break;
      }
      setProgress({ done: Math.min(i + IMPORT_BATCH, queue.length), total: queue.length });
    }
    setStopping(false);
    setBusy(false);
  }

  function start() {
    if (!preview) return;
    const queue = preview.flatMap((p): Item[] => (p.row ? [{ line: p.line, email: p.email, status: "waiting", row: p.row }] : []));
    setSignin({ google: preview.some((p) => p.problem === "signin_google"), microsoft: preview.some((p) => p.problem === "signin_microsoft") });
    setItems(queue);
    // The file itself is no longer needed once its rows are queued.
    setPreview(null);
    setTable(null);
    void run(queue);
  }

  const failed = (items ?? []).filter((item) => item.row && RETRYABLE.includes(item.status));
  function retry() {
    const queue = failed.map((item) => {
      const password = passwords[item.line];
      if (!item.row || !password) return item;
      return { ...item, row: { ...item.row, smtp: { ...item.row.smtp, password }, imap: item.row.imap && { ...item.row.imap, password } } };
    });
    setPasswords({});
    void run(queue);
  }

  function restart() {
    setItems(null);
    setPasswords({});
    setSignin({ google: false, microsoft: false });
    setError("");
  }

  const targets = table ? Object.values(table.mapping) : [];
  const hasEmail = targets.includes("email");
  const hasPassword = SECRET.some((field) => targets.includes(field));
  const ready = preview?.filter((p) => p.row).length ?? 0;
  const connected = items?.filter((item) => item.status === "connected").length ?? 0;
  const title = "font-semibold outline-none";
  const list = "max-h-[28rem] divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200 px-3 text-sm";

  return (
    <>
      <ol aria-label={t("mi.steps")} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEPS.map((step, index) => (
          <li key={step} aria-current={index === stage ? "step" : undefined} className={`rounded-lg border px-3 py-2 text-sm ${index === stage ? "border-sky-300 bg-sky-50 font-semibold text-sky-950" : "border-slate-200 text-slate-600"}`}>
            {t(`mi.step.${step}`)}
          </li>
        ))}
      </ol>

      {stage === 0 && (
        <Card className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Field label={t("mi.file")}>
              <input type="file" accept=".csv,.xlsx,.xls,.tsv,.txt,text/csv" onChange={(e) => void readFile(e.target.files?.[0])} className="text-sm" />
            </Field>
            <p className="text-xs text-slate-500">{t("mi.fileHint", { max: MAX_IMPORT_ROWS })}</p>
            <Button variant="secondary" className="self-start" onClick={downloadSample}>
              <Download aria-hidden="true" className="size-3.5" />
              {t("mi.sample")}
            </Button>
          </div>
          <div className="flex flex-col gap-2">
            <Field label={t("mi.paste")}>
              <textarea
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                rows={6}
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 font-mono text-[12px] text-slate-900 shadow-xs focus:border-sky-400 focus:ring-2 focus:ring-sky-100 focus:outline-none"
              />
            </Field>
            <p className="text-xs text-slate-500">{t("mi.pasteHint")}</p>
            <Button className="self-start" onClick={() => read(() => readMailboxTable(pasted))} disabled={!pasted.trim()}>{t("mi.read")}</Button>
          </div>
        </Card>
      )}

      {stage === 1 && table && (
        <Card className="flex flex-col gap-3">
          <h2 ref={heading} tabIndex={-1} className={title}>{t("mi.mapTitle", { rows: table.rows.length })}</h2>
          <p className="text-sm text-slate-600">{t("mi.mapHint")}</p>
          {table.headers.map((header) => {
            const target = table.mapping[header];
            const label = /^\d+$/.test(header) ? t("mi.column", { n: header }) : header;
            const example = SECRET.includes(target) ? t("mi.hidden") : target === "ignore" ? "" : table.rows.find((row) => row[header]?.trim())?.[header] ?? "";
            return (
              <div key={header} className="grid gap-1 text-sm sm:grid-cols-2 sm:items-center sm:gap-3">
                <span className="min-w-0">
                  <span className="block break-words">{label}</span>
                  {example && <span className="block truncate text-xs text-slate-500">{example}</span>}
                </span>
                <Select aria-label={label} value={target} disabled={busy} onChange={(e) => assign(header, e.target.value as MailboxTarget)}>
                  {(["ignore", ...MAILBOX_FIELDS] as const).map((field) => (
                    <option key={field} value={field}>{t(`mi.f.${field}`)}</option>
                  ))}
                </Select>
              </div>
            );
          })}
          {!hasEmail && <Alert>{t("mi.needEmail")}</Alert>}
          {hasEmail && !hasPassword && <Alert tone="info">{t("mi.needPassword")}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setTable(null)} disabled={busy}>{t("mi.back")}</Button>
            <Button onClick={() => void check()} disabled={busy || !hasEmail}>{busy ? t("mi.checking") : t("mi.check")}</Button>
          </div>
        </Card>
      )}

      {stage === 2 && preview && (
        <Card className="flex flex-col gap-4">
          <h2 ref={heading} tabIndex={-1} className={title}>{t("mi.step.review")}</h2>
          <p className="text-sm text-slate-600">{t("mi.counts", { ready, problems: preview.length - ready })}</p>
          <ul className={list}>
            {[...preview].sort((a, b) => Number(!!a.row) - Number(!!b.row)).map((p) => (
              <li key={p.line} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:justify-between sm:gap-4">
                <span className="min-w-0">
                  <span className="block break-all text-slate-900">{p.email || t("mi.row", { n: p.line })}</span>
                  {p.host && <span className="block truncate text-xs text-slate-500">{p.host}</span>}
                </span>
                <span className={`sm:max-w-sm sm:text-right ${p.problem ? "text-red-700" : p.sendOnly ? "text-amber-700" : "text-emerald-700"}`}>
                  {p.problem ? t(`mi.p.${p.problem}`) : p.sendOnly ? t("mi.sendOnly") : t("mi.ready")}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setPreview(null)}>{t("mi.back")}</Button>
            {ready > 0 && <Button onClick={start}>{t("mi.start", { n: ready })}</Button>}
          </div>
        </Card>
      )}

      {stage === 3 && items && (
        <Card className="flex flex-col gap-4">
          <h2 ref={heading} tabIndex={-1} className={title}>{t("mi.step.run")}</h2>
          <p role="status" className="text-sm text-slate-600">
            {busy ? t("mi.running", progress) : t("mi.finished", { connected, failed: items.length - connected })}
          </p>
          {busy && (
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full bg-sky-600 transition-[width]" style={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }} />
            </div>
          )}
          <ul className={list}>
            {items.map((item) => (
              <li key={item.line} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <span className="min-w-0 break-all text-slate-900">{item.email}</span>
                <span className="flex flex-col gap-1 sm:max-w-sm sm:items-end sm:text-right">
                  <span className={item.status === "connected" ? "text-emerald-700" : item.status === "waiting" || item.status === "testing" ? "text-slate-500" : "text-red-700"}>{t(`mi.s.${item.status}`)}</span>
                  {!busy && item.status === "auth" && (
                    <Input
                      type="password"
                      autoComplete="new-password"
                      maxLength={500}
                      aria-label={t("mi.newPassword", { email: item.email })}
                      placeholder={t("mi.newPasswordHint")}
                      value={passwords[item.line] ?? ""}
                      onChange={(e) => setPasswords({ ...passwords, [item.line]: e.target.value })}
                    />
                  )}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {busy ? (
              <Button variant="secondary" disabled={stopping} onClick={() => { stop.current = true; setStopping(true); }}>{stopping ? t("mi.stopping") : t("mi.stop")}</Button>
            ) : (
              <>
                {failed.length > 0 && <Button onClick={retry}>{t("mi.retry", { n: failed.length })}</Button>}
                <Button variant="secondary" onClick={restart}>{t("mi.restart")}</Button>
                <Link href="/app/mailboxes" className={buttonClass("secondary")}>{t("nav.mailboxes")}</Link>
              </>
            )}
          </div>
        </Card>
      )}

      {error && <Alert>{error}</Alert>}
      <SigninNote
        providers={providers}
        google={preview ? preview.some((p) => p.problem === "signin_google") : signin.google || !!items?.some((i) => i.status === "signin")}
        microsoft={preview ? preview.some((p) => p.problem === "signin_microsoft") : signin.microsoft || !!items?.some((i) => i.status === "signin")}
        newTab={busy || failed.length > 0}
      />
    </>
  );
}

function SigninNote({ providers, google, microsoft, newTab }: { providers: { google: boolean; microsoft: boolean }; google: boolean; microsoft: boolean; newTab: boolean }) {
  const t = useT();
  if (!google && !microsoft) return null;
  // A sign-in leaves the page, so it opens in a new tab while rows still wait here.
  const target = newTab ? "_blank" : undefined;
  return (
    <Card className="flex flex-col gap-3 text-sm">
      <h2 className="font-semibold">{t("mi.signinTitle")}</h2>
      <p className="text-slate-600">{t("mi.signinBody")}</p>
      {google && !providers.google && <p className="text-slate-600">{t("mi.signinOff", { provider: "Google" })} {t("mi.googleApp")}</p>}
      {microsoft && !providers.microsoft && <p className="text-slate-600">{t("mi.signinOff", { provider: "Microsoft" })}</p>}
      <div className="flex flex-wrap gap-2">
        {google && providers.google && <Link href="/app/mailboxes/connect/google" prefetch={false} target={target} className={buttonClass("secondary")}>{t("mb.connectGoogle")}</Link>}
        {google && !providers.google && <Link href="/app/mailboxes/connect/smtp" prefetch={false} target={target} className={buttonClass("secondary")}>{t("mb.connectSmtp")}</Link>}
        {microsoft && providers.microsoft && <Link href="/app/mailboxes/connect/microsoft" prefetch={false} target={target} className={buttonClass("secondary")}>{t("mb.connectMicrosoft")}</Link>}
      </div>
    </Card>
  );
}
