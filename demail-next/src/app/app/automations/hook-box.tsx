"use client";
import { useActionState } from "react";
import { Alert } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { rotateHook, type HookState } from "./actions";

export function HookBox({ id }: { id: string }) {
  const [state, action, pending] = useActionState<HookState, FormData>(rotateHook.bind(null, id), null);
  return (
    <form action={action} className="flex flex-col gap-2 text-sm">
      {state?.error && <Alert>{state.error}</Alert>}
      {state?.path && (
        <Alert tone="info">
          POST JSON {`{"email": "..."}`} to this secret URL. It is shown once: <code className="break-all font-mono">{`${typeof window === "undefined" ? "" : window.location.origin}${state.path}`}</code>
        </Alert>
      )}
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          Make a new secret URL
        </Button>
      </div>
    </form>
  );
}
