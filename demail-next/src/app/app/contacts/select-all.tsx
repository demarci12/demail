"use client";

import { useT } from "@/lib/i18n/client";
// Ticks every row checkbox named "id" inside the same form.
export function SelectAll() {
  const t = useT();
  return (
    <input
      type="checkbox"
      className="wb-check"
      aria-label={t("ct.selectAll")}
      onChange={(e) => {
        const form = e.currentTarget.form;
        form?.querySelectorAll<HTMLInputElement>('input[name="id"]').forEach((box) => (box.checked = e.currentTarget.checked));
      }}
    />
  );
}
