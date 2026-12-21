import { TIME_MARK } from "@/lib/time-mark";
import { LocalTimeIn } from "@/components/ui/local-time";
import { getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";
const TONE: Record<string, string> = {
  valid: "border-emerald-200 bg-emerald-50 text-emerald-800",
  risky: "border-amber-200 bg-amber-50 text-amber-800",
  invalid: "border-red-200 bg-red-50 text-red-800",
  unknown: "border-slate-200 bg-slate-50 text-slate-700",
};
const REASON: Record<string, MessageKey> = {
  syntax: "vb.syntax",
  no_mail_server: "vb.nomx",
  disposable: "vb.disposable",
  role: "vb.role",
  typo: "vb.typo",
  dns_unavailable: "vb.dns",
};

export async function VerifyBadge({
  status,
  reason,
  suggestion,
  flags,
  verifiedAt,
}: {
  status: string | null;
  reason: string | null;
  suggestion: string | null;
  flags: string[];
  verifiedAt: string | null;
}) {
  const t = await getT();
  if (!status) return <span className="text-sm text-slate-500">{t("vb.pending")}</span>;
  return (
    <div className="flex flex-col gap-1 text-sm">
      <span className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${TONE[status] ?? TONE.unknown}`}>{status in TONE ? t(`contacts.verify.${status}` as MessageKey) : status}</span>
        {reason && <span className="text-slate-600">{REASON[reason] ? t(REASON[reason]) : ""}</span>}
        {flags.includes("free") && <span className="rounded-full border border-slate-200 px-2 py-0.5 text-xs text-slate-600">{t("vb.free")}</span>}
        {flags.includes("role") && reason !== "role" && <span className="rounded-full border border-slate-200 px-2 py-0.5 text-xs text-slate-600">{t("vb.roleAddr")}</span>}
      </span>
      {suggestion && <span className="text-slate-600">{t("vb.suggest", { address: suggestion })}</span>}
      {verifiedAt && <span className="text-xs text-slate-500"><LocalTimeIn text={t("vb.checked", { date: TIME_MARK })} iso={new Date(verifiedAt).toISOString()} style="day" /></span>}
    </div>
  );
}
