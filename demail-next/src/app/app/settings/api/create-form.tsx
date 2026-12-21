"use client";
import { useActionState } from "react";
import { Alert } from "@/components/ui/card";
import { KeepForm } from "@/components/ui/keep-form";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { createApiKey, type KeyState } from "./actions";
import { useT } from "@/lib/i18n/client";

export function CreateKeyForm({ scopes }: { scopes: readonly string[] }) {
  const t = useT();
  const [state, action, pending] = useActionState<KeyState, FormData>(createApiKey, null);
  return (
    // The new result as key empties the form once it worked; a refused one stays as typed.
    <KeepForm key={state?.secret ?? "new"} action={action} className="flex flex-col gap-3 border-t border-slate-100 pt-3">
      {state?.error && <Alert>{state.error}</Alert>}
      {state?.secret && (
        <Alert tone="info">
          {t("ak.copyNow")} <code className="break-all font-mono">{state.secret}</code>
        </Alert>
      )}
      <Field label={t("ak.name")}>
        <Input name="name" maxLength={80} required className="max-w-xs" />
      </Field>
      <fieldset className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        <legend className="mb-1 text-xs font-medium text-slate-600">{t("ak.scopes")}</legend>
        {scopes.map((s) => (
          <label key={s} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="scope" value={s} className="wb-check" /> {s}
          </label>
        ))}
      </fieldset>
      <div>
        <Button type="submit" disabled={pending}>
          {t("ak.create")}
        </Button>
      </div>
    </KeepForm>
  );
}
