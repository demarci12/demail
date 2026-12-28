import Link from "next/link";
import type { Translate } from "@/lib/i18n";
import { campaignSenderAvailable, isResendSender, supportsCampaigns } from "@/lib/send/provider-policy";

export function senderLabel(
  mailbox: { status: string; provider: string },
  server?: { smtp_host: string | null },
  health?: { band: string },
) {
  const row = { ...mailbox, mailbox_servers: server ?? null, mailbox_health: health ?? null };
  if (isResendSender(mailbox.provider, server?.smtp_host)) return "mb.transactional";
  if (mailbox.status !== "active") return "mb.inactiveSender";
  if (!supportsCampaigns(row)) return "cp.sender.check_settings";
  return campaignSenderAvailable(row) ? "mb.candidate" : "mb.pausedSender";
}

export function CampaignSenderSummary({ labels, canManage, t }: {
  labels: ReturnType<typeof senderLabel>[] | null; canManage: boolean; t: Translate;
}) {
  const count = labels?.filter(label => label === "mb.candidate").length ?? 0;
  const paused = !count && labels?.includes("mb.pausedSender");
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-700 sm:px-6 lg:px-8">
      <span>{!labels ? t("mb.checkIncomplete") : count ? t(count === 1 ? "mb.oneCandidate" : "mb.candidateCount", { n: count })
        : paused ? t("mb.pausedSender") : t(canManage ? "mb.needConnection" : "mb.askManager")}</span>
      {paused && <Link className="text-sky-700 underline" href="/app/deliverability">{t("cp.sender.review_sender_health")}</Link>}
      <Link className="text-sky-700 underline" href="/app/campaigns?sender=issues">{t("mb.reviewAssignments")}</Link>
    </div>
  );
}
