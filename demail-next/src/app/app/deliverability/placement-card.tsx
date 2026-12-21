import { LocalTime } from "@/components/ui/local-time";
import { getOrgContext } from "@/lib/org";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/input";
import { getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";
import { WATCH_MS, seedsFor } from "@/lib/placement/plan";
import { runPlacementTest } from "./placement-actions";

const STATES = ["inbox", "spam", "other", "waiting", "missing", "failed"] as const;
type State = (typeof STATES)[number];
const STYLE: Record<State, string> = {
  inbox: "bg-emerald-100 text-emerald-800",
  spam: "bg-red-100 text-red-800",
  other: "bg-amber-100 text-amber-800",
  waiting: "bg-slate-100 text-slate-700",
  missing: "bg-amber-100 text-amber-800",
  failed: "bg-red-100 text-red-800",
};
const PROVIDERS = [["google", "Google"], ["microsoft", "Microsoft"], ["other", null]] as const;

export async function PlacementCard() {
  const t = await getT();
  const { supabase, org, canWrite } = await getOrgContext();
  const now = new Date();
  const [{ data: boxes }, { data: servers }, { data: tests }] = await Promise.all([
    supabase.from("mailboxes").select("id, email, provider, status").eq("organization_id", org.id).order("email"),
    supabase.from("mailbox_servers").select("mailbox_id").eq("organization_id", org.id).not("imap_host", "is", null),
    supabase.from("placement_tests").select("id, sender_mailbox_id, subject, created_at").eq("organization_id", org.id).order("created_at", { ascending: false }).limit(5),
  ]);
  const { data: results } = tests?.length
    ? await supabase.from("placement_test_results").select("id, test_id, recipient_mailbox_id, recipient_provider, status, error, placement, created_at").eq("organization_id", org.id).in("test_id", tests.map((x) => x.id))
    : { data: [] };
  const mailboxes = boxes ?? [];
  const emails = new Map(mailboxes.map((m) => [m.id, m.email]));
  const imapIds = new Set((servers ?? []).map((s) => s.mailbox_id));
  const senders = mailboxes.filter((m) => m.status === "active" && seedsFor(mailboxes, m.id, imapIds).length > 0);
  // A found email counts even when the send reported an error, because the provider may have accepted it anyway.
  const stateOf = (r: NonNullable<typeof results>[number]): State =>
    r.placement ?? (r.status === "failed" ? "failed" : now.getTime() - new Date(r.created_at).getTime() > WATCH_MS ? "missing" : "waiting");
  return (
    <Card className="flex flex-col gap-4">
      <div>
        <h2 className="font-medium">{t("pt.title")}</h2>
        <p className="text-sm text-slate-600">{t("pt.intro")}</p>
      </div>
      {senders.length === 0 ? (
        <p className="rounded-md bg-slate-50 p-3 text-sm text-slate-600">{t("pt.empty")}</p>
      ) : canWrite && (
        <form action={runPlacementTest} className="flex flex-wrap items-end gap-3">
          <Field label={t("pt.sender")}>
            <Select name="mailbox" required>
              {senders.map((m) => <option key={m.id} value={m.id}>{m.email}</option>)}
            </Select>
          </Field>
          <Button type="submit">{t("pt.run")}</Button>
          <p className="w-full text-xs text-slate-500">{t("pt.hint")}</p>
        </form>
      )}
      {(tests ?? []).map((test) => {
        const rows = (results ?? []).filter((r) => r.test_id === test.id).map((r) => ({ ...r, state: stateOf(r) }));
        const count = (state: State, of = rows) => of.filter((r) => r.state === state).length;
        const found = count("inbox") + count("spam") + count("other");
        const summary = [
          found > 0 && t("pt.sumInbox", { inbox: count("inbox"), found }),
          count("spam") > 0 && t("pt.sumSpam", { n: count("spam") }),
          count("other") > 0 && t("pt.sumOther", { n: count("other") }),
          count("waiting") > 0 && t("pt.sumWaiting", { n: count("waiting") }),
          count("missing") > 0 && t("pt.sumMissing", { n: count("missing") }),
          count("failed") > 0 && t("pt.sumFailed", { n: count("failed") }),
        ].filter(Boolean).join(" ");
        return (
          <div key={test.id} className="flex flex-col gap-2 border-t border-slate-100 pt-3 text-sm">
            <div>
              <span className="font-medium">{t("pt.from", { email: emails.get(test.sender_mailbox_id) ?? "" })}</span>{" "}
              <span className="text-xs text-slate-500"><LocalTime iso={new Date(test.created_at).toISOString()} /></span>
              <p className="text-slate-700">{summary}</p>
              <p className="text-xs text-slate-500">{t("pt.subject", { subject: test.subject })}</p>
            </div>
            {PROVIDERS.map(([provider, name]) => {
              const mine = rows.filter((r) => r.recipient_provider === provider);
              if (mine.length === 0) return null;
              return (
                <div key={provider} className="flex flex-wrap items-center gap-1.5">
                  <span className="w-32 text-slate-600">{name ?? t("pt.otherProvider")}</span>
                  {STATES.filter((s) => count(s, mine) > 0).map((s) => (
                    <span key={s} className={`rounded-full px-2 py-0.5 text-xs font-medium ${STYLE[s]}`}>{t(`pt.st.${s}` as MessageKey)}: {count(s, mine)}</span>
                  ))}
                </div>
              );
            })}
            <details className="text-xs text-slate-600">
              <summary className="cursor-pointer">{t("pt.details")}</summary>
              <ul className="mt-1 flex flex-col gap-0.5">
                {rows.map((r) => (
                  <li key={r.id}>
                    {emails.get(r.recipient_mailbox_id)}: {t(`pt.st.${r.state}` as MessageKey)}
                    {r.state === "failed" && r.error ? ` (${r.error})` : ""}
                  </li>
                ))}
              </ul>
            </details>
          </div>
        );
      })}
    </Card>
  );
}
