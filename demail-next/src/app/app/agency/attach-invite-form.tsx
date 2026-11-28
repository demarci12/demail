"use client";
import { useActionState } from "react";
import { Alert } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { createAttachInvite, type AttachState } from "./actions";
export function AttachInviteForm() {
  const t = useT();
  const [state, action, pending] = useActionState<AttachState, FormData>(createAttachInvite, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <div>
        <Button type="submit" disabled={pending}>
          {t("ag.createLink")}
        </Button>
      </div>
      {state.error && <Alert>{state.error}</Alert>}
      {state.link && (
        <Alert tone="info">
          {t("ag.sendLink")} <input readOnly value={state.link} onFocus={(e) => e.target.select()} className="mt-1 block w-full rounded border border-sky-200 bg-white px-2 py-1 font-mono text-xs" />
        </Alert>
      )}
    </form>
  );
}
