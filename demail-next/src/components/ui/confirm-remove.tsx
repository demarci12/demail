import type { ReactNode } from "react";
import { Button, buttonClass } from "./button";

// A removal that takes other data with it: the first click only opens the warning, the second one removes.
export function ConfirmRemove({ action, label, warning, confirm }: { action: () => Promise<void>; label: ReactNode; warning: string; confirm: string }) {
  return (
    <details className="open:basis-full">
      <summary className={`${buttonClass("danger")} w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>{label}</summary>
      <form action={action} className="mt-2 flex max-w-xl flex-col items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3">
        <p className="text-[12.5px] text-red-900">{warning}</p>
        <Button type="submit" variant="danger">{confirm}</Button>
      </form>
    </details>
  );
}
