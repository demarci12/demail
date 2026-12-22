import { TimezoneInput } from "./timezone-input";
import { Field, Input } from "@/components/ui/input";
import { getLocale, getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
type Values = { name?: string; timezone?: string; send_days?: number; send_start?: string; send_end?: string; track_opens?: boolean; track_clicks?: boolean; stop_on_reply?: boolean; skip_holidays?: boolean; esp_matching?: boolean; lead_local_time?: boolean };
export async function CampaignFields({ values = {}, fold = false }: { values?: Values; fold?: boolean }) {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  // A Hungarian reader most likely sends on Budapest time.
  const zone = values.timezone ?? (locale === "hu" ? "Europe/Budapest" : "UTC");
  const days = values.send_days ?? 62;
  return (
    <>
      <Field label={t("sg.name")}>
        <Input name="name" required maxLength={200} defaultValue={values.name ?? ""} />
      </Field>
      <Field label={t("cp.tz")}>
        <TimezoneInput defaultValue={zone} guess={!values.timezone} />
      </Field>
      <div className="flex flex-wrap gap-3 text-sm">
        {DAYS.map((d, i) => (
          <label key={d} className="flex items-center gap-1">
            <input type="checkbox" name="day" value={i} defaultChecked={(days & (1 << i)) !== 0} />
            {t(`day.${d}` as MessageKey)}
          </label>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("cp.winStart")}>
          <Input name="send_start" type="time" required defaultValue={(values.send_start ?? "08:00").slice(0, 5)} />
        </Field>
        <Field label={t("cp.winEnd")}>
          <Input name="send_end" type="time" required defaultValue={(values.send_end ?? "18:00").slice(0, 5)} />
        </Field>
      </div>
      {/* A new campaign keeps the sensible defaults below out of sight until asked for. */}
      <details open={!fold} className="text-sm">
      <summary className="cursor-pointer text-slate-600">{t("cp.moreOptions")}</summary>
      <div className="mt-3 flex flex-col gap-1 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="lead_local_time" defaultChecked={values.lead_local_time ?? false} />
          {t("cp.leadTime")}
        </label>
        <p className="mb-2 text-xs text-slate-500">{t("cp.leadTimeHint")}</p>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="track_opens" defaultChecked={values.track_opens ?? true} />
          {t("cp.trackOpens")}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="track_clicks" defaultChecked={values.track_clicks ?? true} />
          {t("cp.trackClicks")}
        </label>
        <p className="text-xs text-slate-500">{t("cp.trackHint")}</p>
        <label className="mt-2 flex items-center gap-2">
          <input type="checkbox" name="stop_on_reply" defaultChecked={values.stop_on_reply ?? true} />
          {t("cp.stopReply")}
        </label>
        <p className="text-xs text-slate-500">{t("cp.stopReplyHint")}</p>
        <label className="mt-2 flex items-center gap-2">
          <input type="checkbox" name="skip_holidays" defaultChecked={values.skip_holidays ?? false} />
          {t("cp.holidays")}
        </label>
        <p className="text-xs text-slate-500">{t("cp.holidaysHint")}</p>
        <label className="mt-2 flex items-center gap-2">
          <input type="checkbox" name="esp_matching" defaultChecked={values.esp_matching ?? false} />
          {t("cp.esp")}
        </label>
        <p className="text-xs text-slate-500">{t("cp.espHint")}</p>
      </div>
      </details>
    </>
  );
}
