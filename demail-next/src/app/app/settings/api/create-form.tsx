"use client";
import { useActionState } from "react";
import { Alert } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { keepValues } from "@/lib/keep-values";
import { createApiKey, type KeyState } from "./actions";

export function CreateKeyForm({ scopes }: { scopes: readonly string[] }) {
  const [state, action, pending] = useActionState<KeyState, FormData>(createApiKey, null);
  return (
    // The new result as key empties the form once it worked; a refused one stays as typed.
    <form key={state?.secret ?? "new"} action={action} onSubmit={keepValues(action)} className="flex flex-col gap-3 border-t border-slate-100 pt-3">
      {state?.error && <Alert>{state.error}</Alert>}
      {state?.secret && (
        <Alert tone="info">
          Copy this key now. It is shown once and cannot be recovered: <code className="break-all font-mono">{state.secret}</code>
        </Alert>
      )}
      <Field label="Name">
        <Input name="name" maxLength={80} required className="max-w-xs" />
      </Field>
      <fieldset className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        <legend className="mb-1 text-xs font-medium text-slate-600">Scopes</legend>
        {scopes.map((s) => (
          <label key={s} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="scope" value={s} className="wb-check" /> {s}
          </label>
        ))}
      </fieldset>
      <div>
        <Button type="submit" disabled={pending}>
          Create key
        </Button>
      </div>
    </form>
  );
}
