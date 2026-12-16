import type { Locale } from "@/lib/i18n";

export const CURRENCIES = ["EUR", "USD", "GBP", "HUF", "CHF", "PLN", "CZK", "RON"] as const;
export type Currency = (typeof CURRENCIES)[number];
export type DealStatus = "open" | "won" | "lost";

export const STAGE_COLORS = ["#0284c7", "#7c3aed", "#d97706", "#059669", "#db2777", "#475569"] as const;

// First-run stages in the workspace's language; won and lost are deal outcomes, not stages, as in Warmbly.
export function defaultPipeline(locale: Locale) {
  return locale === "hu"
    ? { name: "Értékesítés", stages: ["Válaszolt", "Időpont egyeztetve", "Ajánlat elküldve", "Tárgyalás"] }
    : { name: "Sales", stages: ["Replied", "Meeting booked", "Proposal sent", "Negotiation"] };
}

export function money(value: number | null | undefined, currency: string, locale: Locale) {
  if (value == null) return "";
  try {
    return new Intl.NumberFormat(locale === "hu" ? "hu-HU" : "en-US", { style: "currency", currency, maximumFractionDigits: value % 1 === 0 ? 0 : 2 }).format(value);
  } catch {
    return `${value} ${currency}`;
  }
}

// Totals stay per currency; Demail never converts between them.
export function totals(rows: { value: number | null; currency: string }[]) {
  const out = new Map<string, number>();
  for (const r of rows) if (r.value != null) out.set(r.currency, (out.get(r.currency) ?? 0) + Number(r.value));
  return [...out.entries()].sort((a, b) => b[1] - a[1]);
}

export function totalsText(rows: { value: number | null; currency: string }[], locale: Locale) {
  return totals(rows).map(([c, v]) => money(v, c, locale)).join(" · ");
}
