import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BrandFooter, BrandLogo } from "@/components/public-brand";
import { Alert } from "@/components/ui/card";
import { analyticsRange, ANALYTICS_RANGES, type AnalyticsRange } from "@/lib/analytics";
import { getPublicBranding } from "@/lib/branding";
import { loadClientReport, loadReportLink, loadReportScope } from "@/lib/client-reports";
import { getLocale, getT } from "@/lib/i18n/server";
import { displayName } from "@/lib/input";

export const dynamic = "force-dynamic";
const HEX_RE = /^#[0-9a-f]{6}$/i;
type Params = Promise<{ token: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { token } = await params;
  const link = await loadReportLink(token);
  return { title: link ? displayName(link.title, "Report", 120) : "Report", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };
}

export default async function ClientReportPage({ params, searchParams }: { params: Params; searchParams: Promise<{ range?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const range = analyticsRange(sp.range);
  const link = await loadReportLink(token);
  if (!link) notFound();
  const scope = await loadReportScope(link);
  if (!scope) notFound();
  const [t, locale, brand, report] = await Promise.all([getT(), getLocale(), getPublicBranding(link.organization_id), loadClientReport(link, range)]);
  const accent = brand?.accent_color && HEX_RE.test(brand.accent_color) ? brand.accent_color : "#0284c7";
  const num = new Intl.NumberFormat(locale === "hu" ? "hu-HU" : "en-US");
  const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "–");
  const from = report.daily[0]?.date;
  const until = report.daily[report.daily.length - 1]?.date;
  const fmt = new Intl.DateTimeFormat(locale === "hu" ? "hu-HU" : "en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
  const tiles = [
    { label: t("rp.sent"), value: num.format(report.sent) },
    { label: t("rp.opens"), value: report.trackingOn ? num.format(report.opened) : t("an.off") },
    { label: t("rp.replies"), value: num.format(report.replied) },
    { label: t("rp.replyRate"), value: pct(report.replied, report.sent) },
    { label: t("rp.positive"), value: num.format(report.positive) },
    { label: t("rp.meetings"), value: report.meetings === null ? "—" : num.format(report.meetings) },
  ];
  const max = Math.max(1, ...report.daily.map((p) => p.sent));
  const w = 100 / Math.max(1, report.daily.length);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 px-4 py-10">
      <header className="flex flex-col gap-3">
        <BrandLogo brand={brand} />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{brand?.brand_name ?? scope.workspace}</span>
            <h1 className="text-xl font-semibold text-slate-900">{displayName(link.title, t("rp.title"), 120)}</h1>
            <p className="text-[12.5px] text-slate-500">
              {scope.campaign ? t("rp.campaignScope", { name: scope.campaign }) : t("rp.workspaceScope", { name: scope.workspace })}
              {from && until ? ` · ${fmt.format(new Date(from))} – ${fmt.format(new Date(until))}` : ""}
            </p>
          </div>
          <nav className="flex items-center gap-1 rounded-md border border-slate-200 p-0.5" aria-label={t("an.range")}>
            {(Object.keys(ANALYTICS_RANGES) as AnalyticsRange[]).map((r) => (
              <Link key={r} href={r === "30d" ? `/r/${token}` : `/r/${token}?range=${r}`} aria-current={r === range ? "true" : undefined}
                className={`rounded px-2.5 py-1 text-[12px] ${r === range ? "text-white" : "text-slate-600 hover:bg-slate-100"}`}
                style={r === range ? { backgroundColor: accent } : undefined}>
                {t(`an.r.${r}`)}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      {report.meetings === null && <Alert>{t("report.incomplete")}</Alert>}
      {report.partial && <Alert tone="info">{t("an.partial")}</Alert>}

      <section aria-label={t("rp.headline")} className="grid grid-cols-2 overflow-hidden rounded-md border border-slate-200 bg-white sm:grid-cols-3">
        {tiles.map((k) => (
          <div key={k.label} className="flex flex-col gap-1 border-slate-200 px-4 py-4 not-last:border-b sm:border-r">
            <span className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{k.label}</span>
            <span className="text-2xl text-slate-900 tabular-nums">{k.value}</span>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-2 rounded-md border border-slate-200 bg-white p-4">
        <h2 className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{t("rp.daily")}</h2>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-32 w-full border-b border-slate-200" aria-hidden="true">
          {report.daily.map((p, i) => {
            const h = (p.sent / max) * 96;
            return <rect key={p.date} x={i * w + w * 0.15} y={100 - h} width={w * 0.7} height={h} fill={accent}><title>{`${p.date}: ${p.sent}`}</title></rect>;
          })}
        </svg>
        <details className="text-[12px] text-slate-600">
          <summary className="cursor-pointer text-slate-500 hover:text-slate-700">{t("an.showTable")}</summary>
          <div className="mt-2 max-h-72 overflow-auto rounded-md border border-slate-200">
            <table className="w-full text-left tabular-nums">
              <thead className="sticky top-0 bg-slate-50 text-[11px] text-slate-500">
                <tr>
                  <th scope="col" className="px-3 py-1.5 font-medium">{t("an.date")}</th>
                  <th scope="col" className="px-3 py-1.5 text-right font-medium">{t("rp.sent")}</th>
                  <th scope="col" className="px-3 py-1.5 text-right font-medium">{t("rp.replies")}</th>
                </tr>
              </thead>
              <tbody>
                {[...report.daily].reverse().map((p) => (
                  <tr key={p.date} className="border-t border-slate-100">
                    <th scope="row" className="px-3 py-1 font-normal">{p.date}</th>
                    <td className="px-3 py-1 text-right">{p.sent}</td>
                    <td className="px-3 py-1 text-right">{p.replies}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      <p className="text-[11.5px] text-slate-500">{t("rp.note")}</p>
      <BrandFooter brand={brand} />
    </main>
  );
}
