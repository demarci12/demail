"use client";

import { useOptimistic, useTransition } from "react";
import { CheckCircle2, Circle } from "lucide-react";

// Flips the moment it is clicked; the server action confirms it, and a failure puts it back on the next render.
export function TaskCheck({ done, disabled, action, doneLabel, reopenLabel }: { done: boolean; disabled: boolean; action: () => Promise<void>; doneLabel: string; reopenLabel: string }) {
  const [shown, setShown] = useOptimistic(done);
  const [, start] = useTransition();
  const label = shown ? reopenLabel : doneLabel;
  return (
    <form action={() => start(async () => { setShown(!shown); await action(); })}>
      <button type="submit" disabled={disabled} title={label} aria-pressed={shown}
        className="grid size-7 place-items-center rounded-md text-slate-400 hover:bg-slate-50 hover:text-emerald-600 disabled:pointer-events-none">
        {shown ? <CheckCircle2 aria-hidden="true" className="size-4 text-emerald-600" /> : <Circle aria-hidden="true" className="size-4" />}
        <span className="sr-only">{label}</span>
      </button>
    </form>
  );
}
