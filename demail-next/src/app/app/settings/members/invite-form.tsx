"use client";
import { useActionState } from "react";
import { Alert } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { keepValues } from "@/lib/keep-values";
import { createInvite, type InviteState } from "./actions";

export function InviteForm() {
  const t = useT();
  const [state, action, pending] = useActionState<InviteState, FormData>(createInvite, {});
  return (
    // The new result as key empties the form once it worked; a refused one stays as typed.
    <form key={state.link ?? "new"} action={action} onSubmit={keepValues(action)} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t("contacts.col.email")}>
          <Input name="email" type="email" required />
        </Field>
        <Field label={t("mem.role")}>
          <Select name="role" defaultValue="member">
            <option value="member">{t("role.member")}</option>
            <option value="admin">{t("role.admin")}</option>
            <option value="viewer">{t("role.viewer")}</option>
          </Select>
        </Field>
        <Button type="submit" disabled={pending}>
          {t("mem.create")}
        </Button>
      </div>
      {state.error && <Alert>{state.error}</Alert>}
      {state.link && (
        <Alert tone="info">
          {t("mem.share")} <input readOnly value={state.link} onFocus={(e) => e.target.select()} className="mt-1 block w-full rounded border border-sky-200 bg-white px-2 py-1 font-mono text-xs" />
        </Alert>
      )}
    </form>
  );
}
