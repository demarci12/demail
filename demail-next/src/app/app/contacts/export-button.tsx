"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { readDownload, type DownloadFormat } from "@/lib/segments/read-download";

export function ExportButton({ href }: { href: string }) {
  const t = useT();
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => () => active.current?.abort(), [href]);

  async function download(format: DownloadFormat) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setMessage("");
    try {
      const url = new URL(href, window.location.origin);
      url.searchParams.set("format", format);
      const response = await fetch(url, { signal: controller.signal, redirect: "error" });
      const { blob, filename, count, partial } = await readDownload(response, format);
      controller.signal.throwIfAborted();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
      setMessage(t(partial ? "contacts.exportPartial" : "contacts.exportDone", { count }));
    } catch {
      setMessage(controller.signal.aborted ? "" : t("contacts.exportFailed"));
    } finally {
      active.current = null;
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {busy ? (
        <Button type="button" variant="secondary" onClick={() => active.current?.abort()}>{t("contacts.cancelExport")}</Button>
      ) : (
        <>
          <Button type="button" variant="secondary" onClick={() => download("csv")}>
            <Download aria-hidden="true" className="size-3.5" />{t("contacts.export")}
          </Button>
          <Button type="button" variant="secondary" onClick={() => download("xlsx")}>{t("contacts.exportExcel")}</Button>
          <Button type="button" variant="secondary" onClick={() => download("json")}>{t("contacts.exportJson")}</Button>
        </>
      )}
      <span role="status" className="max-w-xs text-sm">{message}</span>
    </div>
  );
}
