import type { Json } from "@/lib/database.types";
import type { Locale, Translate } from "@/lib/i18n";
import { money } from "@/lib/crm";

export const NOTIFICATION_CATEGORIES = ["reply", "mailbox", "campaign", "deal", "form"] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

const str = (p: Json, k: string) => (p && typeof p === "object" && !Array.isArray(p) && typeof p[k] === "string" ? (p[k] as string) : "");
const num = (p: Json, k: string) => (p && typeof p === "object" && !Array.isArray(p) && typeof p[k] === "number" ? (p[k] as number) : null);

// Text comes from the reader's language; params hold only values, so names from outside mail are shown as plain text.
export function renderNotification(tr: Translate, locale: Locale, n: { category: string; params: Json; count: number }) {
  const p = n.params;
  switch (n.category) {
    case "reply":
      return { title: tr(n.count > 1 ? "nt.replyN" : "nt.reply1", { name: str(p, "name") || tr("nt.someone"), n: n.count }), body: str(p, "subject") };
    case "mailbox":
      return { title: tr("nt.mailbox", { email: str(p, "email") }), body: tr("nt.mailboxBody") };
    case "campaign":
      return { title: tr("nt.campaign", { name: str(p, "name") }), body: tr("nt.campaignBody") };
    case "deal": {
      const v = num(p, "value");
      return { title: tr("nt.deal", { name: str(p, "name") }), body: v == null ? "" : money(v, str(p, "currency") || "EUR", locale) };
    }
    case "form":
      return { title: tr(n.count > 1 ? "nt.formN" : "nt.form1", { form: str(p, "form"), n: n.count }), body: str(p, "email") };
    default:
      return { title: tr("nt.title"), body: "" };
  }
}
