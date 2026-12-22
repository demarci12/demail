import { LocalTime, LocalTimeIn } from "@/components/ui/local-time";
import { TIME_MARK } from "@/lib/time-mark";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createAdminClient } from "@/lib/supabase/admin";
import { getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";
import type { BookingProvider } from "@/lib/database.types";
import { bookingWebhookUrl } from "@/lib/booking";
import { connectCal, connectCalendly, disconnectBooking, rotateBooking } from "./booking-actions";
import { CopyField } from "@/components/ui/copy-field";


export async function BookingCard({ orgId, canManage }: { orgId: string; canManage: boolean }) {
  const t = await getT();
  // The signing secret is service-only, so the card reads through the service role after the page's workspace check.
  const { data: rows } = await createAdminClient()
    .from("booking_integrations")
    .select("provider, token, signing_secret, enabled, last_event_at")
    .eq("organization_id", orgId);
  const byProvider = new Map((rows ?? []).map((r) => [r.provider, r]));
  const section = (provider: BookingProvider, name: string, steps: MessageKey[]) => {
    const row = byProvider.get(provider);
    return (
      <div className="flex flex-col gap-3 border-t border-slate-200 pt-3 first:border-t-0 first:pt-0">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h3 className="text-[13px] font-semibold text-slate-900">{name}</h3>
          <span className={row ? "text-emerald-700" : "text-slate-500"}>{row ? t("crm.connected") : t("crm.notConnected")}</span>
          {row && <span className="text-slate-500">{row.last_event_at ? <LocalTimeIn text={t("bk.lastEvent", { when: TIME_MARK })} iso={row.last_event_at} /> : t("bk.noEvents")}</span>}
        </div>
        {canManage && (
          <>
            <ol className="ml-5 list-decimal space-y-1 text-slate-600">
              {steps.map((k) => (
                <li key={k}>{t(k)}</li>
              ))}
            </ol>
            {provider === "cal" && row && (
              <div className="flex flex-col gap-2">
                <CopyField label={t("bk.url")} value={bookingWebhookUrl(provider, row.token)} />
                <CopyField label={t("bk.secret")} value={row.signing_secret} secret />
              </div>
            )}
            {provider === "cal" && !row && (
              <form action={connectCal}>
                <Button type="submit">{t("bk.connectCal")}</Button>
              </form>
            )}
            {provider === "calendly" && (
              <form action={connectCalendly} className="flex flex-col gap-2 sm:flex-row">
                <Input type="password" name="token" autoComplete="off" placeholder={t("bk.calendlyPlaceholder")} aria-label={t("bk.calendlyPlaceholder")} required />
                <Button type="submit">{row ? t("bk.reconnect") : t("bk.connectCalendly")}</Button>
              </form>
            )}
            {row && (
              <div className="flex flex-wrap gap-2">
                {provider === "cal" && (
                  <form action={rotateBooking}>
                    <input type="hidden" name="provider" value={provider} />
                    <Button type="submit" variant="secondary">
                      {t("bk.rotate")}
                    </Button>
                  </form>
                )}
                <form action={disconnectBooking}>
                  <input type="hidden" name="provider" value={provider} />
                  <Button type="submit" variant="danger">
                    {t("crm.disconnect")}
                  </Button>
                </form>
              </div>
            )}
          </>
        )}
      </div>
    );
  };
  return (
    <Card className="flex flex-col gap-4 text-sm">
      <div className="flex flex-col gap-1">
        <h2 className="text-[13px] font-semibold text-slate-900">{t("bk.title")}</h2>
        <p className="text-slate-600">
          {t("bk.intro")}{" "}
          <Link href="/app/deals/meetings" className="text-sky-700 hover:underline">
            {t("bk.openMeetings")}
          </Link>
        </p>
        {!canManage && <p className="text-slate-500">{t("bk.managersOnly")}</p>}
      </div>
      {section("cal", "Cal.com", ["bk.calStep1", "bk.calStep2", "bk.calStep3"])}
      {section("calendly", "Calendly", ["bk.calendlyStep1", "bk.calendlyStep2", "bk.calendlyStep3"])}
      {canManage && <p className="text-slate-500">{t("bk.rotateNote")}</p>}
    </Card>
  );
}
