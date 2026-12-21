"use client";
import Link from "next/link";
import { useEffect } from "react";
import { useT } from "@/lib/i18n/client";

// Keeps the navigation visible when one dashboard page fails to load.
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  useEffect(() => {
    console.error("dashboard page error", error.digest ?? "no digest");
  }, [error]);
  return (
    <div className="flex max-w-lg flex-col items-start gap-3">
      <h1 className="text-xl font-semibold">{t("er.title")}</h1>
      <p className="text-sm text-slate-600">
        {t("er.text")}{" "}
        <Link href="/app/settings/health" className="text-sky-700">
          {t("nav.health")}
        </Link>{" "}
        {error.digest ? t("er.quote", { digest: error.digest }) : t("er.ask")}
      </p>
      <button onClick={reset} className="h-9 rounded-md bg-accent px-3 text-sm font-medium text-on-accent hover:bg-accent-hover">
        {t("er.retry")}
      </button>
    </div>
  );
}
