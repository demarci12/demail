import type { Json } from "@/lib/database.types";
import type { Locale, Translate } from "@/lib/i18n";
import { money } from "@/lib/crm";
import { cleanText } from "@/lib/input";

const ENTITY: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
const LOOKALIKE: Record<string, string> = { "*": "\u2217", "~": "\u223C", "`": "'" };

// Text a lead or teammate typed: no links, mentions or formatting. Slack only reads "_" as italics at the edge of a word.
export function escapeSlack(value: unknown, max = 160): string {
  return cleanText(value, max)
    .replace(/[&<>]/g, (c) => ENTITY[c])
    .replace(/[*~`]/g, (c) => LOOKALIKE[c])
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\u02CD");
}

export type SlackMessage = { text: string; unfurl_links: false; unfurl_media: false; blocks: object[] };

// verbatim stops Slack from turning bare addresses and names in the text into links and mentions.
const section = (text: string) => ({ type: "section", text: { type: "mrkdwn", text, verbatim: true } });
const post = (title: string, body: string, link: string): SlackMessage => ({
  text: title,
  unfurl_links: false,
  unfurl_media: false,
  blocks: [section(body ? `*${title}*\n${body}` : `*${title}*`), { type: "context", elements: [{ type: "mrkdwn", text: link, verbatim: true }] }],
});

export function testMessage(t: Translate, appUrl: string): SlackMessage {
  return post(t("sl.m.test"), t("sl.m.testBody"), `<${appUrl}/app/settings/slack|${t("sl.m.open")}>`);
}

export function slackMessage(t: Translate, locale: Locale, appUrl: string, d: { event: string; params: Json; link: string }): SlackMessage {
  const p: { [k: string]: Json | undefined } = d.params && typeof d.params === "object" && !Array.isArray(d.params) ? d.params : {};
  const link = `<${appUrl}${d.link}|${t("sl.m.open")}>`;
  const name = escapeSlack(p.name) || t("nt.someone");
  switch (d.event) {
    case "reply":
      return post(t("nt.reply1", { name }), escapeSlack(p.subject), link);
    case "interested":
      return post(t("sl.m.interested", { name }), escapeSlack(p.subject), link);
    case "meeting": {
      const at = typeof p.starts_at === "number" ? p.starts_at : 0;
      const utc = new Intl.DateTimeFormat(locale === "hu" ? "hu-HU" : "en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(at * 1000));
      return post(t("sl.m.meeting", { name }), [escapeSlack(p.title), `<!date^${at}^{date_short_pretty} {time}|${utc} UTC>`].filter(Boolean).join("\n"), link);
    }
    case "mailbox": {
      const email = escapeSlack(p.email, 320);
      if (p.kind === "blocklist") return post(t("sl.m.blocklist", { domain: escapeSlack(p.domain, 253) }), t("sl.m.blocklistBody"), link);
      if (p.kind === "health") return post(t("sl.m.paused", { email }), t("sl.m.healthBody"), link);
      if (p.kind === "paused") return post(t("sl.m.paused", { email }), t("sl.m.pausedBody"), link);
      return post(t("nt.mailbox", { email }), t("nt.mailboxBody"), link);
    }
    case "campaign":
      return post(t("nt.campaign", { name }), t("nt.campaignBody"), link);
    case "deal":
      return post(t("nt.deal", { name }), typeof p.value === "number" ? escapeSlack(money(p.value, typeof p.currency === "string" ? p.currency : "EUR", locale)) : "", link);
    case "form":
      return post(t("nt.form1", { form: escapeSlack(p.form) }), escapeSlack(p.email, 320), link);
    default:
      return post(t("nt.title"), "", link);
  }
}
