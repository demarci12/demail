"use client";

import type { ButtonHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";

// Disables itself and shows a spinner the moment its form is sent, so a click never looks ignored.
export function SubmitButton({ children, disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  return (
    <button {...props} type="submit" disabled={disabled || pending} aria-busy={pending || undefined}>
      {pending && <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />}
      {children}
    </button>
  );
}
