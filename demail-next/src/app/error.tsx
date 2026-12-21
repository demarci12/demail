"use client";
import { useEffect } from "react";
import { useT } from "@/lib/i18n/client";

// Last-resort page for an error outside the dashboard. The message is never shown, only the digest that matches the server log.
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  useEffect(() => {
    console.error("page error", error.digest ?? "no digest");
  }, [error]);
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-start justify-center gap-3 p-6">
      <h1 className="text-xl font-semibold">{t("er.root.title")}</h1>
      <p className="text-sm text-slate-600">{error.digest ? t("er.root.quote", { digest: error.digest }) : t("er.root.text")}</p>
      <button onClick={reset} className="h-9 rounded-md bg-accent px-3 text-sm font-medium text-on-accent hover:bg-accent-hover">
        {t("er.retry")}
      </button>
    </main>
  );
}
