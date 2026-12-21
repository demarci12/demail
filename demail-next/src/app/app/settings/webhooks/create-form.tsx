"use client";
import { useActionState } from "react";
import { Alert } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { keepValues } from "@/lib/keep-values";
import { createWebhookEndpoint, type EndpointState } from "./actions";

export function CreateEndpointForm({ events }: { events: readonly string[] }) {
  const [state, action, pending] = useActionState<EndpointState, FormData>(createWebhookEndpoint, null);
  return (
    // The new result as key empties the form once it worked; a refused one stays as typed.
    <form key={state?.secret ?? "new"} action={action} onSubmit={keepValues(action)} className="flex flex-col gap-3 border-t border-slate-100 pt-3">
      {state?.error && <Alert>{state.error}</Alert>}
      {state?.secret && (
        <Alert tone="info">
          Signing secret, shown once: <code className="break-all font-mono">{state.secret}</code>
        </Alert>
      )}
      <Field label="URL (https only)">
        <Input name="url" type="url" placeholder="https://example.com/hooks/demail" maxLength={300} required />
      </Field>
      <Field label="Description">
        <Input name="description" maxLength={120} />
      </Field>
      <fieldset className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        <legend className="mb-1 text-xs font-medium text-slate-600">Events</legend>
        {events.map((e) => (
          <label key={e} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="event" value={e} className="wb-check" /> {e}
          </label>
        ))}
      </fieldset>
      <div>
        <Button type="submit" disabled={pending}>
          Add webhook
        </Button>
      </div>
    </form>
  );
}
