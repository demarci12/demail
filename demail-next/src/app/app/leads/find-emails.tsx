"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Globe, Loader2, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { findEmails } from "./actions";

type Run = { state: "running" | "done" | "stopped" | "cap" | "failed"; read: number; emails: number; left: number };

// Reads every unread website of the search in small batches, one after another, while the page is open. Ticked leads limit it to those.
export function FindEmails({ searchId, unread }: { searchId: string; unread: number }) {
  const t = useT();
  const router = useRouter();
  const [run, setRun] = useState<Run | null>(null);
  const stopped = useRef(false);
  useEffect(() => {
    stopped.current = false;
    return () => {
      stopped.current = true;
    };
  }, []);

  async function start(form: HTMLFormElement | null) {
    const ids = form ? new FormData(form).getAll("id").map(String) : [];
    stopped.current = false;
    let read = 0;
    let emails = 0;
    let left = ids.length ? Math.min(ids.length, unread) : unread;
    setRun({ state: "running", read, emails, left });
    for (;;) {
      const batch = await findEmails(searchId, ids).catch(() => null);
      if (!batch) {
        setRun({ state: "failed", read, emails, left });
        break;
      }
      read += batch.read;
      emails += batch.emails;
      left = batch.left;
      const state = batch.stop ?? (left === 0 ? "done" : stopped.current ? "stopped" : "running");
      setRun({ state, read, emails, left });
      if (state !== "running") break;
    }
    router.refresh();
  }

  const running = run?.state === "running";
  if (!run && unread === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {running ? (
        <Button type="button" variant="secondary" onClick={() => (stopped.current = true)}>
          <Square aria-hidden="true" className="size-3 fill-current" />
          {t("lf.stop")}
        </Button>
      ) : unread > 0 ? (
        <Button type="button" onClick={(e) => void start(e.currentTarget.form)}>
          <Globe aria-hidden="true" className="size-3.5" />
          {t("lf.find", { n: unread })}
        </Button>
      ) : null}
      <span role="status" className="inline-flex items-center gap-1.5 text-[12px] text-slate-600">
        {running && <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />}
        {run && t(`lf.run.${run.state}`, { read: run.read, emails: run.emails, left: run.left })}
      </span>
    </div>
  );
}
