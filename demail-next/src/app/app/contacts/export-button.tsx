"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { readDownload, type DownloadFormat } from "@/lib/segments/read-download";

export function ExportButton({ href, workspace, selected = false }: { href: string; workspace: string; selected?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const t = useT();
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const form = selected ? root.current?.closest("form") : null;
    const cancel = (event?: Event) => {
      if (!event || event.target === form || event.target instanceof HTMLInputElement) active.current?.abort();
    };
    form?.addEventListener("change", cancel);
    return () => {
      form?.removeEventListener("change", cancel);
      cancel();
    };
  }, [href, workspace, selected]);

  async function download(format: DownloadFormat) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setMessage("");
    try {
      const url = new URL(href, window.location.origin);
      url.searchParams.set("format", format);
      const headers = new Headers({ "x-export-workspace": workspace });
      if (selected) {
        const form = root.current?.closest("form");
        if (!form) throw new Error("Missing selection");
        headers.set("x-export-selection", new FormData(form).getAll("id").join(","));
      }
      const response = await fetch(url, { headers, signal: controller.signal, redirect: "error" });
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
    <div ref={root} className="flex flex-wrap items-center gap-2">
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
