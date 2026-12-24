"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { useT } from "@/lib/i18n/client";
import { Alert, Card, SectionLabel } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { Button, buttonClass } from "@/components/ui/button";
import type { planMailboxes } from "@/lib/mail/plan";

export type State = Awaited<ReturnType<typeof planMailboxes>> | "invalid" | null;
export function Planner({ workspace, action }: { workspace: string; action: (prev: State, data: FormData) => Promise<State> }) {
  const t = useT();
  const [result, submit, pending] = useActionState(action, null);
  const [form, setForm] = useState({ domain: "", names: "", selector: "" });
  const [edited, setEdited] = useState(false);
  const bind = (name: keyof typeof form) => ({
    name, value: form[name], onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      setForm({ ...form, [name]: event.target.value });
      setEdited(true);
    },
  });
  const plan = !edited && !pending && result && result !== "invalid" ? result : null;
  return (
    <div className="grid max-w-3xl gap-4 text-sm">
      <Card>
        <p className="mb-4 text-slate-600">{t("plan.intro")}</p>
        <form action={submit} onSubmit={() => setEdited(false)} className="grid gap-4">
          <input type="hidden" name="workspace" value={workspace} />
          <fieldset disabled={pending} className="grid min-w-0 gap-4 sm:grid-cols-2">
            <Field label={t("plan.domain")}><Input {...bind("domain")} required maxLength={200} placeholder="example.hu" /></Field>
            <Field label={t("plan.selector")}><Input {...bind("selector")} maxLength={40} placeholder="selector1" /></Field>
            <div className="sm:col-span-2">
              <Field label={t("plan.names")}><Input {...bind("names")} required maxLength={520} placeholder="anna, peter, sales" /></Field>
            </div>
          </fieldset>
          <div><Button disabled={pending} type="submit">{t(pending ? "plan.wait" : plan ? "plan.retry" : "plan.check")}</Button></div>
        </form>
      </Card>
      <div aria-live="polite">
        {!edited && !pending && result === "invalid" && <Alert>{t("plan.invalid")}</Alert>}
        {plan && <Card className="grid min-w-0 gap-4 [overflow-wrap:anywhere]">
          <SectionLabel>{t("plan.addresses")}</SectionLabel>
          <ul className="grid gap-1">{plan.inventory.map(({ address, state }) => <li key={address} className="flex flex-wrap justify-between gap-2">
            <span>{address}</span><span className="text-slate-600">{t(`plan.seat.${state}`)}</span>
          </li>)}</ul>
          {plan.estimate && <div className="rounded-md border border-slate-200 p-3">
            <strong>{plan.estimate.provider} · {t("plan.estimate", { n: plan.estimate.seats })}</strong>
            <p>{t("plan.price", { first: (plan.estimate.first_month_cents / 100).toFixed(2), monthly: (plan.estimate.recurring_cents / 100).toFixed(2), currency: plan.estimate.currency })}</p>
          </div>}
          <p className="text-xs text-slate-600">{t("plan.noPurchase")}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(["mx", "spf", "dkim", "dmarc"] as const).map(key => (
              <div key={key} className="rounded-md bg-slate-50 p-3">
                <strong>{key.toUpperCase()}</strong>
                <div className={plan.checks[key] === "pass" ? "text-emerald-700" : "text-amber-800"}>{t(`plan.${plan.checks[key]}`)}</div>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-600">{t("plan.signal")}</p>
          {plan.ownership.status === "found" && <strong className="text-emerald-700">{t("plan.verified")}</strong>}
          <Alert tone="info">{t(`plan.${plan.next_action}`)}</Alert>
          {plan.next_action === "publish_txt" && <dl className="grid gap-1 rounded-md bg-slate-50 p-3">
            <dt>{t("plan.host")}</dt><dd className="font-mono">{plan.ownership.host}</dd>
            <dt className="mt-2">{t("plan.value")}</dt><dd className="font-mono">{plan.ownership.value}</dd>
          </dl>}
          <div><Link href={plan.connect_path} className={buttonClass("secondary")}>{t("mb.connectSmtp")}</Link></div>
        </Card>}
      </div>
    </div>
  );
}
