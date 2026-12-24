import { PilotFeedback } from "./pilot-feedback";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { canOrder, salesContact } from "@/lib/sales";
import { billingPath, planPrice, orderPeriod } from "@/lib/outreach-plan";
import { getLocale, getT } from "@/lib/i18n/server";
import { Card, Alert } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";

async function requestInvoice(data: FormData) {
  "use server";
  const { supabase, org, user } = await getOrgContext();
  if (!(await canOrder()) || data.get("workspace") !== org.id || data.get("confirm") !== "yes")
    redirect("/app");
  const { data: identity, error: authError } = await supabase.auth.getUser();
  if (
    authError ||
    !identity.user?.email_confirmed_at ||
    !identity.user.email ||
    identity.user.id !== user.id
  ) {
    redirect(billingPath + "?error=verify");
  }
  const { error } = await supabase.from("outreach_orders").insert({ organization_id: org.id });
  if (error && error.code !== "23505") redirect(billingPath + "?error=save");
  redirect(billingPath);
}

export default async function Billing({ searchParams }: { searchParams: Promise<{ error?: string; feedback?: string }> }) {
  if (!(await canOrder())) redirect("/app");
  const { supabase, org, user } = await getOrgContext();
  const locale = await getLocale();
  const t = await getT();
  const contact = salesContact();
  const { error: issue, feedback } = await searchParams;
  const { data: order, error } = await supabase
    .from("outreach_orders")
    .select("*")
    .eq("organization_id", org.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const period = order && orderPeriod(order);
  const allowRequest = !error && (!order || order.status === "closed" || order.status === "cancelled");
  return (
    <div className="grid max-w-2xl gap-5">
      <Card className="grid gap-4">
        <div className="text-sm text-slate-600">{org.name}</div>
        <h2 className="text-xl font-semibold">Demail Outreach</h2>
        <p className="text-lg font-semibold text-sky-700">
          {planPrice(locale, order?.amount_usd, order?.days)}
        </p>
        <p>{t("sale.scope")}</p>
        {error ? (
          <Alert>{t("sale.unavailable")}</Alert>
        ) : order && period ? (
          <div className="grid gap-2 rounded-lg bg-slate-50 p-4">
            <h3 className="font-semibold">{t(`sale.${period.status}`)}</h3>
            <p>{t(`sale.${period.status}Detail`)}</p>
            {period.end && (
              <p>
                {t("sale.end", {
                  date: new Date(period.end).toLocaleString(locale, {
                    timeZone: "UTC",
                    timeZoneName: "short",
                  }),
                })}
              </p>
            )}
            <p className="break-all font-mono text-xs">
              {t("sale.ref")} · {order.id}
            </p>
          </div>
        ) : null}
        {issue && allowRequest && <Alert>{t(issue === "verify" ? "sale.verify" : "sale.save")}</Alert>}
        {allowRequest && (
          <form action={requestInvoice} className="grid gap-4">
            <input type="hidden" name="workspace" value={org.id} />
            <p className="break-words">{t("sale.how", { email: user.email ?? "" })}</p>
            <label className="flex items-start gap-2">
              <input className="mt-1" type="checkbox" required name="confirm" value="yes" />
              <span>{t("sale.confirm", { name: org.name, price: planPrice(locale) })}</span>
            </label>
            <Button type="submit" className="justify-self-start">
              {t("sale.request")}
            </Button>
          </form>
        )}
        {contact && (
          <a className="text-sky-700 underline" href={contact}>
            {t("nav.support")}
          </a>
        )}
      </Card>
      {order?.paid_at && period && (
        <PilotFeedback order={order.id} active={period.status === "paid"} notice={feedback} />
      )}
      <div>
        <Link href="/app" className={buttonClass("secondary")}>
          {t("sale.setup")} →
        </Link>
      </div>
    </div>
  );
}
