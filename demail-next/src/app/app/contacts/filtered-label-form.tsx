"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import type { FilteredLabelResult } from "@/lib/segments/filtered-label";
import { reviewLabel } from "./filtered-label-action";

export function FilteredLabelForm({ workspace, search, labels, total }: {
  workspace: string; search: string; labels: {id: string; name: string}[]; total: number;
}) {
  const t = useT();
  const [preview, setPreview] = useState<FilteredLabelResult | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState("");
  const [operation, setOperation] = useState("add");

  async function submit() {
    setBusy(true);
    setMessage("");
    try {
      const input = { filters: Object.fromEntries(new URLSearchParams(search)), label_id: label, operation };
      const out = await reviewLabel(workspace, input, preview?.preview_id);
      if (out.error) {
        setPreview(null);
        setMessage(t(out.error));
      } else if (preview) {
        setPreview(null);
        setMessage(t("contacts.labelDone", { n: out.result.changed }));
      } else {
        setPreview(out.result);
      }
    } catch {
      setPreview(null);
      setMessage(t("contacts.unavailable"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="border-b border-slate-200 px-4 py-3 text-sm sm:px-6 lg:px-8">
      <summary className="cursor-pointer font-medium">{t("contacts.labelMatches", { n: total })}</summary>
      {total > 1000 ? <p className="mt-2">{t("contacts.labelLimit")}</p> : (
        <form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); void submit(); }}>
          <Select aria-label={t("contacts.bulk.action")} className="w-auto!" disabled={busy || !!preview}
            value={operation} onChange={event => { setOperation(event.target.value); setMessage(""); }}>
            <option value="add">{t("contacts.bulk.label_add")}</option>
            <option value="remove">{t("contacts.bulk.label_remove")}</option>
          </Select>
          <Select required aria-label={t("contacts.bulk.labelFor")} className="w-auto! max-w-full" disabled={busy || !!preview}
            value={label} onChange={event => { setLabel(event.target.value); setMessage(""); }}>
            <option value="">{t("contacts.bulk.labelHint")}</option>
            {labels.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
          <span role="status">{preview ? t("contacts.labelReview", { n: preview.selected, changes: preview.would_change }) : message}</span>
          <Button type="submit" disabled={busy || !label || preview?.would_change === 0}>
            {preview ? t("contacts.bulk.apply") : t("contacts.labelPreview")}
          </Button>
          {preview && <Button type="button" variant="secondary" disabled={busy} onClick={() => setPreview(null)}>{t("mg.cancel")}</Button>}
        </form>
      )}
    </details>
  );
}
