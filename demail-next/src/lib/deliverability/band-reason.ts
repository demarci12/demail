import type { Translate } from "@/lib/i18n";

// The band reasons are English sentences written by refresh_mailbox_health; translate the known shapes, show anything else as stored.
export function bandReason(reason: string, t: Translate): string {
  let m = reason.match(/^(SPF|DMARC) is (missing|fail) for (.+)$/);
  if (m) return t(m[2] === "missing" ? "dl.why.missing" : "dl.why.failing", { record: m[1], domain: m[3] });
  m = reason.match(/^7d: (\d+) confirmed hard bounces, (\d+) total bounces, (\d+) complaints, denominator (\d+)$/);
  if (m) return t("dl.why.counts", { hard: m[1], total: m[2], complaints: m[3], denominator: m[4] });
  m = reason.match(/^Bounce rate ([\d.]+)%, complaint rate ([\d.]+)% over 7 days$/);
  if (m) return t("dl.why.rates", { bounce: m[1], complaint: m[2] });
  m = reason.match(/^(\d+)% of checked warmup mail landed in spam over 7 days$/);
  if (m) return t("dl.why.spam", { pct: m[1] });
  if (reason.startsWith("Recovering:")) return t("dl.why.recovering");
  return reason;
}
