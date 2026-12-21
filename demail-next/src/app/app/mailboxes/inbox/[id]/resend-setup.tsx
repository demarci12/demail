import { Card } from "@/components/ui/card";
import { CopyField } from "@/components/ui/copy-field";
import { publicEnv, webhookEnv } from "@/lib/env";
import { getT } from "@/lib/i18n/server";

// For a mailbox sending through Resend: the instance owner can route its replies to Demail with Resend receiving instead of an inbox password.
export async function ResendReplySetup({ email, mismatch }: { email: string; mismatch: boolean }) {
  const t = await getT();
  const missing = [
    !webhookEnv().RESEND_WEBHOOK_SECRET && "RESEND_WEBHOOK_SECRET",
    !process.env.RESEND_INBOUND_API_KEY?.trim() && "RESEND_INBOUND_API_KEY",
    !process.env.RESEND_INBOUND_ADDRESS?.trim() && "RESEND_INBOUND_ADDRESS",
  ].filter((v): v is string => Boolean(v));
  const url = new URL("/api/webhooks/resend", publicEnv().NEXT_PUBLIC_APP_URL).toString();
  return (
    <Card className="max-w-2xl space-y-3">
      <h2 className="text-sm font-semibold text-slate-900">{t("ib.rs.title")}</h2>
      <p className="text-sm text-slate-600">{t("ib.rs.intro", { email })}</p>
      <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
        <li>{t("ib.rs.step1")}<div className="mt-1.5"><CopyField label={t("ib.rs.url")} value={url} /></div></li>
        <li>{t("ib.rs.step2")}</li>
        <li>{t("ib.rs.step3", { email })}</li>
        <li>{t("ib.rs.step4")}</li>
      </ol>
      {missing.length > 0 && <p className="text-[13px] text-amber-800">{t("ib.rs.missing", { names: missing.join(", ") })}</p>}
      {mismatch && <p className="text-[13px] text-amber-800">{t("ib.rs.mismatch", { email })}</p>}
    </Card>
  );
}
