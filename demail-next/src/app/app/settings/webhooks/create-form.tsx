"use client";
import { useActionState } from "react";
import { Alert } from "@/components/ui/card";
import { KeepForm } from "@/components/ui/keep-form";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { createWebhookEndpoint, type EndpointState } from "./actions";
import { useT } from "@/lib/i18n/client";

export function CreateEndpointForm({ events }: { events: readonly string[] }) {
  const t = useT();
  const [state, action, pending] = useActionState<EndpointState, FormData>(createWebhookEndpoint, null);
  return (
    // The new result as key empties the form once it worked; a refused one stays as typed.
    <KeepForm key={state?.secret ?? "new"} action={action} className="flex flex-col gap-3 border-t border-slate-100 pt-3">
      {state?.error && <Alert>{state.error}</Alert>}
      {state?.secret && (
        <Alert tone="info">
          {t("whk.secret")} <code className="break-all font-mono">{state.secret}</code>
        </Alert>
      )}
      <Field label={t("whk.url")}>
        <Input name="url" type="url" placeholder="https://example.com/hooks/demail" maxLength={300} required />
      </Field>
      <Field label={t("whk.description")}>
        <Input name="description" maxLength={120} />
      </Field>
      <fieldset className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        <legend className="mb-1 text-xs font-medium text-slate-600">{t("whk.events")}</legend>
        {events.map((e) => (
          <label key={e} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="event" value={e} className="wb-check" /> {e}
          </label>
        ))}
      </fieldset>
      <div>
        <Button type="submit" disabled={pending}>
          {t("whk.add")}
        </Button>
      </div>
    </KeepForm>
  );
}
