import type { Locale } from "@/lib/i18n";
import type { Database } from "@/lib/database.types";

export const billingPath = "/app/settings/billing";
export const offer = { usd: 99, days: 30 };
export function planPrice(locale: Locale, usd = offer.usd, days = offer.days) {
  return locale === "hu" ? `${usd} USD / ${days} nap` : `$${usd} / ${days} days`;
}
type Order = Database["public"]["Tables"]["outreach_orders"]["Row"];
export function orderPeriod(order: Order) {
  const end = order.paid_at ? Date.parse(order.paid_at) + order.days * 86400000 : null;
  const expired = order.status === "paid" && end !== null && end <= Date.now();
  return { end, status: expired ? ("closed" as const) : order.status };
}
