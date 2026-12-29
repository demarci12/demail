"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { useT } from "@/lib/i18n/client";

// Floating bulk-action bar: appears while rows of the surrounding form are ticked.
export function SelectionBar({ children }: { children: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const update = () => setCount(form.querySelectorAll<HTMLInputElement>('input[name="id"]:checked').length);
    form.addEventListener("change", update);
    update();
    return () => form.removeEventListener("change", update);
  }, []);
  const clear = () => {
    const form = ref.current?.closest("form");
    form?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((box) => (box.checked = false));
    form?.dispatchEvent(new Event("change"));
    setCount(0);
  };
  return (
    <div ref={ref} hidden={count === 0}
      className="fixed inset-x-3 bottom-4 z-40 mx-auto flex max-w-fit flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-raised p-2 pl-3 shadow-lg shadow-slate-900/10 md:left-60">
      <span className="text-[13px] font-medium text-slate-900 tabular-nums">{t("contacts.selected", { n: count })}</span>
      <span aria-hidden="true" className="h-5 w-px bg-slate-200" />
      {children}
      <button type="button" onClick={clear} title={t("contacts.clearSelection")}
        className="grid size-8 place-items-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700">
        <X aria-hidden="true" className="size-4" />
        <span className="sr-only">{t("contacts.clearSelection")}</span>
      </button>
    </div>
  );
}
