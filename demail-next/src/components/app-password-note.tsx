"use client";
import { useT } from "@/lib/i18n/client";

// Google has one page for creating app passwords; the other providers keep them somewhere in their security settings.
export function AppPasswordNote({ provider }: { provider: string }) {
  const t = useT();
  if (provider !== "gmail") return <>{t("ib.appPassword")}</>;
  return (
    <>
      {t("mb.googleAppPassword")}{" "}
      <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" className="font-medium underline">{t("mb.googleAppLink")}</a>
    </>
  );
}
