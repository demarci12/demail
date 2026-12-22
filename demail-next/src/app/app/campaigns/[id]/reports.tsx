import { LocalTimeIn } from "@/components/ui/local-time";
import { TIME_MARK } from "@/lib/time-mark";
import { ExternalLink, Share2 } from "lucide-react";
import { SectionLabel } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { REPORT_EXPIRY_DAYS, reportPath, type ReportLinkRow } from "@/lib/client-reports";
import { publicEnv } from "@/lib/env";
import type { Translate } from "@/lib/i18n";
import { cleanText } from "@/lib/input";
import { CopyLinkButton } from "./copy-link";
import { createReportLink, revokeReportLink } from "./report-actions";

// Report links of this campaign and the workspace-wide ones, with share, copy and revoke.
export function ReportsSection({ campaignId, links, canWrite, t, className }: { campaignId: string; links: ReportLinkRow[]; canWrite: boolean; t: Translate; className: string }) {
  const origin = publicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
  return (
    <section aria-labelledby="campaign-reports" className={className}>
      <SectionLabel className="mb-2"><span id="campaign-reports" tabIndex={-1}>{t("rp.section")}</span></SectionLabel>
      <p className="mb-4 text-[12.5px] text-slate-500">{t("rp.intro")}</p>
      {canWrite && (
        <form action={createReportLink.bind(null, campaignId)} className="mb-4 flex flex-wrap items-end gap-2">
          <Field label={t("rp.titleLabel")}>
            <Input name="title" maxLength={120} placeholder={t("rp.titlePlaceholder")} className="w-64" />
          </Field>
          <Field label={t("rp.scope")}>
            <Select name="scope" defaultValue="campaign">
              <option value="campaign">{t("rp.scopeCampaign")}</option>
              <option value="workspace">{t("rp.scopeWorkspace")}</option>
            </Select>
          </Field>
          <Field label={t("rp.expires")}>
            <Select name="expires" defaultValue="0">
              {REPORT_EXPIRY_DAYS.map((d) => <option key={d} value={d}>{d === 0 ? t("rp.never") : t("rp.days", { n: d })}</option>)}
            </Select>
          </Field>
          <Button type="submit">
            <Share2 aria-hidden="true" className="size-3.5" />
            {t("rp.share")}
          </Button>
        </form>
      )}
      {links.length === 0 ? (
        <p className="text-[12.5px] text-slate-500">{t("rp.none")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-slate-100 rounded-md border border-slate-200">
          {links.map((l) => {
            const s = l.state;
            const url = `${origin}${reportPath(l.token)}`;
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[12.5px]">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-900">{cleanText(l.title, 120)}</span>
                  <span className="block text-[11px] text-slate-500">
                    {l.campaign_id ? t("rp.scopeCampaign") : t("rp.scopeWorkspace")}
                    {" · "}
                    {s === "live" ? (l.expires_at ? <LocalTimeIn text={t("rp.until", { date: TIME_MARK })} iso={l.expires_at} style="day" /> : t("rp.noExpiry")) : t(`rp.state.${s}`)}
                  </span>
                </span>
                {s === "live" && (
                  <>
                    <CopyLinkButton url={url} />
                    <a href={url} target="_blank" rel="noopener noreferrer" className={buttonClass("ghost")}>
                      <ExternalLink aria-hidden="true" className="size-3.5" />
                      {t("rp.open")}
                    </a>
                    {canWrite && (
                      <form action={revokeReportLink.bind(null, campaignId, l.id)}>
                        <Button type="submit" variant="secondary">{t("rp.revoke")}</Button>
                      </form>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
