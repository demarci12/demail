"use client";
import { useEffect, useRef, type ComponentProps } from "react";

// What was last sent from each form with a `keep` name. Lives in this tab's memory only, and never holds passwords or files.
const sent = new Map<string, FormData>();

// React empties a form after its action ran, also when the action refused it, and a written email would be gone. Cancelling that reset keeps the text.
// An action that answers by redirecting to ?error= builds the page again, so such a form needs a `keep` name unique on its page: its fields are then filled in again.
// A form that should start empty after success gets a key that changes with the saved result.
export function KeepForm({ keep, ...props }: ComponentProps<"form"> & { keep?: string }) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const data = keep && sent.get(keep);
    if (!data || !ref.current) return;
    sent.delete(keep);
    if (new URLSearchParams(window.location.search).has("error")) refill(ref.current, data);
  }, [keep]);
  return (
    <form
      {...props}
      ref={ref}
      onReset={(e) => e.preventDefault()}
      onSubmit={(e) => {
        if (!keep) return;
        const data = new FormData(e.currentTarget);
        for (const el of e.currentTarget.elements) if (el instanceof HTMLInputElement && (el.type === "password" || el.type === "file")) data.delete(el.name);
        sent.set(keep, data);
      }}
    />
  );
}

function refill(form: HTMLFormElement, data: FormData) {
  for (const el of form.elements) {
    if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
      if (el.name) el.checked = data.getAll(el.name).includes(el.value);
    } else if ((el instanceof HTMLInputElement && el.type !== "hidden") || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      const value = data.get(el.name);
      if (typeof value === "string") el.value = value;
    }
  }
  const box = form.closest("details");
  if (box) box.open = true;
}
