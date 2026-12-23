"use client";
import { MERGE_FIELDS } from "@/lib/merge";
import { OPENING_LINE_FIELD } from "@/lib/research/field";
import { useT } from "@/lib/i18n/client";
// The empty fallback leaves the approved opening line out for contacts that have none.
const FIELDS = [...MERGE_FIELDS.map((f) => ({ label: f as string, token: f as string })), { label: OPENING_LINE_FIELD, token: `${OPENING_LINE_FIELD}|` }];
// Inserts {{field}} at the cursor of the focused subject or body input in the same form.
// custom: imported columns, inserted under the name they have in the file.
export function MergeInsert({ custom = [] }: { custom?: string[] }) {
  const t = useT();
  function insert(e: React.MouseEvent<HTMLButtonElement>, field: string) {
    const form = e.currentTarget.closest("form");
    const active = document.activeElement;
    const target = (active instanceof HTMLElement && form?.contains(active) && active.dataset.mergeTarget !== undefined ? active : form?.querySelector("textarea[data-merge-target]")) as HTMLInputElement | HTMLTextAreaElement | null;
    if (!target) return;
    target.setRangeText(`{{${field}}}`, target.selectionStart ?? target.value.length, target.selectionEnd ?? target.value.length, "end");
    target.focus();
  }
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs">
      <span className="text-slate-500">{t("cp.insert")}</span>
      {[...FIELDS, ...custom.map((name) => ({ label: name, token: name }))].map((f) => (
        <button
          key={f.label}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => insert(e, f.token)}
          className="max-w-48 truncate rounded-full border border-slate-300 px-2 py-0.5 text-slate-700 hover:bg-slate-50"
        >
          {f.label}
        </button>
      ))}
    </div>
  );
}
