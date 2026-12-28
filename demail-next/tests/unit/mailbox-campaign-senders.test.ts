import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CampaignSenderSummary, senderLabel } from "@/app/app/mailboxes/campaign-senders";
import { translator } from "@/lib/i18n";

const smtp = { status: "active", provider: "smtp" };
const google = { status: "active", provider: "google" };
const summary = (labels: ReturnType<typeof senderLabel>[] | null, canManage = true, hu = false) =>
  renderToStaticMarkup(createElement(CampaignSenderSummary, { labels, canManage, t: translator(hu ? "hu" : "en") }));

test("mailbox activity alone does not qualify a sender", () => {
  expect(senderLabel({ ...smtp, provider: "resend" })).toBe("mb.transactional");
  expect(senderLabel(smtp, { smtp_host: " SMTP.Resend.COM. " })).toBe("mb.transactional");
  expect(senderLabel(smtp)).toBe("cp.sender.check_settings");
  expect(senderLabel(smtp, { smtp_host: "smtp.example.test" })).toBe("mb.candidate");
  expect(senderLabel({ ...google, status: "disconnected" })).toBe("mb.inactiveSender");
  expect(senderLabel(google, undefined, { band: "paused" })).toBe("mb.pausedSender");
  expect(senderLabel(google)).toBe("mb.candidate");
});

test("setup links back to filtered campaigns, respects roles and hides incomplete counts", () => {
  expect(summary(["mb.candidate", "mb.candidate"])).toContain("2 potential campaign senders");
  expect(summary(null)).toContain("Could not check every mailbox");
  expect(summary(null)).not.toContain("candidates");
  expect(summary([], false)).toContain("Ask an owner or admin");
  expect(summary(["mb.transactional"])).toContain("Connect or activate");
  expect(summary(["mb.pausedSender"])).toContain('href="/app/deliverability"');
  const html = summary(["mb.candidate", "mb.transactional", "mb.pausedSender"], true, true);
  expect(html).toContain("Egy feladó választható");
  expect(html).toContain('href="/app/campaigns?sender=issues"');
  expect(html).not.toContain("/app/deliverability");
});
