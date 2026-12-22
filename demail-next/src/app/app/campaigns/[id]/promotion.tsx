import { TIME_MARK } from "@/lib/time-mark";
import { LocalTimeIn } from "@/components/ui/local-time";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { PROMOTION_Z, type PromotionState } from "@/lib/send/rules";
import { setPromotion, undoPromotion } from "../actions";
import type { Database } from "@/lib/database.types";
import { getT } from "@/lib/i18n/server";

type StepRow = Database["public"]["Tables"]["campaign_steps"]["Row"];

function pct(replied: number, sent: number) {
  return sent > 0 ? `${((replied / sent) * 100).toFixed(1)}%` : "0%";
}
async function Numbers({ rows }: { rows: PromotionState["rows"] }) {
  const t = await getT();
  return (
    <div className="overflow-x-auto">
      <table className="mt-2 w-full border-collapse text-xs">
        <thead>
          <tr className="border-b border-slate-200 text-left text-slate-500">
            <th className="py-1 pr-3 font-normal">{t("cm.variantWord")}</th>
            <th className="py-1 pr-3 text-right font-normal">{t("cm.sent")}</th>
            <th className="py-1 pr-3 text-right font-normal">{t("cm.replied")}</th>
            <th className="py-1 text-right font-normal">{t("pm.rate")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-b border-slate-100">
              <td className="py-1 pr-3">{r.label}</td>
              <td className="py-1 pr-3 text-right">{r.sent}</td>
              <td className="py-1 pr-3 text-right">{r.replied}</td>
              <td className="py-1 text-right">{pct(r.replied, r.sent)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Winner promotion for one email step: the switch, the live state of the test and, once decided, the decision with an undo.
export async function PromotionPanel({ campaignId, step, state, decided }: { campaignId: string; step: StepRow; state: PromotionState | null; decided: PromotionState | null }) {
  const t = await getT();
  const verdict =
    step.promoted_label !== null
      ? step.promoted_at
        ? <LocalTimeIn text={t("pm.promotedOn", { label: step.promoted_label, date: TIME_MARK })} iso={new Date(step.promoted_at).toISOString()} style="day" />
        : t("pm.promoted", { label: step.promoted_label })
      : !step.promote_winner
        ? t("pm.off")
        : !state
          ? t("pm.waitData")
          : state.reason === "sample"
            ? t("pm.waitSample", { n: state.min_sample })
            : state.reason === "no_clear_winner"
              ? t("pm.noWinner", { z: state.z ?? 0, need: PROMOTION_Z })
              : state.reason === "winner"
                ? t("pm.ahead", { label: state.winner ?? "" })
                : t("pm.needVariant");
  const shown = step.promoted_label !== null ? (decided ?? state) : state;
  const undone = step.promoted_label === null && decided && step.promotion_decision && typeof step.promotion_decision === "object" && "undone_at" in step.promotion_decision;
  return (
    <div className="mt-4 border-t border-slate-200 pt-3">
      <h3 className="text-sm font-medium">{t("pm.title")}</h3>
      <p className="mt-1 text-xs text-slate-500">
        {t("pm.hint", { z: PROMOTION_Z })}
      </p>
      <form action={setPromotion.bind(null, campaignId, step.id)} className="mt-2 flex flex-wrap items-end gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="promote" defaultChecked={step.promote_winner} />
          {t("pm.promote")}
        </label>
        <Field label={t("pm.min")}>
          <Input name="min_sample" type="number" min={30} max={100000} defaultValue={step.promote_min_sample} required />
        </Field>
        <Button type="submit" variant="secondary">
          {t("cd.save")}
        </Button>
      </form>
      <p className="mt-2 text-sm">{verdict}</p>
      {undone && <p className="text-xs text-slate-500">{t("pm.undone")}</p>}
      {shown && shown.rows.length > 0 && <Numbers rows={shown.rows} />}
      {shown && step.promoted_label !== null && shown.z !== undefined && <p className="mt-1 text-xs text-slate-500">{t("pm.decision", { z: shown.z })}</p>}
      {step.promoted_label !== null && (
        <form action={undoPromotion.bind(null, campaignId, step.id)} className="mt-2">
          <Button type="submit" variant="secondary">
            {t("pm.undo")}
          </Button>
        </form>
      )}
    </div>
  );
}
