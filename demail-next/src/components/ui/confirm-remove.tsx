import type { ReactNode } from "react";
import { Button, buttonClass } from "./button";

type Props = {
  action: (formData: FormData) => Promise<void>;
  label: ReactNode;
  warning: string;
  confirm: string;
  variant?: "danger" | "secondary" | "ghost";
  className?: string;
  // Hidden inputs the action needs.
  children?: ReactNode;
};

// A removal that cannot be taken back: the first click only opens the warning, the second one removes.
export function ConfirmRemove({ action, label, warning, confirm, variant = "danger", className = "open:basis-full", children }: Props) {
  return (
    <details className={className}>
      <summary className={`${buttonClass(variant, variant === "ghost" ? "text-red-600 hover:bg-red-50 hover:text-red-700" : "")} w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>{label}</summary>
      <form action={action} className="mt-2 flex max-w-xl flex-col items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-left">
        {children}
        <p className="text-[12.5px] text-red-900">{warning}</p>
        <Button type="submit" variant="danger">{confirm}</Button>
      </form>
    </details>
  );
}
