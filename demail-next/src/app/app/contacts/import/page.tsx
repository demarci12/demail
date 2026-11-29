"use client";
import { useState } from "react";
import { Alert, Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { applyMapping, CONTACT_FIELDS, guessTarget, mergeDuplicateContacts, parseCsv, type ColumnTarget } from "@/lib/csv";
import { useT } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n";
import { importContacts, verifyPendingContacts, type ImportResult } from "../actions";

const LABELS: Record<ColumnTarget, MessageKey> = {
  email: "contacts.col.email",
  first_name: "cf.first",
  last_name: "cf.last",
  company: "contacts.col.company",
  phone: "cf.phone",
  custom: "ci.custom",
  ignore: "ci.ignore",
};

export default function ImportPage() {
  const t = useT();
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Record<string, ColumnTarget>>({});
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [verify, setVerify] = useState<{ checked: number; invalid: number; remaining: number } | null>(null);

  async function onFile(file: File | undefined) {
    setResult(null);
    setError("");
    if (!file) return;
    try {
      const parsed = await parseCsv(file);
      setHeaders(parsed.headers);
      setRows(parsed.rows);
      setMapping(Object.fromEntries(parsed.headers.map((h) => [h, guessTarget(h)])));
    } catch {
      setError(t("ci.readerr"));
    }
  }

  const hasEmail = Object.values(mapping).includes("email");

  async function run() {
    setBusy(true);
    setError("");
    const { rows: mapped, skipped } = mergeDuplicateContacts(applyMapping(rows, mapping));
    const total: ImportResult = { created: 0, updated: 0, skipped, invalid: 0 };
    // Send in slices so each request stays well under the body size limit.
    for (let i = 0; i < mapped.length; i += 2000) {
      const part = await importContacts(mapped.slice(i, i + 2000));
      total.created += part.created;
      total.updated += part.updated;
      total.skipped += part.skipped;
      total.invalid += part.invalid;
      if (part.error) {
        setError(part.error);
        break;
      }
    }
    setResult(total);
    // Check the new addresses (syntax, mail server, disposable) in slices until none are left or a slice fails.
    const seen = { checked: 0, invalid: 0, remaining: 1 };
    while (seen.remaining > 0) {
      const part = await verifyPendingContacts();
      if (part.error || part.checked === 0) break;
      seen.checked += part.checked;
      seen.invalid += part.invalid;
      seen.remaining = part.remaining;
      setVerify({ ...seen });
    }
    setBusy(false);
  }

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <PageHeader title={t("ci.title")} />
      <Card className="flex flex-col gap-3">
        <input type="file" accept=".csv,text/csv" onChange={(e) => onFile(e.target.files?.[0])} className="text-sm" />
        <p className="text-xs text-slate-500">{t("ci.hint")}</p>
      </Card>
      {headers.length > 0 && (
        <Card className="flex flex-col gap-3">
          <h2 className="font-medium">{t("ci.map", { rows: rows.length })}</h2>
          {headers.map((h) => (
            <div key={h} className="grid grid-cols-2 items-center gap-3 text-sm">
              <span className="truncate">{h}</span>
              <Select value={mapping[h]} onChange={(e) => setMapping({ ...mapping, [h]: e.target.value as ColumnTarget })}>
                {[...CONTACT_FIELDS, "custom", "ignore"].map((o) => (
                  <option key={o} value={o}>
                    {t(LABELS[o as ColumnTarget])}
                  </option>
                ))}
              </Select>
            </div>
          ))}
          {!hasEmail && <Alert>{t("ci.needEmail")}</Alert>}
          <Button onClick={run} disabled={!hasEmail || busy || rows.length === 0}>
            {busy ? t("ci.importing") : t("ci.import")}
          </Button>
        </Card>
      )}
      {error && <Alert>{error}</Alert>}
      {result && (
        <Alert tone="info">
          {t("ci.result", { created: result.created, updated: result.updated, skipped: result.skipped, invalid: result.invalid })}
        </Alert>
      )}
      {verify && (
        <Alert tone="info">
          {t("ci.verified", { checked: verify.checked, invalid: verify.invalid })}
          {verify.remaining > 0 ? ` ${t("ci.remaining", { remaining: verify.remaining })}` : ""}
        </Alert>
      )}
    </div>
  );
}
