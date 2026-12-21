"use client";

import { ChevronsUpDown } from "lucide-react";

type Option = { id: string; name: string };

// Switches workspace as soon as one is picked; the hidden button keeps it working without JavaScript.
export function WorkspaceSwitcher({
  action, current, direct, agencies, label, go,
}: {
  action: (formData: FormData) => Promise<void>;
  current: string;
  direct: Option[];
  agencies: { id: string; label: string; clients: Option[] }[];
  label: string;
  go: string;
}) {
  const initial = [...direct, ...agencies.flatMap((g) => g.clients)].find((o) => o.id === current)?.name ?? "?";
  return (
    <form action={action} className="relative">
      <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2 grid size-5 -translate-y-1/2 place-items-center rounded bg-accent text-[11px] font-semibold text-on-accent uppercase">
        {initial.slice(0, 1)}
      </span>
      <select
        name="workspace"
        defaultValue={current}
        aria-label={label}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="h-9 w-full cursor-pointer appearance-none rounded-md border border-slate-200 bg-white pr-8 pl-9 text-[13px] font-medium text-slate-800 shadow-xs hover:border-slate-300 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 focus:outline-none"
      >
        {direct.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        {agencies.map((g) => (
          <optgroup key={g.id} label={g.label}>
            {g.clients.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </optgroup>
        ))}
      </select>
      <ChevronsUpDown aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
      <button type="submit" className="sr-only">{go}</button>
    </form>
  );
}
